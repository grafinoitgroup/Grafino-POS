import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  ClipboardList,
  Download,
  FileSpreadsheet,
  FileText,
  Filter,
  Printer,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { usePOS } from '../../../context/POSContext';
import {
  fmtReportMoney,
  generateReport,
  REPORT_CATALOG,
  reportToCsv,
  type GeneratedReport,
  type ReportCellValue,
  type ReportColumn,
  type ReportDataSources,
  type ReportFilters,
  type ReportId,
  type ReportSection,
} from '../../../utils/reportsEngine';
import { ReportPrintModal } from './reports/ReportPrintModal';

interface OpenReportTab {
  tabId: string;
  reportId: ReportId;
  title: string;
  filters: ReportFilters;
}

const REPORT_SECTIONS: ReportSection[] = [
  'Sales',
  'Purchases & Khata',
  'Inventory & Shifts',
];

function getDefaultMonthRange(): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return { from: `${y}-${m}-01`, to: `${y}-${m}-${d}` };
}

function formatDisplayRange(from: string, to: string): string {
  if (!from && !to) return 'All dates';
  const fmt = (iso: string) => {
    if (!iso) return 'Start';
    const [y, m, d] = iso.split('-');
    return `${Number(m)}/${Number(d)}/${y}`;
  };
  return `${fmt(from)} - ${fmt(to)}`;
}

function formatCellValue(col: ReportColumn, val: ReportCellValue | undefined): React.ReactNode {
  if (val === undefined || val === null || val === '') return '—';
  if (col.format === 'badge') {
    const text = String(val);
    const lower = text.toLowerCase();
    const cls =
      lower === 'paid' || lower === 'cash in' || lower === 'opening float'
        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
        : lower === 'partial' || lower === 'cash out'
          ? 'bg-amber-50 text-amber-700 border-amber-200'
          : 'bg-red-50 text-red-700 border-red-200';
    return (
      <span
        className={`inline-block px-2 py-0.5 rounded border font-sans text-[10px] font-bold uppercase ${cls}`}
      >
        {text}
      </span>
    );
  }
  if (typeof val === 'number') {
    if (col.format === 'money') return fmtReportMoney(val);
    if (col.format === 'percent') return `${val.toFixed(1)}%`;
    return val.toLocaleString('en-US');
  }
  return String(val);
}

