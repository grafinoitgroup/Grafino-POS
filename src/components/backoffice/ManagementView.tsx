import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BadgePercent,
  BarChart3,
  Bot,
  Building2,
  FileText,
  GitBranch,
  LayoutDashboard,
  Lock,
  Menu,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldCheck,
  Tag,
  Users,
  Wallet,
  Warehouse,
  X,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import type { ManagementModuleId } from '../../types/pos';
import { canManageStoreStaff } from '../../utils/posEngine';
import { DashboardModule } from './modules/DashboardModule';
import { DocumentsLedgerModule } from './modules/DocumentsLedgerModule';
import { ExpensesModule } from './modules/ExpensesModule';
import { ProductsModule } from './modules/ProductsModule';
import { AIBulkImportModule } from './modules/AIBulkImportModule';
import { BarcodePrintingModule } from './modules/BarcodePrintingModule';
import { StockExpiryModule } from './modules/StockExpiryModule';
import { EntitiesModule } from './modules/EntitiesModule';
import { PromotionsModule } from './modules/PromotionsModule';
import { ReportsModule } from './modules/ReportsModule';
import { BranchesCashiersModule } from './modules/BranchesCashiersModule';
import { CompanyUsersModule } from './modules/CompanyUsersModule';
import { SettingsModule } from './modules/SettingsModule';

const SIDEBAR_STORAGE_KEY = 'grafino_pos_mgmt_sidebar_collapsed';

type ManagementTabId = ManagementModuleId | 'expenses';

const SIDEBAR_MODULES: Array<{
  id: ManagementTabId;
  label: string;
  ownerAdminOnly?: boolean;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'documents', label: 'Documents & Purchases', icon: FileText },
  { id: 'expenses', label: 'Expenses', icon: Wallet },
  { id: 'products', label: 'Products', icon: Package },
  { id: 'ai-bulk-import', label: 'AI Bulk Import', icon: Bot },
  { id: 'barcode-labels', label: 'Barcode Labels', icon: Tag },
  { id: 'stock-expiry', label: 'Stock & Expiry', icon: Warehouse },
  { id: 'entities', label: 'Customers & Suppliers', icon: Users },
  { id: 'promotions', label: 'Promotions & Price Lists', icon: BadgePercent },
  { id: 'reports', label: 'Reporting', icon: BarChart3 },
  { id: 'branches-cashiers', label: 'Branches & Cashiers', ownerAdminOnly: true, icon: GitBranch },
  { id: 'company-users', label: 'Company & Users', ownerAdminOnly: true, icon: Building2 },
  { id: 'settings', label: 'Settings', ownerAdminOnly: true, icon: Settings },
];

