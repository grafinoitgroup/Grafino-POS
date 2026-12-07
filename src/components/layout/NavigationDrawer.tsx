import React from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  ClipboardList,
  FileBarChart2,
  Lock,
  LogOut,
  Monitor,
  RotateCcw,
  ShieldCheck,
  ShoppingCart,
  Store,
  X,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { canAccessBackOffice } from '../../utils/posEngine';

export const NavigationDrawer: React.FC = () => {
  const {
    drawerOpen,
    setDrawerOpen,
    activeView,
    setActiveView,
    activeStore,
    activeRegister,
    activeCashier,
    isSuperAdmin,
    setQuickReturnModalOpen,
    setCashInOutModalOpen,
    setZReportModalOpen,
    lockTerminal,
    logoutCompletely,
  } = usePOS();

  if (!drawerOpen) return null;

  const allowBackOffice = canAccessBackOffice(activeCashier);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Grafino POS Navigation Menu"
    >
      {/* Clickable backdrop */}
      <button
        type="button"
        aria-label="Close navigation menu"
        onClick={() => setDrawerOpen(false)}
        className="flex-1 cursor-default"
      />

      {/* Light-Theme Slide-Over Drawer */}
      <aside className="w-80 max-w-[90vw] sm:max-w-[85vw] bg-white border-l border-slate-200 h-full flex flex-col shadow-2xl text-slate-900">
        <div className="h-14 px-4 lg:px-5 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-md bg-[#2563EB] flex items-center justify-center text-white">
              <Store className="w-4 h-4 stroke-[2.25]" />
            </div>
            <span className="font-display font-bold text-base text-slate-900">Grafino POS</span>
          </div>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close menu"
            className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Active Store & User Context */}
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2 text-xs text-slate-600 font-medium">
            <Monitor className="w-3.5 h-3.5 text-[#2563EB]" />
            <span className="truncate">
              {activeStore.name} · {activeRegister.name}
            </span>
          </div>
          <div className="mt-1.5 text-sm font-bold text-slate-900">
            {activeCashier?.name ?? 'Cashier'}
          </div>
          <div className="mt-0.5 flex items-center justify-between text-xs text-slate-500">
            <span className="truncate">{activeCashier?.email ?? ''}</span>
            <span className="font-bold uppercase text-[10px] text-[#2563EB] shrink-0 ml-2">
              {activeCashier?.role ?? 'cashier'}
            </span>
          </div>
        </div>

        {/* Primary Menu */}
        <nav className="flex-1 p-3 space-y-1.5 overflow-y-auto" aria-label="Main sections">
          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => {
                setActiveView('super-admin');
                setDrawerOpen(false);
              }}
              className={`w-full px-3.5 py-3 rounded-lg text-left flex items-start gap-3 transition-colors cursor-pointer ${
                activeView === 'super-admin'
                  ? 'bg-[#EFF6FF] text-[#1D4ED8] border border-[#2563EB]/35'
                  : 'text-slate-800 hover:bg-slate-50 border border-transparent'
              }`}
            >
              <ShieldCheck className="w-5 h-5 shrink-0 mt-0.5 text-[#2563EB]" />
              <div className="min-w-0">
                <div className="font-display font-semibold text-sm leading-tight">
                  Super Admin Console
                </div>
                <div className="mt-0.5 text-xs text-slate-500 leading-snug">
                  Create stores, assign owner accounts & manage tenants
                </div>
              </div>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setActiveView('register');
              setDrawerOpen(false);
            }}
            className={`w-full px-3.5 py-3 rounded-lg text-left flex items-start gap-3 transition-colors cursor-pointer ${
              activeView === 'register'
                ? 'bg-[#EFF6FF] text-[#1D4ED8] border border-[#2563EB]/35'
                : 'text-slate-800 hover:bg-slate-50 border border-transparent'
            }`}
          >
            <ShoppingCart
              className={`w-5 h-5 shrink-0 mt-0.5 ${
                activeView === 'register' ? 'text-[#2563EB]' : 'text-slate-500'
              }`}
            />
            <div className="min-w-0">
              <div className="font-display font-semibold text-sm leading-tight">POS Register</div>
              <div className="mt-0.5 text-xs text-slate-500 leading-snug">
                Barcode checkout, scale PLUs & multi-tender payment
              </div>
            </div>
          </button>

          {/* Quick Return / Refund (220) */}
          <button
            type="button"
            onClick={() => {
              setDrawerOpen(false);
              setQuickReturnModalOpen(true);
            }}
            className="w-full px-3.5 py-3 rounded-lg text-left flex items-start gap-3 text-slate-800 hover:bg-amber-50 border border-transparent hover:border-amber-200 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-5 h-5 shrink-0 mt-0.5 text-amber-600" />
            <div className="min-w-0">
              <div className="font-display font-semibold text-sm leading-tight text-slate-900">
                Quick Return / Refund (220)
              </div>
              <div className="mt-0.5 text-xs text-slate-500 leading-snug">
                Scan past 200 receipt, restock undamaged items & issue credit note
              </div>
            </div>
          </button>

          {/* Customer Udhar / Credit Khata (Full Screen) */}
          <button
            type="button"
            onClick={() => {
              setActiveView('udhar-khata');
              setDrawerOpen(false);
            }}
            className={`w-full px-3.5 py-3 rounded-lg text-left flex items-start gap-3 transition-colors cursor-pointer ${
              activeView === 'udhar-khata'
                ? 'bg-[#EFF6FF] text-[#1D4ED8] border border-[#2563EB]/35'
                : 'text-slate-800 hover:bg-amber-50 border border-transparent hover:border-amber-200'
            }`}
          >
            <BookOpen
              className={`w-5 h-5 shrink-0 mt-0.5 ${
                activeView === 'udhar-khata' ? 'text-[#2563EB]' : 'text-amber-700'
              }`}
            />
            <div className="min-w-0">
              <div className="font-display font-semibold text-sm leading-tight">
                Udhar / Credit Khata
              </div>
              <div className="mt-0.5 text-xs text-slate-500 leading-snug">
                Manage customer credit balances, installments & promised dates
              </div>
            </div>
          </button>

          {/* Management Back-Office (Strictly Gated by RBAC) */}
          {allowBackOffice ? (
            <button
              type="button"
              onClick={() => {
                setActiveView('management');
                setDrawerOpen(false);
              }}
              className={`w-full px-3.5 py-3 rounded-lg text-left flex items-start gap-3 transition-colors cursor-pointer ${
                activeView === 'management'
                  ? 'bg-[#EFF6FF] text-[#1D4ED8] border border-[#2563EB]/35'
                  : 'text-slate-800 hover:bg-slate-50 border border-transparent'
              }`}
            >
              <ClipboardList
                className={`w-5 h-5 shrink-0 mt-0.5 ${
                  activeView === 'management' ? 'text-[#2563EB]' : 'text-slate-500'
                }`}
              />
              <div className="min-w-0">
                <div className="font-display font-semibold text-sm leading-tight">
                  Management (Back-Office)
                </div>
                <div className="mt-0.5 text-xs text-slate-500 leading-snug">
                  Dashboard, Ledger, Products, Stock, Staff Roles & Settings
                </div>
              </div>
            </button>
          ) : (
            <div className="px-3.5 py-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-500 flex items-start gap-3">
              <Lock className="w-4 h-4 shrink-0 mt-0.5 text-slate-400" />
              <div className="min-w-0">
                <div className="font-display font-semibold text-xs text-slate-600">
                  Management Restricted
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 leading-snug">
                  Cashier role has POS Register access only. Sign in as Owner, Admin, or Manager for
                  Back-Office.
                </div>
              </div>
            </div>
          )}

          {/* Cash In / Out Modal */}
          <button
            type="button"
            onClick={() => {
              setDrawerOpen(false);
              setCashInOutModalOpen(true);
            }}
            className="w-full px-3.5 py-3 rounded-lg text-left flex items-start gap-3 text-slate-800 hover:bg-slate-50 border border-transparent transition-colors cursor-pointer"
          >
            <ArrowLeftRight className="w-5 h-5 shrink-0 mt-0.5 text-slate-500" />
            <div className="min-w-0">
              <div className="font-display font-semibold text-sm leading-tight">Cash In / Out</div>
              <div className="mt-0.5 text-xs text-slate-500 leading-snug">
                Petty cash payouts, safe skims & float replenishments
              </div>
            </div>
          </button>

          {/* End of Day Z-Report Modal */}
          <button
            type="button"
            onClick={() => {
              setDrawerOpen(false);
              setZReportModalOpen(true);
            }}
            className="w-full px-3.5 py-3 rounded-lg text-left flex items-start gap-3 text-slate-800 hover:bg-slate-50 border border-transparent transition-colors cursor-pointer"
          >
            <FileBarChart2 className="w-5 h-5 shrink-0 mt-0.5 text-slate-500" />
            <div className="min-w-0">
              <div className="font-display font-semibold text-sm leading-tight">
                End of Day Z-Report
              </div>
              <div className="mt-0.5 text-xs text-slate-500 leading-snug">
                Blind physical cash count, Over/Short variance & shift close
              </div>
            </div>
          </button>
        </nav>

        {/* Lock / Switch Cashier & Sign Out */}
        <div className="p-3 border-t border-slate-200 bg-slate-50/70 space-y-2">
          <button
            type="button"
            onClick={lockTerminal}
            className="w-full h-10 px-4 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 font-display font-semibold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Lock / Switch Cashier (PIN)</span>
          </button>

          <button
            type="button"
            onClick={() => void logoutCompletely()}
            className="w-full h-9 px-4 rounded-lg hover:bg-slate-200/70 text-slate-600 hover:text-slate-900 text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out Account</span>
          </button>
        </div>
      </aside>
    </div>
  );
};
