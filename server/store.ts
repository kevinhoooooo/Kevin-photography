import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AuditLog,
  BackupRecord,
  Category,
  Collection,
  Photo,
  Project,
  PublicCollection,
  PublicPhoto,
  PublicProject,
  ScanJob,
  SiteConfig,
  Tag,
} from '../src/types';

export interface AdminUserRecord {
  id: string;
  username: string;
  passwordHash: string;
  salt: string;
  createdAt: string;
  updatedAt: string;
}

export interface DatabaseSchema {
  version: number;
  adminUser: AdminUserRecord | null;
  categories: Category[];
  tags: Tag[];
  photos: Photo[];
  projects: Project[];
  collections: Collection[];
  scanJobs: ScanJob[];
  auditLogs: AuditLog[];
  backups: BackupRecord[];
  siteConfig: SiteConfig;
}

export const APP_ROOT = process.cwd();
export const DATA_DIR = path.resolve(APP_ROOT, 'data');
export const DB_FILE = path.resolve(DATA_DIR, 'portfolio-db.json');
export const NAS_SOURCE_ROOT = path.resolve(
  process.env.PHOTO_ROOT
    ? path.resolve(APP_ROOT, process.env.PHOTO_ROOT)
    : path.resolve(DATA_DIR, 'nas_source', 'Kevin Media Archive', '02-Personal')
);
export const CACHE_DIR = path.resolve(
  process.env.CACHE_DIR ? path.resolve(APP_ROOT, process.env.CACHE_DIR) : path.resolve(DATA_DIR, 'cache')
);
export const BACKUP_DIR = path.resolve(
  process.env.BACKUP_DIR ? path.resolve(APP_ROOT, process.env.BACKUP_DIR) : path.resolve(DATA_DIR, 'backups')
);

const GENERATED_ASSETS_DIR = path.resolve(APP_ROOT, 'src', 'assets', 'images');

