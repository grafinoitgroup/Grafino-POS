import React from 'react';
import { ArrowLeft, Menu, Store } from 'lucide-react';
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
    <header className="h-14 bg-slate-50 border-b border-slate-200 px-3 lg:px-4 flex items-center justify-between gap-2 lg:gap-4 shrink-0">
      <div className="flex items-center gap-2 lg:gap-3 min-w-0">
        {onOpenSidebar && (
          <button
            type="button"
            onClick={onOpenSidebar}
            aria-label={sidebarAriaLabel}
            className="lg:hidden w-9 h-9 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-900 shrink-0 cursor-pointer"
          >
            <Menu className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          onClick={() => setActiveView('register')}
          className="h-9 px-2.5 sm:px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
        >
          <ArrowLeft className="w-4 h-4 text-[#2563EB]" />
          <span className="hidden sm:inline">POS Register</span>
          <span className="sm:hidden">POS</span>
        </button>

        <div className="hidden sm:flex items-center gap-2 text-slate-600" aria-hidden="true">
          <span>/</span>
        </div>

        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Store className="w-4 h-4 text-[#2563EB] shrink-0 hidden sm:block" />
            <h1 className="font-display text-sm sm:text-base font-bold text-slate-900 truncate">
              {title}
            </h1>
          </div>
          <p className="text-[11px] text-slate-500 truncate hidden md:block">{subtitle}</p>
        </div>
      </div>

      <div className="flex items-center gap-2 lg:gap-3 shrink-0">
        <div className="hidden lg:block text-xs text-slate-500 whitespace-nowrap">
          {activeBranch.name} · <strong className="text-slate-900">{activeRegister.name}</strong> ·{' '}
          {activeCashier?.name}
        </div>
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="Open navigation menu"
          className="w-9 h-9 lg:w-10 lg:h-10 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-900 cursor-pointer"
        >
          <Menu className="w-5 h-5" />
        </button>
      </div>
    </header>
  );
};
