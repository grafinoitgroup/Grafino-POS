import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  EyeOff,
  FileBarChart2,
  MessageCircle,
  Printer,
  Search,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import type { AuditLogAction, ZReportArchive } from '../../types/pos';
import { formatMoney, roundMoney } from '../../utils/posEngine';
import { BackOfficeHeader } from './BackOfficeHeader';

const AUDIT_ACTION_META: Record<
  AuditLogAction,
  { label: string; badgeClass: string }
> = {
  void_sale: {
    label: 'Void / Refund',
    badgeClass: 'bg-red-50 text-red-700 border-red-200',
  },
  manual_discount: {
    label: 'Manual Discount',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  price_change: {
    label: 'Price Change',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  delete_product: {
    label: 'Delete Product',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  delete_expense: {
    label: 'Delete Expense',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-200',
  },
  blind_shift_close: {
    label: 'Shift Close',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
};

function getTodayDateKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

export const ZReportView: React.FC = () => {
  const {
    activeStore,
    activeBranch,
    activeRegister,
    activeCashier,
    shiftStartedAt,
    zReport,
    zReportHistory,
    expenses,
    auditLogs,
    settings,
    closeShiftAndStartNew,
    showToast,
  } = usePOS();

  const normalizedRole = (activeCashier?.role || '').toLowerCase();
  const isOwnerOrAdmin =
    normalizedRole === 'owner' ||
    normalizedRole === 'admin' ||
    normalizedRole === 'super_admin';
  const blindCloseEnabled = Boolean(settings.blindCloseEnabled);
  const isBlindForCashier = blindCloseEnabled && !isOwnerOrAdmin;

  const [activeTab, setActiveTab] = useState<'zreport' | 'audit'>('zreport');
  const [countedCash, setCountedCash] = useState(
    isBlindForCashier ? '' : zReport.expectedCashInDrawer.toFixed(2)
  );
  const [nextFloat, setNextFloat] = useState('250.00');
  const [submitting, setSubmitting] = useState(false);
  const [submittedArchive, setSubmittedArchive] = useState<ZReportArchive | null>(null);

  // Audit Log filters (Owner/Admin only)
  const [auditSearch, setAuditSearch] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState<'all' | AuditLogAction>('all');

  const hasCountInput = countedCash.trim() !== '' && Number.isFinite(Number(countedCash));
  const countedNumeric = hasCountInput ? Math.max(0, Number.parseFloat(countedCash)) : 0;
  const activeSummary = submittedArchive ? submittedArchive.summary : zReport;
  const displayExpectedCash = submittedArchive
    ? submittedArchive.expectedCash ?? submittedArchive.summary.expectedCashInDrawer
    : zReport.expectedCashInDrawer;
  const displayCountedCash = submittedArchive ? submittedArchive.countedCash : countedNumeric;
  const variance = submittedArchive
    ? submittedArchive.cashVariance ?? submittedArchive.variance
    : roundMoney(countedNumeric - zReport.expectedCashInDrawer);
  const netCashMovements = roundMoney(activeSummary.cashInTotal - activeSummary.cashOutTotal);

  const todayKey = getTodayDateKey();
  const todaysExpenses = useMemo(
    () =>
      roundMoney(
        expenses
          .filter((exp) => (exp.date || '').slice(0, 10) === todayKey)
          .reduce((sum, exp) => sum + (Number(exp.amount) || 0), 0)
      ),
    [expenses, todayKey]
  );
  const trueNetProfit = roundMoney(activeSummary.grossProfit - todaysExpenses);
  const digitalCardTotal = roundMoney(activeSummary.cardSales + activeSummary.mobileSales);

  const whatsappUrl = useMemo(() => {
    const shopName = settings.companyName || activeStore.name || 'Grafino POS';
    const dateLabel = new Date(submittedArchive?.closedAt || Date.now()).toLocaleDateString();
    const lines = [
      `*${shopName} — Daily Closing Summary*`,
      `Date: ${dateLabel}`,
      `Branch: ${activeBranch.name} (${activeRegister.name})`,
      submittedArchive ? `Shift: ${submittedArchive.shiftNumber}` : '',
      ``,
      `Total Sales: ${formatMoney(activeSummary.netSales)}`,
      `Cash Sales: ${formatMoney(activeSummary.cashSales)}`,
      `Digital/Card: ${formatMoney(digitalCardTotal)}`,
      `Udhar (Credit): ${formatMoney(activeSummary.creditSales)}`,
      `Today's Expenses: ${formatMoney(todaysExpenses)}`,
      `True Net Profit: ${formatMoney(trueNetProfit)}`,
    ];
    if (isOwnerOrAdmin) {
      lines.push(
        `Cash Variance: ${variance >= 0 ? '+' : ''}${formatMoney(variance)} (Counted ${formatMoney(
          displayCountedCash
        )} vs Expected ${formatMoney(displayExpectedCash)})`
      );
    }
    return `https://wa.me/?text=${encodeURIComponent(lines.filter(Boolean).join('\n'))}`;
  }, [
    settings.companyName,
    activeStore.name,
    activeBranch.name,
    activeRegister.name,
    submittedArchive,
    activeSummary,
    digitalCardTotal,
    todaysExpenses,
    trueNetProfit,
    isOwnerOrAdmin,
    variance,
    displayCountedCash,
    displayExpectedCash,
  ]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((entry) => {
      if (auditActionFilter !== 'all' && entry.action !== auditActionFilter) return false;
      if (!q) return true;
      const meta = AUDIT_ACTION_META[entry.action];
      return (
        entry.detail.toLowerCase().includes(q) ||
        entry.staffName.toLowerCase().includes(q) ||
        (entry.role || '').toLowerCase().includes(q) ||
        (meta?.label || entry.action).toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditSearch, auditActionFilter]);

  const handleCloseShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBlindForCashier && !hasCountInput) {
      showToast('warning', 'Enter your physical counted cash amount before closing the shift.');
      return;
    }
    setSubmitting(true);
    try {
      const parsedNext = Number.parseFloat(nextFloat);
      const archived = await closeShiftAndStartNew(
        Number.isNaN(parsedNext) ? 250 : Math.max(0, parsedNext),
        countedNumeric
      );
      setSubmittedArchive(archived);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6F9] text-slate-900 flex flex-col">
      <BackOfficeHeader
        title="End of Day Z-Report"
        subtitle="Full shift financial summary, blind shift reconciliation, WhatsApp summary, and staff audit log."
      />

      <main className="flex-1 max-w-6xl w-full mx-auto p-3 sm:p-4 lg:p-6 space-y-4 lg:space-y-6">
        {/* Owner/Admin Tab Switcher */}
        {isOwnerOrAdmin && (
          <div className="print:hidden flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex max-w-full overflow-x-auto no-scrollbar rounded-lg border border-slate-200 bg-white p-1 gap-1 shadow-xs">
              <button
                type="button"
                onClick={() => setActiveTab('zreport')}
                className={`h-8 min-h-[42px] md:min-h-0 px-3.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  activeTab === 'zreport'
                    ? 'bg-[#2563EB] text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <FileBarChart2 className="w-3.5 h-3.5" />
                <span>Z-Report &amp; Shift Variance</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('audit')}
                className={`h-8 min-h-[42px] md:min-h-0 px-3.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  activeTab === 'audit'
                    ? 'bg-[#2563EB] text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5" />
                <span>Staff Audit Log ({auditLogs.length})</span>
              </button>
            </div>

            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs"
            >
              <MessageCircle className="w-4 h-4" />
              <span>Send Daily Summary on WhatsApp</span>
            </a>
          </div>
        )}

        {activeTab === 'audit' && isOwnerOrAdmin ? (
          <section className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
            <div className="px-4 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
                  <ClipboardList className="w-4 h-4 text-[#2563EB]" />
                  <span>Immutable Staff Audit Log</span>
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Tracks voids, refunds, manual discounts, price edits, deleted products/expenses,
                  and blind shift closes.
                </p>
              </div>
              <div className="w-full sm:w-auto flex flex-wrap items-center gap-2">
                <div className="relative flex-1 sm:flex-initial min-w-[160px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={auditSearch}
                    onChange={(e) => setAuditSearch(e.target.value)}
                    placeholder="Search staff or details..."
                    className="h-8 w-full sm:w-52 pl-8 pr-2.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
                <select
                  value={auditActionFilter}
                  onChange={(e) =>
                    setAuditActionFilter(e.target.value as 'all' | AuditLogAction)
                  }
                  aria-label="Filter audit actions"
                  className="h-8 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:border-[#2563EB]"
                >
                  <option value="all">All Actions</option>
                  <option value="void_sale">Void / Refund</option>
                  <option value="manual_discount">Manual Discount</option>
                  <option value="price_change">Price Change</option>
                  <option value="delete_product">Delete Product</option>
                  <option value="delete_expense">Delete Expense</option>
                  <option value="blind_shift_close">Shift Close</option>
                </select>
              </div>
            </div>

            <div className="w-full overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500 uppercase text-[11px] font-bold border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-4 whitespace-nowrap">Date / Time</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Staff</th>
                    <th className="py-2.5 px-4 whitespace-nowrap">Action</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Amount</th>
                    <th className="py-2.5 px-4">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredAuditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-10 px-4 text-center text-slate-500">
                        No audit log entries match the current filter.
                      </td>
                    </tr>
                  ) : (
                    filteredAuditLogs.map((entry) => {
                      const meta = AUDIT_ACTION_META[entry.action] ?? {
                        label: entry.action,
                        badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
                      };
                      return (
                        <tr key={entry.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                            {new Date(entry.createdAt).toLocaleString()}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <div className="font-semibold text-slate-900">{entry.staffName}</div>
                            <div className="text-[10px] uppercase tracking-wider text-slate-500">
                              {entry.role}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded border text-[10px] font-bold ${meta.badgeClass}`}
                            >
                              {meta.label}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap font-semibold text-slate-800">
                            {typeof entry.amount === 'number'
                              ? `${entry.action === 'blind_shift_close' && entry.amount > 0 ? '+' : ''}${formatMoney(entry.amount)}`
                              : '—'}
                          </td>
                          <td className="py-2.5 px-4 text-slate-700 min-w-[260px]">
                            {entry.detail}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        ) : (
          <>
            {submittedArchive && (
              <div className="p-4 rounded-xl bg-[#EFF6FF] border border-[#2563EB]/40 flex items-center gap-3 text-sm text-[#1E3A8A]">
                <CheckCircle2 className="w-5 h-5 text-[#2563EB] shrink-0" />
                <span>
                  Shift <strong>{submittedArchive.shiftNumber}</strong> archived successfully.
                  {isBlindForCashier
                    ? ` Counted cash (${formatMoney(submittedArchive.countedCash)}) recorded — full variance breakdown is visible to Store Owner/Admin only.`
                    : ' Register float has been reset for the next shift.'}
                </span>
              </div>
            )}

            {/* Top KPI Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4">
              <div className="p-4 rounded-xl bg-white border border-slate-200">
                <div className="text-xs text-slate-500">Net Sales (Incl. Tax)</div>
                <div className="mt-1.5 font-mono tabular-nums text-2xl font-extrabold text-[#2563EB]">
                  {formatMoney(activeSummary.netSales)}
                </div>
                <div className="mt-1 text-xs text-slate-500 tabular-nums">
                  {activeSummary.completedSalesCount} receipts · Avg{' '}
                  {formatMoney(activeSummary.averageBasket)}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-white border border-slate-200">
                <div className="text-xs text-slate-500">True Net Profit (Today)</div>
                <div
                  className={`mt-1.5 font-mono tabular-nums text-2xl font-bold ${
                    trueNetProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {formatMoney(trueNetProfit)}
                </div>
                <div className="mt-1 text-xs text-slate-500 tabular-nums">
                  Expenses: {formatMoney(todaysExpenses)}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-white border border-slate-200">
                <div className="text-xs text-slate-500">Expected Drawer Cash</div>
                {isBlindForCashier ? (
                  <>
                    <div className="mt-1.5 flex items-center gap-1.5 text-lg font-bold text-amber-800">
                      <EyeOff className="w-5 h-5" />
                      <span>Hidden (Blind Mode)</span>
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      Visible to Owner/Admin only
                    </div>
                  </>
                ) : (
                  <>
                    <div className="mt-1.5 font-mono tabular-nums text-2xl font-bold text-slate-900">
                      {formatMoney(displayExpectedCash)}
                    </div>
                    <div className="mt-1 text-xs text-slate-500 tabular-nums">
                      Float {formatMoney(activeSummary.openingFloat)} · Sales{' '}
                      {formatMoney(activeSummary.cashSales)}
                      {netCashMovements !== 0
                        ? ` · In/Out ${netCashMovements > 0 ? '+' : '-'}${formatMoney(
                            Math.abs(netCashMovements)
                          )}`
                        : ''}
                    </div>
                  </>
                )}
              </div>

              <div className="p-4 rounded-xl bg-white border border-slate-200">
                <div className="text-xs text-slate-500">Voided Orders</div>
                <div className="mt-1.5 font-mono tabular-nums text-2xl font-bold text-red-700">
                  {activeSummary.voidedOrdersCount}
                </div>
                <div className="mt-1 text-xs text-slate-500">Supervisor PIN audited</div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6">
              {/* Printable Z-Report Sheet */}
              <section className="lg:col-span-7 printable-area bg-white text-slate-900 rounded-xl p-4 lg:p-6 shadow-xs border border-slate-200 font-mono text-xs space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-300 pb-4">
                  <div>
                    <div className="font-display text-lg font-extrabold text-slate-900 flex items-center gap-2">
                      <FileBarChart2 className="w-5 h-5 text-[#2563EB]" />
                      <span>
                        {(settings.companyName || activeStore.name || 'GRAFINO POS').toUpperCase()} — Z-REPORT
                      </span>
                    </div>
                    <div className="text-slate-600 mt-1">
                      {activeBranch.name} · {activeRegister.name} ({activeRegister.code})
                    </div>
                    <div className="text-slate-500">
                      Shift Opened:{' '}
                      {new Date(submittedArchive?.openedAt || shiftStartedAt).toLocaleString()} ·
                      Prepared by {activeCashier?.name}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 print:hidden">
                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-sans text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>WhatsApp</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="h-9 px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-sans text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Print</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div className="space-y-1.5 tabular-nums">
                    <div className="font-sans font-bold text-slate-900 border-b border-slate-200 pb-1">
                      Sales Summary
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Gross Merchandise</span>
                      <span className="font-semibold">
                        {formatMoney(activeSummary.grossSales)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Total Discounts</span>
                      <span
                        className={
                          activeSummary.totalDiscounts > 0 ? 'text-amber-700' : 'text-slate-600'
                        }
                      >
                        {activeSummary.totalDiscounts > 0
                          ? `-${formatMoney(activeSummary.totalDiscounts)}`
                          : formatMoney(0)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Tax Collected</span>
                      <span>{formatMoney(activeSummary.taxCollected)}</span>
                    </div>
                    <div className="flex justify-between font-bold text-sm text-slate-900 pt-1.5 border-t border-slate-300">
                      <span>Net Sales</span>
                      <span>{formatMoney(activeSummary.netSales)}</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Today&apos;s Expenses</span>
                      <span>{formatMoney(todaysExpenses)}</span>
                    </div>
                    <div className="flex justify-between font-bold text-emerald-700">
                      <span>True Net Profit</span>
                      <span>{formatMoney(trueNetProfit)}</span>
                    </div>
                  </div>

                  <div className="space-y-1.5 tabular-nums">
                    <div className="font-sans font-bold text-slate-900 border-b border-slate-200 pb-1">
                      Payment Methods &amp; Drawer
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Cash Sales (Net)</span>
                      <span className="font-semibold">
                        {isBlindForCashier ? 'Hidden' : formatMoney(activeSummary.cashSales)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Card / Digital</span>
                      <span className="font-semibold">{formatMoney(digitalCardTotal)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Udhar / Credit</span>
                      <span className="font-semibold">
                        {formatMoney(activeSummary.creditSales)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Cash In / Out</span>
                      <span>
                        {isBlindForCashier ? (
                          'Hidden'
                        ) : (
                          <>
                            {activeSummary.cashInTotal > 0
                              ? `+${formatMoney(activeSummary.cashInTotal)}`
                              : formatMoney(0)}{' '}
                            /{' '}
                            {activeSummary.cashOutTotal > 0
                              ? `-${formatMoney(activeSummary.cashOutTotal)}`
                              : formatMoney(0)}
                          </>
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between font-bold text-sm text-emerald-800 pt-1.5 border-t border-slate-300">
                      <span>Expected Cash</span>
                      <span>
                        {isBlindForCashier
                          ? 'Hidden (Blind)'
                          : formatMoney(displayExpectedCash)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Category Breakdown */}
                <div className="space-y-2">
                  <div className="font-sans font-bold text-slate-900 border-b border-slate-200 pb-1">
                    Category Revenue Breakdown
                  </div>
                  {activeSummary.categoryBreakdown.length === 0 ? (
                    <div className="text-slate-500">
                      No completed sales recorded in this shift.
                    </div>
                  ) : (
                    <div className="space-y-1.5 tabular-nums">
                      {activeSummary.categoryBreakdown.map((row) => (
                        <div key={row.categoryId} className="flex justify-between">
                          <span className="text-slate-700 font-sans font-medium">
                            {row.categoryName}{' '}
                            <span className="text-slate-500 font-mono">
                              ({row.quantity} qty)
                            </span>
                          </span>
                          <span className="font-semibold text-slate-900">
                            {formatMoney(row.revenue)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>

              {/* Drawer Count & Close Shift Form */}
              <form
                onSubmit={handleCloseShift}
                className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 lg:p-6 space-y-4 h-fit"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-base font-bold text-slate-900">
                    Blind Cash Count &amp; Close Shift
                  </h2>
                  {isBlindForCashier && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 border border-amber-300 text-[10px] font-bold text-amber-900">
                      <EyeOff className="w-3 h-3" />
                      Blind Mode
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 leading-relaxed">
                  {isBlindForCashier
                    ? `Count all physical cash in ${activeRegister.name} and submit to close your shift. Expected cash and variance are hidden from cashiers.`
                    : `Count physical cash in ${activeRegister.name} and compare against expected drawer balance before closing out the business day.`}
                </p>

                <div>
                  <label
                    htmlFor="counted-cash-in"
                    className="block text-xs text-slate-700 mb-1"
                  >
                    Actual Counted Drawer Cash (PKR)
                  </label>
                  <input
                    id="counted-cash-in"
                    type="number"
                    step="0.01"
                    min="0"
                    required={isBlindForCashier}
                    disabled={Boolean(submittedArchive)}
                    placeholder={isBlindForCashier ? 'Enter counted cash...' : '0.00'}
                    value={countedCash}
                    onChange={(e) => setCountedCash(e.target.value)}
                    className="w-full h-11 px-4 rounded-lg bg-slate-50 border border-slate-200 font-mono tabular-nums text-lg font-bold text-slate-900 disabled:bg-slate-100"
                  />
                </div>

                {!isBlindForCashier && (
                  <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-slate-500">
                      Cash Variance (Over / Short)
                    </span>
                    <span
                      className={`font-mono tabular-nums text-base font-bold ${
                        variance === 0
                          ? 'text-[#2563EB]'
                          : variance > 0
                            ? 'text-sky-700'
                            : 'text-red-700'
                      }`}
                    >
                      {variance >= 0 ? '+' : ''}
                      {formatMoney(variance)}
                    </span>
                  </div>
                )}

                <div>
                  <label htmlFor="next-float-in" className="block text-xs text-slate-700 mb-1">
                    Next Shift Opening Float (PKR)
                  </label>
                  <input
                    id="next-float-in"
                    type="number"
                    step="0.01"
                    min="0"
                    disabled={Boolean(submittedArchive)}
                    value={nextFloat}
                    onChange={(e) => setNextFloat(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 font-mono tabular-nums text-sm text-slate-900 disabled:bg-slate-100"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting || Boolean(submittedArchive)}
                  className="w-full h-11 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white font-display font-bold text-sm cursor-pointer"
                >
                  {submittedArchive
                    ? 'Shift Closed & Archived'
                    : submitting
                      ? 'Closing Shift...'
                      : 'Close Shift & Archive Z-Report'}
                </button>

                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full h-10 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs flex items-center justify-center gap-2"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Send Daily Summary on WhatsApp</span>
                </a>
              </form>
            </div>

            {/* Owner/Admin-Only Shift Variance History Table */}
            {isOwnerOrAdmin && zReportHistory.length > 0 && (
              <section className="print:hidden bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                  <h2 className="font-display text-sm font-bold text-slate-900">
                    Closed Shift Variance History (Owner / Admin Only)
                  </h2>
                  <span className="text-[11px] font-mono text-slate-500">
                    {zReportHistory.length} shift(s)
                  </span>
                </div>
                <div className="hidden md:block w-full overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-500 uppercase text-[11px] font-bold border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-4 whitespace-nowrap">Shift #</th>
                        <th className="py-2.5 px-4 whitespace-nowrap">Closed At</th>
                        <th className="py-2.5 px-4 whitespace-nowrap">Register / By</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">Net Sales</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">Expected Cash</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">Counted Cash</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">Variance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 tabular-nums">
                      {zReportHistory.slice(0, 20).map((shift) => {
                        const expected =
                          shift.expectedCash ?? shift.summary.expectedCashInDrawer ?? 0;
                        const diff = shift.cashVariance ?? shift.variance ?? 0;
                        return (
                          <tr key={shift.id} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                              {shift.shiftNumber}
                            </td>
                            <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                              {new Date(shift.closedAt).toLocaleString()}
                            </td>
                            <td className="py-2.5 px-4 whitespace-nowrap">
                              <div className="font-semibold text-slate-900">
                                {shift.registerName}
                              </div>
                              <div className="text-[11px] text-slate-500">{shift.closedBy}</div>
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono font-semibold text-slate-900 whitespace-nowrap">
                              {formatMoney(shift.summary.netSales)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono text-slate-700 whitespace-nowrap">
                              {formatMoney(expected)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono text-slate-900 whitespace-nowrap">
                              {formatMoney(shift.countedCash)}
                            </td>
                            <td
                              className={`py-2.5 px-4 text-right font-mono font-bold whitespace-nowrap ${
                                diff === 0
                                  ? 'text-emerald-700'
                                  : diff > 0
                                    ? 'text-sky-700'
                                    : 'text-red-700'
                              }`}
                            >
                              {diff > 0 ? '+' : ''}
                              {formatMoney(diff)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Shift Variance History Cards (< md) */}
                <div className="md:hidden divide-y divide-slate-100">
                  {zReportHistory.slice(0, 20).map((shift) => {
                    const expected =
                      shift.expectedCash ?? shift.summary.expectedCashInDrawer ?? 0;
                    const diff = shift.cashVariance ?? shift.variance ?? 0;
                    const varianceBadgeCls =
                      diff === 0
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : diff > 0
                          ? 'bg-sky-50 text-sky-700 border-sky-200'
                          : 'bg-red-50 text-red-700 border-red-200';
                    return (
                      <div key={shift.id} className="p-3.5 space-y-2.5 bg-white">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-mono text-sm font-bold text-slate-900 truncate">
                              Shift #{shift.shiftNumber}
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                              {new Date(shift.closedAt).toLocaleString()}
                            </div>
                            <div className="text-xs font-semibold text-slate-700 mt-0.5 truncate">
                              {shift.registerName} · {shift.closedBy}
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded border font-mono text-[11px] font-bold tabular-nums shrink-0 ${varianceBadgeCls}`}
                          >
                            {diff > 0 ? '+' : ''}
                            {formatMoney(diff)}
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums">
                          <div className="px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-100">
                            <div className="font-sans text-[10px] uppercase text-slate-400 font-semibold">
                              Net Sales
                            </div>
                            <div className="font-bold text-slate-900 truncate">
                              {formatMoney(shift.summary.netSales)}
                            </div>
                          </div>
                          <div className="px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-100">
                            <div className="font-sans text-[10px] uppercase text-slate-400 font-semibold">
                              Expected
                            </div>
                            <div className="font-semibold text-slate-700 truncate">
                              {formatMoney(expected)}
                            </div>
                          </div>
                          <div className="px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-100">
                            <div className="font-sans text-[10px] uppercase text-slate-400 font-semibold">
                              Counted
                            </div>
                            <div className="font-bold text-slate-900 truncate">
                              {formatMoney(shift.countedCash)}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
};
