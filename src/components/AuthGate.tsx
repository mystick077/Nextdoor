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
    <div className="min-h-screen bg-[#f6f5f0] dark:bg-[#0c1210] text-slate-900 dark:text-slate-100 flex items-center justify-center p-4 sm:p-8">
      <div className="w-full max-w-4xl bg-white dark:bg-[#111916] border border-stone-200 dark:border-slate-800 rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* Left Architectural Studio Panel */}
        <div className="lg:col-span-5 relative min-h-[220px] lg:min-h-[540px] flex flex-col justify-between p-7 text-white overflow-hidden bg-[#143628]">
          <img
            src="/src/assets/images/surrey_oak_garden_design_1796382769506.jpg"
            alt="Surrey OAK Landscapes garden terrace"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#091a13]/95 via-[#091a13]/55 to-[#091a13]/40"
          />

          <div className="relative z-10 flex items-center gap-3">
            <img
              src="/src/assets/images/surrey_oak_logo_1796382768769.jpg"
              alt="Surrey OAK Landscapes"
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-lg object-cover border border-white/20 shrink-0"
            />
            <div>
              <div className="text-base font-bold tracking-tight text-white">Surrey OAK Landscapes</div>
              <div className="text-xs text-stone-200/90">Nextdoor Marketing Workspace</div>
            </div>
          </div>

          <div className="relative z-10 space-y-2.5 pt-8">
            <h2 className="text-xl font-semibold leading-snug text-white">
              Bespoke garden design &amp; local community publishing
            </h2>
            <p className="text-xs text-stone-200/90 leading-relaxed">
              Manage Knowledge Base content, Nextdoor neighbourhood posts, approvals, and local Surrey enquiries from one workspace.
            </p>
            <div className="pt-2 border-t border-white/15 text-[11px] text-stone-300 space-y-0.5">
              <div>QUATRO HOUSE, Frimley Rd, Camberley GU16 7ER</div>
              <div className="font-mono tabular-nums text-stone-200">07356 220249 · surreyoaklandscapes.co.uk</div>
            </div>
          </div>
        </div>

        {/* Right Authentication Form */}
        <div className="lg:col-span-7 p-7 sm:p-10 flex flex-col justify-center">
          <div className="mb-6 pb-5 border-b border-stone-200/80 dark:border-slate-800">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#144530] dark:text-emerald-400 mb-1.5">
              {requiresSetup ? <ShieldCheck className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
              <span>{requiresSetup ? 'Initialise Super Administrator Access' : 'Team Workspace Sign-In'}</span>
            </div>
            <h1 className="text-xl font-semibold text-slate-900 dark:text-white tracking-tight">
              {requiresSetup ? 'Claim Administrator Account' : 'Sign in to Surrey OAK Landscapes'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
              {requiresSetup
                ? 'Set up the Super Administrator account to unlock the workspace. Setup locks automatically once completed.'
                : hasEnvPasscode
                  ? 'Enter your administrator email and configured workspace passcode to continue.'
                  : 'Enter your Surrey OAK Landscapes work email and password.'}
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
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-50/50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 surface-transition focus:bg-white dark:focus:bg-slate-950"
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
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-50/50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 surface-transition focus:bg-white dark:focus:bg-slate-950"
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
                  className="w-full pl-3.5 pr-10 py-2.5 text-sm rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-50/50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 surface-transition focus:bg-white dark:focus:bg-slate-950"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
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
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-stone-200 dark:border-slate-700 bg-stone-50/50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 surface-transition focus:bg-white dark:focus:bg-slate-950"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full mt-2 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#144530] hover:bg-[#1a583d] disabled:opacity-60 rounded-lg surface-transition whitespace-nowrap"
            >
              <span>{submitting ? 'Verifying...' : requiresSetup ? 'Claim Admin Access & Continue' : 'Sign In'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
