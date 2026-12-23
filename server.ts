import 'dotenv/config';
import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import {
  checkLoginRateLimit,
  claimFirstAdmin,
  clearLoginFailures,
  createSession,
  destroySession,
  extractBearerToken,
  getAuthenticatedUser,
  getConfiguredUsername,
  getEnvAdminPassword,
  needsFirstRunSetup,
  recordLoginFailure,
  requireAuth,
  updateAdminPassword,
  verifyCredentials,
} from './server/auth';
import { cancelActiveScan, getActiveScanJob, startNasScan } from './server/scanner';
import {
  APP_ROOT,
  BACKUP_DIR,
  CACHE_DIR,
  NAS_SOURCE_ROOT,
  addAuditLog,
  createBackupSnapshot,
  ensureDirectories,
  getDb,
  getDirectorySizeBytes,
  isPathInside,
  isPhotoPubliclyAccessible,
  restoreBackupSnapshot,
  saveDb,
  toAdminPhoto,
  toPublicCollection,
  toPublicPhoto,
  toPublicProject,
  verifyBackupFile,
} from './server/store';
import type { OverviewStats, Photo, PhotoStatus, Project, PublicHomeResponse } from './src/types';

ensureDirectories();
getDb();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

// Security headers (never set X-Frame-Options because preview runs inside iframe)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const MIME_BY_EXT: Record<string, string> = {
  JPG: 'image/jpeg',
  JPEG: 'image/jpeg',
  PNG: 'image/png',
  WEBP: 'image/webp',
  TIF: 'image/tiff',
  TIFF: 'image/tiff',
  HEIC: 'image/heic',
  HEIF: 'image/heif',
};

const THUMB_DIR = path.join(CACHE_DIR, 'thumbnails');
const inFlightThumbs = new Map<string, Promise<string | null>>();

let sharpModulePromise: Promise<typeof import('sharp') | null> | null = null;
function loadSharp() {
  if (!sharpModulePromise) {
    sharpModulePromise = import('sharp').catch(() => null);
  }
  return sharpModulePromise;
}

const THUMB_WIDTHS: Record<string, number> = {
  thumb: 480,
  preview: 1400,
};

async function ensureCachedWebp(photo: Photo, sizeKey: 'thumb' | 'preview'): Promise<string | null> {
  if (!photo.filePath || photo.isRaw) return null;
  const ext = photo.extension.toUpperCase();
  if (!['JPG', 'JPEG', 'PNG', 'WEBP', 'TIF', 'TIFF'].includes(ext)) return null;

  const targetWidth = THUMB_WIDTHS[sizeKey];
  const cacheName = `${photo.fingerprint.slice(0, 24)}_${sizeKey}.webp`;
  const cachePath = path.resolve(THUMB_DIR, cacheName);
  if (!isPathInside(THUMB_DIR, cachePath)) return null;
  if (fs.existsSync(cachePath)) return cachePath;

  const existing = inFlightThumbs.get(cachePath);
  if (existing) return existing;

  const task = (async () => {
    try {
      const sharpMod = await loadSharp();
      if (!sharpMod) return null;
      const sharpFn = ((sharpMod as unknown as { default?: unknown }).default ?? sharpMod) as (
        input: string
      ) => {
        rotate: () => {
          resize: (opts: { width: number; height: number; fit: 'inside'; withoutEnlargement: boolean }) => {
            webp: (opts: { quality: number }) => { toFile: (outPath: string) => Promise<unknown> };
          };
        };
      };
      await fs.promises.mkdir(THUMB_DIR, { recursive: true });
      const tmpPath = `${cachePath}.${process.pid}.${Math.random().toString(36).slice(2, 6)}.tmp`;
      const quality = sizeKey === 'thumb' ? 76 : Math.max(70, Math.min(92, getDb().siteConfig.webpQuality || 84));
      await sharpFn(photo.filePath!)
        .rotate()
        .resize({ width: targetWidth, height: targetWidth, fit: 'inside', withoutEnlargement: true })
        .webp({ quality })
        .toFile(tmpPath);
      await fs.promises.rename(tmpPath, cachePath);
      return cachePath;
    } catch {
      return null;
    } finally {
      inFlightThumbs.delete(cachePath);
    }
  })();

  inFlightThumbs.set(cachePath, task);
  return task;
}

async function sendImageFile(
  req: Request,
  res: Response,
  photo: Photo,
  cacheControl: string,
  size?: 'thumb' | 'preview'
) {
  if (!photo.filePath || !isPathInside(NAS_SOURCE_ROOT, photo.filePath)) {
    res.status(404).json({ error: 'Source file unavailable.' });
    return;
  }
  const etag = `"${photo.fingerprint.slice(0, 16)}${size ? `-${size}` : ''}"`;
  if (req.headers['if-none-match'] === etag) {
    res.status(304).end();
    return;
  }
  if (!fs.existsSync(photo.filePath)) {
    res.status(404).json({ error: 'Source file missing from storage.' });
    return;
  }

  if (size) {
    const cached = await ensureCachedWebp(photo, size);
    if (cached) {
      res.setHeader('Content-Type', 'image/webp');
      res.setHeader('Cache-Control', cacheControl);
      res.setHeader('ETag', etag);
      fs.createReadStream(cached).pipe(res);
      return;
    }
  }

  const mime = MIME_BY_EXT[photo.extension.toUpperCase()] || 'application/octet-stream';
  res.setHeader('Content-Type', mime);
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('ETag', etag);
  fs.createReadStream(photo.filePath).pipe(res);
}

function getActor(req: Request): string {
  return (req as Request & { adminUser?: string }).adminUser || 'admin';
}

