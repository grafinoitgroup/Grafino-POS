import React, { useState } from 'react';
import { CheckCircle2, FileBarChart2, Printer, X } from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { formatMoney, roundMoney } from '../../utils/posEngine';

interface ZReportModalProps {
  onClose: () => void;
}

export const ZReportModal: React.FC<ZReportModalProps> = ({ onClose }) => {
  const {
    activeBranch,
    activeRegister,
    activeCashier,
    shiftStartedAt,
    zReport,
    closeShiftAndStartNew,
  } = usePOS();

  const [countedCash, setCountedCash] = useState(zReport.expectedCashInDrawer.toFixed(2));
  const [nextFloat, setNextFloat] = useState('250.00');
  const [archivedShiftNum, setArchivedShiftNum] = useState<string | null>(null);

  const countedNumeric = Number.parseFloat(countedCash) || 0;
  const variance = roundMoney(countedNumeric - zReport.expectedCashInDrawer);

  const handleCloseShift = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedNext = Number.parseFloat(nextFloat);
    const archived = await closeShiftAndStartNew(
      Number.isNaN(parsedNext) ? 250 : parsedNext,
      countedNumeric
    );
    setArchivedShiftNum(archived.shiftNumber);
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
          <div className="lg:col-span-7 printable-area bg-white text-slate-900 rounded-xl p-5 font-mono text-xs space-y-4">
            <div className="border-b border-dashed border-slate-400 pb-3">
              <div className="font-display text-base font-extrabold text-slate-900">
                GRAFINO POS - SHIFT Z-REPORT
              </div>
              <div className="text-[11px] text-slate-600">
                {activeBranch.name} · {activeRegister.name} · Cashier: {activeCashier?.name}
              </div>
              <div className="text-[11px] text-slate-500">
                Opened: {new Date(shiftStartedAt).toLocaleString()}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 tabular-nums">
              <div className="space-y-1.5">
                <div className="font-sans font-bold text-slate-900 border-b border-slate-200 pb-1">
                  Sales & Margin
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Gross Sales</span>
                  <span>{formatMoney(zReport.grossSales)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Discounts</span>
                  <span>
                    {zReport.totalDiscounts > 0 ? `-${formatMoney(zReport.totalDiscounts)}` : formatMoney(0)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Refunds ({zReport.refundsCount})</span>
                  <span>
                    {zReport.refundsTotal > 0 ? `-${formatMoney(zReport.refundsTotal)}` : formatMoney(0)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Tax Collected</span>
                  <span>{formatMoney(zReport.taxCollected)}</span>
                </div>
                <div className="flex justify-between font-bold text-slate-900 pt-1 border-t border-slate-300">
                  <span>Net Sales</span>
                  <span>{formatMoney(zReport.netSales)}</span>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="font-sans font-bold text-slate-900 border-b border-slate-200 pb-1">
                  Tender & Drawer Breakdown
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Opening Float</span>
                  <span>{formatMoney(zReport.openingFloat)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Cash Sales</span>
                  <span>{formatMoney(zReport.cashSales)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Card / Wallet</span>
                  <span>{formatMoney(zReport.cardSales + zReport.mobileSales)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Khata / Loyalty</span>
                  <span>{formatMoney(zReport.creditSales + zReport.loyaltySales)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Petty Cash In/Out</span>
                  <span>
                    +{formatMoney(zReport.cashInTotal)} /{' '}
                    {zReport.cashOutTotal > 0 ? `-${formatMoney(zReport.cashOutTotal)}` : formatMoney(0)}
                  </span>
                </div>
                <div className="flex justify-between font-bold text-emerald-800 pt-1 border-t border-slate-300">
                  <span>Expected Cash</span>
                  <span>{formatMoney(zReport.expectedCashInDrawer)}</span>
                </div>
              </div>
            </div>

            <div className="pt-2 border-t border-dashed border-slate-300 flex justify-between text-xs font-bold tabular-nums">
              <span>Counted Cash: {formatMoney(countedNumeric)}</span>
              <span>
                Variance: {variance >= 0 ? '+' : ''}
                {formatMoney(variance)}
              </span>
            </div>
          </div>

          {/* Blind Physical Cash Count & Close Shift */}
          <form
            id="zreport-close-form"
            onSubmit={handleCloseShift}
            className="no-print lg:col-span-5 bg-slate-50 border border-slate-200 rounded-xl p-4 md:p-5 space-y-4 h-fit"
          >
            {archivedShiftNum && (
              <div className="p-3 rounded-lg bg-[#EFF6FF] border border-[#2563EB]/40 text-xs text-[#1E3A8A] flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#2563EB] shrink-0" />
                <span>Shift {archivedShiftNum} archived to Z-Report History.</span>
              </div>
            )}

            <h3 className="font-display text-sm font-bold text-slate-900">
              Blind Physical Cash Count
            </h3>

            <div>
              <label htmlFor="zmodal-counted" className="block text-xs text-slate-700 mb-1">
                Physical Cash Counted in Drawer (PKR)
              </label>
              <input
                id="zmodal-counted"
                type="number"
                step="0.01"
                value={countedCash}
                onChange={(e) => setCountedCash(e.target.value)}
                className="w-full h-11 px-3.5 rounded-lg bg-white border border-slate-200 font-mono tabular-nums text-lg font-bold text-slate-900"
              />
            </div>

            <div className="p-3.5 rounded-lg bg-white border border-slate-200 flex items-center justify-between">
              <span className="text-xs text-slate-500">Over / Short Variance</span>
              <span
                data-testid="zmodal-variance"
                className={`font-mono tabular-nums text-base font-bold ${
                  variance === 0
                    ? 'text-[#2563EB]'
                    : variance > 0
                      ? 'text-sky-700' : 'text-red-700'
                }`}
              >
                {variance >= 0 ? '+' : ''}
                {formatMoney(variance)}
              </span>
            </div>

            <div>
              <label htmlFor="zmodal-next-float" className="block text-xs text-slate-700 mb-1">
                Next Shift Opening Float (PKR)
              </label>
              <input
                id="zmodal-next-float"
                type="number"
                step="0.01"
                min="0"
                value={nextFloat}
                onChange={(e) => setNextFloat(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-white border border-slate-200 font-mono tabular-nums text-sm text-slate-900"
              />
            </div>

            <button
              type="submit"
              className="hidden md:block w-full h-11 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-display font-bold text-sm cursor-pointer"
            >
              Close Shift & Archive Z-Report
            </button>
          </form>
        </div>

        <div className="no-print md:hidden sticky bottom-0 z-10 shrink-0 px-4 pt-3 pb-safe bg-white border-t border-slate-200">
          <button
            type="submit"
            form="zreport-close-form"
            className="w-full h-12 rounded-xl bg-[#2563EB] active:bg-[#1D4ED8] text-white font-display font-bold text-sm cursor-pointer"
          >
            Close Shift & Archive Z-Report
          </button>
        </div>
      </div>
    </div>
  );
};
