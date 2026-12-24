import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BadgePercent,
  BarChart3,
  BookOpen,
  Bot,
  Building2,
  ChevronDown,
  FileBarChart2,
  FileText,
  GitBranch,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Store,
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
    lockTerminal,
    logoutCompletely,
  } = usePOS();

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [openMobileGroups, setOpenMobileGroups] = useState<Record<string, boolean>>({
    overview: true,
    sales: true,
    catalog: true,
    finance: true,
  });
  const [expensesTabActive, setExpensesTabActive] = useState(false);
  const [selectedBarcodeProductId, setSelectedBarcodeProductId] = useState<string | null>(null);
  const [barcodeCameFromProducts, setBarcodeCameFromProducts] = useState(false);

  useEffect(() => {
    setExpensesTabActive(false);
  }, [activeManagementModule]);

  useEffect(() => {
    if (!mobileSidebarOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileSidebarOpen]);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, isSidebarCollapsed ? '1' : '0');
    } catch {
      // ignore storage quota errors
    }
  }, [isSidebarCollapsed]);

  const toggleMobileGroup = (groupId: string) => {
    setOpenMobileGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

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

  const mobileNavGroups: Array<{
    id: string;
    label: string;
    items: Array<{
      key: string;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
      active: boolean;
      locked?: boolean;
      accent?: 'amber';
      onSelect: () => void;
    }>;
  }> = [
    {
      id: 'overview',
      label: 'Overview',
      items: [
        {
          key: 'dashboard',
          label: 'Dashboard',
          icon: LayoutDashboard,
          active: currentTabId === 'dashboard',
          onSelect: () => handleSelectModule('dashboard'),
        },
      ],
    },
    {
      id: 'sales',
      label: 'Sales & Ledger',
      items: [
        {
          key: 'udhar-khata',
          label: 'Udhar / Khata',
          icon: BookOpen,
          active: false,
          accent: 'amber' as const,
          onSelect: () => {
            setMobileSidebarOpen(false);
            setActiveView('udhar-khata');
          },
        },
        {
          key: 'documents',
          label: 'Documents Ledger',
          icon: FileText,
          active: currentTabId === 'documents',
          onSelect: () => handleSelectModule('documents'),
        },
        {
          key: 'z-report-audit',
          label: 'Z-Reports & Audit Log',
          icon: FileBarChart2,
          active: false,
          onSelect: () => {
            setMobileSidebarOpen(false);
            setActiveView('z-report');
          },
        },
      ],
    },
    {
      id: 'catalog',
      label: 'Catalog & Stock',
      items: [
        {
          key: 'products',
          label: 'Products',
          icon: Package,
          active: currentTabId === 'products',
          onSelect: () => handleSelectModule('products'),
        },
        {
          key: 'stock-expiry',
          label: 'Stock & Expiry',
          icon: Warehouse,
          active: currentTabId === 'stock-expiry',
          onSelect: () => handleSelectModule('stock-expiry'),
        },
        {
          key: 'barcode-labels',
          label: 'Barcode Printing',
          icon: Tag,
          active: currentTabId === 'barcode-labels',
          onSelect: () => handleSelectModule('barcode-labels'),
        },
        {
          key: 'promotions',
          label: 'Promotions',
          icon: BadgePercent,
          active: currentTabId === 'promotions',
          onSelect: () => handleSelectModule('promotions'),
        },
        {
          key: 'entities',
          label: 'Customers & Suppliers',
          icon: Users,
          active: currentTabId === 'entities',
          onSelect: () => handleSelectModule('entities'),
        },
        {
          key: 'ai-bulk-import',
          label: 'AI Bulk Import',
          icon: Bot,
          active: currentTabId === 'ai-bulk-import',
          onSelect: () => handleSelectModule('ai-bulk-import'),
        },
      ],
    },
    {
      id: 'finance',
      label: 'Finance & Admin',
      items: [
        {
          key: 'expenses',
          label: 'Expenses',
          icon: Wallet,
          active: currentTabId === 'expenses',
          onSelect: () => handleSelectModule('expenses'),
        },
        {
          key: 'reports',
          label: 'Reports',
          icon: BarChart3,
          active: currentTabId === 'reports',
          onSelect: () => handleSelectModule('reports'),
        },
        {
          key: 'branches-cashiers',
          label: 'Branches & Cashiers',
          icon: GitBranch,
          locked: !canManageAdminModules,
          active: currentTabId === 'branches-cashiers',
          onSelect: () => handleSelectModule('branches-cashiers'),
        },
        {
          key: 'company-users',
          label: 'Company Users',
          icon: Building2,
          locked: !canManageAdminModules,
          active: currentTabId === 'company-users',
          onSelect: () => handleSelectModule('company-users'),
        },
        {
          key: 'settings',
          label: 'Settings',
          icon: Settings,
          locked: !canManageAdminModules,
          active: currentTabId === 'settings',
          onSelect: () => handleSelectModule('settings'),
        },
      ],
    },
  ];

  const quickSwitchItems: Array<{
    key: string;
    label: string;
    active: boolean;
    onSelect: () => void;
  }> = [
    {
      key: 'dashboard',
      label: 'Dashboard',
      active: currentTabId === 'dashboard',
      onSelect: () => handleSelectModule('dashboard'),
    },
    {
      key: 'products',
      label: 'Products',
      active: currentTabId === 'products',
      onSelect: () => handleSelectModule('products'),
    },
    {
      key: 'udhar-khata',
      label: 'Udhar / Khata',
      active: false,
      onSelect: () => setActiveView('udhar-khata'),
    },
    {
      key: 'expenses',
      label: 'Expenses',
      active: currentTabId === 'expenses',
      onSelect: () => handleSelectModule('expenses'),
    },
    {
      key: 'reports',
      label: 'Reports',
      active: currentTabId === 'reports',
      onSelect: () => handleSelectModule('reports'),
    },
  ];

  return (
    <div className="h-[100dvh] lg:h-screen w-screen bg-[#F4F6F9] text-[#0F172A] flex overflow-hidden">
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
          className="no-print fixed inset-0 z-[80] lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Back-office navigation drawer"
        >
          <div
            className="fixed inset-0 z-[80] bg-slate-900/50 backdrop-blur-[1px]"
            onClick={() => setMobileSidebarOpen(false)}
          />
          <aside className="relative z-[90] w-[84vw] max-w-[320px] h-[100dvh] bg-white border-r border-slate-200 flex flex-col shadow-2xl text-slate-900">
            {/* Shop + Active Staff Header */}
            <div className="safe-top px-4 pt-3 pb-3 border-b border-slate-200 bg-slate-50 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-[#2563EB] flex items-center justify-center text-white shrink-0 shadow-xs">
                    <Store className="w-4 h-4 stroke-[2.25]" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-display text-sm font-bold text-slate-900 leading-tight truncate">
                      {activeStore.name}
                    </div>
                    <div className="text-[11px] font-semibold text-[#2563EB] truncate mt-0.5">
                      Back-Office · {activeRegister.name}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileSidebarOpen(false)}
                  aria-label="Close sidebar drawer"
                  className="w-10 h-10 rounded-lg hover:bg-slate-200/70 text-slate-600 flex items-center justify-center cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="mt-2.5 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-900 truncate">
                  {activeCashier?.name ?? 'Staff'}
                </span>
                <span className="font-bold uppercase text-[10px] px-2 py-0.5 rounded-full bg-[#EFF6FF] text-[#1D4ED8] border border-[#2563EB]/20 shrink-0">
                  {activeCashier?.role ?? 'staff'}
                </span>
              </div>
            </div>

            {/* 4 Collapsible Grouped Sections */}
            <nav
              className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-3"
              aria-label="Back-office navigation groups"
            >
              {isSuperAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileSidebarOpen(false);
                    setActiveView('super-admin');
                  }}
                  className="w-full min-h-[46px] px-3.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 flex items-center gap-2.5 cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4 text-[#2563EB] shrink-0" />
                  <span className="truncate">Super Admin Console</span>
                </button>
              )}

              {mobileNavGroups.map((group) => {
                const isOpen = openMobileGroups[group.id] !== false;
                return (
                  <div key={group.id} className="space-y-1">
                    <button
                      type="button"
                      data-touch-exempt="true"
                      onClick={() => toggleMobileGroup(group.id)}
                      className="w-full px-2 py-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <span>{group.label}</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform duration-150 ${
                          isOpen ? 'rotate-0' : '-rotate-90'
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="space-y-1">
                        {group.items.map((item) => {
                          const Icon = item.icon;
                          const isLocked = Boolean(item.locked);
                          return (
                            <button
                              key={item.key}
                              type="button"
                              onClick={item.onSelect}
                              aria-current={item.active ? 'page' : undefined}
                              className={`w-full min-h-[46px] px-3.5 rounded-xl flex items-center justify-between gap-2 text-[13px] transition-colors cursor-pointer ${
                                item.active
                                  ? 'bg-[#2563EB] text-white font-bold shadow-xs'
                                  : isLocked
                                    ? 'text-slate-400 hover:bg-slate-50 font-medium'
                                    : 'text-slate-800 hover:bg-slate-100 active:bg-slate-200/70 font-semibold'
                              }`}
                            >
                              <span className="flex items-center gap-3 min-w-0">
                                <Icon
                                  className={`w-4 h-4 shrink-0 ${
                                    item.active
                                      ? 'text-white'
                                      : item.accent === 'amber'
                                        ? 'text-amber-600'
                                        : isLocked
                                          ? 'text-slate-400'
                                          : 'text-slate-500'
                                  }`}
                                />
                                <span className="truncate">{item.label}</span>
                              </span>
                              {isLocked && <Lock className="w-3.5 h-3.5 shrink-0 opacity-70" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </nav>

            {/* Sticky Bottom Footer: POS Register + Lock / Logout */}
            <div className="px-3 pt-2.5 pb-safe border-t border-slate-200 bg-slate-50 space-y-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setMobileSidebarOpen(false);
                  setActiveView('register');
                }}
                className="w-full min-h-[46px] px-4 rounded-xl bg-[#EFF6FF] hover:bg-blue-100 border border-[#2563EB]/30 text-[#1D4ED8] font-display font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <ShoppingCart className="w-4 h-4 shrink-0" />
                <span>POS Register</span>
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={lockTerminal}
                  className="min-h-[42px] px-2.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 font-display font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Lock PIN</span>
                </button>
                <button
                  type="button"
                  onClick={() => void logoutCompletely()}
                  className="min-h-[42px] px-2.5 rounded-lg bg-white hover:bg-slate-200/70 border border-slate-200 text-slate-700 font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Logout</span>
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <header className="no-print safe-top bg-white border-b border-slate-200 shrink-0">
          {/* Mobile / Tablet Compact Single-Row Header (< lg) */}
          <div className="lg:hidden h-14 px-3 flex items-center justify-between gap-2.5">
            <button
              type="button"
              data-testid="mobile-sidebar-toggle"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open back-office modules"
              className="w-11 h-11 rounded-xl bg-slate-50 active:bg-[#EFF6FF] border border-slate-200 flex items-center justify-center text-slate-800 cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="flex-1 min-w-0 font-display text-[15px] font-bold text-slate-900 truncate">
              {SIDEBAR_MODULES.find((m) => m.id === currentTabId)?.label ?? 'Management'}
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

          {/* Mobile / Tablet Quick-Switch Pill Bar (< lg) */}
          <div
            className="lg:hidden px-3 pb-2.5 pt-0.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar"
            aria-label="Quick module switch"
          >
            {quickSwitchItems.map((pill) => (
              <button
                key={pill.key}
                type="button"
                data-touch-exempt="true"
                onClick={pill.onSelect}
                className={`h-8 px-3 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                  pill.active
                    ? 'bg-[#2563EB] text-white border-[#2563EB] shadow-2xs'
                    : 'bg-slate-50 text-slate-700 border-slate-200 active:bg-slate-100'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          {/* Desktop Header (lg+ 100% unchanged) */}
          <div className="hidden lg:flex h-14 px-5 items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <h1 className="font-display text-sm font-bold text-slate-900 truncate">
                {SIDEBAR_MODULES.find((m) => m.id === currentTabId)?.label ?? 'Management'}
              </h1>
              <span className="text-xs text-slate-300">|</span>
              <span className="text-xs text-slate-500 truncate">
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
          </div>
        </header>

        <main className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-4 lg:p-5 pb-safe">
          {renderModule()}
        </main>
      </div>
    </div>
  );
};