function cleanSlug(input: string): string {
  return (
    input
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || `item-${crypto.randomUUID().slice(0, 6)}`
  );
}

function isValidStatus(value: unknown): value is PhotoStatus {
  return value === 'NEW' || value === 'SELECTED' || value === 'PUBLISHED' || value === 'ARCHIVED';
}

// ---------------------------------------------------------------------------
// PUBLIC WEBSITE API (Strictly returns published, non-missing, non-RAW data;
// NEVER exposes GPS coordinates, local file paths, or unpublished records.)
// ---------------------------------------------------------------------------

app.get('/api/public/home', (_req, res) => {
  const db = getDb();
  const photoMap = new Map(db.photos.map((p) => [p.id, p]));
  const cfg = db.siteConfig;

  const heroCandidate = cfg.heroPhotoId ? photoMap.get(cfg.heroPhotoId) : undefined;
  const heroPhoto =
    heroCandidate && isPhotoPubliclyAccessible(db, heroCandidate)
      ? toPublicPhoto(db, heroCandidate)
      : (() => {
          const first = db.photos.find((p) => isPhotoPubliclyAccessible(db, p));
          return first ? toPublicPhoto(db, first) : null;
        })();

  const aboutCandidate = cfg.aboutPhotoId ? photoMap.get(cfg.aboutPhotoId) : undefined;
  const aboutPhoto =
    aboutCandidate && isPhotoPubliclyAccessible(db, aboutCandidate)
      ? toPublicPhoto(db, aboutCandidate)
      : heroPhoto;

  const publishedProjects = db.projects
    .filter((p) => p.isPublished)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const featuredProjects = (
    cfg.featuredProjectIds.length > 0
      ? cfg.featuredProjectIds
          .map((id) => publishedProjects.find((p) => p.id === id))
          .filter((p): p is Project => Boolean(p))
      : publishedProjects
  ).map((p) => toPublicProject(db, p));

  const publishedCollections = db.collections
    .filter((c) => c.isPublished)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const featuredCollections = (
    cfg.featuredCollectionIds.length > 0
      ? cfg.featuredCollectionIds
          .map((id) => publishedCollections.find((c) => c.id === id))
          .filter((c): c is NonNullable<typeof c> => Boolean(c))
      : publishedCollections
  ).map((c) => toPublicCollection(db, c));

  const payload: PublicHomeResponse = {
    config: {
      siteTitle: cfg.siteTitle,
      heroTitle: cfg.heroTitle,
      heroSubtitle: cfg.heroSubtitle,
      heroPhoto,
      aboutTitle: cfg.aboutTitle,
      aboutBio: cfg.aboutBio,
      aboutDirection: cfg.aboutDirection,
      aboutPhoto,
      contactEmail: cfg.contactEmail,
      socialLinks: cfg.socialLinks,
      footerText: cfg.footerText,
      seoTitle: cfg.seoTitle,
      seoDescription: cfg.seoDescription,
    },
    categories: db.categories.filter((c) => c.isActive).sort((a, b) => a.sortOrder - b.sortOrder),
    featuredProjects,
    featuredCollections,
  };
  res.json(payload);
});

app.get('/api/public/projects', (req, res) => {
  const db = getDb();
  const categorySlug = typeof req.query.category === 'string' ? req.query.category.trim().toLowerCase() : '';
  let items = db.projects.filter((p) => p.isPublished).sort((a, b) => a.sortOrder - b.sortOrder);
  if (categorySlug && categorySlug !== 'all') {
    const cat = db.categories.find((c) => c.slug.toLowerCase() === categorySlug);
    items = cat ? items.filter((p) => p.categoryId === cat.id) : [];
  }
  res.json({
    categories: db.categories.filter((c) => c.isActive).sort((a, b) => a.sortOrder - b.sortOrder),
    projects: items.map((p) => toPublicProject(db, p)),
  });
});

app.get('/api/public/projects/:slug', (req, res) => {
  const db = getDb();
  const project = db.projects.find((p) => p.slug === req.params.slug && p.isPublished);
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  res.json(toPublicProject(db, project));
});

app.get('/api/public/collections', (_req, res) => {
  const db = getDb();
  const collections = db.collections
    .filter((c) => c.isPublished)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((c) => toPublicCollection(db, c));
  res.json({ collections });
});

app.get('/api/public/collections/:slug', (req, res) => {
  const db = getDb();
  const col = db.collections.find((c) => c.slug === req.params.slug && c.isPublished);
  if (!col) {
    res.status(404).json({ error: 'Collection not found.' });
    return;
  }
  res.json(toPublicCollection(db, col));
});

app.get('/api/public/about', (_req, res) => {
  const db = getDb();
  const cfg = db.siteConfig;
  const aboutCandidate = cfg.aboutPhotoId ? db.photos.find((p) => p.id === cfg.aboutPhotoId) : undefined;
  res.json({
    title: cfg.aboutTitle,
    bio: cfg.aboutBio,
    direction: cfg.aboutDirection,
    photo: aboutCandidate && isPhotoPubliclyAccessible(db, aboutCandidate) ? toPublicPhoto(db, aboutCandidate) : null,
    contactEmail: cfg.contactEmail,
    socialLinks: cfg.socialLinks,
  });
});

// Public image endpoint enforces publish status + non-missing + non-RAW
app.get('/api/public/photos/:id/image', (req, res) => {
  const db = getDb();
  const photo = db.photos.find((p) => p.id === req.params.id);
  if (!photo) {
    res.status(404).json({ error: 'Photo not found.' });
    return;
  }
  if (!isPhotoPubliclyAccessible(db, photo)) {
    res.status(403).json({ error: 'Photo is not publicly accessible.' });
    return;
  }
  const rawSize = typeof req.query.size === 'string' ? req.query.size : '';
  const size = rawSize === 'thumb' || rawSize === 'preview' ? rawSize : undefined;
  void sendImageFile(req, res, photo, 'public, max-age=604800, immutable', size);
});

