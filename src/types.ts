export type PhotoStatus = 'NEW' | 'SELECTED' | 'PUBLISHED' | 'ARCHIVED';

export interface Category {
  id: string;
  name: string;
  slug: string;
  folderName: string;
  sortOrder: number;
  isActive: boolean;
}

export interface Tag {
  id: string;
  name: string;
  slug: string;
}

export interface Photo {
  id: string;
  fileName: string;
  extension: string;
  fileSize: number;
  fileModifiedAt: string;
  fingerprint: string;
  width: number;
  height: number;
  format: string;
  cameraMake: string | null;
  cameraModel: string | null;
  lensModel: string | null;
  focalLength: string | null;
  focalLength35mm: string | null;
  aperture: string | null;
  shutterSpeed: string | null;
  iso: number | null;
  dateTaken: string | null;
  dateSource: 'EXIF' | 'FILE_MODIFIED' | 'MANUAL';
  status: PhotoStatus;
  isMissing: boolean;
  isRaw: boolean;
  title: string | null;
  caption: string | null;
  tagIds: string[];
  projectIds: string[];
  collectionIds: string[];
  createdAt: string;
  updatedAt: string;
  // Private admin-only fields (stripped from public API responses)
  filePath?: string;
  relativePath?: string;
  gpsLatitude?: number | null;
  gpsLongitude?: number | null;
  notes?: string | null;
  previewUrl?: string;
}

export interface PublicPhoto {
  id: string;
  fileName: string;
  title: string | null;
  caption: string | null;
  width: number;
  height: number;
  cameraModel: string | null;
  lensModel: string | null;
  focalLength: string | null;
  aperture: string | null;
  shutterSpeed: string | null;
  iso: number | null;
  dateTaken: string | null;
  imageUrl: string;
  exifLine: string;
  tags: string[];
}

export interface Project {
  id: string;
  categoryId: string;
  title: string;
  slug: string;
  folderName: string | null;
  description: string;
  location: string;
  year: number;
  coverPhotoId: string | null;
  coverPreviewUrl?: string | null;
  sortOrder: number;
  isPublished: boolean;
  publishedAt: string | null;
  photoIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PublicProject {
  id: string;
  title: string;
  slug: string;
  description: string;
  location: string;
  year: number;
  categoryId: string;
  categoryName: string;
  categorySlug: string;
  coverPhoto: PublicPhoto | null;
  photos: PublicPhoto[];
  photoCount: number;
}

export interface Collection {
  id: string;
  title: string;
  slug: string;
  description: string;
  coverPhotoId: string | null;
  coverPreviewUrl?: string | null;
  sortOrder: number;
  isPublished: boolean;
  publishedAt: string | null;
  photoIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PublicCollection {
  id: string;
  title: string;
  slug: string;
  description: string;
  coverPhoto: PublicPhoto | null;
  photos: PublicPhoto[];
  photoCount: number;
}

export interface ScanJob {
  id: string;
  status: 'QUEUED' | 'RUNNING' | 'PAUSED' | 'COMPLETED' | 'CANCELLED' | 'FAILED';
  startedAt: string;
  finishedAt: string | null;
  scannedCount: number;
  newCount: number;
  updatedCount: number;
  missingCount: number;
  errorCount: number;
  currentPath: string | null;
  errorMessage: string | null;
  trigger: 'MANUAL' | 'SCHEDULED' | 'RETRY';
}

export interface AuditLog {
  id: string;
  username: string;
  action: string;
  entityType: string;
  entityId: string | null;
  detail: string;
  createdAt: string;
}

export interface BackupRecord {
  id: string;
  fileName: string;
  sizeBytes: number;
  checksum: string;
  createdAt: string;
  photoCount: number;
  projectCount: number;
  collectionCount: number;
  verified: boolean;
}

export interface SiteConfig {
  siteTitle: string;
  heroTitle: string;
  heroSubtitle: string;
  heroPhotoId: string | null;
  featuredProjectIds: string[];
  featuredCollectionIds: string[];
  aboutTitle: string;
  aboutBio: string;
  aboutDirection: string;
  aboutPhotoId: string | null;
  contactEmail: string;
  socialLinks: Array<{ label: string; url: string }>;
  footerText: string;
  seoTitle: string;
  seoDescription: string;
  scanRootLabel: string;
  scanCron: string;
  supportedExtensions: string[];
  webpQuality: number;
  backupRetention: number;
}

export interface PublicHomeResponse {
  config: {
    siteTitle: string;
    heroTitle: string;
    heroSubtitle: string;
    heroPhoto: PublicPhoto | null;
    aboutTitle: string;
    aboutBio: string;
    aboutDirection: string;
    aboutPhoto: PublicPhoto | null;
    contactEmail: string;
    socialLinks: Array<{ label: string; url: string }>;
    footerText: string;
    seoTitle: string;
    seoDescription: string;
  };
  categories: Category[];
  featuredProjects: PublicProject[];
  featuredCollections: PublicCollection[];
}

export interface OverviewStats {
  totalPhotos: number;
  publishedPhotos: number;
  selectedPhotos: number;
  newPhotos: number;
  archivedPhotos: number;
  missingPhotos: number;
  totalProjects: number;
  publishedProjects: number;
  totalCollections: number;
  publishedCollections: number;
  cacheBytes: number;
  sourceBytes: number;
  lastScan: ScanJob | null;
  backupCount: number;
}

export interface AuthStatus {
  authenticated: boolean;
  needsSetup: boolean;
  username: string | null;
  envOverride: boolean;
}