export function ensureDirectories() {
  for (const dir of [
    DATA_DIR,
    CACHE_DIR,
    path.join(CACHE_DIR, 'thumbnails'),
    path.join(CACHE_DIR, 'previews'),
    path.join(CACHE_DIR, 'web'),
    BACKUP_DIR,
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function isPathInside(baseDir: string, candidate: string): boolean {
  const resolvedBase = path.resolve(baseDir);
  const resolvedCandidate = path.resolve(candidate);
  return resolvedCandidate === resolvedBase || resolvedCandidate.startsWith(resolvedBase + path.sep);
}

export function formatExifLine(photo: Photo): string {
  const parts: string[] = [];
  if (photo.cameraModel) parts.push(photo.cameraModel.toUpperCase());
  if (photo.focalLength) parts.push(photo.focalLength);
  if (photo.aperture) parts.push(photo.aperture);
  if (photo.shutterSpeed) parts.push(photo.shutterSpeed);
  if (photo.iso) parts.push(`ISO ${photo.iso}`);
  return parts.join(' · ');
}

function sha256File(filePath: string): string {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function findAssetFile(prefix: string): string | null {
  if (!fs.existsSync(GENERATED_ASSETS_DIR)) return null;
  const files = fs.readdirSync(GENERATED_ASSETS_DIR);
  const match = files.find((f) => f.startsWith(prefix) && /\.(jpe?g|png|webp)$/i.test(f));
  return match ? path.join(GENERATED_ASSETS_DIR, match) : null;
}

function shouldSeedDemoArchive(): boolean {
  return (
    process.env.NODE_ENV !== 'production' &&
    !process.env.PHOTO_ROOT &&
    fs.existsSync(GENERATED_ASSETS_DIR)
  );
}

function seedNasFiles() {
  if (!shouldSeedDemoArchive()) {
    return {} as Record<string, { fullPath: string; relPath: string; size: number; mtime: string; hash: string }>;
  }

  fs.mkdirSync(NAS_SOURCE_ROOT, { recursive: true });

  const layout = [
    {
      prefix: 'hero_kyoto_twilight',
      rel: '01-Travel/Kyoto Twilight 2026/L1004821.JPG',
    },
    {
      prefix: 'travel_iceland_coast',
      rel: '01-Travel/Iceland Coast 2025/DSC02914.JPG',
    },
    {
      prefix: 'travel_alpine_ridge',
      rel: '01-Travel/Dolomites Blue Hour 2025/DSC03408.JPG',
    },
    {
      prefix: 'daily_tokyo_window',
      rel: '02-Daily/Tokyo Quiet Hours 2026/GFX01142.JPG',
    },
    {
      prefix: 'daily_street_crosswalk',
      rel: '02-Daily/Rain Nocturne 2026/DSCF4019.JPG',
    },
    {
      prefix: 'personal_brutalist_light',
      rel: '03-Personal Project/Concrete & Light 2026/M11M0847.JPG',
    },
  ];

  const mapped: Record<string, { fullPath: string; relPath: string; size: number; mtime: string; hash: string }> = {};

  for (const item of layout) {
    const src = findAssetFile(item.prefix);
    if (!src) continue;
    const dest = path.resolve(NAS_SOURCE_ROOT, item.rel);
    if (!isPathInside(NAS_SOURCE_ROOT, dest)) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (!fs.existsSync(dest)) {
      fs.copyFileSync(src, dest);
    }
    if (fs.existsSync(dest)) {
      const stat = fs.statSync(dest);
      mapped[item.prefix] = {
        fullPath: dest,
        relPath: item.rel,
        size: stat.size,
        mtime: stat.mtime.toISOString(),
        hash: sha256File(dest),
      };
    }
  }
  return mapped;
}

function buildInitialDb(): DatabaseSchema {
  ensureDirectories();
  const demoMode = shouldSeedDemoArchive();
  const files = seedNasFiles();
  const now = new Date().toISOString();

  const categories: Category[] = [
    { id: 'cat-travel', name: 'Travel', slug: 'travel', folderName: '01-Travel', sortOrder: 1, isActive: true },
    { id: 'cat-daily', name: 'Daily', slug: 'daily', folderName: '02-Daily', sortOrder: 2, isActive: true },
    {
      id: 'cat-personal',
      name: 'Personal Project',
      slug: 'personal-project',
      folderName: '03-Personal Project',
      sortOrder: 3,
      isActive: true,
    },
  ];

  const tags: Tag[] = [
    { id: 'tag-rain', name: 'Rain', slug: 'rain' },
    { id: 'tag-monochrome', name: 'Monochrome', slug: 'monochrome' },
    { id: 'tag-architecture', name: 'Architecture', slug: 'architecture' },
    { id: 'tag-silence', name: 'Silence', slug: 'silence' },
    { id: 'tag-bluehour', name: 'Blue Hour', slug: 'blue-hour' },
    { id: 'tag-stillness', name: 'Stillness', slug: 'stillness' },
  ];

  const mkPhoto = (
    key: string,
    id: string,
    fileName: string,
    meta: Partial<Photo>
  ): Photo | null => {
    const f = files[key];
    if (!f) return null;
    return {
      id,
      fileName,
      extension: 'JPG',
      fileSize: f.size,
      fileModifiedAt: f.mtime,
      fingerprint: f.hash,
      width: meta.width ?? 1600,
      height: meta.height ?? 1067,
      format: 'JPEG',
      cameraMake: meta.cameraMake ?? null,
      cameraModel: meta.cameraModel ?? null,
      lensModel: meta.lensModel ?? null,
      focalLength: meta.focalLength ?? null,
      focalLength35mm: meta.focalLength35mm ?? null,
      aperture: meta.aperture ?? null,
      shutterSpeed: meta.shutterSpeed ?? null,
      iso: meta.iso ?? null,
      dateTaken: meta.dateTaken ?? now,
      dateSource: 'EXIF',
      status: meta.status ?? 'NEW',
      isMissing: false,
      isRaw: false,
      title: meta.title ?? null,
      caption: meta.caption ?? null,
      tagIds: meta.tagIds ?? [],
      projectIds: meta.projectIds ?? [],
      collectionIds: meta.collectionIds ?? [],
      createdAt: now,
      updatedAt: now,
      filePath: f.fullPath,
      relativePath: f.relPath,
      gpsLatitude: meta.gpsLatitude ?? null,
      gpsLongitude: meta.gpsLongitude ?? null,
      notes: meta.notes ?? null,
    };
  };

  const photos = [
    mkPhoto('hero_kyoto_twilight', 'ph-kyoto-01', 'L1004821.JPG', {
      title: 'Lantern After Rain',
      caption: 'A solitary walk through Gion Shirakawa just after sunset rain softened the cedar eaves.',
      width: 1920,
      height: 1080,
      cameraMake: 'Leica',
      cameraModel: 'Leica M11',
      lensModel: 'Summilux-M 35mm f/1.4 ASPH',
      focalLength: '35mm',
      focalLength35mm: '35mm',
      aperture: 'f/1.8',
      shutterSpeed: '1/125s',
      iso: 800,
      dateTaken: '2026-10-14T18:42:00.000Z',
      status: 'PUBLISHED',
      tagIds: ['tag-rain', 'tag-bluehour', 'tag-silence'],
      projectIds: ['proj-kyoto'],
      collectionIds: ['col-selected-2026', 'col-night-studies'],
      gpsLatitude: 35.0061,
      gpsLongitude: 135.7726,
      notes: 'Original DNG archived in same folder. Print proof pending.',
    }),
    mkPhoto('travel_iceland_coast', 'ph-iceland-01', 'DSC02914.JPG', {
      title: 'Basalt in Mist',
      caption: 'Reynisdrangar held motionless under a low coastal fog before first light.',
      width: 1920,
      height: 1080,
      cameraMake: 'Sony',
      cameraModel: 'Sony A7R V',
      lensModel: 'FE 24-70mm F2.8 GM II',
      focalLength: '50mm',
      focalLength35mm: '50mm',
      aperture: 'f/8.0',
      shutterSpeed: '6s',
      iso: 100,
      dateTaken: '2025-11-08T08:15:00.000Z',
      status: 'PUBLISHED',
      tagIds: ['tag-silence', 'tag-stillness'],
      projectIds: ['proj-iceland'],
      collectionIds: ['col-landscapes'],
      gpsLatitude: 63.4017,
      gpsLongitude: -19.0446,
      notes: '6-stop ND filter. Tripod frame.',
    }),
    mkPhoto('travel_alpine_ridge', 'ph-alpine-01', 'DSC03408.JPG', {
      title: 'First Inversion',
      caption: 'Cloud banks settling between limestone spires above Cortina after dusk.',
      width: 1600,
      height: 1200,
      cameraMake: 'Sony',
      cameraModel: 'Sony A7R V',
      lensModel: 'FE 70-200mm F4 G OSS',
      focalLength: '72mm',
      focalLength35mm: '72mm',
      aperture: 'f/5.6',
      shutterSpeed: '1/15s',
      iso: 200,
      dateTaken: '2025-09-21T19:28:00.000Z',
      status: 'PUBLISHED',
      tagIds: ['tag-bluehour', 'tag-silence'],
      projectIds: ['proj-dolomites'],
      collectionIds: ['col-landscapes', 'col-selected-2026'],
      gpsLatitude: 46.5829,
      gpsLongitude: 12.1642,
      notes: 'Keep natural cool shadow cast.',
    }),
    mkPhoto('daily_tokyo_window', 'ph-tokyo-01', 'GFX01142.JPG', {
      title: 'Four O’Clock Pour-Over',
      caption: 'Late afternoon light cutting across a cedar counter in Jimbocho.',
      width: 1200,
      height: 1600,
      cameraMake: 'Fujifilm',
      cameraModel: 'GFX 100S',
      lensModel: 'GF 55mm F1.7 R WR',
      focalLength: '55mm',
      focalLength35mm: '44mm',
      aperture: 'f/2.2',
      shutterSpeed: '1/250s',
      iso: 400,
      dateTaken: '2026-04-03T16:04:00.000Z',
      status: 'PUBLISHED',
      tagIds: ['tag-stillness', 'tag-silence'],
      projectIds: ['proj-quiet-hours'],
      collectionIds: ['col-selected-2026'],
      gpsLatitude: 35.6959,
      gpsLongitude: 139.7575,
      notes: 'Shot handheld from window bench.',
    }),
    mkPhoto('personal_brutalist_light', 'ph-concrete-01', 'M11M0847.JPG', {
      title: 'Diagonal Meridian',
      caption: 'A single aperture of noon sunlight crossing raw board-formed concrete.',
      width: 1200,
      height: 1600,
      cameraMake: 'Leica',
      cameraModel: 'Leica M11 Monochrom',
      lensModel: 'APO-Summicron-M 50mm f/2',
      focalLength: '50mm',
      focalLength35mm: '50mm',
      aperture: 'f/4.0',
      shutterSpeed: '1/500s',
      iso: 125,
      dateTaken: '2026-02-17T12:19:00.000Z',
      status: 'PUBLISHED',
      tagIds: ['tag-monochrome', 'tag-architecture'],
      projectIds: ['proj-concrete'],
      collectionIds: ['col-selected-2026', 'col-night-studies'],
      gpsLatitude: 34.8124,
      gpsLongitude: 135.5681,
      notes: 'Silver gelatin curve applied in Capture One.',
    }),
    mkPhoto('daily_street_crosswalk', 'ph-crosswalk-01', 'DSCF4019.JPG', {
      title: 'Pause Before Green',
      caption: 'Rain paused along an empty neighborhood crossing past midnight.',
      width: 1600,
      height: 1200,
      cameraMake: 'Fujifilm',
      cameraModel: 'X100VI',
      lensModel: 'Fujinon 23mm f/2',
      focalLength: '23mm',
      focalLength35mm: '35mm',
      aperture: 'f/2.0',
      shutterSpeed: '1/60s',
      iso: 1600,
      dateTaken: '2026-11-02T23:51:00.000Z',
      status: 'SELECTED',
      tagIds: ['tag-rain', 'tag-monochrome'],
      projectIds: ['proj-nocturne'],
      collectionIds: ['col-night-studies'],
      gpsLatitude: 35.6467,
      gpsLongitude: 139.7101,
      notes: 'Awaiting final sequence review before publishing to website.',
    }),
  ].filter((p): p is Photo => p !== null);

  const projects: Project[] = [
    {
      id: 'proj-kyoto',
      categoryId: 'cat-travel',
      title: 'After Rain in Kyoto',
      slug: 'after-rain-in-kyoto',
      folderName: 'Kyoto Twilight 2026',
      description: 'Quiet passages through dark timber alleys after evening rain, recorded between dusk and last train.',
      location: 'Kyoto, Japan',
      year: 2026,
      coverPhotoId: 'ph-kyoto-01',
      sortOrder: 1,
      isPublished: true,
      publishedAt: now,
      photoIds: ['ph-kyoto-01'],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'proj-iceland',
      categoryId: 'cat-travel',
      title: 'Northern Silence',
      slug: 'northern-silence',
      folderName: 'Iceland Coast 2025',
      description: 'Long exposures along the volcanic southern shore where fog erases the seam between water and sky.',
      location: 'Vik, Iceland',
      year: 2025,
      coverPhotoId: 'ph-iceland-01',
      sortOrder: 2,
      isPublished: true,
      publishedAt: now,
      photoIds: ['ph-iceland-01'],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'proj-concrete',
      categoryId: 'cat-personal',
      title: 'Concrete & Light',
      slug: 'concrete-and-light',
      folderName: 'Concrete & Light 2026',
      description: 'An ongoing monochrome study of architectural geometry shaped solely by natural daylight and silence.',
      location: 'Osaka, Japan',
      year: 2026,
      coverPhotoId: 'ph-concrete-01',
      sortOrder: 3,
      isPublished: true,
      publishedAt: now,
      photoIds: ['ph-concrete-01'],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'proj-quiet-hours',
      categoryId: 'cat-daily',
      title: 'Quiet Hours',
      slug: 'quiet-hours',
      folderName: 'Tokyo Quiet Hours 2026',
      description: 'Unstaged fragments of ordinary rooms, timber grain, and passing afternoon light.',
      location: 'Tokyo, Japan',
      year: 2026,
      coverPhotoId: 'ph-tokyo-01',
      sortOrder: 4,
      isPublished: true,
      publishedAt: now,
      photoIds: ['ph-tokyo-01'],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'proj-dolomites',
      categoryId: 'cat-travel',
      title: 'High Altitude',
      slug: 'high-altitude',
      folderName: 'Dolomites Blue Hour 2025',
      description: 'Blue-hour ridges and shifting cloud inversions photographed from quiet mountain trails.',
      location: 'Dolomites, Italy',
      year: 2025,
      coverPhotoId: 'ph-alpine-01',
      sortOrder: 5,
      isPublished: true,
      publishedAt: now,
      photoIds: ['ph-alpine-01'],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'proj-nocturne',
      categoryId: 'cat-daily',
      title: 'Rain Nocturne',
      slug: 'rain-nocturne',
      folderName: 'Rain Nocturne 2026',
      description: 'Unpublished late-night monochrome frames gathered along empty wet crossings.',
      location: 'Tokyo, Japan',
      year: 2026,
      coverPhotoId: 'ph-crosswalk-01',
      sortOrder: 6,
      isPublished: false,
      publishedAt: null,
      photoIds: ['ph-crosswalk-01'],
      createdAt: now,
      updatedAt: now,
    },
  ];

  const collections: Collection[] = [
    {
      id: 'col-selected-2026',
      title: 'Selected 2026',
      slug: 'selected-2026',
      description: 'A restrained edit of photographs that define the year’s visual pacing and tonal restraint.',
      coverPhotoId: 'ph-tokyo-01',
      sortOrder: 1,
      isPublished: true,
      publishedAt: now,
      photoIds: ['ph-kyoto-01', 'ph-tokyo-01', 'ph-concrete-01', 'ph-alpine-01'],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'col-landscapes',
      title: 'Solitude & Terrain',
      slug: 'solitude-and-terrain',
      description: 'Coastal mist, alpine blue hour, and expanses held quiet by overcast skies.',
      coverPhotoId: 'ph-iceland-01',
      sortOrder: 2,
      isPublished: true,
      publishedAt: now,
      photoIds: ['ph-iceland-01', 'ph-alpine-01'],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'col-night-studies',
      title: 'Shadow Studies',
      slug: 'shadow-studies',
      description: 'Lantern light, wet asphalt, and razor-sharp daylight across quiet geometry.',
      coverPhotoId: 'ph-concrete-01',
      sortOrder: 3,
      isPublished: true,
      publishedAt: now,
      photoIds: ['ph-concrete-01', 'ph-kyoto-01', 'ph-crosswalk-01'],
      createdAt: now,
      updatedAt: now,
    },
  ];

  const scanJobs: ScanJob[] = [
    {
      id: 'scan-initial',
      status: 'COMPLETED',
      startedAt: now,
      finishedAt: now,
      scannedCount: photos.length,
      newCount: photos.length,
      updatedCount: 0,
      missingCount: 0,
      errorCount: 0,
      currentPath: '02-Personal',
      errorMessage: null,
      trigger: 'MANUAL',
    },
  ];

  const siteConfig: SiteConfig = {
    siteTitle: 'KEVIN / PHOTOGRAPHY',
    heroTitle: 'Stillness between light and weather.',
    heroSubtitle: 'An independent photographic archive curated from raw negatives stored on a private NAS.',
    heroPhotoId: 'ph-kyoto-01',
    featuredProjectIds: ['proj-kyoto', 'proj-iceland', 'proj-concrete', 'proj-quiet-hours', 'proj-dolomites'],
    featuredCollectionIds: ['col-selected-2026', 'col-landscapes', 'col-night-studies'],
    aboutTitle: 'Quiet observation, kept close to the source.',
    aboutBio:
      'Kevin is an independent photographer working across travel, everyday documentary, and architectural studies. Every frame in this monograph remains archived on a private ZSpace NAS in read-only storage; only deliberately selected works leave the archive to appear here.',
    aboutDirection: 'Documentary Travel · Quiet Architecture · Monochrome Studies',
    aboutPhotoId: 'ph-tokyo-01',
    contactEmail: 'studio@kevin-archive.local',
    socialLinks: [
      { label: 'Instagram', url: 'https://instagram.com' },
      { label: 'Are.na', url: 'https://are.na' },
      { label: 'RSS', url: '#works' },
    ],
    footerText: '© 2026 KEVIN / PHOTOGRAPHY. All originals archived privately.',
    seoTitle: 'KEVIN / PHOTOGRAPHY — Editorial Portfolio & Archive',
    seoDescription: 'Personal photography portfolio and private NAS-first archive.',
    scanRootLabel: 'Kevin Media Archive/02-Personal',
    scanCron: '0 3 * * *',
    supportedExtensions: ['JPG', 'JPEG', 'PNG', 'WEBP', 'TIF', 'TIFF', 'HEIC', 'HEIF', 'ARW', 'NEF', 'CR2', 'CR3', 'DNG'],
    webpQuality: 88,
    backupRetention: 14,
  };

  return {
    version: 1,
    adminUser: null,
    categories,
    tags,
    photos,
    projects: demoMode ? projects : [],
    collections: demoMode ? collections : [],
    scanJobs: demoMode ? scanJobs : [],
    auditLogs: [
      {
        id: 'audit-init',
        username: 'system',
        action: 'ARCHIVE_INITIALIZED',
        entityType: 'SYSTEM',
        entityId: null,
        detail: demoMode
          ? `Indexed ${photos.length} demo source files from local preview archive.`
          : 'Initialized clean archive ready for read-only NAS scan.',
        createdAt: now,
      },
    ],
    backups: [],
    siteConfig: demoMode
      ? siteConfig
      : {
          ...siteConfig,
          heroPhotoId: null,
          aboutPhotoId: null,
          featuredProjectIds: [],
          featuredCollectionIds: [],
        },
  };
}

let cachedDb: DatabaseSchema | null = null;

export function getDb(): DatabaseSchema {
  if (cachedDb) return cachedDb;
  ensureDirectories();
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      cachedDb = JSON.parse(raw) as DatabaseSchema;
      return cachedDb;
    } catch {
      // Fall through to rebuild if corrupted
    }
  }
  const initial = buildInitialDb();
  saveDb(initial);
  cachedDb = initial;
  return cachedDb;
}

export function saveDb(next: DatabaseSchema): void {
  ensureDirectories();
  const tmpFile = `${DB_FILE}.tmp.${process.pid}`;
  fs.writeFileSync(tmpFile, JSON.stringify(next, null, 2), 'utf-8');
  fs.renameSync(tmpFile, DB_FILE);
  cachedDb = next;
}

export function addAuditLog(
  db: DatabaseSchema,
  username: string,
  action: string,
  entityType: string,
  entityId: string | null,
  detail: string
) {
  db.auditLogs.unshift({
    id: `audit-${crypto.randomUUID().slice(0, 8)}`,
    username,
    action,
    entityType,
    entityId,
    detail,
    createdAt: new Date().toISOString(),
  });
  if (db.auditLogs.length > 200) {
    db.auditLogs = db.auditLogs.slice(0, 200);
  }
}

export function isPhotoPubliclyAccessible(db: DatabaseSchema, photo: Photo): boolean {
  if (photo.isMissing || photo.isRaw) return false;
  return photo.status === 'PUBLISHED';
}

export function toPublicPhoto(db: DatabaseSchema, photo: Photo): PublicPhoto {
  const tagMap = new Map(db.tags.map((t) => [t.id, t.name]));
  return {
    id: photo.id,
    fileName: photo.fileName,
    title: photo.title,
    caption: photo.caption,
    width: photo.width,
    height: photo.height,
    cameraModel: photo.cameraModel,
    lensModel: photo.lensModel,
    focalLength: photo.focalLength,
    aperture: photo.aperture,
    shutterSpeed: photo.shutterSpeed,
    iso: photo.iso,
    dateTaken: photo.dateTaken,
    imageUrl: `/api/public/photos/${encodeURIComponent(photo.id)}/image?v=${photo.fingerprint.slice(0, 8)}`,
    exifLine: formatExifLine(photo),
    tags: photo.tagIds.map((id) => tagMap.get(id)).filter((t): t is string => Boolean(t)),
  };
}

export function toAdminPhoto(photo: Photo): Photo {
  return {
    ...photo,
    previewUrl: `/api/photos/${encodeURIComponent(photo.id)}/preview?v=${photo.fingerprint.slice(0, 8)}`,
  };
}

export function toPublicProject(db: DatabaseSchema, project: Project): PublicProject {
  const category = db.categories.find((c) => c.id === project.categoryId);
  const photoMap = new Map(db.photos.map((p) => [p.id, p]));
  const visiblePhotos = project.photoIds
    .map((id) => photoMap.get(id))
    .filter((p): p is Photo => Boolean(p && isPhotoPubliclyAccessible(db, p)))
    .map((p) => toPublicPhoto(db, p));

  const coverCandidate = project.coverPhotoId ? photoMap.get(project.coverPhotoId) : undefined;
  const coverPhoto =
    coverCandidate && isPhotoPubliclyAccessible(db, coverCandidate)
      ? toPublicPhoto(db, coverCandidate)
      : visiblePhotos[0] ?? null;

  return {
    id: project.id,
    title: project.title,
    slug: project.slug,
    description: project.description,
    location: project.location,
    year: project.year,
    categoryId: project.categoryId,
    categoryName: category?.name ?? 'Uncategorized',
    categorySlug: category?.slug ?? 'uncategorized',
    coverPhoto,
    photos: visiblePhotos,
    photoCount: visiblePhotos.length,
  };
}

export function toPublicCollection(db: DatabaseSchema, collection: Collection): PublicCollection {
  const photoMap = new Map(db.photos.map((p) => [p.id, p]));
  const visiblePhotos = collection.photoIds
    .map((id) => photoMap.get(id))
    .filter((p): p is Photo => Boolean(p && isPhotoPubliclyAccessible(db, p)))
    .map((p) => toPublicPhoto(db, p));

  const coverCandidate = collection.coverPhotoId ? photoMap.get(collection.coverPhotoId) : undefined;
  const coverPhoto =
    coverCandidate && isPhotoPubliclyAccessible(db, coverCandidate)
      ? toPublicPhoto(db, coverCandidate)
      : visiblePhotos[0] ?? null;

  return {
    id: collection.id,
    title: collection.title,
    slug: collection.slug,
    description: collection.description,
    coverPhoto,
    photos: visiblePhotos,
    photoCount: visiblePhotos.length,
  };
}

export function getDirectorySizeBytes(dirPath: string): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      total += getDirectorySizeBytes(full);
    } else if (entry.isFile()) {
      try {
        total += fs.statSync(full).size;
      } catch {
        // ignore transient read error
      }
    }
  }
  return total;
}

