import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Photo, ScanJob } from '../src/types';
import { NAS_SOURCE_ROOT, addAuditLog, getDb, isPathInside, saveDb } from './store';

const RAW_EXTENSIONS = new Set(['ARW', 'NEF', 'CR2', 'CR3', 'DNG']);
const IGNORED_BASENAMES = new Set(['.DS_Store', 'Thumbs.db']);

let activeJobId: string | null = null;
let cancelRequested = false;

function readJpegDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buf[offset + 1];
    const len = buf.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xc3 && offset + 9 <= buf.length) {
      const height = buf.readUInt16BE(offset + 5);
      const width = buf.readUInt16BE(offset + 7);
      if (width > 0 && height > 0) return { width, height };
    }
    if (len < 2) break;
    offset += 2 + len;
  }
  return null;
}

function readPngDimensions(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 24 || buf[0] !== 0x89 || buf[1] !== 0x50) return null;
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

function readImageDimensions(filePath: string, ext: string): { width: number; height: number } {
  try {
    const fd = fs.openSync(filePath, 'r');
    const maxLen = Math.min(fs.fstatSync(fd).size, 256 * 1024);
    const buf = Buffer.alloc(maxLen);
    fs.readSync(fd, buf, 0, maxLen, 0);
    fs.closeSync(fd);
    if (ext === 'JPG' || ext === 'JPEG') return readJpegDimensions(buf) ?? { width: 1600, height: 1067 };
    if (ext === 'PNG') return readPngDimensions(buf) ?? { width: 1600, height: 1067 };
  } catch {
    // fallback
  }
  return { width: 1600, height: 1067 };
}

function shouldIgnoreEntry(name: string): boolean {
  if (name.startsWith('.') || name.startsWith('._')) return true;
  if (IGNORED_BASENAMES.has(name)) return true;
  const lower = name.toLowerCase();
  if (lower.endsWith('.xmp') || lower.endsWith('.aae') || lower.endsWith('.tmp')) return true;
  return false;
}

function collectFiles(dir: string, allowedExts: Set<string>, out: string[] = []): string[] {
  if (!fs.existsSync(dir) || !isPathInside(NAS_SOURCE_ROOT, dir)) return out;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (shouldIgnoreEntry(entry.name)) continue;
    const full = path.resolve(dir, entry.name);
    if (!isPathInside(NAS_SOURCE_ROOT, full)) continue;
    if (entry.isDirectory()) {
      collectFiles(full, allowedExts, out);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).replace('.', '').toUpperCase();
      if (allowedExts.has(ext)) {
        out.push(full);
      }
    }
  }
  return out;
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/^\d+[-_\s]*/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'item';
}

export function getActiveScanJob(): ScanJob | null {
  if (!activeJobId) return null;
  const db = getDb();
  return db.scanJobs.find((j) => j.id === activeJobId) ?? null;
}

export function cancelActiveScan(): boolean {
  if (!activeJobId) return false;
  cancelRequested = true;
  return true;
}

