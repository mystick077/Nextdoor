import React, { useState } from 'react';
import { Lock, ShieldCheck, ArrowRight, Eye, EyeOff } from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api';
import type { TeamMember } from '../types';

interface AuthGateProps {
  requiresSetup: boolean;
  hasEnvPasscode: boolean;
  defaultAdminName: string;
  defaultAdminEmail: string;
  onAuthenticated: (user: TeamMember) => void;
}

export function AuthGate({
  requiresSetup,
  hasEnvPasscode,
  defaultAdminName,
  defaultAdminEmail,
  onAuthenticated,
}: AuthGateProps) {
  const [name, setName] = useState(defaultAdminName);
  const [email, setEmail] = useState(requiresSetup ? defaultAdminEmail : '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (requiresSetup) {
      if (password.trim().length < 6) {
        setError('Please enter a password with at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = requiresSetup ? '/api/auth/bootstrap' : '/api/auth/login';
      const payload = requiresSetup ? { name, email, password } : { email, password };
      const res = await apiFetch<{ token: string; user: TeamMember }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to authenticate');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8">
        <div className="flex items-center gap-3 mb-6">
          <img
            src="/src/assets/images/surrey_oak_logo_1796382768769.jpg"
            alt="Surrey OAK Landscapes"
            referrerPolicy="no-referrer"
            className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
          />
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">Surrey OAK Landscapes</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">Nextdoor Automation — Surrey, UK</p>
          </div>
        </div>

        <div className="mb-6 pb-5 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400 mb-1">
            {requiresSetup ? <ShieldCheck className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
            <span>{requiresSetup ? 'Initialise Super Administrator Access' : 'Sign in to Workspace'}</span>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            {requiresSetup
              ? 'Claim the Super Administrator account for Surrey OAK Landscapes. This locks setup once complete.'
              : hasEnvPasscode
                ? 'Enter your administrator email and configured workspace passcode to continue.'
                : 'Enter your Surrey OAK Landscapes team email and workspace password.'}
          </p>
        </div>

        {error && (
          <div className="mb-4 px-3.5 py-2.5 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {requiresSetup && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Full Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Work Email
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@surreyoaklandscapes.co.uk"
              required
              className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              {requiresSetup ? 'Create Workspace Password' : 'Password'}
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={requiresSetup ? 'Minimum 6 characters' : 'Enter your password'}
                required
                className="w-full pl-3.5 pr-10 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {requiresSetup && (
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Confirm Password
              </label>
              <input
                type={showPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                required
                className="w-full px-3.5 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600/30 focus:border-emerald-600"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full mt-2 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
          >
            <span>{submitting ? 'Verifying...' : requiresSetup ? 'Claim Admin Access & Continue' : 'Sign In'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