// ---------------------------------------------------------------------------
// AUTHENTICATION ROUTES
// ---------------------------------------------------------------------------

app.get('/api/auth/status', (req, res) => {
  const user = getAuthenticatedUser(req);
  res.json({
    authenticated: Boolean(user),
    needsSetup: needsFirstRunSetup(),
    username: user ?? (needsFirstRunSetup() ? getConfiguredUsername() : null),
    envOverride: Boolean(getEnvAdminPassword()),
  });
});

app.post('/api/auth/setup', (req, res) => {
  const username = typeof req.body?.username === 'string' ? req.body.username : 'admin';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const result = claimFirstAdmin(username, password);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  const cleanUser = username.trim() || 'admin';
  const token = createSession(cleanUser);
  res.status(201).json({ token, username: cleanUser });
});

app.post('/api/auth/login', (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const rate = checkLoginRateLimit(ip);
  if (!rate.allowed) {
    res.status(429).json({ error: `Too many failed attempts. Retry in ${rate.retryAfterSec}s.` });
    return;
  }
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!username || !password) {
    res.status(400).json({ error: 'Username and password are required.' });
    return;
  }
  if (!verifyCredentials(username, password)) {
    recordLoginFailure(ip);
    res.status(401).json({ error: 'Invalid credentials.' });
    return;
  }
  clearLoginFailures(ip);
  const token = createSession(username);
  const db = getDb();
  addAuditLog(db, username, 'LOGIN', 'SESSION', null, 'Administrator signed in.');
  saveDb(db);
  res.json({ token, username });
});

app.post('/api/auth/logout', (req, res) => {
  destroySession(extractBearerToken(req));
  res.json({ ok: true });
});