export async function runNasScan(trigger: ScanJob['trigger'], username: string): Promise<ScanJob> {
  const db = getDb();
  if (activeJobId) {
    const existing = db.scanJobs.find((j) => j.id === activeJobId);
    if (existing && existing.status === 'RUNNING') return existing;
  }

  cancelRequested = false;
  const jobId = `scan-${crypto.randomUUID().slice(0, 8)}`;
  const job: ScanJob = {
    id: jobId,
    status: 'RUNNING',
    startedAt: new Date().toISOString(),
    finishedAt: null,
    scannedCount: 0,
    newCount: 0,
    updatedCount: 0,
    missingCount: 0,
    errorCount: 0,
    currentPath: '02-Personal',
    errorMessage: null,
    trigger,
  };
  db.scanJobs.unshift(job);
  if (db.scanJobs.length > 50) db.scanJobs = db.scanJobs.slice(0, 50);
  activeJobId = jobId;
  saveDb(db);

  try {
    const allowedExts = new Set(db.siteConfig.supportedExtensions.map((e) => e.toUpperCase()));
    const discoveredFiles = collectFiles(NAS_SOURCE_ROOT, allowedExts);
    const seenPhotoIds = new Set<string>();

    const byFingerprint = new Map<string, Photo>();
    const byRelPath = new Map<string, Photo>();
    for (const p of db.photos) {
      byFingerprint.set(p.fingerprint, p);
      if (p.relativePath) byRelPath.set(p.relativePath, p);
    }

    for (const fullPath of discoveredFiles) {
      if (cancelRequested) {
        job.status = 'CANCELLED';
        job.finishedAt = new Date().toISOString();
        addAuditLog(db, username, 'SCAN_CANCELLED', 'SCAN', jobId, `Cancelled after ${job.scannedCount} files.`);
        saveDb(db);
        activeJobId = null;
        return job;
      }

      const relPath = path.relative(NAS_SOURCE_ROOT, fullPath).split(path.sep).join('/');
      job.currentPath = relPath;
      job.scannedCount += 1;

      try {
        const stat = fs.statSync(fullPath);
        const existingByPath = byRelPath.get(relPath);
        const fileName = path.basename(fullPath);
        const ext = path.extname(fullPath).replace('.', '').toUpperCase();
        const isRaw = RAW_EXTENSIONS.has(ext);

        if (
          existingByPath &&
          existingByPath.fileSize === stat.size &&
          existingByPath.fileModifiedAt === stat.mtime.toISOString()
        ) {
          if (existingByPath.isMissing) {
            existingByPath.isMissing = false;
            existingByPath.updatedAt = new Date().toISOString();
            job.updatedCount += 1;
          }
          seenPhotoIds.add(existingByPath.id);
          continue;
        }

        const hash = crypto.createHash('sha256').update(fs.readFileSync(fullPath)).digest('hex');
        const existingByHash = byFingerprint.get(hash);

        if (existingByHash) {
          existingByHash.filePath = fullPath;
          existingByHash.relativePath = relPath;
          existingByHash.fileName = fileName;
          existingByHash.fileSize = stat.size;
          existingByHash.fileModifiedAt = stat.mtime.toISOString();
          existingByHash.isMissing = false;
          existingByHash.updatedAt = new Date().toISOString();
          seenPhotoIds.add(existingByHash.id);
          job.updatedCount += 1;
          continue;
        }

        // Parse category and project folder from relative path
        const segments = relPath.split('/');
        const categoryFolder = segments.length > 1 ? segments[0] : '02-Daily';
        const projectFolder = segments.length > 2 ? segments[1] : null;

        let category = db.categories.find((c) => c.folderName === categoryFolder);
        if (!category) {
          const cleanName = categoryFolder.replace(/^\d+[-_\s]*/, '').trim() || categoryFolder;
          category = {
            id: `cat-${slugify(cleanName)}-${crypto.randomUUID().slice(0, 4)}`,
            name: cleanName,
            slug: slugify(cleanName),
            folderName: categoryFolder,
            sortOrder: db.categories.length + 1,
            isActive: true,
          };
          db.categories.push(category);
        }

        let projectIds: string[] = [];
        if (projectFolder) {
          let project = db.projects.find((pr) => pr.folderName === projectFolder && pr.categoryId === category!.id);
          if (!project) {
            const now = new Date().toISOString();
            const yearMatch = projectFolder.match(/\b(20\d{2})\b/);
            project = {
              id: `proj-${crypto.randomUUID().slice(0, 8)}`,
              categoryId: category.id,
              title: projectFolder,
              slug: `${slugify(projectFolder)}-${crypto.randomUUID().slice(0, 4)}`,
              folderName: projectFolder,
              description: '',
              location: '',
              year: yearMatch ? Number(yearMatch[1]) : new Date().getFullYear(),
              coverPhotoId: null,
              sortOrder: db.projects.length + 1,
              isPublished: false,
              publishedAt: null,
              photoIds: [],
              createdAt: now,
              updatedAt: now,
            };
            db.projects.push(project);
          }
          projectIds = [project.id];
        }

        const dims = isRaw ? { width: 0, height: 0 } : readImageDimensions(fullPath, ext);
        const now = new Date().toISOString();
        const newPhoto: Photo = {
          id: `ph-${crypto.randomUUID().slice(0, 8)}`,
          fileName,
          extension: ext,
          fileSize: stat.size,
          fileModifiedAt: stat.mtime.toISOString(),
          fingerprint: hash,
          width: dims.width,
          height: dims.height,
          format: isRaw ? `${ext} RAW` : ext,
          cameraMake: null,
          cameraModel: null,
          lensModel: null,
          focalLength: null,
          focalLength35mm: null,
          aperture: null,
          shutterSpeed: null,
          iso: null,
          dateTaken: stat.mtime.toISOString(),
          dateSource: 'FILE_MODIFIED',
          status: 'NEW',
          isMissing: false,
          isRaw,
          title: null,
          caption: null,
          tagIds: [],
          projectIds,
          collectionIds: [],
          createdAt: now,
          updatedAt: now,
          filePath: fullPath,
          relativePath: relPath,
          gpsLatitude: null,
          gpsLongitude: null,
          notes: null,
        };
        db.photos.push(newPhoto);
        if (projectIds[0]) {
          const targetProject = db.projects.find((pr) => pr.id === projectIds[0]);
          if (targetProject) {
            targetProject.photoIds.push(newPhoto.id);
            if (!targetProject.coverPhotoId) targetProject.coverPhotoId = newPhoto.id;
          }
        }
        seenPhotoIds.add(newPhoto.id);
        byFingerprint.set(hash, newPhoto);
        byRelPath.set(relPath, newPhoto);
        job.newCount += 1;
      } catch (err) {
        job.errorCount += 1;
        job.errorMessage = err instanceof Error ? err.message : 'Read error while scanning file.';
      }
    }

    // Mark disappeared files as MISSING without deleting records
    for (const p of db.photos) {
      if (!seenPhotoIds.has(p.id) && !p.isMissing) {
        p.isMissing = true;
        p.updatedAt = new Date().toISOString();
        job.missingCount += 1;
      }
    }

    job.status = 'COMPLETED';
    job.currentPath = null;
    job.finishedAt = new Date().toISOString();
    addAuditLog(
      db,
      username,
      'SCAN_COMPLETED',
      'SCAN',
      jobId,
      `Scanned ${job.scannedCount} files (${job.newCount} new, ${job.updatedCount} updated, ${job.missingCount} missing).`
    );
    saveDb(db);
  } catch (err) {
    job.status = 'FAILED';
    job.finishedAt = new Date().toISOString();
    job.errorMessage = err instanceof Error ? err.message : 'Scan failed unexpectedly.';
    addAuditLog(db, username, 'SCAN_FAILED', 'SCAN', jobId, job.errorMessage);
    saveDb(db);
  } finally {
    activeJobId = null;
  }
  return job;
}
