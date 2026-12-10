import React, { useState } from 'react';
import {
  Cloud,
  CloudOff,
  KeyRound,
  Laptop,
  Lock,
  Mail,
  ShieldCheck,
  Store,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { isMasterFirebaseConfigured } from '../../lib/firebase';

export const LoginScreen: React.FC = () => {
  const {
    loginWithCredentials,
    openShopCodeSetup,
    currentDeviceLabel,
    masterProjectId,
    boundShopCode,
    clientProjectId,
  } = usePOS();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const performSignIn = async (targetEmail: string, targetPassword: string) => {
    setError(null);
    if (!targetEmail.trim() || !targetPassword.trim()) {
      setError('Enter both your email address and password.');
      return;
    }

    setLoading(true);
    try {
      const result = await loginWithCredentials(targetEmail, targetPassword);
      if (!result.ok) {
        setError(result.error ?? 'Invalid email or password.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await performSignIn(email, password);
  };

  return (
    <main className="min-h-[100dvh] lg:min-h-screen bg-[#F4F6F9] text-[#0F172A] flex flex-col overflow-y-auto">
      {/* Top Bar */}
      <header className="safe-top shrink-0 min-h-14 lg:h-14 bg-white border-b border-slate-200 px-4 lg:px-6 py-2 lg:py-0 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-[#2563EB] flex items-center justify-center text-white shadow-xs">
            <Store className="w-4 h-4 stroke-[2.25]" />
          </div>
          <span className="font-display text-lg font-bold tracking-tight text-slate-900">
            Grafino POS
          </span>
        </div>
        <div className="flex items-center gap-3 lg:gap-4 text-xs font-medium text-slate-600 min-w-0">
          <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 font-mono text-[11px] text-slate-700 shrink-0">
            <Laptop className="w-3.5 h-3.5 text-[#2563EB]" />
            <span>{currentDeviceLabel}</span>
          </div>
          <div className="flex items-center gap-2 min-w-0">
            {isMasterFirebaseConfigured ? (
              <>
                <Cloud className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="truncate">
                  {clientProjectId
                    ? `Shop DB: ${clientProjectId}`
                    : `Master Licensing: ${masterProjectId}`}
                </span>
              </>
            ) : (
              <>
                <CloudOff className="w-4 h-4 text-[#2563EB] shrink-0" />
                <span className="truncate">Local Persistence Ready</span>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Centered Single Card Container */}
      <div className="flex-1 flex items-center justify-center py-6 px-4 pb-safe lg:p-6 overflow-y-auto">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl p-6 sm:p-8">
          {/* Grafino POS Brand Header */}
          <div className="flex flex-col items-center text-center">
            <div className="w-12 h-12 rounded-xl bg-[#2563EB] flex items-center justify-center text-white shadow-sm mb-3">
              <Store className="w-6 h-6 stroke-[2.25]" />
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              Grafino POS
            </h1>
            <p className="mt-1 text-xs text-slate-500">
              Connect a shop terminal or sign in to your account
            </p>
          </div>

          {/* Shop Code Terminal Button */}
          <button
            type="button"
            onClick={openShopCodeSetup}
            className="mt-6 w-full h-11 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-display font-semibold text-sm flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer"
          >
            <KeyRound className="w-4 h-4 shrink-0" />
            <span>
              {boundShopCode
                ? `Open Bound Terminal (${boundShopCode})`
                : 'Connect Shop Terminal (Shop Code)'}
            </span>
          </button>

          {/* Subtle Divider */}
          <div className="my-6 flex items-center gap-3">
            <div className="h-px flex-1 bg-slate-200" />
            <span className="text-xs font-medium text-slate-400">
              or sign in with account
            </span>
            <div className="h-px flex-1 bg-slate-200" />
          </div>

          {/* Sign in to Grafino POS Form */}
          <div className="mb-4">
            <h2 className="font-display text-lg font-bold text-slate-900">
              Sign in to Grafino POS
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Enter your authorized email and password to continue.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="login-email"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Account Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  className="w-full h-11 pl-10 pr-3.5 rounded-lg bg-white border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full h-11 pl-10 pr-3.5 rounded-lg bg-white border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                />
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium leading-relaxed"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white font-display font-semibold text-sm flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{loading ? 'Signing In...' : 'Sign In'}</span>
            </button>
          </form>
        </div>
      </div>
    </main>
  );
};