app.post('/api/auth/password', requireAuth, (req, res) => {
  const username = getActor(req);
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  const result = updateAdminPassword(username, currentPassword, newPassword);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// PROTECTED ADMIN CMS ROUTES
// ---------------------------------------------------------------------------

app.get('/api/overview', requireAuth, (_req, res) => {
  const db = getDb();
  const stats: OverviewStats = {
    totalPhotos: db.photos.length,
    publishedPhotos: db.photos.filter((p) => p.status === 'PUBLISHED' && !p.isMissing).length,
    selectedPhotos: db.photos.filter((p) => p.status === 'SELECTED' && !p.isMissing).length,
    newPhotos: db.photos.filter((p) => p.status === 'NEW' && !p.isMissing).length,
    archivedPhotos: db.photos.filter((p) => p.status === 'ARCHIVED').length,
    missingPhotos: db.photos.filter((p) => p.isMissing).length,
    totalProjects: db.projects.length,
    publishedProjects: db.projects.filter((p) => p.isPublished).length,
    totalCollections: db.collections.length,
    publishedCollections: db.collections.filter((c) => c.isPublished).length,
    cacheBytes: getDirectorySizeBytes(CACHE_DIR),
    sourceBytes: db.photos.reduce((acc, p) => acc + (p.isMissing ? 0 : p.fileSize), 0),
    lastScan: db.scanJobs[0] ?? null,
    backupCount: db.backups.length,
  };
  res.json({
    stats,
    recentLogs: db.auditLogs.slice(0, 12),
  });
});

app.get('/api/categories', requireAuth, (_req, res) => {
  const db = getDb();
  res.json({ categories: [...db.categories].sort((a, b) => a.sortOrder - b.sortOrder) });
});

app.patch('/api/categories/:id', requireAuth, (req, res) => {
  const db = getDb();
  const cat = db.categories.find((c) => c.id === req.params.id);
  if (!cat) {
    res.status(404).json({ error: 'Category not found.' });
    return;
  }
  if (typeof req.body?.name === 'string' && req.body.name.trim()) {
    cat.name = req.body.name.trim();
  }
  if (typeof req.body?.slug === 'string' && req.body.slug.trim()) {
    cat.slug = cleanSlug(req.body.slug);
  }
  if (typeof req.body?.folderName === 'string' && req.body.folderName.trim()) {
    cat.folderName = req.body.folderName.trim();
  }
  if (typeof req.body?.isActive === 'boolean') {
    cat.isActive = req.body.isActive;
  }
  if (typeof req.body?.sortOrder === 'number' && Number.isFinite(req.body.sortOrder)) {
    cat.sortOrder = req.body.sortOrder;
  }
  addAuditLog(db, getActor(req), 'CATEGORY_UPDATED', 'CATEGORY', cat.id, `Updated category ${cat.name}.`);
  saveDb(db);
  res.json(cat);
});

app.get('/api/tags', requireAuth, (_req, res) => {
  const db = getDb();
  res.json({ tags: db.tags });
});

app.post('/api/tags', requireAuth, (req, res) => {
  const db = getDb();
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name) {
    res.status(400).json({ error: 'Tag name is required.' });
    return;
  }
  const slug = cleanSlug(name);
  const existing = db.tags.find((t) => t.slug === slug);
  if (existing) {
    res.json(existing);
    return;
  }
  const tag = { id: `tag-${slug}-${crypto.randomUUID().slice(0, 4)}`, name, slug };
  db.tags.push(tag);
  saveDb(db);
  res.status(201).json(tag);
});

// Photos
app.get('/api/photos', requireAuth, (req, res) => {
  const db = getDb();
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  const status = typeof req.query.status === 'string' ? req.query.status : '';
  const categoryId = typeof req.query.categoryId === 'string' ? req.query.categoryId : '';
  const projectId = typeof req.query.projectId === 'string' ? req.query.projectId : '';
  const camera = typeof req.query.camera === 'string' ? req.query.camera : '';
  const lens = typeof req.query.lens === 'string' ? req.query.lens : '';
  const year = typeof req.query.year === 'string' ? req.query.year : '';
  const missingOnly = req.query.missing === 'true';
  const idsParam = typeof req.query.ids === 'string' ? req.query.ids.trim() : '';

  let list = [...db.photos];
  if (idsParam) {
    const idSet = new Set(idsParam.split(',').map((s) => s.trim()).filter(Boolean));
    list = list.filter((p) => idSet.has(p.id));
  }
  if (missingOnly) {
    list = list.filter((p) => p.isMissing);
  } else if (status === 'MISSING') {
    list = list.filter((p) => p.isMissing);
  } else if (isValidStatus(status)) {
    list = list.filter((p) => p.status === status && !p.isMissing);
  }

  if (projectId) {
    list = list.filter((p) => p.projectIds.includes(projectId));
  }
  if (categoryId) {
    const cat = db.categories.find((c) => c.id === categoryId);
    const projectIdsInCat = new Set(
      db.projects.filter((pr) => pr.categoryId === categoryId).map((pr) => pr.id)
    );
    const folderPrefix = cat ? `${cat.folderName}/` : null;
    list = list.filter(
      (p) =>
        p.projectIds.some((pid) => projectIdsInCat.has(pid)) ||
        (folderPrefix ? Boolean(p.relativePath && p.relativePath.startsWith(folderPrefix)) : false)
    );
  }
  if (camera) list = list.filter((p) => p.cameraModel === camera);
  if (lens) list = list.filter((p) => p.lensModel === lens);
  if (year) list = list.filter((p) => (p.dateTaken || '').startsWith(year));
  if (q) {
    list = list.filter(
      (p) =>
        p.fileName.toLowerCase().includes(q) ||
        (p.title || '').toLowerCase().includes(q) ||
        (p.relativePath || '').toLowerCase().includes(q) ||
        (p.cameraModel || '').toLowerCase().includes(q)
    );
  }

  list.sort((a, b) => (b.dateTaken || '').localeCompare(a.dateTaken || ''));

  const total = list.length;
  const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : NaN;
  const rawOffset = typeof req.query.offset === 'string' ? Number(req.query.offset) : 0;
  const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
  const paged =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? list.slice(offset, offset + Math.min(Math.floor(rawLimit), 500))
      : list;

  const facets = {
    cameras: Array.from(new Set(db.photos.map((p) => p.cameraModel).filter((v): v is string => Boolean(v)))).sort(),
    lenses: Array.from(new Set(db.photos.map((p) => p.lensModel).filter((v): v is string => Boolean(v)))).sort(),
    years: Array.from(
      new Set(db.photos.map((p) => (p.dateTaken ? p.dateTaken.slice(0, 4) : '')).filter(Boolean))
    ).sort((a, b) => b.localeCompare(a)),
  };

  res.json({
    photos: paged.map(toAdminPhoto),
    facets,
    total,
    hasMore: offset + paged.length < total,
  });
});

app.get('/api/photos/:id', requireAuth, (req, res) => {
  const db = getDb();
  const photo = db.photos.find((p) => p.id === req.params.id);
  if (!photo) {
    res.status(404).json({ error: 'Photo not found.' });
    return;
  }
  res.json(toAdminPhoto(photo));
});

app.get('/api/photos/:id/preview', requireAuth, (req, res) => {
  const db = getDb();
  const photo = db.photos.find((p) => p.id === req.params.id);
  if (!photo) {
    res.status(404).json({ error: 'Photo not found.' });
    return;
  }
  const rawSize = typeof req.query.size === 'string' ? req.query.size : '';
  const size = rawSize === 'thumb' || rawSize === 'preview' ? rawSize : undefined;
  void sendImageFile(req, res, photo, 'private, max-age=604800, immutable', size);
});

app.patch('/api/photos/:id', requireAuth, (req, res) => {
  const db = getDb();
  const photo = db.photos.find((p) => p.id === req.params.id);
  if (!photo) {
    res.status(404).json({ error: 'Photo not found.' });
    return;
  }
  const actor = getActor(req);
  const prevStatus = photo.status;

  if (typeof req.body?.title === 'string') photo.title = req.body.title.trim() || null;
  if (typeof req.body?.caption === 'string') photo.caption = req.body.caption.trim() || null;
  if (typeof req.body?.notes === 'string') photo.notes = req.body.notes.trim() || null;
  if (isValidStatus(req.body?.status)) photo.status = req.body.status;
  if (Array.isArray(req.body?.tagIds)) {
    const validTagIds = new Set(db.tags.map((t) => t.id));
    photo.tagIds = req.body.tagIds.filter((id: unknown): id is string => typeof id === 'string' && validTagIds.has(id));
  }
  if (Array.isArray(req.body?.projectIds)) {
    const validProjectIds = new Set(db.projects.map((p) => p.id));
    const nextProjectIds = req.body.projectIds.filter(
      (id: unknown): id is string => typeof id === 'string' && validProjectIds.has(id)
    );
    photo.projectIds = nextProjectIds;
    for (const proj of db.projects) {
      const hasPhoto = proj.photoIds.includes(photo.id);
      const shouldHave = nextProjectIds.includes(proj.id);
      if (shouldHave && !hasPhoto) proj.photoIds.push(photo.id);
      if (!shouldHave && hasPhoto) proj.photoIds = proj.photoIds.filter((pid) => pid !== photo.id);
    }
  }
  if (Array.isArray(req.body?.collectionIds)) {
    const validCollectionIds = new Set(db.collections.map((c) => c.id));
    const nextCollectionIds = req.body.collectionIds.filter(
      (id: unknown): id is string => typeof id === 'string' && validCollectionIds.has(id)
    );
    photo.collectionIds = nextCollectionIds;
    for (const col of db.collections) {
      const hasPhoto = col.photoIds.includes(photo.id);
      const shouldHave = nextCollectionIds.includes(col.id);
      if (shouldHave && !hasPhoto) {
        col.photoIds.push(photo.id);
        if (!col.coverPhotoId) col.coverPhotoId = photo.id;
      }
      if (!shouldHave && hasPhoto) col.photoIds = col.photoIds.filter((pid) => pid !== photo.id);
    }
  }
  photo.updatedAt = new Date().toISOString();

  if (prevStatus !== photo.status) {
    const action = photo.status === 'PUBLISHED' ? 'PHOTO_PUBLISHED' : 'PHOTO_STATUS_CHANGED';
    addAuditLog(db, actor, action, 'PHOTO', photo.id, `${photo.fileName}: ${prevStatus} → ${photo.status}`);
  } else {
    addAuditLog(db, actor, 'PHOTO_UPDATED', 'PHOTO', photo.id, `Updated metadata for ${photo.fileName}.`);
  }
  saveDb(db);
  res.json(toAdminPhoto(photo));
});

app.post('/api/photos/batch', requireAuth, (req, res) => {
  const db = getDb();
  const ids: unknown = req.body?.photoIds;
  const action: unknown = req.body?.action;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 200) {
    res.status(400).json({ error: 'Provide between 1 and 200 photo IDs.' });
    return;
  }
  const targetIds = new Set(ids.filter((i): i is string => typeof i === 'string'));
  const targets = db.photos.filter((p) => targetIds.has(p.id));
  if (targets.length === 0) {
    res.status(404).json({ error: 'No matching photos found.' });
    return;
  }
  const actor = getActor(req);
  const now = new Date().toISOString();

  if (action === 'SET_STATUS' && isValidStatus(req.body?.status)) {
    const nextStatus = req.body.status;
    for (const p of targets) {
      p.status = nextStatus;
      p.updatedAt = now;
    }
    addAuditLog(db, actor, 'BATCH_STATUS', 'PHOTO', null, `Set ${targets.length} photo(s) to ${nextStatus}.`);
  } else if (action === 'ADD_TAG' && typeof req.body?.tagName === 'string' && req.body.tagName.trim()) {
    const name = req.body.tagName.trim();
    const slug = cleanSlug(name);
    let tag = db.tags.find((t) => t.slug === slug);
    if (!tag) {
      tag = { id: `tag-${slug}-${crypto.randomUUID().slice(0, 4)}`, name, slug };
      db.tags.push(tag);
    }
    for (const p of targets) {
      if (!p.tagIds.includes(tag.id)) p.tagIds.push(tag.id);
      p.updatedAt = now;
    }
    addAuditLog(db, actor, 'BATCH_TAG', 'TAG', tag.id, `Added tag "${name}" to ${targets.length} photo(s).`);
  } else if (action === 'ADD_TO_PROJECT' && typeof req.body?.projectId === 'string') {
    const proj = db.projects.find((pr) => pr.id === req.body.projectId);
    if (!proj) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    for (const p of targets) {
      if (!p.projectIds.includes(proj.id)) p.projectIds.push(proj.id);
      if (!proj.photoIds.includes(p.id)) proj.photoIds.push(p.id);
      p.updatedAt = now;
    }
    proj.updatedAt = now;
    addAuditLog(db, actor, 'BATCH_ASSIGN_PROJECT', 'PROJECT', proj.id, `Added ${targets.length} photo(s) to ${proj.title}.`);
  } else if (action === 'ADD_TO_COLLECTION' && typeof req.body?.collectionId === 'string') {
    const col = db.collections.find((c) => c.id === req.body.collectionId);
    if (!col) {
      res.status(404).json({ error: 'Collection not found.' });
      return;
    }
    for (const p of targets) {
      if (!p.collectionIds.includes(col.id)) p.collectionIds.push(col.id);
      if (!col.photoIds.includes(p.id)) col.photoIds.push(p.id);
      if (!col.coverPhotoId) col.coverPhotoId = p.id;
      p.updatedAt = now;
    }
    col.updatedAt = now;
    addAuditLog(db, actor, 'BATCH_ASSIGN_COLLECTION', 'COLLECTION', col.id, `Added ${targets.length} photo(s) to ${col.title}.`);
  } else {
    res.status(400).json({ error: 'Invalid batch action.' });
    return;
  }

  saveDb(db);
  res.json({ updated: targets.length });
});

