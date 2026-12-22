import { useEffect, useState } from 'react';
import { AdminAuthGate } from './components/admin/AdminAuthGate';
import { AdminShell } from './components/admin/AdminShell';
import { PublicSite, type PublicRoute } from './components/public/PublicSite';
import { apiFetch } from './lib/api';
import type { AuthStatus } from './types';

export default function App() {
  const [surface, setSurface] = useState<'public' | 'admin'>(() =>
    window.location.pathname.startsWith('/admin') ? 'admin' : 'public'
  );
  const [publicRoute, setPublicRoute] = useState<PublicRoute>({ view: 'home' });
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [adminUser, setAdminUser] = useState<string | null>(null);

  const refreshAuth = async () => {
    try {
      const status = await apiFetch<AuthStatus>('/api/auth/status');
      setAuthStatus(status);
      if (status.authenticated && status.username) {
        setAdminUser(status.username);
      } else {
        setAdminUser(null);
      }
    } catch {
      setAuthStatus({ authenticated: false, needsSetup: false, username: null, envOverride: false });
    }
  };

  useEffect(() => {
    const onPop = () => {
      setSurface(window.location.pathname.startsWith('/admin') ? 'admin' : 'public');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (surface === 'admin') {
      refreshAuth();
    }
  }, [surface]);

  const openAdmin = () => {
    window.history.pushState({}, '', '/admin');
    setSurface('admin');
  };

  const exitToSite = () => {
    window.history.pushState({}, '', '/');
    setSurface('public');
  };

  if (surface === 'admin') {
    if (!authStatus) {
      return (
        <div className="min-h-screen bg-[#0A0A0A] text-[#999999] flex items-center justify-center text-xs">
          Loading archive console...
        </div>
      );
    }
    if (!adminUser) {
      return (
        <AdminAuthGate
          status={authStatus}
          onAuthenticated={(username) => {
            setAdminUser(username);
            setAuthStatus({ ...authStatus, authenticated: true, needsSetup: false, username });
          }}
          onBackToSite={exitToSite}
        />
      );
    }
    return (
      <AdminShell
        username={adminUser}
        onExitToSite={exitToSite}
        onLogout={() => {
          setAdminUser(null);
          refreshAuth();
        }}
      />
    );
  }

  return (
    <PublicSite
      route={publicRoute}
      onNavigate={setPublicRoute}
      onOpenAdmin={openAdmin}
    />
  );
}
