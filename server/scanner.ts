import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Photo, ScanJob } from '../src/types';
import { NAS_SOURCE_ROOT, addAuditLog, getDb, isPathInside, saveDb } from './store';

const RAW_EXTENSIONS = new Set(['ARW', 'NEF', 'CR2', 'CR3', 'DNG']);
const IGNORED_BASENAMES = new Set(['.DS_Store', 'Thumbs.db', '@eaDir', '#recycle', '$RECYCLE.BIN', '.zmcache']);
const FINGERPRINT_CHUNK_BYTES = 64 * 1024; // 64KB head + 64KB tail + size = instant & tiny RAM

let activeJobId: string | null = null;
let cancelRequested = false;

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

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

interface ParsedJpegExif {
  cameraMake: string | null;
  cameraModel: string | null;
  lensModel: string | null;
  focalLength: string | null;
  aperture: string | null;
  shutterSpeed: string | null;
  iso: number | null;
  dateTaken: string | null;
}

const EMPTY_EXIF: ParsedJpegExif = {
  cameraMake: null,
  cameraModel: null,
  lensModel: null,
  focalLength: null,
  aperture: null,
  shutterSpeed: null,
  iso: null,
  dateTaken: null,
};

function parseExifDate(raw: string): string | null {
  const match = raw.trim().match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
  if (!match) return null;
  const iso = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}Z`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function readJpegExif(buf: Buffer): ParsedJpegExif {
  const result: ParsedJpegExif = { ...EMPTY_EXIF };
  if (buf.length < 12 || buf[0] !== 0xff || buf[1] !== 0xd8) return result;
  let offset = 2;
  let tiffStart = -1;
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 0xff) break;
    const marker = buf[offset + 1];
    if (marker === 0xda || marker === 0xd9) break;
    const segLen = buf.readUInt16BE(offset + 2);
    if (segLen < 2 || offset + 2 + segLen > buf.length) break;
    if (marker === 0xe1 && segLen >= 8 && buf.toString('ascii', offset + 4, offset + 10) === 'Exif\0\0') {
      tiffStart = offset + 10;
      break;
    }
    offset += 2 + segLen;
  }
  if (tiffStart < 0 || tiffStart + 8 > buf.length) return result;

  const byteOrder = buf.toString('ascii', tiffStart, tiffStart + 2);
  const le = byteOrder === 'II';
  if (!le && byteOrder !== 'MM') return result;

  const readU16 = (pos: number) => (le ? buf.readUInt16LE(pos) : buf.readUInt16BE(pos));
  const readU32 = (pos: number) => (le ? buf.readUInt32LE(pos) : buf.readUInt32BE(pos));

  const readRational = (pos: number): number | null => {
    if (pos + 8 > buf.length) return null;
    const num = readU32(pos);
    const den = readU32(pos + 4);
    if (!den) return null;
    return num / den;
  };

  const readAscii = (count: number, valOffset: number): string | null => {
    if (count <= 0) return null;
    const start = count <= 4 ? valOffset : tiffStart + readU32(valOffset);
    if (start < 0 || start + count > buf.length) return null;
    const s = buf.toString('utf-8', start, start + count).replace(/\0+$/g, '').trim();
    return s || null;
  };

  const readIfd = (ifdRelOffset: number, onTag: (tag: number, type: number, count: number, valPos: number) => void): number => {
    const abs = tiffStart + ifdRelOffset;
    if (ifdRelOffset <= 0 || abs + 2 > buf.length) return 0;
    const entries = readU16(abs);
    for (let i = 0; i < entries; i++) {
      const entryPos = abs + 2 + i * 12;
      if (entryPos + 12 > buf.length) break;
      const tag = readU16(entryPos);
      const type = readU16(entryPos + 2);
      const count = readU32(entryPos + 4);
      onTag(tag, type, count, entryPos + 8);
    }
    return 0;
  };

  let exifIfdOffset = 0;
  const ifd0Offset = readU32(tiffStart + 4);
  readIfd(ifd0Offset, (tag, _type, count, valPos) => {
    if (tag === 0x010f) result.cameraMake = readAscii(count, valPos);
    else if (tag === 0x0110) result.cameraModel = readAscii(count, valPos);
    else if (tag === 0x0132 && !result.dateTaken) {
      const raw = readAscii(count, valPos);
      if (raw) result.dateTaken = parseExifDate(raw);
    } else if (tag === 0x8769 && valPos + 4 <= buf.length) {
      exifIfdOffset = readU32(valPos);
    }
  });

  if (exifIfdOffset > 0) {
    readIfd(exifIfdOffset, (tag, type, count, valPos) => {
      if (tag === 0x9003) {
        const raw = readAscii(count, valPos);
        if (raw) result.dateTaken = parseExifDate(raw);
      } else if (tag === 0xa434) {
        result.lensModel = readAscii(count, valPos);
      } else if (tag === 0x920a && type === 5 && valPos + 4 <= buf.length) {
        const val = readRational(tiffStart + readU32(valPos));
        if (val && val > 0 && val < 5000) result.focalLength = `${Math.round(val)}mm`;
      } else if (tag === 0x829d && type === 5 && valPos + 4 <= buf.length) {
        const val = readRational(tiffStart + readU32(valPos));
        if (val && val > 0 && val < 128) {
          result.aperture = `f/${val % 1 === 0 ? val.toFixed(0) : val.toFixed(1)}`;
        }
      } else if (tag === 0x829a && type === 5 && valPos + 4 <= buf.length) {
        const val = readRational(tiffStart + readU32(valPos));
        if (val && val > 0) {
          result.shutterSpeed = val >= 1 ? `${val.toFixed(1)}s` : `1/${Math.round(1 / val)}s`;
        }
      } else if (tag === 0x8827 && (type === 3 || type === 4)) {
        const iso = type === 3 ? readU16(valPos) : readU32(valPos);
        if (iso > 0 && iso < 10000000) result.iso = iso;
      }
    });
  }

  return result;
}

async function readImageMetadataAsync(
  filePath: string,
  ext: string,
  fileSize: number
): Promise<{ width: number; height: number; exif: ParsedJpegExif }> {
  let handle: fs.promises.FileHandle | null = null;
  try {
    handle = await fs.promises.open(filePath, 'r');
    const maxLen = Math.min(fileSize, 128 * 1024);
    const buf = Buffer.allocUnsafe(maxLen);
    const { bytesRead } = await handle.read(buf, 0, maxLen, 0);
    const slice = buf.subarray(0, bytesRead);
    if (ext === 'JPG' || ext === 'JPEG') {
      const dims = readJpegDimensions(slice) ?? { width: 1600, height: 1067 };
      let exif: ParsedJpegExif = EMPTY_EXIF;
      try {
        exif = readJpegExif(slice);
      } catch {
        exif = EMPTY_EXIF;
      }
      return { ...dims, exif };
    }
    if (ext === 'PNG') {
      const dims = readPngDimensions(slice) ?? { width: 1600, height: 1067 };
      return { ...dims, exif: EMPTY_EXIF };
    }
  } catch {
    // fallback below
  } finally {
    await handle?.close().catch(() => {});
  }
  return { width: 1600, height: 1067, exif: EMPTY_EXIF };
}

/**
 * Fast, low-memory file fingerprint using file size + first 64KB + last 64KB.
 * Prevents loading multi-megabyte RAW/JPEG files into RAM or freezing the event loop.
 */
async function computeFastFingerprint(filePath: string, fileSize: number): Promise<string> {
  const hash = crypto.createHash('sha256');
  hash.update(String(fileSize));
  let handle: fs.promises.FileHandle | null = null;
  try {
    handle = await fs.promises.open(filePath, 'r');
    const headLen = Math.min(fileSize, FINGERPRINT_CHUNK_BYTES);
    if (headLen > 0) {
      const headBuf = Buffer.allocUnsafe(headLen);
      const { bytesRead } = await handle.read(headBuf, 0, headLen, 0);
      hash.update(headBuf.subarray(0, bytesRead));
    }
    if (fileSize > FINGERPRINT_CHUNK_BYTES) {
      const tailOffset = Math.max(FINGERPRINT_CHUNK_BYTES, fileSize - FINGERPRINT_CHUNK_BYTES);
      const tailLen = fileSize - tailOffset;
      const tailBuf = Buffer.allocUnsafe(tailLen);
      const { bytesRead } = await handle.read(tailBuf, 0, tailLen, tailOffset);
      hash.update(tailBuf.subarray(0, bytesRead));
    }
  } finally {
    await handle?.close().catch(() => {});
  }
  return hash.digest('hex');
}

function shouldIgnoreEntry(name: string): boolean {
  if (name.startsWith('.') || name.startsWith('._')) return true;
  if (IGNORED_BASENAMES.has(name)) return true;
  const lower = name.toLowerCase();
  if (lower.endsWith('.xmp') || lower.endsWith('.aae') || lower.endsWith('.tmp')) return true;
  return false;
}

async function collectFilesAsync(dir: string, allowedExts: Set<string>, out: string[]): Promise<void> {
  if (cancelRequested || !isPathInside(NAS_SOURCE_ROOT, dir)) return;
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  await yieldToEventLoop();
  for (const entry of entries) {
    if (cancelRequested) return;
    if (shouldIgnoreEntry(entry.name)) continue;
    const full = path.resolve(dir, entry.name);
    if (!isPathInside(NAS_SOURCE_ROOT, full)) continue;
    let isDir = entry.isDirectory();
    let isFile = entry.isFile();
    if (!isDir && !isFile) {
      // Fallback for NAS/FUSE/NFS filesystems returning DT_UNKNOWN or safe symlinks
      try {
        const realPath = await fs.promises.realpath(full);
        if (!isPathInside(NAS_SOURCE_ROOT, realPath)) continue;
        const st = await fs.promises.stat(realPath);
        isDir = st.isDirectory();
        isFile = st.isFile();
      } catch {
        continue;
      }
    }
    if (isDir) {
      await collectFilesAsync(full, allowedExts, out);
    } else if (isFile) {
      const ext = path.extname(entry.name).replace('.', '').toUpperCase();
      if (allowedExts.has(ext)) {
        out.push(full);
      }
    }
  }
}

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/^\d+[-_\s]*/, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'item'
  );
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

async function executeScanJob(job: ScanJob, username: string): Promise<void> {
  const db = getDb();
  try {
    // Safeguard: never mark all photos missing if source mount is absent/unmounted
    if (!fs.existsSync(NAS_SOURCE_ROOT)) {
      job.status = 'FAILED';
      job.finishedAt = new Date().toISOString();
      job.errorMessage = `Source directory is not accessible: ${NAS_SOURCE_ROOT}`;
      addAuditLog(db, username, 'SCAN_FAILED', 'SCAN', job.id, job.errorMessage);
      saveDb(db);
      return;
    }

    const allowedExts = new Set(db.siteConfig.supportedExtensions.map((e) => e.toUpperCase()));
    const discoveredFiles: string[] = [];
    job.currentPath = 'Discovering files...';
    await collectFilesAsync(NAS_SOURCE_ROOT, allowedExts, discoveredFiles);

    if (cancelRequested) {
      job.status = 'CANCELLED';
      job.currentPath = null;
      job.finishedAt = new Date().toISOString();
      addAuditLog(db, username, 'SCAN_CANCELLED', 'SCAN', job.id, 'Cancelled during directory discovery.');
      saveDb(db);
      return;
    }

    const seenPhotoIds = new Set<string>();
    const byFingerprint = new Map<string, Photo>();
    const byRelPath = new Map<string, Photo>();
    for (const p of db.photos) {
      byFingerprint.set(p.fingerprint, p);
      if (p.relativePath) byRelPath.set(p.relativePath, p);
    }

    let dirtyCount = 0;

    for (const fullPath of discoveredFiles) {
      if (cancelRequested) {
        job.status = 'CANCELLED';
        job.currentPath = null;
        job.finishedAt = new Date().toISOString();
        addAuditLog(db, username, 'SCAN_CANCELLED', 'SCAN', job.id, `Cancelled after ${job.scannedCount} files.`);
        saveDb(db);
        return;
      }

      const relPath = path.relative(NAS_SOURCE_ROOT, fullPath).split(path.sep).join('/');
      job.currentPath = relPath;
      job.scannedCount += 1;

      try {
        const stat = await fs.promises.stat(fullPath);
        const existingByPath = byRelPath.get(relPath);
        const fileName = path.basename(fullPath);
        const ext = path.extname(fullPath).replace('.', '').toUpperCase();
        const isRaw = RAW_EXTENSIONS.has(ext);
        const mtimeIso = stat.mtime.toISOString();

        if (
          existingByPath &&
          existingByPath.fileSize === stat.size &&
          existingByPath.fileModifiedAt === mtimeIso
        ) {
          let changed = false;
          if (existingByPath.isMissing) {
            existingByPath.isMissing = false;
            changed = true;
          }
          if (
            !isRaw &&
            (ext === 'JPG' || ext === 'JPEG') &&
            !existingByPath.cameraModel &&
            !existingByPath.lensModel &&
            existingByPath.dateSource === 'FILE_MODIFIED'
          ) {
            const meta = await readImageMetadataAsync(fullPath, ext, stat.size);
            if (meta.width > 0 && meta.height > 0) {
              existingByPath.width = meta.width;
              existingByPath.height = meta.height;
            }
            if (
              meta.exif.cameraModel ||
              meta.exif.cameraMake ||
              meta.exif.lensModel ||
              meta.exif.focalLength ||
              meta.exif.aperture ||
              meta.exif.shutterSpeed ||
              meta.exif.iso ||
              meta.exif.dateTaken
            ) {
              existingByPath.cameraMake = meta.exif.cameraMake;
              existingByPath.cameraModel = meta.exif.cameraModel;
              existingByPath.lensModel = meta.exif.lensModel;
              existingByPath.focalLength = meta.exif.focalLength;
              existingByPath.aperture = meta.exif.aperture;
              existingByPath.shutterSpeed = meta.exif.shutterSpeed;
              existingByPath.iso = meta.exif.iso;
              if (meta.exif.dateTaken) {
                existingByPath.dateTaken = meta.exif.dateTaken;
                existingByPath.dateSource = 'EXIF';
              }
              changed = true;
            }
          }
          if (changed) {
            existingByPath.updatedAt = new Date().toISOString();
            job.updatedCount += 1;
            dirtyCount += 1;
          }
          seenPhotoIds.add(existingByPath.id);
          await yieldToEventLoop();
          continue;
        }

        const hash = await computeFastFingerprint(fullPath, stat.size);
        const existingByHash = byFingerprint.get(hash);

        if (existingByHash) {
          existingByHash.filePath = fullPath;
          existingByHash.relativePath = relPath;
          existingByHash.fileName = fileName;
          existingByHash.fileSize = stat.size;
          existingByHash.fileModifiedAt = mtimeIso;
          existingByHash.isMissing = false;
          existingByHash.updatedAt = new Date().toISOString();
          seenPhotoIds.add(existingByHash.id);
          job.updatedCount += 1;
          dirtyCount += 1;
          await yieldToEventLoop();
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

        const meta = isRaw
          ? { width: 0, height: 0, exif: EMPTY_EXIF }
          : await readImageMetadataAsync(fullPath, ext, stat.size);
        const now = new Date().toISOString();
        const newPhoto: Photo = {
          id: `ph-${crypto.randomUUID().slice(0, 8)}`,
          fileName,
          extension: ext,
          fileSize: stat.size,
          fileModifiedAt: mtimeIso,
          fingerprint: hash,
          width: meta.width,
          height: meta.height,
          format: isRaw ? `${ext} RAW` : ext,
          cameraMake: meta.exif.cameraMake,
          cameraModel: meta.exif.cameraModel,
          lensModel: meta.exif.lensModel,
          focalLength: meta.exif.focalLength,
          focalLength35mm: null,
          aperture: meta.exif.aperture,
          shutterSpeed: meta.exif.shutterSpeed,
          iso: meta.exif.iso,
          dateTaken: meta.exif.dateTaken || mtimeIso,
          dateSource: meta.exif.dateTaken ? 'EXIF' : 'FILE_MODIFIED',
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
        dirtyCount += 1;
      } catch (err) {
        job.errorCount += 1;
        job.errorMessage = err instanceof Error ? err.message : 'Read error while scanning file.';
      }

      // Periodically persist progress without blocking disk
      if (dirtyCount >= 25) {
        dirtyCount = 0;
        saveDb(db);
      }

      await yieldToEventLoop();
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
      job.id,
      `Scanned ${job.scannedCount} files (${job.newCount} new, ${job.updatedCount} updated, ${job.missingCount} missing).`
    );
    saveDb(db);
  } catch (err) {
    job.status = 'FAILED';
    job.currentPath = null;
    job.finishedAt = new Date().toISOString();
    job.errorMessage = err instanceof Error ? err.message : 'Scan failed unexpectedly.';
    addAuditLog(db, username, 'SCAN_FAILED', 'SCAN', job.id, job.errorMessage);
    saveDb(db);
  } finally {
    activeJobId = null;
  }
}

/**
 * Starts a NAS scan job asynchronously in the background and immediately returns
 * the RUNNING job record so Express HTTP requests and Docker healthchecks never stall.
 */
export function startNasScan(trigger: ScanJob['trigger'], username: string): ScanJob {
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
    currentPath: 'Queued...',
    errorMessage: null,
    trigger,
  };
  db.scanJobs.unshift(job);
  if (db.scanJobs.length > 50) db.scanJobs = db.scanJobs.slice(0, 50);
  activeJobId = jobId;
  saveDb(db);

  setImmediate(() => {
    void executeScanJob(job, username);
  });

  return job;
}