// Projects
app.get('/api/projects', requireAuth, (_req, res) => {
  const db = getDb();
  const photoMap = new Map(db.photos.map((p) => [p.id, p]));
  res.json({
    projects: [...db.projects]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((pr) => {
        const coverId = pr.coverPhotoId || pr.photoIds[0] || null;
        const cover = coverId ? photoMap.get(coverId) : undefined;
        return {
          ...pr,
          coverPreviewUrl: cover ? toAdminPhoto(cover).previewUrl : null,
        };
      }),
  });
});

app.post('/api/projects', requireAuth, (req, res) => {
  const db = getDb();
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const categoryId = typeof req.body?.categoryId === 'string' ? req.body.categoryId : db.categories[0]?.id;
  if (!title || !categoryId) {
    res.status(400).json({ error: 'Title and category are required.' });
    return;
  }
  const now = new Date().toISOString();
  const project: Project = {
    id: `proj-${crypto.randomUUID().slice(0, 8)}`,
    categoryId,
    title,
    slug: cleanSlug(typeof req.body?.slug === 'string' && req.body.slug.trim() ? req.body.slug : title),
    folderName: null,
    description: typeof req.body?.description === 'string' ? req.body.description.trim() : '',
    location: typeof req.body?.location === 'string' ? req.body.location.trim() : '',
    year: typeof req.body?.year === 'number' && Number.isFinite(req.body.year) ? req.body.year : new Date().getFullYear(),
    coverPhotoId: typeof req.body?.coverPhotoId === 'string' ? req.body.coverPhotoId : null,
    sortOrder: db.projects.length + 1,
    isPublished: false,
    publishedAt: null,
    photoIds: Array.isArray(req.body?.photoIds)
      ? req.body.photoIds.filter((i: unknown): i is string => typeof i === 'string')
      : [],
    createdAt: now,
    updatedAt: now,
  };
  db.projects.push(project);
  addAuditLog(db, getActor(req), 'PROJECT_CREATED', 'PROJECT', project.id, `Created project "${project.title}".`);
  saveDb(db);
  res.status(201).json(project);
});

