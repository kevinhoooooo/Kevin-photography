import { useState, type FormEvent } from 'react';
import { ArrowLeft, Lock } from 'lucide-react';
import { apiFetch, setAuthToken } from '../../lib/api';
import type { AuthStatus } from '../../types';

interface AdminAuthGateProps {
  status: AuthStatus;
  onAuthenticated: (username: string) => void;
  onBackToSite: () => void;
}

export function AdminAuthGate({ status, onAuthenticated, onBackToSite }: AdminAuthGateProps) {
  const [username, setUsername] = useState(status.username || 'admin');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isSetup = status.needsSetup;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (isSetup && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (password.length < (isSetup ? 8 : 1)) {
      setError(isSetup ? 'Password must be at least 8 characters.' : 'Enter your password.');
      return;
    }
    setSubmitting(true);
    try {
      const endpoint = isSetup ? '/api/auth/setup' : '/api/auth/login';
      const data = await apiFetch<{ token: string; username: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      setAuthToken(data.token);
      onAuthenticated(data.username);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0A0A0A] text-[#F2F2F2] flex flex-col justify-between p-6 lg:p-12">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onBackToSite}
          className="inline-flex items-center gap-2 text-xs text-[#999999] hover:text-[#F2F2F2] transition-colors cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Public Website
        </button>
        <span className="text-xs tracking-[0.14em] text-[#8E8E8E]">KEVIN / PHOTOGRAPHY</span>
      </div>

      <div className="mx-auto w-full max-w-md py-12">
        <div className="mb-8">
          <div className="inline-flex h-10 w-10 items-center justify-center border border-[#262626] text-[#F2F2F2] mb-6">
            <Lock className="h-4 w-4" strokeWidth={1.5} />
          </div>
          <h1 className="font-editorial text-4xl font-normal text-[#F2F2F2]">
            {isSetup ? 'Initialize Admin Access' : 'Private Archive Sign In'}
          </h1>
          <p className="mt-3 text-sm text-[#999999] leading-relaxed">
            {isSetup
              ? 'First-run setup. Create your administrator credentials to lock this CMS. Credentials are hashed with scrypt on the server.'
              : 'Sign in to manage NAS synchronization, photo curation, projects, and publication states.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label htmlFor="admin-username" className="block text-xs text-[#999999] mb-2">
              Username
            </label>
            <input
              id="admin-username"
              type="text"
              autoComplete="username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full h-11 px-3.5 bg-[#111111] border border-[#262626] text-sm text-[#F2F2F2] focus:outline-none focus:border-[#F2F2F2] transition-colors"
            />
          </div>

          <div>
            <label htmlFor="admin-password" className="block text-xs text-[#999999] mb-2">
              {isSetup ? 'New Password (min 8 characters)' : 'Password'}
            </label>
            <input
              id="admin-password"
              type="password"
              autoComplete={isSetup ? 'new-password' : 'current-password'}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full h-11 px-3.5 bg-[#111111] border border-[#262626] text-sm text-[#F2F2F2] focus:outline-none focus:border-[#F2F2F2] transition-colors"
            />
          </div>

          {isSetup && (
            <div>
              <label htmlFor="admin-password-confirm" className="block text-xs text-[#999999] mb-2">
                Confirm Password
              </label>
              <input
                id="admin-password-confirm"
                type="password"
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full h-11 px-3.5 bg-[#111111] border border-[#262626] text-sm text-[#F2F2F2] focus:outline-none focus:border-[#F2F2F2] transition-colors"
              />
            </div>
          )}

          {error && (
            <p className="text-xs text-[#E5A3A3] border border-[#4A2525] bg-[#1C1111] px-3.5 py-2.5">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-11 bg-[#F2F2F2] text-[#0A0A0A] text-xs font-semibold tracking-[0.06em] hover:bg-white transition-colors disabled:opacity-50 cursor-pointer"
          >
            {submitting
              ? isSetup
                ? 'Initializing...'
                : 'Signing in...'
              : isSetup
                ? 'Claim Admin Account'
                : 'Sign In'}
          </button>
        </form>
      </div>

      <p className="text-xs text-[#707070]">
        {status.envOverride
          ? 'Administrator password is managed by server environment configuration.'
          : 'Session tokens stay in memory only and expire after 24 hours.'}
      </p>
    </div>
  );
}
