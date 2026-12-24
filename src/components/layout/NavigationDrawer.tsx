import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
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
  Monitor,
  Package,
  RotateCcw,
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
import { canAccessBackOffice, canManageStoreStaff } from '../../utils/posEngine';

interface NavGroupConfig {
  id: string;
  label: string;
  items: Array<{
    key: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    active: boolean;
    locked?: boolean;
    accent?: 'amber' | 'default';
    onSelect: () => void;
  }>;
}

export const NavigationDrawer: React.FC = () => {
  const {
    drawerOpen,
    setDrawerOpen,
    activeView,
    setActiveView,
    activeManagementModule,
    setActiveManagementModule,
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

  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    overview: true,
    sales: true,
    catalog: true,
    finance: true,
    quick: true,
  });

  useEffect(() => {
    if (!drawerOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [drawerOpen]);

  if (!drawerOpen) return null;

  const allowBackOffice = canAccessBackOffice(activeCashier);
  const canManageAdminModules = canManageStoreStaff(activeCashier);

  const toggleGroup = (id: string) => {
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const navigateToModule = (mod: ManagementModuleId) => {
    setActiveManagementModule(mod);
    setActiveView('management');
    setDrawerOpen(false);
  };

  const groups: NavGroupConfig[] = [
    ...(allowBackOffice
      ? [
          {
            id: 'overview',
            label: 'Overview',
            items: [
              {
                key: 'dashboard',
                label: 'Dashboard',
                icon: LayoutDashboard,
                active: activeView === 'management' && activeManagementModule === 'dashboard',
                onSelect: () => navigateToModule('dashboard'),
              },
            ],
          },
        ]
      : []),
    {
      id: 'sales',
      label: 'Sales & Ledger',
      items: [
        {
          key: 'udhar-khata',
          label: 'Udhar / Khata',
          icon: BookOpen,
          active: activeView === 'udhar-khata',
          accent: 'amber' as const,
          onSelect: () => {
            setActiveView('udhar-khata');
            setDrawerOpen(false);
          },
        },
        ...(allowBackOffice
          ? [
              {
                key: 'documents',
                label: 'Documents Ledger',
                icon: FileText,
                active: activeView === 'management' && activeManagementModule === 'documents',
                onSelect: () => navigateToModule('documents'),
              },
            ]
          : []),
        {
          key: 'z-report-audit',
          label: 'Z-Reports & Audit Log',
          icon: FileBarChart2,
          active: activeView === 'z-report',
          onSelect: () => {
            setActiveView('z-report');
            setDrawerOpen(false);
          },
        },
      ],
    },
    ...(allowBackOffice
      ? [
          {
            id: 'catalog',
            label: 'Catalog & Stock',
            items: [
              {
                key: 'products',
                label: 'Products',
                icon: Package,
                active: activeView === 'management' && activeManagementModule === 'products',
                onSelect: () => navigateToModule('products'),
              },
              {
                key: 'stock-expiry',
                label: 'Stock & Expiry',
                icon: Warehouse,
                active: activeView === 'management' && activeManagementModule === 'stock-expiry',
                onSelect: () => navigateToModule('stock-expiry'),
              },
              {
                key: 'barcode-labels',
                label: 'Barcode Printing',
                icon: Tag,
                active: activeView === 'management' && activeManagementModule === 'barcode-labels',
                onSelect: () => navigateToModule('barcode-labels'),
              },
              {
                key: 'promotions',
                label: 'Promotions',
                icon: BadgePercent,
                active: activeView === 'management' && activeManagementModule === 'promotions',
                onSelect: () => navigateToModule('promotions'),
              },
              {
                key: 'entities',
                label: 'Customers & Suppliers',
                icon: Users,
                active: activeView === 'management' && activeManagementModule === 'entities',
                onSelect: () => navigateToModule('entities'),
              },
              {
                key: 'ai-bulk-import',
                label: 'AI Bulk Import',
                icon: Bot,
                active: activeView === 'management' && activeManagementModule === 'ai-bulk-import',
                onSelect: () => navigateToModule('ai-bulk-import'),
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
                active: activeView === 'management' && activeManagementModule === 'expenses',
                onSelect: () => navigateToModule('expenses'),
              },
              {
                key: 'reports',
                label: 'Reports',
                icon: BarChart3,
                active: activeView === 'management' && activeManagementModule === 'reports',
                onSelect: () => navigateToModule('reports'),
              },
              {
                key: 'branches-cashiers',
                label: 'Branches & Cashiers',
                icon: GitBranch,
                locked: !canManageAdminModules,
                active:
                  activeView === 'management' && activeManagementModule === 'branches-cashiers',
                onSelect: () => navigateToModule('branches-cashiers'),
              },
              {
                key: 'company-users',
                label: 'Company Users',
                icon: Building2,
                locked: !canManageAdminModules,
                active: activeView === 'management' && activeManagementModule === 'company-users',
                onSelect: () => navigateToModule('company-users'),
              },
              {
                key: 'settings',
                label: 'Settings',
                icon: Settings,
                locked: !canManageAdminModules,
                active: activeView === 'management' && activeManagementModule === 'settings',
                onSelect: () => navigateToModule('settings'),
              },
            ],
          },
        ]
      : []),
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-start lg:justify-end bg-slate-900/50 backdrop-blur-[1px] transition-opacity"
      role="dialog"
      aria-modal="true"
      aria-label="Grafino POS Navigation Menu"
    >
      {/* Light-Theme Slide-Over Drawer (Left on mobile/tablet, Right on desktop) */}
      <aside className="order-1 lg:order-2 w-[84vw] max-w-[320px] lg:w-80 lg:max-w-[85vw] h-[100dvh] bg-white border-r lg:border-r-0 lg:border-l border-slate-200 flex flex-col shadow-2xl text-slate-900 animate-in slide-in-from-left lg:slide-in-from-right duration-200">
        {/* Compact Shop + Active Staff Header */}
        <div className="safe-top px-4 pt-3 pb-3 border-b border-slate-200 bg-slate-50 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-[#2563EB] flex items-center justify-center text-white shrink-0 shadow-xs">
                <Store className="w-4 h-4 stroke-[2.25]" />
              </div>
              <div className="min-w-0">
                <div className="font-display font-bold text-sm text-slate-900 leading-tight truncate">
                  {activeStore.name || 'Grafino POS'}
                </div>
                <div className="flex items-center gap-1 text-[11px] text-slate-500 truncate mt-0.5">
                  <Monitor className="w-3 h-3 text-[#2563EB] shrink-0" />
                  <span className="truncate">{activeRegister.name}</span>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close menu"
              className="w-10 h-10 lg:w-8 lg:h-8 rounded-lg hover:bg-slate-200/70 flex items-center justify-center text-slate-500 hover:text-slate-900 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="mt-2.5 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 truncate">
                {activeCashier?.name ?? 'Cashier'}
              </div>
              {activeCashier?.email && (
                <div className="text-[10px] text-slate-500 truncate">{activeCashier.email}</div>
              )}
            </div>
            <span className="font-bold uppercase text-[10px] px-2 py-0.5 rounded-full bg-[#EFF6FF] text-[#1D4ED8] border border-[#2563EB]/20 shrink-0">
              {activeCashier?.role ?? 'cashier'}
            </span>
          </div>
        </div>

        {/* Scrollable Grouped Navigation */}
        <nav className="flex-1 min-h-0 px-3 py-3 space-y-3 overflow-y-auto" aria-label="Main sections">
          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => {
                setActiveView('super-admin');
                setDrawerOpen(false);
              }}
              className={`w-full min-h-[46px] px-3.5 rounded-xl text-left flex items-center gap-3 transition-colors cursor-pointer ${
                activeView === 'super-admin'
                  ? 'bg-[#EFF6FF] text-[#1D4ED8] border border-[#2563EB]/35 font-bold shadow-2xs'
                  : 'text-slate-800 hover:bg-slate-50 border border-slate-200/70 font-semibold'
              }`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0 text-[#2563EB]" />
              <span className="text-sm truncate">Super Admin Console</span>
            </button>
          )}

          {groups.map((group) => {
            const isOpen = openGroups[group.id] !== false;
            return (
              <div key={group.id} className="space-y-1">
                <button
                  type="button"
                  data-touch-exempt="true"
                  onClick={() => toggleGroup(group.id)}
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
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={item.onSelect}
                          aria-current={item.active ? 'page' : undefined}
                          className={`w-full min-h-[46px] px-3.5 rounded-xl text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                            item.active
                              ? 'bg-[#2563EB] text-white shadow-xs font-bold'
                              : item.locked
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
                                    : item.locked
                                      ? 'text-slate-400'
                                      : 'text-slate-500'
                              }`}
                            />
                            <span className="text-[13px] truncate">{item.label}</span>
                          </span>
                          {item.locked && <Lock className="w-3.5 h-3.5 shrink-0 opacity-70" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}

          {!allowBackOffice && (
            <div className="px-3.5 py-3 rounded-xl bg-slate-50 border border-slate-200 text-slate-500 flex items-start gap-2.5">
              <Lock className="w-4 h-4 shrink-0 mt-0.5 text-slate-400" />
              <div className="min-w-0">
                <div className="font-display font-semibold text-xs text-slate-700">
                  Management Restricted
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 leading-snug">
                  Cashier role has POS Register access only.
                </div>
              </div>
            </div>
          )}

          {/* Register Quick Actions */}
          <div className="pt-2 border-t border-slate-100 space-y-1">
            <button
              type="button"
              data-touch-exempt="true"
              onClick={() => toggleGroup('quick')}
              className="w-full px-2 py-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-400 hover:text-slate-600 cursor-pointer"
            >
              <span>Shift Actions</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-150 ${
                  openGroups.quick !== false ? 'rotate-0' : '-rotate-90'
                }`}
              />
            </button>
            {openGroups.quick !== false && (
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    setQuickReturnModalOpen(true);
                  }}
                  className="w-full min-h-[46px] px-3.5 rounded-xl text-left flex items-center gap-3 text-slate-800 hover:bg-amber-50 active:bg-amber-100/70 transition-colors cursor-pointer font-semibold"
                >
                  <RotateCcw className="w-4 h-4 shrink-0 text-amber-600" />
                  <span className="text-[13px] truncate">Quick Return / Refund (220)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    setCashInOutModalOpen(true);
                  }}
                  className="w-full min-h-[46px] px-3.5 rounded-xl text-left flex items-center gap-3 text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer font-semibold"
                >
                  <ArrowLeftRight className="w-4 h-4 shrink-0 text-slate-500" />
                  <span className="text-[13px] truncate">Cash In / Out</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    setZReportModalOpen(true);
                  }}
                  className="w-full min-h-[46px] px-3.5 rounded-xl text-left flex items-center gap-3 text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer font-semibold"
                >
                  <FileBarChart2 className="w-4 h-4 shrink-0 text-slate-500" />
                  <span className="text-[13px] truncate">End of Day Z-Report</span>
                </button>
              </div>
            )}
          </div>
        </nav>

        {/* Sticky Bottom Footer: POS Register + Lock / Logout */}
        <div className="px-3 pt-2.5 pb-safe border-t border-slate-200 bg-slate-50 space-y-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setActiveView('register');
              setDrawerOpen(false);
            }}
            className={`w-full min-h-[46px] px-4 rounded-xl font-display font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer ${
              activeView === 'register'
                ? 'bg-[#2563EB] text-white shadow-xs'
                : 'bg-[#EFF6FF] hover:bg-blue-100 border border-[#2563EB]/30 text-[#1D4ED8]'
            }`}
          >
            <ShoppingCart className="w-4 h-4" />
            <span>POS Register</span>
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={lockTerminal}
              className="min-h-[42px] px-2.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 font-display font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Lock PIN</span>
            </button>
            <button
              type="button"
              onClick={() => void logoutCompletely()}
              className="min-h-[42px] px-2.5 rounded-lg bg-white hover:bg-slate-200/70 border border-slate-200 text-slate-700 font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Logout</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Clickable backdrop */}
      <button
        type="button"
        aria-label="Close navigation menu"
        onClick={() => setDrawerOpen(false)}
        className="order-2 lg:order-1 flex-1 cursor-default"
      />
    </div>
  );
};
