import React, { useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudOff,
  KeyRound,
  Laptop,
  Lock,
  Mail,
  ShieldCheck,
  Store,
  UserCheck,
  Users,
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

      {/* Main Split Container */}
      <div className="flex-1 flex items-start lg:items-center justify-center py-4 px-4 pb-safe lg:p-6 overflow-y-auto">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xl">
          {/* Left Panel: Shop Code Terminal Setup */}
          <section className="lg:col-span-5 bg-slate-50 p-5 lg:p-7 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-slate-200">
            <div>
              <div className="w-10 h-10 rounded-lg bg-[#EFF6FF] border border-[#2563EB]/20 flex items-center justify-center text-[#2563EB] mb-4">
                <Users className="w-5 h-5" />
              </div>
              <h1 className="font-display text-xl font-bold tracking-tight text-slate-900">
                Firebase POS
              </h1>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                Connect your shopkeeper terminal using your assigned Shop Code, or sign in with your
                authorized account credentials.
              </p>

              <button
                type="button"
                onClick={openShopCodeSetup}
                className="mt-5 w-full h-11 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-display font-semibold text-xs flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                <span>
                  {boundShopCode
                    ? `Open Bound Terminal (${boundShopCode})`
                    : 'Connect Shop Terminal (Shop Code)'}
                </span>
              </button>

              <div className="mt-6 space-y-3 text-xs text-slate-600">
                <div className="flex items-start gap-2.5 p-3 rounded-lg bg-white border border-slate-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-slate-800">Shop Code Terminal Binding</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Link each checkout terminal to your branch, cash register, and shop database.
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-2.5 p-3 rounded-lg bg-white border border-slate-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-slate-800">Isolated Firebase Data</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Products, invoices, Udhar ledger, and logos stay securely in your Firebase
                      project.
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-2.5 p-3 rounded-lg bg-white border border-slate-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-slate-800">Role-Based POS Security</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Separate permissions for Owners, Admins, Managers, and single-device Cashiers.
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-5 pt-4 border-t border-slate-200 text-[11px] text-slate-500">
              Need a Shop Code or staff account? Contact your Grafino POS administrator.
            </div>
          </section>

          {/* Right Panel: Unified Email & Password Sign In */}
          <section className="lg:col-span-7 p-5 lg:p-8 flex flex-col justify-center">
            <div className="mb-6">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] mb-1">
                <UserCheck className="w-4 h-4" />
                <span>Unified Account Login</span>
              </div>
              <h2 className="font-display text-2xl font-bold text-slate-900">
                Sign in to Grafino POS
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                Sign in as Super Admin, Store Owner, Admin, Manager, or Cashier.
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

            <div className="mt-6 p-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed space-y-1">
              <div>
                <strong className="text-slate-800">Role Hierarchy:</strong> Super Admin provisions
                stores with custom quotas and assigns each store&apos;s sole <strong>Owner</strong>{' '}
                account.
              </div>
              <div>
                <strong className="text-slate-800">Counter &amp; Device Policy:</strong>{' '}
                <strong>1 Counter = 1 Cashier</strong>, and each Cashier account is restricted to{' '}
                <strong>1 active device login</strong> at a time.
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
};
