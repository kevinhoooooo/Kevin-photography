import { useState } from 'react';
import {
  Archive,
  FolderOpen,
  Globe,
  HardDrive,
  Images,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  X,
  ArrowUpRight,
} from 'lucide-react';
import { apiFetch, setAuthToken } from '../../lib/api';
import { AdminLibrary } from './AdminLibrary';
import { AdminOverview } from './AdminOverview';
import { AdminProjectsCollections } from './AdminProjectsCollections';
import { AdminBackup, AdminSettings, AdminSync, AdminWebsite } from './AdminSystemViews';

export type AdminTab =
  | 'overview'
  | 'library'
  | 'projects'
  | 'collections'
  | 'website'
  | 'sync'
  | 'settings'
  | 'backup';

interface AdminShellProps {
  username: string;
  onExitToSite: () => void;
  onLogout: () => void;
}

const NAV_GROUPS: Array<{
  title: string;
  items: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard }>;
}> = [
  {
    title: 'Overview',
    items: [{ id: 'overview', label: 'Overview', icon: LayoutDashboard }],
  },
  {
    title: 'Content',
    items: [
      { id: 'library', label: 'Library', icon: Images },
      { id: 'projects', label: 'Projects', icon: FolderOpen },
      { id: 'collections', label: 'Collections', icon: Layers },
      { id: 'website', label: 'Website', icon: Globe },
    ],
  },
  {
    title: 'System',
    items: [
      { id: 'sync', label: 'NAS Sync', icon: HardDrive },
      { id: 'settings', label: 'Settings', icon: Settings },
      { id: 'backup', label: 'Backup', icon: Archive },
    ],
  },
];

export function AdminShell({ username, onExitToSite, onLogout }: AdminShellProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [libraryPresetStatus, setLibraryPresetStatus] = useState<string>('');
  const [drawerOpen, setDrawerOpen] = useState(false);

  const navigateTab = (tab: string, preset?: Record<string, string>) => {
    if (tab === 'library') {
      setLibraryPresetStatus(preset?.status || '');
    }
    setActiveTab(tab as AdminTab);
    setDrawerOpen(false);
  };

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    onLogout();
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col justify-between bg-[#0B0B0B] border-r border-[#1E1E1E]">
      <div>
        <div className="h-16 px-6 flex items-center justify-between border-b border-[#1E1E1E]">
          <span className="text-xs font-semibold tracking-[0.14em] text-[#F2F2F2] whitespace-nowrap">
            KEVIN / CMS
          </span>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            className="lg:hidden text-[#999999] hover:text-[#F2F2F2] cursor-pointer"
            aria-label="Close sidebar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="p-4 space-y-6">
          {NAV_GROUPS.map((group) => (
            <div key={group.title}>
              <p className="px-3 mb-2 text-[11px] tracking-[0.06em] text-[#6E6E6E]">
                {group.title}
              </p>
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigateTab(item.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2 text-xs transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#181818] text-[#F2F2F2] font-medium'
                          : 'text-[#999999] hover:text-[#F2F2F2] hover:bg-[#121212]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.6} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </div>

      <div className="p-4 border-t border-[#1E1E1E] space-y-2 text-xs">
        <button
          type="button"
          onClick={onExitToSite}
          className="w-full flex items-center justify-between px-3 py-2 text-[#CCCCCC] hover:text-[#F2F2F2] hover:bg-[#141414] cursor-pointer"
        >
          <span>View Public Site</span>
          <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
        <div className="flex items-center justify-between px-3 py-2 text-[#777777]">
          <span className="font-mono text-[11px] truncate">{username}</span>
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1 text-[#999999] hover:text-[#F2F2F2] cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        </div>
      </div>
    </div>
  );

  const isSplitPaneTab = activeTab === 'library' || activeTab === 'projects' || activeTab === 'collections';

  return (
    <div className="min-h-screen bg-[#0A0A0A] text-[#F2F2F2] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-52 2xl:w-60 shrink-0 sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-64 h-full">{renderSidebarContent()}</div>
          <div className="flex-1 bg-black/70" onClick={() => setDrawerOpen(false)} />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 shrink-0 border-b border-[#1E1E1E] bg-[#0A0A0A]/95 backdrop-blur-md px-5 lg:px-7 flex items-center justify-between sticky top-0 z-30">
          <div className="flex items-center gap-3 text-xs text-[#999999]">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open menu"
              className="lg:hidden h-9 w-9 flex items-center justify-center text-[#F2F2F2] cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>
            <span>Admin</span>
            <span aria-hidden="true">/</span>
            <span className="text-[#F2F2F2] capitalize">{activeTab === 'sync' ? 'NAS Sync' : activeTab}</span>
          </div>
          <button
            type="button"
            onClick={onExitToSite}
            className="text-xs text-[#999999] hover:text-[#F2F2F2] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Public Website
          </button>
        </header>

        <main
          className={
            isSplitPaneTab
              ? 'flex-1 w-full p-4 lg:p-5 xl:h-[calc(100vh-3.5rem)] xl:overflow-hidden flex flex-col min-h-0'
              : 'flex-1 w-full p-5 lg:p-8 xl:p-10'
          }
        >
          {activeTab === 'overview' && <AdminOverview onNavigateTab={navigateTab} />}
          {activeTab === 'library' && <AdminLibrary key={libraryPresetStatus} initialStatus={libraryPresetStatus} />}
          {activeTab === 'projects' && <AdminProjectsCollections mode="projects" />}
          {activeTab === 'collections' && <AdminProjectsCollections mode="collections" />}
          {activeTab === 'website' && <AdminWebsite />}
          {activeTab === 'sync' && <AdminSync />}
          {activeTab === 'settings' && <AdminSettings />}
          {activeTab === 'backup' && <AdminBackup />}
        </main>
      </div>
    </div>
  );
}