export function createBackupSnapshot(username: string): BackupRecord {
  const db = getDb();
  ensureDirectories();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const fileName = `portfolio-backup-${stamp}.json`;
  const target = path.resolve(BACKUP_DIR, fileName);
  if (!isPathInside(BACKUP_DIR, target)) {
    throw new Error('Invalid backup destination path.');
  }
  const serialized = JSON.stringify(db, null, 2);
  fs.writeFileSync(target, serialized, 'utf-8');
  const checksum = crypto.createHash('sha256').update(serialized).digest('hex');
  const record: BackupRecord = {
    id: `bak-${crypto.randomUUID().slice(0, 8)}`,
    fileName,
    sizeBytes: Buffer.byteLength(serialized, 'utf-8'),
    checksum,
    createdAt: new Date().toISOString(),
    photoCount: db.photos.length,
    projectCount: db.projects.length,
    collectionCount: db.collections.length,
    verified: true,
  };
  db.backups.unshift(record);
  // Enforce retention count
  const retention = Math.max(3, db.siteConfig.backupRetention || 14);
  if (db.backups.length > retention) {
    const removed = db.backups.splice(retention);
    for (const old of removed) {
      const oldPath = path.resolve(BACKUP_DIR, old.fileName);
      if (isPathInside(BACKUP_DIR, oldPath) && fs.existsSync(oldPath)) {
        try {
          fs.unlinkSync(oldPath);
        } catch {
          // ignore cleanup failure
        }
      }
    }
  }
  addAuditLog(db, username, 'BACKUP_CREATED', 'BACKUP', record.id, `Created backup ${fileName}`);
  saveDb(db);
  return record;
}

