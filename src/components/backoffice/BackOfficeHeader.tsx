import React from 'react';
import { ArrowLeft, Menu, ShoppingCart, Store } from 'lucide-react';
import { usePOS } from '../../context/POSContext';

interface BackOfficeHeaderProps {
  title: string;
  subtitle: string;
  onOpenSidebar?: () => void;
  sidebarAriaLabel?: string;
}

export const BackOfficeHeader: React.FC<BackOfficeHeaderProps> = ({
  title,
  subtitle,
  onOpenSidebar,
  sidebarAriaLabel = 'Open sidebar menu',
}) => {
  const { activeBranch, activeRegister, activeCashier, setActiveView, setDrawerOpen } = usePOS();

  return (
    <header className="safe-top bg-white lg:bg-slate-50 border-b border-slate-200 shrink-0">
      {/* Mobile / Tablet Compact Single-Row Header (< lg) */}
      <div className="lg:hidden h-14 px-3 flex items-center justify-between gap-2.5">
        <button
          type="button"
          onClick={onOpenSidebar ?? (() => setDrawerOpen(true))}
          aria-label={onOpenSidebar ? sidebarAriaLabel : 'Open navigation menu'}
          className="w-11 h-11 rounded-xl bg-slate-50 active:bg-[#EFF6FF] border border-slate-200 flex items-center justify-center text-slate-800 shrink-0 cursor-pointer"
        >
          <Menu className="w-5 h-5" />
        </button>

        <h1 className="flex-1 min-w-0 font-display text-[15px] font-bold text-slate-900 truncate">
          {title}
        </h1>

        <button
          type="button"
          onClick={() => setActiveView('register')}
          className="h-9 px-3 rounded-full bg-[#EFF6FF] active:bg-blue-100 border border-[#2563EB]/30 text-xs font-bold text-[#1D4ED8] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
          <span>Register</span>
        </button>
      </div>

      {/* Desktop Header (lg+ 100% unchanged) */}
      <div className="hidden lg:flex h-14 px-4 items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setActiveView('register')}
            className="h-9 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-4 h-4 text-[#2563EB]" />
            <span>POS Register</span>
          </button>

          <div className="flex items-center gap-2 text-slate-600" aria-hidden="true">
            <span>/</span>
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Store className="w-4 h-4 text-[#2563EB] shrink-0" />
              <h1 className="font-display text-base font-bold text-slate-900 truncate">{title}</h1>
            </div>
            <p className="text-[11px] text-slate-500 truncate">{subtitle}</p>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="text-xs text-slate-500 whitespace-nowrap">
            {activeBranch.name} · <strong className="text-slate-900">{activeRegister.name}</strong>{' '}
            · {activeCashier?.name}
          </div>
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation menu"
            className="w-10 h-10 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-900 cursor-pointer"
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>
      </div>
    </header>
  );
};