app.get('/api/projects/:id', requireAuth, (req, res) => {
  const db = getDb();
  const project = db.projects.find((p) => p.id === req.params.id);
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  res.json(project);
});

app.patch('/api/projects/:id', requireAuth, (req, res) => {
  const db = getDb();
  const project = db.projects.find((p) => p.id === req.params.id);
  if (!project) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const actor = getActor(req);
  if (typeof req.body?.title === 'string' && req.body.title.trim()) project.title = req.body.title.trim();
  if (typeof req.body?.slug === 'string' && req.body.slug.trim()) project.slug = cleanSlug(req.body.slug);
  if (typeof req.body?.categoryId === 'string') project.categoryId = req.body.categoryId;
  if (typeof req.body?.description === 'string') project.description = req.body.description;
  if (typeof req.body?.location === 'string') project.location = req.body.location;
  if (typeof req.body?.year === 'number' && Number.isFinite(req.body.year)) project.year = req.body.year;
  if (req.body?.coverPhotoId === null || typeof req.body?.coverPhotoId === 'string') {
    project.coverPhotoId = req.body.coverPhotoId;
  }
  if (typeof req.body?.sortOrder === 'number' && Number.isFinite(req.body.sortOrder)) {
    project.sortOrder = req.body.sortOrder;
  }
  if (Array.isArray(req.body?.photoIds)) {
    const validIds = new Set(db.photos.map((p) => p.id));
    project.photoIds = req.body.photoIds.filter((i: unknown): i is string => typeof i === 'string' && validIds.has(i));
    for (const p of db.photos) {
      const hasProj = p.projectIds.includes(project.id);
      const shouldHave = project.photoIds.includes(p.id);
      if (shouldHave && !hasProj) p.projectIds.push(project.id);
      if (!shouldHave && hasProj) p.projectIds = p.projectIds.filter((id) => id !== project.id);
    }
  }
  if (typeof req.body?.isPublished === 'boolean') {
    const wasPublished = project.isPublished;
    project.isPublished = req.body.isPublished;
    project.publishedAt = req.body.isPublished ? project.publishedAt || new Date().toISOString() : null;
    if (wasPublished !== project.isPublished) {
      addAuditLog(
        db,
        actor,
        project.isPublished ? 'PROJECT_PUBLISHED' : 'PROJECT_UNPUBLISHED',
        'PROJECT',
        project.id,
        `${project.isPublished ? 'Published' : 'Unpublished'} project "${project.title}".`
      );
    }
  }
  project.updatedAt = new Date().toISOString();
  saveDb(db);
  res.json(project);
});

app.delete('/api/projects/:id', requireAuth, (req, res) => {
  const db = getDb();
  const idx = db.projects.findIndex((p) => p.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Project not found.' });
    return;
  }
  const proj = db.projects[idx];
  if (proj.isPublished && req.body?.confirm !== true) {
    res.status(400).json({ error: 'Unpublish this project before removing its record.' });
    return;
  }
  db.projects.splice(idx, 1);
  for (const p of db.photos) {
    p.projectIds = p.projectIds.filter((pid) => pid !== proj.id);
  }
  db.siteConfig.featuredProjectIds = db.siteConfig.featuredProjectIds.filter((id) => id !== proj.id);
  addAuditLog(db, getActor(req), 'PROJECT_DELETED', 'PROJECT', proj.id, `Removed project record "${proj.title}" (NAS files untouched).`);
  saveDb(db);
  res.json({ ok: true });
});

// Collections
app.get('/api/collections', requireAuth, (_req, res) => {
  const db = getDb();
  const photoMap = new Map(db.photos.map((p) => [p.id, p]));
  res.json({
    collections: [...db.collections]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((co) => {
        const coverId = co.coverPhotoId || co.photoIds[0] || null;
        const cover = coverId ? photoMap.get(coverId) : undefined;
        return {
          ...co,
          coverPreviewUrl: cover ? toAdminPhoto(cover).previewUrl : null,
        };
      }),
  });
});