export function verifyBackupFile(backup: BackupRecord): boolean {
  const target = path.resolve(BACKUP_DIR, backup.fileName);
  if (!isPathInside(BACKUP_DIR, target) || !fs.existsSync(target)) return false;
  const content = fs.readFileSync(target);
  const hash = crypto.createHash('sha256').update(content).digest('hex');
  return hash === backup.checksum;
}

export function restoreBackupSnapshot(backupId: string, username: string): void {
  const db = getDb();
  const backup = db.backups.find((b) => b.id === backupId);
  if (!backup) throw new Error('Backup not found.');
  const target = path.resolve(BACKUP_DIR, backup.fileName);
  if (!isPathInside(BACKUP_DIR, target) || !fs.existsSync(target)) {
    throw new Error('Backup file is missing on disk.');
  }
  if (!verifyBackupFile(backup)) {
    throw new Error('Backup integrity check failed.');
  }
  const restored = JSON.parse(fs.readFileSync(target, 'utf-8')) as DatabaseSchema;
  // Preserve current admin credential and backups list for operational safety
  restored.adminUser = db.adminUser;
  restored.backups = db.backups;
  if (!Array.isArray(restored.auditLogs)) restored.auditLogs = [];
  addAuditLog(restored, username, 'BACKUP_RESTORED', 'BACKUP', backup.id, `Restored snapshot ${backup.fileName}`);
  saveDb(restored);
}

export function reloadDbFromDisk(): void {
  cachedDb = null;
  getDb();
}
