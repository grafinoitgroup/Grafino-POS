import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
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

const GrafinoShell: React.FC = () => {
  const {
    authStage,
    activeView,
    activeCashier,
    isSuperAdmin,
    quickReturnModalOpen,
    setQuickReturnModalOpen,
    cashInOutModalOpen,
    setCashInOutModalOpen,
    zReportModalOpen,
    setZReportModalOpen,
  } = usePOS();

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
