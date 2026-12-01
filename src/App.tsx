import React from 'react';
import { AlertCircle, CheckCircle2, Info, LogOut, RefreshCw, ShieldAlert, X } from 'lucide-react';
import { POSProvider, usePOS } from './context/POSContext';
import { canAccessBackOffice } from './utils/posEngine';
import { LoginScreen } from './components/auth/LoginScreen';
import { TerminalSetupScreen } from './components/auth/TerminalSetupScreen';
import { PinLockScreen } from './components/auth/PinLockScreen';
import { NavigationDrawer } from './components/layout/NavigationDrawer';
import { POSRegisterView } from './components/register/POSRegisterView';
import { ManagementView } from './components/backoffice/ManagementView';
import { CashInOutView } from './components/backoffice/CashInOutView';
import { ZReportView } from './components/backoffice/ZReportView';
import { UdharKhataView } from './components/backoffice/UdharKhataView';
import { SuperAdminView } from './components/superadmin/SuperAdminView';
import { QuickReturnModal } from './components/modals/QuickReturnModal';
import { CashInOutModal } from './components/modals/CashInOutModal';
import { ZReportModal } from './components/modals/ZReportModal';

const ToastBanner: React.FC = () => {
  const { toast, dismissToast } = usePOS();
  if (!toast) return null;

  const toneConfig = {
    success: {
      box: 'bg-white border-emerald-200 text-slate-900',
      icon: 'text-emerald-600',
    },
    warning: {
      box: 'bg-white border-amber-200 text-slate-900',
      icon: 'text-amber-600',
    },
    error: {
      box: 'bg-white border-red-200 text-slate-900',
      icon: 'text-red-600',
    },
    info: {
      box: 'bg-white border-blue-200 text-slate-900',
      icon: 'text-[#2563EB]',
    },
  }[toast.tone];

  const Icon =
    toast.tone === 'success'
      ? CheckCircle2
      : toast.tone === 'info'
        ? Info
        : AlertCircle;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`no-print fixed bottom-4 left-4 z-[60] px-4 py-2.5 rounded-lg border shadow-lg flex items-center gap-2.5 text-xs font-medium max-w-md ${toneConfig.box}`}
    >
      <Icon className={`w-4 h-4 shrink-0 ${toneConfig.icon}`} />
      <span>{toast.message}</span>
      <button
        type="button"
        onClick={dismissToast}
        aria-label="Dismiss notification"
        className="ml-1 text-slate-400 hover:text-slate-700 cursor-pointer"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};

const TerminalLicenseLockScreen: React.FC = () => {
  const {
    licenseLockReason,
    boundShopCode,
    boundShop,
    currentDeviceId,
    licenseVerifying,
    recheckTerminalLicense,
    unbindTerminalShop,
    logoutCompletely,
  } = usePOS();

  return (
    <div className="min-h-screen bg-[#0F172A] flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-white rounded-2xl border border-red-200 shadow-2xl p-7 text-center">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-red-50 border border-red-200 flex items-center justify-center text-red-600 mb-4">
          <ShieldAlert className="w-7 h-7" />
        </div>
        <h1 className="text-xl font-bold text-slate-900">Terminal License Locked</h1>
        <p className="text-sm text-slate-600 mt-2 leading-relaxed">
          {licenseLockReason || 'This terminal cannot access Grafino POS because its license is inactive.'}
        </p>

        <div className="mt-5 p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-left text-xs space-y-1.5">
          {boundShop && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Shop Name</span>
              <span className="font-semibold text-slate-900">{boundShop.name}</span>
            </div>
          )}
          {boundShopCode && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Shop Code</span>
              <span className="font-mono font-bold text-slate-900">{boundShopCode}</span>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-500">Terminal Device ID</span>
            <span className="font-mono font-semibold text-slate-700">{currentDeviceId}</span>
          </div>
        </div>

        <div className="mt-5 space-y-2.5">
          <button
            type="button"
            disabled={licenseVerifying}
            onClick={() => void recheckTerminalLicense()}
            className="w-full h-11 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${licenseVerifying ? 'animate-spin' : ''}`} />
            {licenseVerifying ? 'Checking Master Server...' : 'Re-check License Status'}
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void unbindTerminalShop()}
              className="h-10 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer"
            >
              Switch Shop Code
            </button>
            <button
              type="button"
              onClick={() => void logoutCompletely()}
              className="h-10 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Admin Sign In
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

const GrafinoShell: React.FC = () => {
  const {
    authStage,
    activeView,
    activeCashier,
    isSuperAdmin,
    licenseLockReason,
    quickReturnModalOpen,
    setQuickReturnModalOpen,
    cashInOutModalOpen,
    setCashInOutModalOpen,
    zReportModalOpen,
    setZReportModalOpen,
  } = usePOS();

  if (licenseLockReason && !isSuperAdmin && authStage !== 'login') {
    return (
      <>
        <TerminalLicenseLockScreen />
        <ToastBanner />
      </>
    );
  }

  if (authStage === 'login') {
    return (
      <>
        <LoginScreen />
        <ToastBanner />
      </>
    );
  }
  if (authStage === 'terminal-setup') {
    return (
      <>
        <TerminalSetupScreen />
        <ToastBanner />
      </>
    );
  }
  if (authStage === 'pin-lock') {
    return (
      <>
        <PinLockScreen />
        <ToastBanner />
      </>
    );
  }

  const allowManagement = canAccessBackOffice(activeCashier);

  return (
    <>
      {activeView === 'super-admin' && isSuperAdmin ? (
        <SuperAdminView />
      ) : activeView === 'management' && allowManagement ? (
        <ManagementView />
      ) : activeView === 'cash-drawer' ? (
        <CashInOutView />
      ) : activeView === 'z-report' ? (
        <ZReportView />
      ) : activeView === 'udhar-khata' ? (
        <UdharKhataView />
      ) : (
        <POSRegisterView />
      )}
      <NavigationDrawer />
      {quickReturnModalOpen && (
        <QuickReturnModal onClose={() => setQuickReturnModalOpen(false)} />
      )}
      {cashInOutModalOpen && <CashInOutModal onClose={() => setCashInOutModalOpen(false)} />}
      {zReportModalOpen && <ZReportModal onClose={() => setZReportModalOpen(false)} />}
      <ToastBanner />
    </>
  );
};

export default function App() {
  return (
    <POSProvider>
      <GrafinoShell />
    </POSProvider>
  );
}