export const ReportsModule: React.FC = () => {
  const {
    documents,
    products,
    categories,
    entities,
    customers,
    suppliers,
    staff,
    branches,
    cashMovements,
    zReportHistory,
    expenses,
    openingFloat,
    shiftStartedAt,
    activeBranch,
    activeRegister,
    activeCashier,
    settings,
    showToast,
  } = usePOS();

  const defaultRange = useMemo(() => getDefaultMonthRange(), []);

  // Multi-tab workspace: 'select' or open report tabId
  const [activeTabId, setActiveTabId] = useState<string>('select');
  const [openTabs, setOpenTabs] = useState<OpenReportTab[]>([]);

  // Report selector & search
  const [selectedReportId, setSelectedReportId] = useState<ReportId>('sales_products');
  const [reportSearch, setReportSearch] = useState('');

  // Filter sidebar state
  const [filters, setFilters] = useState<ReportFilters>({
    entityId: 'all',
    userId: 'all',
    registerId: 'all',
    productId: 'all',
    categoryId: 'all',
    includeSubgroups: true,
    dateFrom: defaultRange.from,
    dateTo: defaultRange.to,
  });

  // Print / PDF preview modal state
  const [printReport, setPrintReport] = useState<GeneratedReport | null>(null);

  const allRegisters = useMemo(
    () =>
      branches.flatMap((b) =>
        b.registers.map((r) => ({ ...r, branchName: b.name }))
      ),
    [branches]
  );

  const dataSources: ReportDataSources = useMemo(
    () => ({
      documents,
      products,
      categories,
      entities,
      staff,
      branches,
      cashMovements,
      zReportHistory,
      expenses,
      openingFloat,
      shiftStartedAt,
      activeRegisterId: activeRegister.id,
      activeRegisterName: activeRegister.name,
      activeCashierName: activeCashier?.name ?? 'Store Owner',
    }),
    [
      documents,
      products,
      categories,
      entities,
      staff,
      branches,
      cashMovements,
      zReportHistory,
      expenses,
      openingFloat,
      shiftStartedAt,
      activeRegister.id,
      activeRegister.name,
      activeCashier?.name,
    ]
  );

  const filteredCatalog = useMemo(() => {
    const q = reportSearch.trim().toLowerCase();
    if (!q) return REPORT_CATALOG;
    return REPORT_CATALOG.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.section.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q)
    );
  }, [reportSearch]);

  const selectedCatalogItem = useMemo(
    () => REPORT_CATALOG.find((r) => r.id === selectedReportId) ?? REPORT_CATALOG[0],
    [selectedReportId]
  );

  const activeOpenTab = useMemo(
    () => openTabs.find((t) => t.tabId === activeTabId) ?? null,
    [openTabs, activeTabId]
  );

  const activeGeneratedReport = useMemo(() => {
    if (!activeOpenTab) return null;
    return generateReport(activeOpenTab.reportId, activeOpenTab.filters, dataSources);
  }, [activeOpenTab, dataSources]);

  const applyQuickPeriod = (preset: 'today' | 'month' | 'year' | 'all') => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const today = `${y}-${m}-${d}`;
    if (preset === 'today') {
      setFilters((f) => ({ ...f, dateFrom: today, dateTo: today }));
    } else if (preset === 'month') {
      setFilters((f) => ({ ...f, dateFrom: `${y}-${m}-01`, dateTo: today }));
    } else if (preset === 'year') {
      setFilters((f) => ({ ...f, dateFrom: `${y}-01-01`, dateTo: today }));
    } else {
      setFilters((f) => ({ ...f, dateFrom: '', dateTo: '' }));
    }
  };

  const resetFilters = () => {
    const r = getDefaultMonthRange();
    setFilters({
      entityId: 'all',
      userId: 'all',
      registerId: 'all',
      productId: 'all',
      categoryId: 'all',
      includeSubgroups: true,
      dateFrom: r.from,
      dateTo: r.to,
    });
  };

  const handleShowReport = (reportId: ReportId = selectedReportId) => {
    const meta = REPORT_CATALOG.find((r) => r.id === reportId) ?? REPORT_CATALOG[0];
    const existing = openTabs.find((t) => t.reportId === reportId);
    if (existing) {
      setOpenTabs((prev) =>
        prev.map((t) =>
          t.tabId === existing.tabId ? { ...t, filters: { ...filters } } : t
        )
      );
      setActiveTabId(existing.tabId);
      return;
    }
    const tabId = `rep-${reportId}-${Date.now().toString(36)}`;
    setOpenTabs((prev) => [
      ...prev,
      {
        tabId,
        reportId: meta.id,
        title: meta.title,
        filters: { ...filters },
      },
    ]);
    setActiveTabId(tabId);
  };

  const handleCloseTab = (tabId: string) => {
    setOpenTabs((prev) => prev.filter((t) => t.tabId !== tabId));
    if (activeTabId === tabId) {
      setActiveTabId('select');
    }
  };

  const exportReportToExcel = (report: GeneratedReport) => {
    const csv = reportToCsv(report);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const slug = report.reportId.replace(/_/g, '-');
    a.download = `grafino-report-${slug}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('success', `Exported "${report.title}" to Excel/CSV`);
  };

  const handleRunAndExportExcel = () => {
    const report = generateReport(selectedReportId, filters, dataSources);
    exportReportToExcel(report);
  };

  const handleRunAndPreviewPrint = () => {
    const report = generateReport(selectedReportId, filters, dataSources);
    setPrintReport(report);
  };

  return (
    <div className="space-y-3">
      {/* Multi-Tab Bar (Aronium "Select report" + Dynamic Opened Report Tabs) */}
      <div
        className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto pb-0"
        role="tablist"
        aria-label="Reporting workspace tabs"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTabId === 'select'}
          onClick={() => setActiveTabId('select')}
          className={`px-4 py-2.5 rounded-t-lg text-xs font-bold inline-flex items-center gap-2 border border-b-0 transition-colors shrink-0 cursor-pointer ${
            activeTabId === 'select'
              ? 'bg-[#2563EB] text-white border-[#2563EB]'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Search className="w-3.5 h-3.5" />
          <span>Select report</span>
        </button>

        {openTabs.map((tab) => {
          const active = activeTabId === tab.tabId;
          return (
            <div
              key={tab.tabId}
              role="tab"
              aria-selected={active}
              className={`inline-flex items-center gap-1.5 pl-3.5 pr-2 py-2 rounded-t-lg text-xs font-bold border border-b-0 transition-colors shrink-0 ${
                active
                  ? 'bg-[#2563EB] text-white border-[#2563EB]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <button
                type="button"
                onClick={() => setActiveTabId(tab.tabId)}
                className="inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>{tab.title}</span>
              </button>
              <button
                type="button"
                aria-label={`Close report ${tab.title}`}
                onClick={() => handleCloseTab(tab.tabId)}
                className={`w-5 h-5 rounded flex items-center justify-center cursor-pointer ${
                  active ? 'hover:bg-white/20 text-white' : 'hover:bg-slate-200 text-slate-500'
                }`}
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}
      </div>

      {/* TAB 1: SELECT REPORT & FILTER PANEL */}
      {activeTabId === 'select' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Pane: Select report to view or print */}
          <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden flex flex-col">
            <div className="px-3.5 lg:px-5 py-3 lg:py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900">
                  Select report to view or print
                </h2>
                <p className="text-[11px] text-slate-500">
                  Choose a report below, adjust filters on the right, then click Show report or double-click any row.
                </p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  aria-label="Search reports"
                  value={reportSearch}
                  onChange={(e) => setReportSearch(e.target.value)}
                  placeholder="Search reports"
                  className="w-full h-9 pl-8.5 pr-8 rounded-lg bg-white border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                />
                {reportSearch && (
                  <button
                    type="button"
                    aria-label="Clear report search"
                    onClick={() => setReportSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="p-3 lg:p-4 max-h-[340px] lg:max-h-[650px] overflow-y-auto space-y-5">
              {REPORT_SECTIONS.map((section) => {
                const items = filteredCatalog.filter((r) => r.section === section);
                if (items.length === 0) return null;
                return (
                  <div key={section} className="space-y-1">
                    <div className="pb-1.5 mb-2 border-b border-slate-200 flex items-center justify-between">
                      <h3 className="font-display text-sm font-bold text-slate-900">
                        {section}
                      </h3>
                      <span className="text-[11px] font-mono text-slate-400">
                        {items.length} report{items.length === 1 ? '' : 's'}
                      </span>
                    </div>

                    <div className="space-y-0.5" role="listbox" aria-label={`${section} reports`}>
                      {items.map((item) => {
                        const selected = selectedReportId === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            role="option"
                            aria-selected={selected}
                            onClick={() => setSelectedReportId(item.id)}
                            onDoubleClick={() => {
                              setSelectedReportId(item.id);
                              handleShowReport(item.id);
                            }}
                            className={`w-full px-3 py-2 rounded-lg text-left transition-colors flex items-center justify-between gap-3 border cursor-pointer ${
                              selected
                                ? 'bg-[#EFF6FF] border-[#2563EB] text-[#1D4ED8]'
                                : 'bg-white border-transparent hover:bg-slate-50 text-slate-800'
                            }`}
                          >
                            <span className="flex items-center gap-2.5 min-w-0">
                              <ClipboardList
                                className={`w-4 h-4 shrink-0 ${
                                  selected ? 'text-[#2563EB]' : 'text-slate-400'
                                }`}
                              />
                              <span className="text-xs font-semibold truncate">{item.title}</span>
                            </span>
                            <span
                              className={`text-[11px] truncate max-w-[55%] hidden md:inline ${
                                selected ? 'text-[#2563EB]/80' : 'text-slate-400'
                              }`}
                            >
                              {item.description}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {filteredCatalog.length === 0 && (
                <div className="py-12 text-center text-xs text-slate-400">
                  No reports match &ldquo;{reportSearch}&rdquo;.
                </div>
              )}
            </div>
          </section>

          {/* Right Pane: Filter Sidebar & 2x2 Action Grid */}
          <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
            <div className="px-4 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Filter className="w-4 h-4 text-[#2563EB]" />
                <h2 className="font-display text-base font-bold text-slate-900">Filter</h2>
              </div>
              <button
                type="button"
                onClick={resetFilters}
                className="text-[11px] font-semibold text-slate-500 hover:text-[#2563EB] inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            </div>

            <div className="p-4 space-y-3.5 text-xs">
              {/* Active report preview banner */}
              <div className="px-3 py-2 rounded-lg bg-[#EFF6FF] border border-[#2563EB]/25">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#2563EB]">
                  Selected Report
                </div>
                <div className="font-display font-bold text-slate-900 text-xs mt-0.5">
                  {selectedCatalogItem.section} · {selectedCatalogItem.title}
                </div>
              </div>

              {/* Customers & suppliers */}
              <div>
                <label htmlFor="rep-flt-entity" className="block font-semibold text-slate-700 mb-1">
                  Customers &amp; suppliers
                </label>
                <select
                  id="rep-flt-entity"
                  value={filters.entityId}
                  onChange={(e) => setFilters((f) => ({ ...f, entityId: e.target.value }))}
                  className="w-full h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 focus:outline-none focus:border-[#2563EB]"
                >
                  <option value="all">All</option>
                  {customers.length > 0 && (
                    <optgroup label="Customers">
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.code})
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {suppliers.length > 0 && (
                    <optgroup label="Suppliers">
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.code})
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>

              {/* User */}
              <div>
                <label htmlFor="rep-flt-user" className="block font-semibold text-slate-700 mb-1">
                  User
                </label>
                <select
                  id="rep-flt-user"
                  value={filters.userId}
                  onChange={(e) => setFilters((f) => ({ ...f, userId: e.target.value }))}
                  className="w-full h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 focus:outline-none focus:border-[#2563EB]"
                >
                  <option value="all">All</option>
                  {staff.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.role})
                    </option>
                  ))}
                </select>
              </div>

              {/* Cash register */}
              <div>
                <label htmlFor="rep-flt-reg" className="block font-semibold text-slate-700 mb-1">
                  Cash register
                </label>
                <select
                  id="rep-flt-reg"
                  value={filters.registerId}
                  onChange={(e) => setFilters((f) => ({ ...f, registerId: e.target.value }))}
                  className="w-full h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 focus:outline-none focus:border-[#2563EB]"
                >
                  <option value="all">All</option>
                  {allRegisters.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} — {r.branchName}
                    </option>
                  ))}
                </select>
              </div>

              {/* Product */}
              <div>
                <label htmlFor="rep-flt-prod" className="block font-semibold text-slate-700 mb-1">
                  Product
                </label>
                <select
                  id="rep-flt-prod"
                  value={filters.productId}
                  onChange={(e) => setFilters((f) => ({ ...f, productId: e.target.value }))}
                  className="w-full h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 focus:outline-none focus:border-[#2563EB]"
                >
                  <option value="all">All</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.sku} — {p.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Product group */}
              <div>
                <label htmlFor="rep-flt-group" className="block font-semibold text-slate-700 mb-1">
                  Product group
                </label>
                <select
                  id="rep-flt-group"
                  value={filters.categoryId}
                  onChange={(e) => setFilters((f) => ({ ...f, categoryId: e.target.value }))}
                  className="w-full h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 focus:outline-none focus:border-[#2563EB]"
                >
                  <option value="all">Products (All groups)</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.parentId ? `↳ ${c.name}` : c.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Include subgroups checkbox */}
              <label className="inline-flex items-center gap-2 text-slate-700 font-medium cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={filters.includeSubgroups}
                  onChange={(e) =>
                    setFilters((f) => ({ ...f, includeSubgroups: e.target.checked }))
                  }
                  className="w-4 h-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
                />
                <span>Include subgroups</span>
              </label>

              {/* Period Date Range Picker */}
              <div className="pt-1 border-t border-slate-200 space-y-2">
                <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                  <Calendar className="w-4 h-4 text-[#2563EB] shrink-0" />
                  <span className="font-mono font-semibold text-slate-800 text-xs">
                    {formatDisplayRange(filters.dateFrom, filters.dateTo)}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label htmlFor="rep-flt-from" className="block text-[10px] font-semibold text-slate-500 mb-1">
                      From
                    </label>
                    <input
                      id="rep-flt-from"
                      type="date"
                      value={filters.dateFrom}
                      onChange={(e) => setFilters((f) => ({ ...f, dateFrom: e.target.value }))}
                      className="w-full h-8 px-2 rounded-lg bg-slate-50 border border-slate-200 font-mono text-[11px] text-slate-900"
                    />
                  </div>
                  <div>
                    <label htmlFor="rep-flt-to" className="block text-[10px] font-semibold text-slate-500 mb-1">
                      To
                    </label>
                    <input
                      id="rep-flt-to"
                      type="date"
                      value={filters.dateTo}
                      onChange={(e) => setFilters((f) => ({ ...f, dateTo: e.target.value }))}
                      className="w-full h-8 px-2 rounded-lg bg-slate-50 border border-slate-200 font-mono text-[11px] text-slate-900"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1">
                  {(
                    [
                      { id: 'today', label: 'Today' },
                      { id: 'month', label: 'Month' },
                      { id: 'year', label: 'Year' },
                      { id: 'all', label: 'All' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => applyQuickPeriod(p.id)}
                      className="h-7 rounded bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 2x2 Aronium Action Button Grid: Show report | Print / Excel | PDF */}
              <div className="pt-2 border-t border-slate-200 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleShowReport(selectedReportId)}
                  className="h-10 px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-display font-bold text-xs inline-flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>Show report</span>
                </button>
                <button
                  type="button"
                  onClick={handleRunAndPreviewPrint}
                  className="h-10 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-slate-600" />
                  <span>Print</span>
                </button>
                <button
                  type="button"
                  onClick={handleRunAndExportExcel}
                  className="h-10 px-3 rounded-lg bg-white hover:bg-emerald-50 border border-slate-300 text-slate-800 font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  onClick={handleRunAndPreviewPrint}
                  className="h-10 px-3 rounded-lg bg-white hover:bg-red-50 border border-slate-300 text-slate-800 font-semibold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-red-600" />
                  <span>PDF</span>
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* OPENED REPORT VIEWER TAB */}
      {activeOpenTab && activeGeneratedReport && (
        <div className="space-y-4">
          {/* Viewer Toolbar & Filter Chips */}
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 lg:p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-[#EFF6FF] border border-[#2563EB]/25 text-[#2563EB] text-[10px] font-bold uppercase">
                  {activeGeneratedReport.section}
                </span>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  {activeGeneratedReport.title}
                </h2>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                {activeGeneratedReport.filterSummary.map((chip) => (
                  <span
                    key={chip}
                    className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium"
                  >
                    {chip}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTabId('select')}
                className="h-9 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Filters</span>
              </button>
              <button
                type="button"
                onClick={() => exportReportToExcel(activeGeneratedReport)}
                className="h-9 px-3 rounded-lg bg-white hover:bg-emerald-50 border border-slate-200 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                <span>Excel</span>
              </button>
              <button
                type="button"
                onClick={() => setPrintReport(activeGeneratedReport)}
                className="h-9 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-red-600" />
                <span>PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setPrintReport(activeGeneratedReport)}
                className="h-9 px-3.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-display font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print</span>
              </button>
            </div>
          </div>

          {/* KPI Strip */}
          <div
            className={`grid grid-cols-1 sm:grid-cols-2 ${
              activeGeneratedReport.kpis.length > 4 ? 'lg:grid-cols-3' : 'lg:grid-cols-4'
            } gap-3`}
          >
            {activeGeneratedReport.kpis.map((kpi) => (
              <div
                key={kpi.label}
                className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs"
              >
                <div className="text-xs font-semibold text-slate-500">{kpi.label}</div>
                <div
                  className={`mt-1.5 font-mono tabular-nums text-xl font-extrabold ${
                    kpi.tone === 'primary'
                      ? 'text-[#2563EB]'
                      : kpi.tone === 'success'
                        ? 'text-emerald-700'
                        : kpi.tone === 'warning'
                          ? 'text-amber-700'
                          : kpi.tone === 'danger'
                            ? 'text-red-600'
                            : 'text-slate-900'
                  }`}
                >
                  {kpi.value}
                </div>
              </div>
            ))}
          </div>

          {/* Report Data Table */}
          <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-800">
                {activeGeneratedReport.description}
              </span>
              <span className="font-mono text-slate-500 whitespace-nowrap">
                {activeGeneratedReport.rows.length} row(s)
              </span>
            </div>

            <div className="w-full overflow-x-auto max-h-[460px] overflow-y-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[10px]">
                  <tr>
                    {activeGeneratedReport.columns.map((col) => (
                      <th
                        key={col.key}
                        className={`py-2.5 px-3 whitespace-nowrap ${
                          col.align === 'right'
                            ? 'text-right'
                            : col.align === 'center'
                              ? 'text-center'
                              : 'text-left'
                        }`}
                      >
                        {col.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {activeGeneratedReport.rows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={activeGeneratedReport.columns.length}
                        className="py-12 text-center text-slate-400"
                      >
                        No records match the selected period and filters. Try expanding the Date Range to &ldquo;Year&rdquo; or &ldquo;All&rdquo;.
                      </td>
                    </tr>
                  ) : (
                    activeGeneratedReport.rows.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50 transition-colors">
                        {activeGeneratedReport.columns.map((col) => (
                          <td
                            key={col.key}
                            className={`py-2.5 px-3 whitespace-nowrap ${
                              col.align === 'right'
                                ? 'text-right font-mono tabular-nums'
                                : col.align === 'center'
                                  ? 'text-center'
                                  : 'text-left'
                            } ${
                              col.format === 'money'
                                ? 'font-bold text-slate-900'
                                : 'text-slate-700'
                            }`}
                          >
                            {formatCellValue(col, row.cells[col.key])}
                          </td>
                        ))}
                      </tr>
                    ))
                  )}
                </tbody>
                {activeGeneratedReport.rows.length > 0 && (
                  <tfoot className="sticky bottom-0 bg-slate-100 border-t-2 border-slate-300 font-bold text-slate-900">
                    <tr>
                      {activeGeneratedReport.columns.map((col) => (
                        <td
                          key={col.key}
                          className={`py-2.5 px-3 whitespace-nowrap ${
                            col.align === 'right'
                              ? 'text-right font-mono tabular-nums'
                              : col.align === 'center'
                                ? 'text-center'
                                : 'text-left'
                          }`}
                        >
                          {formatCellValue(col, activeGeneratedReport.totals[col.key])}
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Print / PDF Preview Modal */}
      {printReport && (
        <ReportPrintModal
          report={printReport}
          branch={activeBranch}
          settings={settings}
          onExportExcel={() => exportReportToExcel(printReport)}
          onClose={() => setPrintReport(null)}
        />
      )}
    </div>
  );
};