export const ManagementView: React.FC = () => {
  const {
    activeStore,
    activeRegister,
    activeCashier,
    isSuperAdmin,
    activeManagementModule,
    setActiveManagementModule,
    setActiveView,
    setDrawerOpen,
  } = usePOS();

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [expensesTabActive, setExpensesTabActive] = useState(false);
  const [selectedBarcodeProductId, setSelectedBarcodeProductId] = useState<string | null>(null);
  const [barcodeCameFromProducts, setBarcodeCameFromProducts] = useState(false);

  useEffect(() => {
    setExpensesTabActive(false);
  }, [activeManagementModule]);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, isSidebarCollapsed ? '1' : '0');
    } catch {
      // ignore storage quota errors
    }
  }, [isSidebarCollapsed]);

  const canManageAdminModules = canManageStoreStaff(activeCashier);
  const currentTabId: ManagementTabId = expensesTabActive ? 'expenses' : activeManagementModule;

  const handleSelectModule = (id: ManagementTabId) => {
    if (id === 'expenses') {
      setExpensesTabActive(true);
      setMobileSidebarOpen(false);
      return;
    }
    setExpensesTabActive(false);
    if (id === 'barcode-labels') {
      setBarcodeCameFromProducts(false);
    }
    setActiveManagementModule(id);
    setMobileSidebarOpen(false);
  };

  const handleOpenBarcodePrinterForProduct = (productId: string) => {
    setExpensesTabActive(false);
    setSelectedBarcodeProductId(productId);
    setBarcodeCameFromProducts(true);
    setActiveManagementModule('barcode-labels');
    setMobileSidebarOpen(false);
  };

  const renderModule = () => {
    switch (currentTabId) {
      case 'dashboard':
        return <DashboardModule />;
      case 'documents':
        return <DocumentsLedgerModule />;
      case 'expenses':
        return <ExpensesModule />;
      case 'products':
        return <ProductsModule onOpenBarcodePrinter={handleOpenBarcodePrinterForProduct} />;
      case 'ai-bulk-import':
        return <AIBulkImportModule />;
      case 'barcode-labels':
        return (
          <BarcodePrintingModule
            initialProductId={selectedBarcodeProductId}
            cameFromProducts={barcodeCameFromProducts}
            onBackToProducts={() => {
              setBarcodeCameFromProducts(false);
              setActiveManagementModule('products');
            }}
          />
        );
      case 'stock-expiry':
        return <StockExpiryModule />;
      case 'entities':
        return <EntitiesModule />;
      case 'promotions':
        return <PromotionsModule />;
      case 'reports':
        return <ReportsModule />;
      case 'branches-cashiers':
        return canManageAdminModules ? (
          <BranchesCashiersModule />
        ) : (
          <div className="max-w-lg mx-auto mt-12 bg-white border border-slate-200 rounded-xl p-6 text-center shadow-xs">
            <Lock className="w-8 h-8 text-slate-400 mx-auto" />
            <h2 className="mt-3 font-display font-bold text-base text-slate-900">
              Owner or Admin Access Required
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Only the Store Owner or an Admin can create branches and manage cashier quotas.
            </p>
          </div>
        );
      case 'company-users':
        return canManageAdminModules ? (
          <CompanyUsersModule />
        ) : (
          <div className="max-w-lg mx-auto mt-12 bg-white border border-slate-200 rounded-xl p-6 text-center shadow-xs">
            <Lock className="w-8 h-8 text-slate-400 mx-auto" />
            <h2 className="mt-3 font-display font-bold text-base text-slate-900">
              Owner or Admin Access Required
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Only the Store Owner or an Admin can manage store staff accounts and role permissions.
            </p>
          </div>
        );
      case 'settings':
        return canManageAdminModules ? (
          <SettingsModule />
        ) : (
          <div className="max-w-lg mx-auto mt-12 bg-white border border-slate-200 rounded-xl p-6 text-center shadow-xs">
            <Lock className="w-8 h-8 text-slate-400 mx-auto" />
            <h2 className="mt-3 font-display font-bold text-base text-slate-900">
              Owner or Admin Access Required
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Only the Store Owner or an Admin can modify store settings, taxes, and payment methods.
            </p>
          </div>
        );
      default:
        return <DashboardModule />;
    }
  };

  const renderSidebarNav = (collapsed: boolean) => (
    <>
      <nav className="flex-1 overflow-y-auto p-2 space-y-1" aria-label="Back-office modules">
        {SIDEBAR_MODULES.map((item) => {
          const Icon = item.icon;
          const isActive = currentTabId === item.id;
          const isLocked = Boolean(item.ownerAdminOnly && !canManageAdminModules);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectModule(item.id)}
              title={collapsed ? item.label : undefined}
              aria-label={item.label}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full h-10 rounded-lg flex items-center text-xs font-semibold transition-colors cursor-pointer ${
                collapsed ? 'justify-center px-0' : 'justify-between gap-2 px-3'
              } ${
                isActive
                  ? 'bg-[#2563EB] text-white shadow-xs'
                  : isLocked
                    ? 'text-slate-400 hover:bg-slate-50'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span className={`flex items-center min-w-0 ${collapsed ? 'justify-center' : 'gap-2.5'}`}>
                <Icon className="w-4 h-4 shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </span>
              {!collapsed && isLocked && <Lock className="w-3.5 h-3.5 shrink-0 opacity-70" />}
            </button>
          );
        })}
      </nav>

      <div className="p-2.5 border-t border-slate-200 bg-slate-50/70 space-y-2">
        {!collapsed && (
          <div className="px-2.5 py-2 rounded-lg bg-white border border-slate-200 text-[11px] text-slate-500">
            <div className="font-semibold text-slate-900 truncate">{activeStore.name}</div>
            <div className="truncate mt-0.5">
              {activeCashier?.name ?? 'Staff'}{' '}
              <span className="uppercase font-bold text-[#2563EB]">
                ({activeCashier?.role ?? 'staff'})
              </span>
            </div>
          </div>
        )}
        {isSuperAdmin && (
          <button
            type="button"
            onClick={() => setActiveView('super-admin')}
            title={collapsed ? 'Super Admin Console' : undefined}
            aria-label="Super Admin Console"
            className={`w-full h-9 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-xs font-semibold text-slate-800 flex items-center justify-center gap-1.5 cursor-pointer ${
              collapsed ? 'px-0' : 'px-3'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
            {!collapsed && <span className="truncate">Super Admin Console</span>}
          </button>
        )}
        <button
          type="button"
          onClick={() => setActiveView('register')}
          title={collapsed ? 'Back to POS Register' : undefined}
          aria-label="Back to POS Register"
          className={`w-full h-9 rounded-lg bg-[#EFF6FF] hover:bg-blue-100 border border-[#2563EB]/25 text-xs font-bold text-[#1D4ED8] flex items-center justify-center gap-1.5 cursor-pointer ${
            collapsed ? 'px-0' : 'px-3'
          }`}
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          {!collapsed && <span className="truncate">Back to POS Register</span>}
        </button>
      </div>
    </>
  );

  return (
    <div className="h-screen w-screen bg-[#F4F6F9] text-[#0F172A] flex overflow-hidden">
      {/* Desktop Collapsible Left Navigation Sidebar (lg and above) */}
      <aside
        data-testid="management-sidebar"
        data-collapsed={isSidebarCollapsed ? 'true' : 'false'}
        className={`no-print hidden lg:flex shrink-0 bg-white border-r border-slate-200 flex-col transition-all duration-200 ${
          isSidebarCollapsed ? 'w-16' : 'w-60'
        }`}
      >
        <div
          className={`h-14 border-b border-slate-200 flex items-center shrink-0 ${
            isSidebarCollapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {!isSidebarCollapsed && (
            <div className="min-w-0">
              <div className="font-display text-sm font-bold text-slate-900 tracking-tight truncate">
                Grafino POS
              </div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#2563EB] truncate">
                Back-Office
              </div>
            </div>
          )}
          <button
            type="button"
            data-testid="sidebar-collapse-toggle"
            onClick={() => setIsSidebarCollapsed((prev) => !prev)}
            title={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!isSidebarCollapsed}
            className="w-8 h-8 rounded-lg hover:bg-slate-100 text-slate-600 hover:text-slate-900 flex items-center justify-center cursor-pointer shrink-0"
          >
            {isSidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        {renderSidebarNav(isSidebarCollapsed)}
      </aside>

      {/* Tablet / Mobile Slide-Over Sidebar Drawer (< 1024px) */}
      {mobileSidebarOpen && (
        <div
          className="no-print fixed inset-0 z-40 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Back-office navigation drawer"
        >
          <div
            className="fixed inset-0 bg-slate-900/45 backdrop-blur-[1px]"
            onClick={() => setMobileSidebarOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[85vw] bg-white border-r border-slate-200 flex flex-col shadow-2xl">
            <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div>
                <div className="font-display text-sm font-bold text-slate-900 tracking-tight">
                  Grafino POS
                </div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#2563EB]">
                  Back-Office
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(false)}
                aria-label="Close sidebar drawer"
                className="w-8 h-8 rounded-lg hover:bg-slate-100 text-slate-600 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderSidebarNav(false)}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <header className="no-print h-14 px-3 sm:px-4 lg:px-5 bg-white border-b border-slate-200 flex items-center justify-between gap-2 lg:gap-3 shrink-0">
          <div className="flex items-center gap-2 lg:gap-2.5 min-w-0">
            <button
              type="button"
              data-testid="mobile-sidebar-toggle"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open back-office modules"
              className="lg:hidden w-9 h-9 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700 cursor-pointer shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className="font-display text-sm font-bold text-slate-900 truncate">
              {SIDEBAR_MODULES.find((m) => m.id === currentTabId)?.label ?? 'Management'}
            </h1>
            <span className="hidden sm:inline text-xs text-slate-300">|</span>
            <span className="hidden sm:inline text-xs text-slate-500 truncate">
              {activeStore.name} · {activeRegister.name}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation menu"
            className="w-9 h-9 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700 cursor-pointer shrink-0"
          >
            <Menu className="w-4 h-4" />
          </button>
        </header>

        <main className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-4 lg:p-5">
          {renderModule()}
        </main>
      </div>
    </div>
  );
};
