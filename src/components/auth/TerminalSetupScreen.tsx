import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Cloud,
  KeyRound,
  Laptop,
  Loader2,
  LogOut,
  MessageCircle,
  Monitor,
  RefreshCw,
  ShieldCheck,
  Store,
  WifiOff,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { isShopTrialExpired } from '../../lib/firebase';
import { GrafinoAIStatusCard } from '../ai/GrafinoAIStatusCard';

function buildTrialRenewalWhatsAppUrl(phone: string | undefined, shopCode: string): string {
  let digits = String(phone || '+923001234567').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('03')) digits = `92${digits.slice(1)}`;
  else if (digits.length === 10 && digits.startsWith('3')) digits = `92${digits}`;
  const text = `Salam, mera Grafino POS 7-Day Trial (Shop Code: ${shopCode}) khatam ho gaya hai. Full license activate karwana hai.`;
  return digits
    ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
    : `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export const TerminalSetupScreen: React.FC = () => {
  const {
    branches,
    activeBranch,
    activeRegister,
    openingFloat,
    selectTerminal,
    logoutCompletely,
    adminEmail,
    boundShopCode,
    boundShop,
    clientProjectId,
    currentDeviceId,
    currentDeviceLabel,
    isOnline,
    licenseVerifying,
    bindTerminalWithShopCode,
    unbindTerminalShop,
  } = usePOS();

  const [shopCodeInput, setShopCodeInput] = useState(boundShopCode ?? '');
  const [bindError, setBindError] = useState<string | null>(null);
  const [expiredTrialShop, setExpiredTrialShop] = useState<{
    code: string;
    name: string;
    supportWhatsApp?: string;
  } | null>(null);
  const [showShopCodeStep, setShowShopCodeStep] = useState<boolean>(() => !boundShopCode);

  const [selectedBranchId, setSelectedBranchId] = useState(activeBranch.id);
  const currentBranch = branches.find((b) => b.id === selectedBranchId) ?? branches[0];
  const [selectedRegisterId, setSelectedRegisterId] = useState(
    currentBranch.registers.some((r) => r.id === activeRegister.id)
      ? activeRegister.id
      : currentBranch.registers[0]?.id ?? 'reg-c1'
  );
  const [floatInput, setFloatInput] = useState(openingFloat.toFixed(2));

  useEffect(() => {
    if (boundShopCode) {
      setShowShopCodeStep(false);
    } else {
      setShowShopCodeStep(true);
    }
  }, [boundShopCode]);

  useEffect(() => {
    const validBranch = branches.find((b) => b.id === selectedBranchId) ?? branches[0];
    if (validBranch && validBranch.id !== selectedBranchId) {
      setSelectedBranchId(validBranch.id);
    }
    if (
      validBranch &&
      validBranch.registers.length > 0 &&
      !validBranch.registers.some((r) => r.id === selectedRegisterId)
    ) {
      setSelectedRegisterId(validBranch.registers[0].id);
    }
  }, [branches, selectedBranchId, selectedRegisterId]);

  const handleBranchChange = (branchId: string) => {
    setSelectedBranchId(branchId);
    const nextBranch = branches.find((b) => b.id === branchId);
    if (nextBranch && nextBranch.registers[0]) {
      setSelectedRegisterId(nextBranch.registers[0].id);
    }
  };

  const handleBindShopCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setBindError(null);
    if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setBindError(
        'Internet connection required to verify license and register this terminal for the first time.'
      );
      return;
    }
    const cleaned = shopCodeInput.trim().toUpperCase();
    if (!cleaned) {
      setBindError('Enter your Shop Code (for example: SHOP-101).');
      return;
    }
    const res = await bindTerminalWithShopCode(cleaned);
    if (!res.ok) {
      if (res.trialExpired) {
        setExpiredTrialShop({
          code: res.shop?.shopCode || res.shop?.code || cleaned,
          name: res.shop?.name || cleaned,
          supportWhatsApp: res.shop?.supportWhatsApp,
        });
        return;
      }
      const rawError = res.error ?? '';
      const isPermissionDenied = /permission-denied|Missing or insufficient permissions/i.test(
        rawError
      );
      const isNetworkError =
        (typeof navigator !== 'undefined' && !navigator.onLine) ||
        /unavailable|network-request-failed|failed to fetch|offline/i.test(rawError);

      if (isPermissionDenied) {
        setBindError(
          'License registration blocked by Master Firebase rules (permission-denied). Please contact POS Administrator.'
        );
      } else if (isNetworkError) {
        setBindError(
          'Internet connection required to verify license and register this terminal. Please check your connection and try again.'
        );
      } else {
        setBindError(rawError || 'Could not connect terminal with this Shop Code.');
      }
      return;
    }
    setExpiredTrialShop(null);
    setShowShopCodeStep(false);
  };

  const activeTrialLock =
    expiredTrialShop ||
    (boundShop && isShopTrialExpired(boundShop)
      ? {
          code: boundShopCode || boundShop.shopCode || boundShop.code,
          name: boundShop.name,
          supportWhatsApp: boundShop.supportWhatsApp,
        }
      : null);

  const handleContinue = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedFloat = Number.parseFloat(floatInput);
    selectTerminal(
      selectedBranchId,
      selectedRegisterId,
      Number.isNaN(parsedFloat) ? 0 : Math.max(0, parsedFloat)
    );
  };

  return (
    <main className="min-h-[100dvh] lg:min-h-screen bg-[#F4F6F9] text-[#0F172A] flex flex-col overflow-y-auto">
      <header className="safe-top shrink-0 min-h-14 lg:h-14 bg-white border-b border-slate-200 px-4 lg:px-6 py-2 lg:py-0 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-[#2563EB] flex items-center justify-center text-white">
            <Store className="w-4 h-4 stroke-[2.25]" />
          </div>
          <span className="font-display text-lg font-bold tracking-tight text-slate-900">
            Grafino POS
          </span>
        </div>

        <div className="flex items-center gap-3 lg:gap-4 text-xs text-slate-600 min-w-0">
          <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 font-mono text-[11px] text-slate-700 shrink-0">
            <Laptop className="w-3.5 h-3.5 text-[#2563EB]" />
            <span>{currentDeviceId}</span>
          </div>
          <span className="truncate">
            {boundShopCode
              ? `${boundShop?.name ?? boundShopCode} (${boundShopCode})`
              : adminEmail ?? 'Unbound Terminal'}
          </span>
          <button
            type="button"
            onClick={() => void logoutCompletely()}
            className="flex items-center gap-1.5 text-slate-500 hover:text-slate-900 transition-colors shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign In Screen</span>
            <span className="sm:hidden">Sign In</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex items-start lg:items-center justify-center py-4 px-4 pb-safe lg:p-6 overflow-y-auto">
        {activeTrialLock ? (
          <div className="w-full max-w-lg bg-white border border-amber-200 rounded-2xl p-6 sm:p-8 shadow-xl text-center space-y-5">
            <div className="w-12 h-12 rounded-xl bg-amber-50 border border-amber-200 text-amber-600 mx-auto flex items-center justify-center">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h1 className="font-display text-2xl font-bold text-slate-900">
                7-Day Free Trial Ended
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                Your free trial for <strong className="text-slate-900">{activeTrialLock.name}</strong>{' '}
                has completed. <strong>Zero data has been lost</strong> — all your products, invoices,
                customers, and Udhar records remain completely safe.
              </p>
            </div>
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-slate-100 border border-slate-200 font-mono text-sm font-bold text-slate-900">
              <span>Shop Code: {activeTrialLock.code}</span>
            </div>
            <div className="space-y-2.5 pt-2">
              <a
                href={buildTrialRenewalWhatsAppUrl(
                  activeTrialLock.supportWhatsApp,
                  activeTrialLock.code
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full h-12 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-display font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors shadow-sm"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Contact Admin on WhatsApp to Activate</span>
              </a>
              <div className="flex items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setExpiredTrialShop(null);
                    setShowShopCodeStep(true);
                    setBindError(null);
                  }}
                  className="text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Try Another Shop Code
                </button>
                {boundShopCode && (
                  <button
                    type="button"
                    onClick={() => {
                      setExpiredTrialShop(null);
                      void unbindTerminalShop();
                    }}
                    className="text-xs font-semibold text-red-600 hover:text-red-700 cursor-pointer"
                  >
                    Disconnect Shop
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : showShopCodeStep ? (
          <form
            onSubmit={handleBindShopCode}
            className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-5 sm:p-8 shadow-xl space-y-6"
          >
            <div>
              <p className="text-xs font-semibold text-[#2563EB]">
                Step 1 of 2 · Connect Shop Terminal
              </p>
              <h1 className="mt-1 font-display text-2xl font-bold text-slate-900">
                Enter Your Shop Code
              </h1>
              <p className="mt-1.5 text-sm text-slate-500 leading-relaxed">
                Enter the unique Shop Code provided by your Grafino POS administrator. Your shop
                database, products, and branches connect automatically with zero manual setup.
              </p>
            </div>

            <div>
              <label
                htmlFor="shop-code-input"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Shop Code
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="shop-code-input"
                  type="text"
                  autoFocus={typeof window === 'undefined' || window.innerWidth >= 1024}
                  value={shopCodeInput}
                  onChange={(e) => {
                    setShopCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''));
                    setBindError(null);
                  }}
                  placeholder="e.g. SHOP-101"
                  className="w-full h-12 pl-10 pr-4 rounded-lg bg-white border border-slate-300 font-mono text-lg font-bold tracking-wider uppercase text-slate-900 placeholder:text-slate-400 placeholder:font-normal focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
                />
              </div>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 text-slate-600">
                <Laptop className="w-4 h-4 text-[#2563EB]" />
                <span>This POS Terminal</span>
              </div>
              <span className="font-mono font-semibold text-slate-800">{currentDeviceLabel}</span>
            </div>

            {!isOnline && (
              <div
                role="alert"
                className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 font-medium flex items-start gap-2 leading-relaxed"
              >
                <WifiOff className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                <span>
                  Internet connection required to verify license. Connect this terminal to the
                  internet to complete first-time registration with the Master Licensing Server.
                </span>
              </div>
            )}

            {bindError && (
              <div
                role="alert"
                className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium flex items-start gap-2 leading-relaxed"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                <span>{bindError}</span>
              </div>
            )}

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200">
              {boundShopCode ? (
                <button
                  type="button"
                  onClick={() => setShowShopCodeStep(false)}
                  className="h-11 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Back to Branch Setup
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void logoutCompletely()}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Back to Sign In
                </button>
              )}

              <button
                type="submit"
                disabled={licenseVerifying || !isOnline}
                className="h-11 px-6 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white font-display font-semibold text-sm flex items-center gap-2 transition-colors cursor-pointer shadow-sm"
              >
                {licenseVerifying ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Verifying License...</span>
                  </>
                ) : (
                  <>
                    <span>Connect Shop</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </form>
        ) : (
          <div className="w-full max-w-2xl space-y-4">
            <form
              onSubmit={handleContinue}
              className="w-full bg-white border border-slate-200 rounded-xl p-5 sm:p-8 shadow-xl space-y-6"
            >
            {/* Connected Shop Summary Banner */}
            <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-slate-900">
                      {boundShop?.name ?? 'Connected Shop'}
                    </span>
                    {boundShopCode && (
                      <span className="px-2 py-0.5 rounded bg-white border border-emerald-200 font-mono text-[11px] font-bold text-emerald-800">
                        {boundShopCode}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-emerald-800 flex items-center gap-1.5 mt-0.5">
                    <Cloud className="w-3.5 h-3.5" />
                    <span>
                      {clientProjectId
                        ? `Connected to Client Firebase (${clientProjectId})`
                        : 'Running with Local Offline Storage'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShopCodeInput(boundShopCode ?? '');
                    setBindError(null);
                    setShowShopCodeStep(true);
                  }}
                  className="h-8 px-3 rounded-md border border-emerald-300 bg-white hover:bg-emerald-100/50 text-emerald-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Change Shop Code</span>
                </button>
                {boundShopCode && (
                  <button
                    type="button"
                    onClick={() => void unbindTerminalShop()}
                    className="h-8 px-2.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs font-medium cursor-pointer"
                  >
                    Disconnect
                  </button>
                )}
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-[#2563EB]">
                Step 2 of 2 · Branch & Register Selection
              </p>
              <h1 className="mt-1 font-display text-2xl font-bold text-slate-900">
                Select Branch & Cash Register
              </h1>
              <p className="mt-1 text-sm text-slate-500">
                Bind this terminal to a supermarket branch and checkout counter for shift tracking
                and Z-Report reconciliation.
              </p>
            </div>

            {/* Branch Selection */}
            <div>
              <span className="block text-xs font-semibold text-slate-700 mb-2">Store Branch</span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {branches.map((branch) => {
                  const selected = branch.id === selectedBranchId;
                  return (
                    <button
                      key={branch.id}
                      type="button"
                      onClick={() => handleBranchChange(branch.id)}
                      aria-pressed={selected}
                      className={`p-4 rounded-lg border text-left transition-all cursor-pointer ${
                        selected
                          ? 'bg-[#EFF6FF] border-[#2563EB] text-slate-900'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-display font-semibold text-sm">
                        <Building2
                          className={`w-4 h-4 ${selected ? 'text-[#2563EB]' : 'text-slate-400'}`}
                        />
                        <span>{branch.name}</span>
                      </div>
                      <p className="mt-1.5 text-xs text-slate-500">{branch.address}</p>
                      <p className="mt-1 font-mono text-[11px] text-slate-400">{branch.taxNumber}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Cash Register Selection */}
            <div>
              <span className="block text-xs font-semibold text-slate-700 mb-2">Cash Register</span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {currentBranch.registers.map((reg) => {
                  const selected = reg.id === selectedRegisterId;
                  return (
                    <button
                      key={reg.id}
                      type="button"
                      onClick={() => setSelectedRegisterId(reg.id)}
                      aria-pressed={selected}
                      className={`p-4 rounded-lg border text-left transition-all cursor-pointer ${
                        selected
                          ? 'bg-[#EFF6FF] border-[#2563EB] text-slate-900'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2 font-display font-semibold text-sm">
                          <Monitor
                            className={`w-4 h-4 ${selected ? 'text-[#2563EB]' : 'text-slate-400'}`}
                          />
                          <span>{reg.name}</span>
                        </div>
                        <span className="font-mono text-xs text-slate-500">{reg.code}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Opening Drawer Float */}
            <div>
              <label
                htmlFor="opening-float-input"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Opening Cash Drawer Float (PKR)
              </label>
              <input
                id="opening-float-input"
                type="number"
                min="0"
                step="0.01"
                value={floatInput}
                onChange={(e) => setFloatInput(e.target.value)}
                className="w-full sm:w-56 h-11 px-3.5 rounded-lg bg-white border border-slate-300 font-mono tabular-nums text-base text-slate-900 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
              />
            </div>

            <div className="pt-2 flex items-center justify-end border-t border-slate-200">
              <button
                type="submit"
                className="w-full sm:w-auto justify-center h-11 px-6 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-display font-semibold text-sm flex items-center gap-2 transition-colors cursor-pointer shadow-sm"
              >
                <span>Continue to Cashier PIN</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
            </form>

            {/* Supervisor / Admin PIN-protected Grafino AI 2.0 Status Card */}
            <GrafinoAIStatusCard compact />
          </div>
        )}
      </div>
    </main>
  );
};
