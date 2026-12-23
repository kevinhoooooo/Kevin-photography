import { useEffect, useState } from 'react';
import { Check, Download, RefreshCw, RotateCcw, ShieldCheck, Square } from 'lucide-react';
import { apiFetch, formatBytes, formatDate, getAuthToken } from '../../lib/api';
import type { AuditLog, BackupRecord, Category, Collection, Photo, Project, ScanJob, SiteConfig } from '../../types';

// ---------------------------------------------------------------------------
// WEBSITE EDITOR
// ---------------------------------------------------------------------------
export function AdminWebsite() {
  const [config, setConfig] = useState<SiteConfig | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiFetch<{ config: SiteConfig }>('/api/site-config'),
      apiFetch<{ categories: Category[] }>('/api/categories'),
      apiFetch<{ photos: Photo[] }>('/api/photos?status=PUBLISHED&limit=300'),
      apiFetch<{ projects: Project[] }>('/api/projects'),
      apiFetch<{ collections: Collection[] }>('/api/collections'),
    ]).then(([cfg, cat, ph, pr, co]) => {
      setConfig(cfg.config);
      setCategories(cat.categories);
      setPhotos(ph.photos);
      setProjects(pr.projects);
      setCollections(co.collections);
    });
  }, []);

  if (!config) return <p className="text-xs text-[#8E8E8E]">Loading website settings...</p>;

  const publishedPhotos = photos.filter((p) => p.status === 'PUBLISHED' && !p.isMissing);

  const toggleId = (list: string[], id: string) =>
    list.includes(id) ? list.filter((i) => i !== id) : [...list, id];

  const save = async () => {
    const res = await apiFetch<{ config: SiteConfig }>('/api/site-config', {
      method: 'PATCH',
      body: JSON.stringify(config),
    });
    setConfig(res.config);
    setNotice('Website configuration saved and live.');
    setTimeout(() => setNotice(null), 3200);
  };

  const updateCategoryName = async (cat: Category, name: string) => {
    setCategories((prev) => prev.map((c) => (c.id === cat.id ? { ...c, name } : c)));
    await apiFetch(`/api/categories/${encodeURIComponent(cat.id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    });
  };

  return (
    <div className="space-y-8 animate-fade-rise max-w-6xl">
      <div className="flex items-end justify-between border-b border-[#262626] pb-5">
        <div>
          <h1 className="font-editorial text-3xl sm:text-4xl font-normal text-[#F2F2F2]">Website</h1>
          <p className="mt-1 text-xs text-[#999999]">Configure Hero, featured curation, categories, About copy, and SEO.</p>
        </div>
        <button
          type="button"
          onClick={save}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#F2F2F2] text-[#0A0A0A] text-xs font-semibold hover:bg-white cursor-pointer"
        >
          <Check className="h-3.5 w-3.5" />
          Save Website
        </button>
      </div>

      {notice && (
        <p className="text-xs text-[#F2F2F2] border border-[#333333] bg-[#141414] px-4 py-2.5">{notice}</p>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 text-xs">
        <div>
          <label className="block text-[#8E8E8E] mb-1.5">Site Title</label>
          <input
            type="text"
            value={config.siteTitle}
            onChange={(e) => setConfig({ ...config, siteTitle: e.target.value })}
            className="w-full h-10 px-3 bg-[#111111] border border-[#262626] text-[#F2F2F2] focus:outline-none focus:border-[#F2F2F2]"
          />
        </div>
        <div>
          <label className="block text-[#8E8E8E] mb-1.5">Hero Photograph (Published only)</label>
          <select
            value={config.heroPhotoId || ''}
            onChange={(e) => setConfig({ ...config, heroPhotoId: e.target.value || null })}
            className="w-full h-10 px-2 bg-[#111111] border border-[#262626] text-[#F2F2F2] focus:outline-none"
          >
            {publishedPhotos.map((p) => (
              <option key={p.id} value={p.id}>{p.title || p.fileName}</option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label className="block text-[#8E8E8E] mb-1.5">Hero Headline</label>
          <input
            type="text"
            value={config.heroTitle}
            onChange={(e) => setConfig({ ...config, heroTitle: e.target.value })}
            className="w-full h-10 px-3 bg-[#111111] border border-[#262626] text-[#F2F2F2] focus:outline-none focus:border-[#F2F2F2]"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-[#8E8E8E] mb-1.5">Hero Subtitle</label>
          <textarea
            rows={2}
            value={config.heroSubtitle}
            onChange={(e) => setConfig({ ...config, heroSubtitle: e.target.value })}
            className="w-full p-3 bg-[#111111] border border-[#262626] text-[#F2F2F2] focus:outline-none focus:border-[#F2F2F2]"
          />
        </div>
      </div>

      {/* Featured Projects */}
      <div className="border-t border-[#262626] pt-6 space-y-3 text-xs">
        <h2 className="text-sm font-medium text-[#F2F2F2]">Featured Home Projects</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {projects.map((p) => {
            const checked = config.featuredProjectIds.includes(p.id);
            return (
              <label key={p.id} className="flex items-center justify-between border border-[#222222] bg-[#0E0E0E] px-3.5 py-2.5 cursor-pointer">
                <div className="flex items-center gap-2.5">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setConfig({ ...config, featuredProjectIds: toggleId(config.featuredProjectIds, p.id) })
                    }
                    className="accent-[#F2F2F2]"
                  />
                  <span className="text-[#F2F2F2]">{p.title}</span>
                </div>
                <span className="font-mono text-[10px] text-[#8E8E8E]">
                  {p.isPublished ? 'PUBLISHED' : 'DRAFT'}
                </span>
              </label>
            );
          })}
        </div>
      </div>

      {/* Featured Collections */}
      <div className="border-t border-[#262626] pt-6 space-y-3 text-xs">
        <h2 className="text-sm font-medium text-[#F2F2F2]">Featured Home Collections</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {collections.map((c) => (
            <label key={c.id} className="flex items-center justify-between border border-[#222222] bg-[#0E0E0E] px-3.5 py-2.5 cursor-pointer">
              <div className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={config.featuredCollectionIds.includes(c.id)}
                  onChange={() =>
                    setConfig({ ...config, featuredCollectionIds: toggleId(config.featuredCollectionIds, c.id) })
                  }
                  className="accent-[#F2F2F2]"
                />
                <span className="text-[#F2F2F2]">{c.title}</span>
              </div>
              <span className="font-mono text-[10px] text-[#8E8E8E]">
                {c.isPublished ? 'PUBLISHED' : 'DRAFT'}
              </span>
            </label>
          ))}
        </div>
      </div>

      {/* Categories Mapping */}
      <div className="border-t border-[#262626] pt-6 space-y-3 text-xs">
        <h2 className="text-sm font-medium text-[#F2F2F2]">Works Categories Mapping</h2>
        <p className="text-[#8E8E8E]">Rename display labels independently of NAS folder prefixes.</p>
        <div className="space-y-2">
          {categories.map((cat) => (
            <div key={cat.id} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center border border-[#1F1F1F] bg-[#0E0E0E] p-3">
              <span className="font-mono text-[#999999]">{cat.folderName}</span>
              <input
                type="text"
                value={cat.name}
                onChange={(e) => updateCategoryName(cat, e.target.value)}
                className="h-8 px-2.5 bg-[#141414] border border-[#262626] text-[#F2F2F2] focus:outline-none"
              />
              <span className="font-mono text-[11px] text-[#777777]">/{cat.slug}</span>
            </div>
          ))}
        </div>
      </div>

      {/* SEO & Footer */}
      <div className="border-t border-[#262626] pt-6 grid grid-cols-1 sm:grid-cols-2 gap-5 text-xs">
        <div className="sm:col-span-2">
          <h2 className="text-sm font-medium text-[#F2F2F2] mb-2">SEO & Footer</h2>
        </div>
        <div>
          <label className="block text-[#8E8E8E] mb-1.5">SEO Title</label>
          <input
            type="text"
            value={config.seoTitle}
            onChange={(e) => setConfig({ ...config, seoTitle: e.target.value })}
            className="w-full h-10 px-3 bg-[#111111] border border-[#262626] text-[#F2F2F2] focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-[#8E8E8E] mb-1.5">Footer Copyright</label>
          <input
            type="text"
            value={config.footerText}
            onChange={(e) => setConfig({ ...config, footerText: e.target.value })}
            className="w-full h-10 px-3 bg-[#111111] border border-[#262626] text-[#F2F2F2] focus:outline-none"
          />
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// NAS SYNC
// ---------------------------------------------------------------------------
export function AdminSync() {
  const [jobs, setJobs] = useState<ScanJob[]>([]);
  const [statusInfo, setStatusInfo] = useState<{
    sourceRoot: string;
    mountPath?: string;
    mountAccessible?: boolean;
    indexedPhotos?: number;
    scanCron: string;
    active: ScanJob | null;
  } | null>(null);
  const [scanning, setScanning] = useState(false);

  const load = async () => {
    const [st, jb] = await Promise.all([
      apiFetch<{
        sourceRoot: string;
        mountPath?: string;
        mountAccessible?: boolean;
        indexedPhotos?: number;
        scanCron: string;
        active: ScanJob | null;
      }>('/api/sync/status'),
      apiFetch<{ jobs: ScanJob[] }>('/api/sync/jobs'),
    ]);
    setStatusInfo(st);
    setJobs(jb.jobs);
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!statusInfo?.active) return;
    const timer = setInterval(() => {
      load().catch(() => {});
    }, 1500);
    return () => clearInterval(timer);
  }, [Boolean(statusInfo?.active)]);

  const isRunning = scanning || Boolean(statusInfo?.active);

  const runScan = async (endpoint = '/api/sync/scan') => {
    setScanning(true);
    try {
      await apiFetch(endpoint, { method: 'POST' });
      await load();
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="space-y-8 animate-fade-rise">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#262626] pb-5">
        <div>
          <h1 className="font-editorial text-3xl sm:text-4xl font-normal text-[#F2F2F2]">NAS Sync</h1>
          <p className="mt-1 text-xs text-[#999999]">
            Non-blocking incremental read-only indexing across mounted photography directories.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {statusInfo?.active && (
            <button
              type="button"
              onClick={() => apiFetch('/api/sync/cancel', { method: 'POST' }).then(load)}
              className="inline-flex items-center gap-2 px-4 py-2.5 border border-[#444444] text-xs text-[#F2F2F2] cursor-pointer"
            >
              <Square className="h-3 w-3" />
              Cancel
            </button>
          )}
          <button
            type="button"
            disabled={isRunning}
            onClick={() => runScan('/api/sync/scan')}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#F2F2F2] text-[#0A0A0A] text-xs font-semibold hover:bg-white disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRunning ? 'animate-spin' : ''}`} />
            {isRunning ? 'Scanning...' : 'Run Incremental Scan'}
          </button>
        </div>
      </div>

      {statusInfo?.active && (
        <div className="border border-[#333333] bg-[#121212] p-5 text-xs space-y-2">
          <div className="flex items-center justify-between gap-4">
            <span className="text-[#F2F2F2] font-medium">Background scan running</span>
            <span className="font-mono text-[#CCCCCC] tabular-nums">
              {statusInfo.active.scannedCount} scanned · {statusInfo.active.newCount} new · {statusInfo.active.updatedCount} updated · {statusInfo.active.errorCount} errors
            </span>
          </div>
          <p className="font-mono text-[11px] text-[#8E8E8E] truncate">
            {statusInfo.active.currentPath || 'Scanning archive...'}
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 border border-[#262626] bg-[#262626] gap-px text-xs">
        <div className="bg-[#0E0E0E] p-5">
          <p className="text-[#8E8E8E]">Mounted Path</p>
          <p className="mt-2 font-mono text-[#F2F2F2] break-all">
            {statusInfo?.mountPath || statusInfo?.sourceRoot || '—'}
          </p>
          {typeof statusInfo?.mountAccessible === 'boolean' && (
            <p className={`mt-1.5 font-mono text-[11px] ${statusInfo.mountAccessible ? 'text-[#9ED9B0]' : 'text-[#E5A3A3]'}`}>
              {statusInfo.mountAccessible ? 'Accessible (read-only)' : 'Not found / not mounted'}
            </p>
          )}
        </div>
        <div className="bg-[#0E0E0E] p-5">
          <p className="text-[#8E8E8E]">Indexed in Database</p>
          <p className="mt-2 font-mono text-[#F2F2F2] tabular-nums">
            {typeof statusInfo?.indexedPhotos === 'number' ? `${statusInfo.indexedPhotos} photos` : '—'}
          </p>
        </div>
        <div className="bg-[#0E0E0E] p-5">
          <p className="text-[#8E8E8E]">Scheduled Cron</p>
          <p className="mt-2 font-mono text-[#F2F2F2] tabular-nums">{statusInfo?.scanCron || '0 3 * * *'}</p>
        </div>
      </div>

      {/* History Table */}
      <div className="border border-[#262626] overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-[#262626] bg-[#111111] text-[#8E8E8E]">
            <tr>
              <th className="py-3 px-4 font-normal">Started</th>
              <th className="py-3 px-4 font-normal">Trigger</th>
              <th className="py-3 px-4 font-normal">Status</th>
              <th className="py-3 px-4 font-normal text-right">Scanned</th>
              <th className="py-3 px-4 font-normal text-right">New</th>
              <th className="py-3 px-4 font-normal text-right">Updated</th>
              <th className="py-3 px-4 font-normal text-right">Missing</th>
              <th className="py-3 px-4 font-normal text-right">Errors</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1A1A1A] font-mono tabular-nums">
            {jobs.map((job) => (
              <tr key={job.id} className="hover:bg-[#121212]">
                <td className="py-3 px-4 text-[#D6D6D6] whitespace-nowrap">{formatDate(job.startedAt, true)}</td>
                <td className="py-3 px-4 text-[#999999]">{job.trigger}</td>
                <td className="py-3 px-4 text-[#F2F2F2]">
                  <div>{job.status}</div>
                  {job.errorMessage && (
                    <div className="mt-1 font-sans text-[11px] text-[#E5A3A3] max-w-xs break-words">
                      {job.errorMessage}
                    </div>
                  )}
                </td>
                <td className="py-3 px-4 text-right text-[#D6D6D6]">{job.scannedCount}</td>
                <td className="py-3 px-4 text-right text-[#D6D6D6]">{job.newCount}</td>
                <td className="py-3 px-4 text-right text-[#D6D6D6]">{job.updatedCount}</td>
                <td className="py-3 px-4 text-right text-[#D6D6D6]">{job.missingCount}</td>
                <td className="py-3 px-4 text-right text-[#999999]">{job.errorCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// SETTINGS
// ---------------------------------------------------------------------------
export function AdminSettings() {
  const [config, setConfig] = useState<SiteConfig | null>(null);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiFetch<{ config: SiteConfig }>('/api/site-config'),
      apiFetch<{ logs: AuditLog[] }>('/api/logs'),
    ]).then(([c, l]) => {
      setConfig(c.config);
      setLogs(l.logs);
    });
  }, []);

  if (!config) return <p className="text-xs text-[#8E8E8E]">Loading settings...</p>;

  const saveSettings = async () => {
    setError(null);
    await apiFetch('/api/site-config', {
      method: 'PATCH',
      body: JSON.stringify({
        scanRootLabel: config.scanRootLabel,
        scanCron: config.scanCron,
        webpQuality: Number(config.webpQuality),
        backupRetention: Number(config.backupRetention),
      }),
    });
    setNotice('System settings saved.');
    setTimeout(() => setNotice(null), 3000);
  };

  const changePassword = async () => {
    setError(null);
    setNotice(null);
    try {
      await apiFetch('/api/auth/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setNotice('Administrator password updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password.');
    }
  };

  return (
    <div className="space-y-10 animate-fade-rise max-w-6xl">
      <div className="border-b border-[#262626] pb-5">
        <h1 className="font-editorial text-3xl sm:text-4xl font-normal text-[#F2F2F2]">Settings</h1>
        <p className="mt-1 text-xs text-[#999999]">Scanner schedule, WebP image cache quality, and administrator security.</p>
      </div>

      {notice && <p className="text-xs text-[#F2F2F2] border border-[#333333] bg-[#141414] px-4 py-2.5">{notice}</p>}
      {error && <p className="text-xs text-[#E5A3A3] border border-[#4A2525] bg-[#1C1111] px-4 py-2.5">{error}</p>}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 text-xs">
        <div>
          <label className="block text-[#8E8E8E] mb-1.5">NAS Scan Root Label</label>
          <input
            type="text"
            value={config.scanRootLabel}
            onChange={(e) => setConfig({ ...config, scanRootLabel: e.target.value })}
            className="w-full h-10 px-3 bg-[#111111] border border-[#262626] font-mono text-[#F2F2F2] focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-[#8E8E8E] mb-1.5">Daily Scan Cron</label>
          <input
            type="text"
            value={config.scanCron}
            onChange={(e) => setConfig({ ...config, scanCron: e.target.value })}
            className="w-full h-10 px-3 bg-[#111111] border border-[#262626] font-mono text-[#F2F2F2] focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-[#8E8E8E] mb-1.5">WebP Output Quality (50–100)</label>
          <input
            type="number"
            min={50}
            max={100}
            value={config.webpQuality}
            onChange={(e) => setConfig({ ...config, webpQuality: Number(e.target.value) })}
            className="w-full h-10 px-3 bg-[#111111] border border-[#262626] font-mono text-[#F2F2F2] tabular-nums focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-[#8E8E8E] mb-1.5">Backup Retention (Snapshots)</label>
          <input
            type="number"
            min={3}
            max={90}
            value={config.backupRetention}
            onChange={(e) => setConfig({ ...config, backupRetention: Number(e.target.value) })}
            className="w-full h-10 px-3 bg-[#111111] border border-[#262626] font-mono text-[#F2F2F2] tabular-nums focus:outline-none"
          />
        </div>
        <div className="sm:col-span-2">
          <p className="text-[#8E8E8E] mb-2">Supported Extensions</p>
          <p className="font-mono text-[11px] text-[#CCCCCC]">
            {config.supportedExtensions.join(' · ')}
          </p>
        </div>
        <div className="sm:col-span-2">
          <button
            type="button"
            onClick={saveSettings}
            className="px-5 py-2.5 bg-[#F2F2F2] text-[#0A0A0A] text-xs font-semibold hover:bg-white cursor-pointer"
          >
            Save System Settings
          </button>
        </div>
      </div>

      {/* Password Change */}
      <div className="border-t border-[#262626] pt-8 space-y-4 text-xs">
        <h2 className="text-sm font-medium text-[#F2F2F2]">Change Administrator Password</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-xl">
          <input
            type="password"
            placeholder="Current password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="h-10 px-3 bg-[#111111] border border-[#262626] text-[#F2F2F2] focus:outline-none"
          />
          <input
            type="password"
            placeholder="New password (min 8 chars)"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="h-10 px-3 bg-[#111111] border border-[#262626] text-[#F2F2F2] focus:outline-none"
          />
        </div>
        <button
          type="button"
          onClick={changePassword}
          className="px-4 py-2 border border-[#444444] text-[#F2F2F2] hover:border-[#F2F2F2] cursor-pointer"
        >
          Update Password
        </button>
      </div>

      {/* Audit Logs */}
      <div className="border-t border-[#262626] pt-8 space-y-4">
        <h2 className="text-sm font-medium text-[#F2F2F2]">Audit Log</h2>
        <div className="divide-y divide-[#1A1A1A] border border-[#222222] max-h-80 overflow-y-auto">
          {logs.map((log) => (
            <div key={log.id} className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 text-xs">
              <div className="text-[#D6D6D6]">
                <span className="font-mono text-[10px] text-[#999999] mr-2">{log.action}</span>
                <span>{log.detail}</span>
              </div>
              <span className="font-mono text-[10px] text-[#777777] whitespace-nowrap tabular-nums">
                {log.username} · {formatDate(log.createdAt, true)}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// BACKUP
// ---------------------------------------------------------------------------
export function AdminBackup() {
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [creating, setCreating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<BackupRecord | null>(null);

  const load = async () => {
    const res = await apiFetch<{ backups: BackupRecord[] }>('/api/backups');
    setBackups(res.backups);
  };

  useEffect(() => {
    load();
  }, []);

  const createSnapshot = async () => {
    setCreating(true);
    try {
      const rec = await apiFetch<BackupRecord>('/api/backups', { method: 'POST' });
      setNotice(`Backup created: ${rec.fileName}`);
      await load();
    } finally {
      setCreating(false);
    }
  };

  const verify = async (id: string) => {
    const res = await apiFetch<{ verified: boolean }>(`/api/backups/${encodeURIComponent(id)}/verify`, {
      method: 'POST',
    });
    setNotice(res.verified ? 'SHA-256 checksum verified successfully.' : 'Integrity check failed!');
    await load();
  };

  const restore = async () => {
    if (!restoreTarget) return;
    await apiFetch(`/api/backups/${encodeURIComponent(restoreTarget.id)}/restore`, { method: 'POST' });
    setRestoreTarget(null);
    setNotice('Database restored from snapshot. Original NAS files remain untouched.');
    await load();
  };

  const downloadBackup = async (backup: BackupRecord) => {
    const token = getAuthToken();
    const res = await fetch(`/api/backups/${encodeURIComponent(backup.id)}/download`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = backup.fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-8 animate-fade-rise">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#262626] pb-5">
        <div>
          <h1 className="font-editorial text-3xl sm:text-4xl font-normal text-[#F2F2F2]">Backup</h1>
          <p className="mt-1 text-xs text-[#999999]">
            Snapshots store database state, curation, tags, projects, and site settings without duplicating raw NAS photos.
          </p>
        </div>
        <button
          type="button"
          disabled={creating}
          onClick={createSnapshot}
          className="px-5 py-2.5 bg-[#F2F2F2] text-[#0A0A0A] text-xs font-semibold hover:bg-white disabled:opacity-50 cursor-pointer"
        >
          {creating ? 'Creating Snapshot...' : 'Create Backup Now'}
        </button>
      </div>

      {notice && <p className="text-xs text-[#F2F2F2] border border-[#333333] bg-[#141414] px-4 py-2.5">{notice}</p>}

      {backups.length === 0 ? (
        <div className="border border-[#262626] bg-[#0E0E0E] p-16 text-center text-sm text-[#8E8E8E]">
          No database snapshots yet. Create your first snapshot before major curation edits.
        </div>
      ) : (
        <div className="border border-[#262626] divide-y divide-[#1F1F1F] bg-[#0E0E0E]">
          {backups.map((b) => (
            <div key={b.id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs">
              <div className="min-w-0">
                <p className="font-mono text-[#F2F2F2] truncate">{b.fileName}</p>
                <p className="mt-1 font-mono text-[11px] text-[#8E8E8E] tabular-nums">
                  {formatDate(b.createdAt, true)} · {formatBytes(b.sizeBytes)} · {b.photoCount} photos · {b.projectCount} projects · SHA-256: {b.checksum.slice(0, 12)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => verify(b.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#262626] text-[#CCCCCC] hover:border-[#666666] cursor-pointer"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {b.verified ? 'Verified' : 'Verify'}
                </button>
                <button
                  type="button"
                  onClick={() => downloadBackup(b)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#262626] text-[#CCCCCC] hover:border-[#666666] cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </button>
                <button
                  type="button"
                  onClick={() => setRestoreTarget(b)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#333333] text-[#F2F2F2] hover:border-[#F2F2F2] cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Restore
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {restoreTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="w-full max-w-md border border-[#333333] bg-[#0E0E0E] p-6 space-y-5">
            <h2 className="font-editorial text-2xl text-[#F2F2F2]">Confirm Database Restore</h2>
            <p className="text-sm text-[#A5A5A5] leading-relaxed">
              Restore metadata, projects, collections, and website settings from{' '}
              <span className="font-mono text-[#F2F2F2]">{restoreTarget.fileName}</span>? Current administrator credentials will be preserved.
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setRestoreTarget(null)}
                className="px-4 py-2 border border-[#333333] text-xs text-[#CCCCCC] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={restore}
                className="px-4 py-2 bg-[#F2F2F2] text-[#0A0A0A] text-xs font-semibold cursor-pointer"
              >
                Restore Snapshot
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
