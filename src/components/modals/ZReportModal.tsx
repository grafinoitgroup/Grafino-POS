import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  EyeOff,
  FileBarChart2,
  MessageCircle,
  Printer,
  X,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import type { ZReportArchive } from '../../types/pos';
import { formatMoney, roundMoney } from '../../utils/posEngine';

interface ZReportModalProps {
  onClose: () => void;
}

function getTodayDateKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

export const ZReportModal: React.FC<ZReportModalProps> = ({ onClose }) => {
  const {
    activeStore,
    activeBranch,
    activeRegister,
    activeCashier,
    shiftStartedAt,
    zReport,
    expenses,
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

  const [countedCash, setCountedCash] = useState(
    isBlindForCashier ? '' : zReport.expectedCashInDrawer.toFixed(2)
  );
  const [nextFloat, setNextFloat] = useState('250.00');
  const [submitting, setSubmitting] = useState(false);
  const [submittedArchive, setSubmittedArchive] = useState<ZReportArchive | null>(null);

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

  // Hide expected cash & variance from cashiers when Blind Shift Close is enabled
  const hideExpectedAndVariance = isBlindForCashier;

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
    const text = lines.filter((line) => line !== undefined).join('\n');
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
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
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="End of Day Z-Report Modal"
    >
      <div className="w-full h-[100dvh] rounded-none md:h-auto md:max-w-4xl md:rounded-xl bg-white border-0 md:border border-slate-200 overflow-hidden shadow-2xl flex flex-col md:max-h-[92vh]">
        <div className="no-print safe-top sticky top-0 z-10 shrink-0 px-4 py-3 md:px-6 md:py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileBarChart2 className="w-5 h-5 text-[#2563EB] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-sm md:text-base font-bold text-slate-900 truncate">
                End of Day Z-Report & Shift Reconciliation
              </h2>
              <p className="text-xs text-slate-500 truncate">
                {activeBranch.name} · {activeRegister.name} ({activeRegister.code})
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 md:gap-2 shrink-0">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="h-10 md:h-9 px-2.5 md:px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white inline-flex items-center gap-1.5"
            >
              <MessageCircle className="w-4 h-4" />
              <span className="hidden sm:inline">WhatsApp Summary</span>
            </a>
            <button
              type="button"
              onClick={() => window.print()}
              className="h-10 md:h-9 px-2.5 md:px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-900 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span className="hidden sm:inline">Print Z-Report</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Z-Report modal"
              className="w-10 h-10 md:w-9 md:h-9 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-4 md:p-6 flex-1 min-h-0 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 gap-5 md:gap-6">
          {/* Printable Z-Report Summary */}
          <div className="lg:col-span-7 printable-area bg-white text-slate-900 rounded-xl p-5 font-mono text-xs space-y-4 border border-slate-200">
            <div className="border-b border-dashed border-slate-400 pb-3">
              <div className="font-display text-base font-extrabold text-slate-900">
                {(settings.companyName || activeStore.name || 'GRAFINO POS').toUpperCase()} - SHIFT Z-REPORT
              </div>
              <div className="text-[11px] text-slate-600">
                {activeBranch.name} · {activeRegister.name} · Cashier: {activeCashier?.name}
              </div>
              <div className="text-[11px] text-slate-500">
                Opened: {new Date(submittedArchive?.openedAt || shiftStartedAt).toLocaleString()}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 tabular-nums">
              <div className="space-y-1.5">
                <div className="font-sans font-bold text-slate-900 border-b border-slate-200 pb-1">
                  Sales & Margin
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Gross Sales</span>
                  <span>{formatMoney(activeSummary.grossSales)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Discounts</span>
                  <span>
                    {activeSummary.totalDiscounts > 0
                      ? `-${formatMoney(activeSummary.totalDiscounts)}`
                      : formatMoney(0)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Refunds ({activeSummary.refundsCount})</span>
                  <span>
                    {activeSummary.refundsTotal > 0
                      ? `-${formatMoney(activeSummary.refundsTotal)}`
                      : formatMoney(0)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Tax Collected</span>
                  <span>{formatMoney(activeSummary.taxCollected)}</span>
                </div>
                <div className="flex justify-between font-bold text-slate-900 pt-1 border-t border-slate-300">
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

              <div className="space-y-1.5">
                <div className="font-sans font-bold text-slate-900 border-b border-slate-200 pb-1">
                  Tender & Drawer Breakdown
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Opening Float</span>
                  <span>{formatMoney(activeSummary.openingFloat)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Cash Sales</span>
                  <span>{hideExpectedAndVariance ? 'Hidden' : formatMoney(activeSummary.cashSales)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Card / Wallet</span>
                  <span>{formatMoney(digitalCardTotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Khata / Loyalty</span>
                  <span>{formatMoney(activeSummary.creditSales + activeSummary.loyaltySales)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Petty Cash In/Out</span>
                  <span>
                    {hideExpectedAndVariance ? (
                      'Hidden'
                    ) : (
                      <>
                        +{formatMoney(activeSummary.cashInTotal)} /{' '}
                        {activeSummary.cashOutTotal > 0
                          ? `-${formatMoney(activeSummary.cashOutTotal)}`
                          : formatMoney(0)}
                      </>
                    )}
                  </span>
                </div>
                <div className="flex justify-between font-bold text-emerald-800 pt-1 border-t border-slate-300">
                  <span>Expected Cash</span>
                  <span>
                    {hideExpectedAndVariance ? 'Hidden (Blind)' : formatMoney(displayExpectedCash)}
                  </span>
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-dashed border-slate-300 flex justify-between text-xs font-bold tabular-nums">
              <span>Counted Cash: {formatMoney(displayCountedCash)}</span>
              {hideExpectedAndVariance ? (
                <span className="text-amber-700 font-sans">Variance: Owner/Admin Only</span>
              ) : (
                <span>
                  Variance: {variance >= 0 ? '+' : ''}
                  {formatMoney(variance)}
                </span>
              )}
            </div>
          </div>

          {/* Blind Physical Cash Count & Close Shift */}
          <form
            id="zreport-close-form"
            onSubmit={handleCloseShift}
            className="no-print lg:col-span-5 bg-slate-50 border border-slate-200 rounded-xl p-4 md:p-5 space-y-4 h-fit"
          >
            {submittedArchive && (
              <div className="p-3 rounded-lg bg-[#EFF6FF] border border-[#2563EB]/40 text-xs text-[#1E3A8A] flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">
                    Shift {submittedArchive.shiftNumber} archived to Z-Report History.
                  </div>
                  {isBlindForCashier && (
                    <div className="mt-0.5 text-[11px] text-slate-600">
                      Counted cash recorded ({formatMoney(submittedArchive.countedCash)}). Full
                      variance breakdown is visible to Store Owner/Admin only.
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-slate-900">
                Blind Physical Cash Count
              </h3>
              {isBlindForCashier && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 border border-amber-300 text-[10px] font-bold text-amber-900">
                  <EyeOff className="w-3 h-3" />
                  Blind Mode
                </span>
              )}
            </div>

            {isBlindForCashier && !submittedArchive && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
                Expected drawer cash is hidden. Count all physical cash in the drawer carefully and
                submit to close your shift.
              </div>
            )}

            <div>
              <label htmlFor="zmodal-counted" className="block text-xs text-slate-700 mb-1">
                Physical Cash Counted in Drawer (PKR)
              </label>
              <input
                id="zmodal-counted"
                type="number"
                step="0.01"
                min="0"
                required={isBlindForCashier}
                disabled={Boolean(submittedArchive)}
                placeholder={isBlindForCashier ? 'Enter counted cash amount...' : '0.00'}
                value={countedCash}
                onChange={(e) => setCountedCash(e.target.value)}
                className="w-full h-11 px-3.5 rounded-lg bg-white border border-slate-200 font-mono tabular-nums text-lg font-bold text-slate-900 disabled:bg-slate-100"
              />
            </div>

            {!hideExpectedAndVariance && (
              <div className="p-3.5 rounded-lg bg-white border border-slate-200 flex items-center justify-between">
                <span className="text-xs text-slate-500">Over / Short Variance</span>
                <span
                  data-testid="zmodal-variance"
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
              <label htmlFor="zmodal-next-float" className="block text-xs text-slate-700 mb-1">
                Next Shift Opening Float (PKR)
              </label>
              <input
                id="zmodal-next-float"
                type="number"
                step="0.01"
                min="0"
                disabled={Boolean(submittedArchive)}
                value={nextFloat}
                onChange={(e) => setNextFloat(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-white border border-slate-200 font-mono tabular-nums text-sm text-slate-900 disabled:bg-slate-100"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || Boolean(submittedArchive)}
              className="hidden md:block w-full h-11 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white font-display font-bold text-sm cursor-pointer"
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

        <div className="no-print md:hidden sticky bottom-0 z-10 shrink-0 px-4 pt-3 pb-safe bg-white border-t border-slate-200">
          <button
            type="submit"
            form="zreport-close-form"
            disabled={submitting || Boolean(submittedArchive)}
            className="w-full h-12 rounded-xl bg-[#2563EB] active:bg-[#1D4ED8] disabled:opacity-50 text-white font-display font-bold text-sm cursor-pointer"
          >
            {submittedArchive
              ? 'Shift Closed & Archived'
              : submitting
                ? 'Closing Shift...'
                : 'Close Shift & Archive Z-Report'}
          </button>
        </div>
      </div>
    </div>
  );
};
