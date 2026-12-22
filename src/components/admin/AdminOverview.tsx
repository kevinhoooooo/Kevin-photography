import { useEffect, useState } from 'react';
import { AlertTriangle, FolderCheck, HardDrive, RefreshCw } from 'lucide-react';
import { apiFetch, formatBytes, formatDate } from '../../lib/api';
import type { AuditLog, OverviewStats } from '../../types';

interface AdminOverviewProps {
  onNavigateTab: (tab: string, preset?: Record<string, string>) => void;
}

export function AdminOverview({ onNavigateTab }: AdminOverviewProps) {
  const [stats, setStats] = useState<OverviewStats | null>(null);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<{ stats: OverviewStats; recentLogs: AuditLog[] }>('/api/overview');
      setStats(data.stats);
      setLogs(data.recentLogs);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const triggerScan = async () => {
    setScanning(true);
    setNotice(null);
    try {
      const res = await apiFetch<{ job: { status: string; scannedCount: number; newCount: number; missingCount: number } }>(
        '/api/sync/scan',
        { method: 'POST' }
      );
      setNotice(
        res.job.status === 'RUNNING'
          ? 'Scan started in the background. You can keep browsing or open NAS Sync to follow live progress.'
          : `Scan status: ${res.job.status} · ${res.job.scannedCount} inspected · ${res.job.newCount} new · ${res.job.missingCount} missing`
      );
      await load();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Scan failed.');
    } finally {
      setScanning(false);
    }
  };

  if (loading && !stats) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-[#262626]">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-[#0E0E0E] animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (!stats) return null;

  const metricCells = [
    { label: 'Total Photos', value: stats.totalPhotos, note: `${stats.archivedPhotos} archived` },
    { label: 'Published Photos', value: stats.publishedPhotos, note: 'Visible on public site' },
    { label: 'Pending Review', value: stats.newPhotos + stats.selectedPhotos, note: `${stats.selectedPhotos} selected · ${stats.newPhotos} new` },
    { label: 'Missing Files', value: stats.missingPhotos, note: 'Preserved in database' },
    { label: 'Published Projects', value: stats.publishedProjects, note: `${stats.totalProjects} total projects` },
    { label: 'Collections', value: stats.publishedCollections, note: `${stats.totalCollections} total collections` },
    { label: 'Archive Volume', value: formatBytes(stats.sourceBytes), note: 'Read-only source files' },
    { label: 'Web Cache & Backups', value: formatBytes(stats.cacheBytes), note: `${stats.backupCount} snapshots saved` },
  ];

  return (
    <div className="space-y-10 animate-fade-rise">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#262626] pb-6">
        <div>
          <h1 className="font-editorial text-3xl sm:text-4xl font-normal text-[#F2F2F2]">Overview</h1>
          <p className="mt-1.5 text-sm text-[#999999]">
            Live database metrics from the read-only NAS photography archive.
          </p>
        </div>
        <button
          type="button"
          onClick={triggerScan}
          disabled={scanning}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#F2F2F2] text-[#0A0A0A] text-xs font-semibold tracking-[0.04em] hover:bg-white transition-colors disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${scanning ? 'animate-spin' : ''}`} />
          {scanning ? 'Scanning NAS...' : 'Start NAS Scan'}
        </button>
      </div>

      {notice && (
        <p className="text-xs text-[#D6D6D6] border border-[#333333] bg-[#141414] px-4 py-3 font-mono tabular-nums">
          {notice}
        </p>
      )}

      {/* Flat Hairline Metrics Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-[#262626] bg-[#262626] gap-px">
        {metricCells.map((cell) => (
          <div key={cell.label} className="bg-[#0E0E0E] p-6">
            <p className="text-xs text-[#999999]">{cell.label}</p>
            <p className="mt-3 font-mono text-2xl sm:text-3xl font-medium text-[#F2F2F2] tabular-nums">
              {cell.value}
            </p>
            <p className="mt-2 text-xs text-[#777777]">{cell.note}</p>
          </div>
        ))}
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <button
          type="button"
          onClick={() => onNavigateTab('library', { status: 'SELECTED' })}
          className="text-left border border-[#262626] bg-[#0E0E0E] hover:border-[#666666] p-6 transition-colors cursor-pointer"
        >
          <FolderCheck className="h-4 w-4 text-[#CCCCCC] mb-4" strokeWidth={1.5} />
          <p className="text-sm font-medium text-[#F2F2F2]">Review Pending Photos</p>
          <p className="mt-1 text-xs text-[#999999]">
            Inspect selected and newly discovered frames before publishing.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('library', { status: 'PUBLISHED' })}
          className="text-left border border-[#262626] bg-[#0E0E0E] hover:border-[#666666] p-6 transition-colors cursor-pointer"
        >
          <HardDrive className="h-4 w-4 text-[#CCCCCC] mb-4" strokeWidth={1.5} />
          <p className="text-sm font-medium text-[#F2F2F2]">Manage Published Works</p>
          <p className="mt-1 text-xs text-[#999999]">
            Adjust captions, project membership, or unpublish from public view.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('library', { status: 'MISSING' })}
          className="text-left border border-[#262626] bg-[#0E0E0E] hover:border-[#666666] p-6 transition-colors cursor-pointer"
        >
          <AlertTriangle className="h-4 w-4 text-[#CCCCCC] mb-4" strokeWidth={1.5} />
          <p className="text-sm font-medium text-[#F2F2F2]">Inspect Missing Files</p>
          <p className="mt-1 text-xs text-[#999999]">
            {stats.missingPhotos === 0
              ? 'All indexed photographs match files on disk.'
              : `${stats.missingPhotos} record(s) require relocation or rescan.`}
          </p>
        </button>
      </div>

      {/* Latest Scan & Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-5 border-t border-[#262626] pt-6">
          <div className="flex items-baseline justify-between mb-5">
            <h2 className="text-sm font-medium text-[#F2F2F2]">Latest Scan</h2>
            <button
              type="button"
              onClick={() => onNavigateTab('sync')}
              className="text-xs text-[#999999] hover:text-[#F2F2F2] cursor-pointer"
            >
              Open NAS Sync
            </button>
          </div>
          {stats.lastScan ? (
            <dl className="space-y-3 text-xs">
              <div className="flex justify-between border-b border-[#1A1A1A] pb-2.5">
                <dt className="text-[#999999]">Status</dt>
                <dd className="font-mono text-[#F2F2F2]">{stats.lastScan.status}</dd>
              </div>
              <div className="flex justify-between border-b border-[#1A1A1A] pb-2.5">
                <dt className="text-[#999999]">Completed</dt>
                <dd className="font-mono text-[#D6D6D6] tabular-nums">
                  {formatDate(stats.lastScan.finishedAt || stats.lastScan.startedAt, true)}
                </dd>
              </div>
              <div className="flex justify-between border-b border-[#1A1A1A] pb-2.5">
                <dt className="text-[#999999]">Scanned</dt>
                <dd className="font-mono text-[#D6D6D6] tabular-nums">{stats.lastScan.scannedCount}</dd>
              </div>
              <div className="flex justify-between border-b border-[#1A1A1A] pb-2.5">
                <dt className="text-[#999999]">New / Updated / Missing</dt>
                <dd className="font-mono text-[#D6D6D6] tabular-nums">
                  {stats.lastScan.newCount} / {stats.lastScan.updatedCount} / {stats.lastScan.missingCount}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="text-xs text-[#999999]">No scans recorded yet.</p>
          )}
        </div>

        <div className="lg:col-span-7 border-t border-[#262626] pt-6">
          <h2 className="text-sm font-medium text-[#F2F2F2] mb-5">Recent Audit Log</h2>
          <div className="divide-y divide-[#1A1A1A]">
            {logs.slice(0, 6).map((log) => (
              <div key={log.id} className="py-3 flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
                <div className="text-xs text-[#D6D6D6]">
                  <span className="font-mono text-[11px] text-[#999999] mr-2">{log.action}</span>
                  <span>{log.detail}</span>
                </div>
                <span className="font-mono text-[11px] text-[#777777] whitespace-nowrap tabular-nums">
                  {formatDate(log.createdAt, true)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