app.post('/api/collections', requireAuth, (req, res) => {
  const db = getDb();
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  if (!title) {
    res.status(400).json({ error: 'Collection title is required.' });
    return;
  }
  const now = new Date().toISOString();
  const col = {
    id: `col-${crypto.randomUUID().slice(0, 8)}`,
    title,
    slug: cleanSlug(typeof req.body?.slug === 'string' && req.body.slug.trim() ? req.body.slug : title),
    description: typeof req.body?.description === 'string' ? req.body.description.trim() : '',
    coverPhotoId: typeof req.body?.coverPhotoId === 'string' ? req.body.coverPhotoId : null,
    sortOrder: db.collections.length + 1,
    isPublished: false,
    publishedAt: null,
    photoIds: [],
    createdAt: now,
    updatedAt: now,
  };
  db.collections.push(col);
  addAuditLog(db, getActor(req), 'COLLECTION_CREATED', 'COLLECTION', col.id, `Created collection "${col.title}".`);
  saveDb(db);
  res.status(201).json(col);
});

app.patch('/api/collections/:id', requireAuth, (req, res) => {
  const db = getDb();
  const col = db.collections.find((c) => c.id === req.params.id);
  if (!col) {
    res.status(404).json({ error: 'Collection not found.' });
    return;
  }
  if (typeof req.body?.title === 'string' && req.body.title.trim()) col.title = req.body.title.trim();
  if (typeof req.body?.slug === 'string' && req.body.slug.trim()) col.slug = cleanSlug(req.body.slug);
  if (typeof req.body?.description === 'string') col.description = req.body.description;
  if (req.body?.coverPhotoId === null || typeof req.body?.coverPhotoId === 'string') {
    col.coverPhotoId = req.body.coverPhotoId;
  }
  if (typeof req.body?.isPublished === 'boolean') {
    col.isPublished = req.body.isPublished;
    col.publishedAt = req.body.isPublished ? col.publishedAt || new Date().toISOString() : null;
  }
  col.updatedAt = new Date().toISOString();
  addAuditLog(db, getActor(req), 'COLLECTION_UPDATED', 'COLLECTION', col.id, `Updated collection "${col.title}".`);
  saveDb(db);
  res.json(col);
});

app.post('/api/collections/:id/photos', requireAuth, (req, res) => {
  const db = getDb();
  const col = db.collections.find((c) => c.id === req.params.id);
  if (!col) {
    res.status(404).json({ error: 'Collection not found.' });
    return;
  }
  const photoId = typeof req.body?.photoId === 'string' ? req.body.photoId : '';
  const photo = db.photos.find((p) => p.id === photoId);
  if (!photo) {
    res.status(404).json({ error: 'Photo not found.' });
    return;
  }
  if (!col.photoIds.includes(photoId)) col.photoIds.push(photoId);
  if (!photo.collectionIds.includes(col.id)) photo.collectionIds.push(col.id);
  if (!col.coverPhotoId) col.coverPhotoId = photoId;
  col.updatedAt = new Date().toISOString();
  saveDb(db);
  res.json(col);
});

app.patch('/api/collections/:id/photos/reorder', requireAuth, (req, res) => {
  const db = getDb();
  const col = db.collections.find((c) => c.id === req.params.id);
  if (!col) {
    res.status(404).json({ error: 'Collection not found.' });
    return;
  }
  if (!Array.isArray(req.body?.photoIds)) {
    res.status(400).json({ error: 'photoIds array required.' });
    return;
  }
  const validIds = new Set(db.photos.map((p) => p.id));
  col.photoIds = req.body.photoIds.filter((i: unknown): i is string => typeof i === 'string' && validIds.has(i));
  for (const p of db.photos) {
    const has = p.collectionIds.includes(col.id);
    const should = col.photoIds.includes(p.id);
    if (should && !has) p.collectionIds.push(col.id);
    if (!should && has) p.collectionIds = p.collectionIds.filter((cid) => cid !== col.id);
  }
  col.updatedAt = new Date().toISOString();
  saveDb(db);
  res.json(col);
});

app.post('/api/collections/:id/publish', requireAuth, (req, res) => {
  const db = getDb();
  const col = db.collections.find((c) => c.id === req.params.id);
  if (!col) {
    res.status(404).json({ error: 'Collection not found.' });
    return;
  }
  const next = typeof req.body?.isPublished === 'boolean' ? req.body.isPublished : !col.isPublished;
  col.isPublished = next;
  col.publishedAt = next ? new Date().toISOString() : null;
  col.updatedAt = new Date().toISOString();
  addAuditLog(
    db,
    getActor(req),
    next ? 'COLLECTION_PUBLISHED' : 'COLLECTION_UNPUBLISHED',
    'COLLECTION',
    col.id,
    `${next ? 'Published' : 'Unpublished'} collection "${col.title}".`
  );
  saveDb(db);
  res.json(col);
});

app.delete('/api/collections/:id', requireAuth, (req, res) => {
  const db = getDb();
  const idx = db.collections.findIndex((c) => c.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Collection not found.' });
    return;
  }
  const col = db.collections[idx];
  db.collections.splice(idx, 1);
  for (const p of db.photos) {
    p.collectionIds = p.collectionIds.filter((id) => id !== col.id);
  }
  db.siteConfig.featuredCollectionIds = db.siteConfig.featuredCollectionIds.filter((id) => id !== col.id);
  addAuditLog(db, getActor(req), 'COLLECTION_DELETED', 'COLLECTION', col.id, `Deleted collection "${col.title}".`);
  saveDb(db);
  res.json({ ok: true });
});

// Site Config / Website & Settings
app.get('/api/site-config', requireAuth, (_req, res) => {
  res.json({ config: getDb().siteConfig });
});

app.patch('/api/site-config', requireAuth, (req, res) => {
  const db = getDb();
  const cfg = db.siteConfig;
  const body = req.body ?? {};
  const strFields: Array<keyof typeof cfg> = [
    'siteTitle',
    'heroTitle',
    'heroSubtitle',
    'aboutTitle',
    'aboutBio',
    'aboutDirection',
    'contactEmail',
    'footerText',
    'seoTitle',
    'seoDescription',
    'scanRootLabel',
    'scanCron',
  ];
  for (const field of strFields) {
    if (typeof body[field] === 'string') {
      (cfg as unknown as Record<string, unknown>)[field] = body[field];
    }
  }
  if (body.heroPhotoId === null || typeof body.heroPhotoId === 'string') cfg.heroPhotoId = body.heroPhotoId;
  if (body.aboutPhotoId === null || typeof body.aboutPhotoId === 'string') cfg.aboutPhotoId = body.aboutPhotoId;
  if (Array.isArray(body.featuredProjectIds)) {
    cfg.featuredProjectIds = body.featuredProjectIds.filter((i: unknown): i is string => typeof i === 'string');
  }
  if (Array.isArray(body.featuredCollectionIds)) {
    cfg.featuredCollectionIds = body.featuredCollectionIds.filter((i: unknown): i is string => typeof i === 'string');
  }
  if (Array.isArray(body.socialLinks)) {
    cfg.socialLinks = body.socialLinks
      .filter(
        (l: unknown): l is { label: string; url: string } =>
          Boolean(l && typeof l === 'object' && typeof (l as { label: unknown }).label === 'string' && typeof (l as { url: unknown }).url === 'string')
      )
      .map((l: { label: string; url: string }) => {
        const safeUrl = /^(https?:\/\/|#|\/)/i.test(l.url.trim()) ? l.url.trim() : '#';
        return { label: l.label.trim(), url: safeUrl };
      });
  }
  if (typeof body.webpQuality === 'number' && body.webpQuality >= 50 && body.webpQuality <= 100) {
    cfg.webpQuality = Math.round(body.webpQuality);
  }
  if (typeof body.backupRetention === 'number' && body.backupRetention >= 3 && body.backupRetention <= 90) {
    cfg.backupRetention = Math.round(body.backupRetention);
  }
  if (Array.isArray(body.supportedExtensions)) {
    cfg.supportedExtensions = body.supportedExtensions
      .filter((e: unknown): e is string => typeof e === 'string' && /^[a-z0-9]{2,6}$/i.test(e.trim()))
      .map((e: string) => e.trim().toUpperCase());
  }
  addAuditLog(db, getActor(req), 'CONFIG_UPDATED', 'SITE_CONFIG', null, 'Updated website and system configuration.');
  saveDb(db);
  res.json({ config: cfg });
});

// NAS Sync (non-blocking background execution so healthchecks & UI stay responsive)
app.post('/api/sync/scan', requireAuth, (req, res) => {
  const actor = getActor(req);
  const job = startNasScan('MANUAL', actor);
  res.status(202).json({ job });
});

app.get('/api/sync/status', requireAuth, (_req, res) => {
  const db = getDb();
  const active = getActiveScanJob();
  res.json({
    active,
    latest: db.scanJobs[0] ?? null,
    sourceRoot: db.siteConfig.scanRootLabel,
    mountPath: NAS_SOURCE_ROOT,
    mountAccessible: fs.existsSync(NAS_SOURCE_ROOT),
    indexedPhotos: db.photos.length,
    readOnly: true,
    scanCron: db.siteConfig.scanCron,
  });
});

app.get('/api/sync/jobs', requireAuth, (_req, res) => {
  res.json({ jobs: getDb().scanJobs });
});

app.post('/api/sync/cancel', requireAuth, (_req, res) => {
  const cancelled = cancelActiveScan();
  res.json({ ok: cancelled });
});

app.post('/api/sync/retry', requireAuth, (req, res) => {
  const job = startNasScan('RETRY', getActor(req));
  res.status(202).json({ job });
});

// Audit Logs
app.get('/api/logs', requireAuth, (_req, res) => {
  res.json({ logs: getDb().auditLogs });
});

// Backups
app.get('/api/backups', requireAuth, (_req, res) => {
  res.json({ backups: getDb().backups });
});

app.post('/api/backups', requireAuth, (req, res) => {
  const record = createBackupSnapshot(getActor(req));
  res.status(201).json(record);
});

app.post('/api/backups/:id/verify', requireAuth, (req, res) => {
  const db = getDb();
  const backup = db.backups.find((b) => b.id === req.params.id);
  if (!backup) {
    res.status(404).json({ error: 'Backup not found.' });
    return;
  }
  const ok = verifyBackupFile(backup);
  backup.verified = ok;
  saveDb(db);
  res.json({ verified: ok, backup });
});

app.post('/api/backups/:id/restore', requireAuth, (req, res) => {
  try {
    restoreBackupSnapshot(req.params.id, getActor(req));
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Restore failed.' });
  }
});

app.get('/api/backups/:id/download', requireAuth, (req, res) => {
  const db = getDb();
  const backup = db.backups.find((b) => b.id === req.params.id);
  if (!backup) {
    res.status(404).json({ error: 'Backup not found.' });
    return;
  }
  const target = path.resolve(BACKUP_DIR, backup.fileName);
  if (!isPathInside(BACKUP_DIR, target) || !fs.existsSync(target)) {
    res.status(404).json({ error: 'Backup file missing.' });
    return;
  }
  res.download(target, backup.fileName);
});

// ---------------------------------------------------------------------------
// Frontend Serving (Vite middleware in dev, dist/ in production)
// ---------------------------------------------------------------------------

async function startServer() {
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(APP_ROOT, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found.' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`KEVIN / PHOTOGRAPHY running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
