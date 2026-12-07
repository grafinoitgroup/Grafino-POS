import React, { useState } from 'react';
import { CheckCircle2, FileBarChart2, Printer } from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { formatMoney } from '../../utils/posEngine';
import { BackOfficeHeader } from './BackOfficeHeader';

export const ZReportView: React.FC = () => {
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
  const [shiftClosedBanner, setShiftClosedBanner] = useState(false);

  const countedNumeric = Number.parseFloat(countedCash) || 0;
  const variance = Math.round((countedNumeric - zReport.expectedCashInDrawer) * 100) / 100;
  const netCashMovements =
    Math.round((zReport.cashInTotal - zReport.cashOutTotal) * 100) / 100;

  const handleCloseShift = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedNext = Number.parseFloat(nextFloat);
    closeShiftAndStartNew(Number.isNaN(parsedNext) ? 250 : parsedNext);
    setShiftClosedBanner(true);
  };

  return (
    <div className="min-h-screen bg-[#F4F6F9] text-slate-900 flex flex-col">
      <BackOfficeHeader
        title="End of Day Z-Report"
        subtitle="Full shift financial summary, tax totals, payment breakdown, and cash drawer reconciliation."
      />

      <main className="flex-1 max-w-6xl w-full mx-auto p-3 sm:p-4 lg:p-6 space-y-4 lg:space-y-6">
        {shiftClosedBanner && (
          <div className="p-4 rounded-xl bg-[#EFF6FF] border border-[#2563EB]/40 flex items-center gap-3 text-sm text-emerald-200">
            <CheckCircle2 className="w-5 h-5 text-[#2563EB] shrink-0" />
            <span>
              Shift Z-Report archived successfully. Register float has been reset for the next
              shift.
            </span>
          </div>
        )}

        {/* Top KPI Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4">
          <div className="p-4 rounded-xl bg-white border border-slate-200">
            <div className="text-xs text-slate-500">Net Sales (Incl. Tax)</div>
            <div className="mt-1.5 font-mono tabular-nums text-2xl font-extrabold text-[#2563EB]">
              {formatMoney(zReport.netSales)}
            </div>
            <div className="mt-1 text-xs text-slate-500 tabular-nums">
              {zReport.completedSalesCount} receipts · Avg {formatMoney(zReport.averageBasket)}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white border border-slate-200">
            <div className="text-xs text-slate-500">Tax Collected</div>
            <div className="mt-1.5 font-mono tabular-nums text-2xl font-bold text-slate-900">
              {formatMoney(zReport.taxCollected)}
            </div>
            <div className="mt-1 text-xs text-slate-500 tabular-nums">
              Discounts: {formatMoney(zReport.totalDiscounts)}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white border border-slate-200">
            <div className="text-xs text-slate-500">Expected Drawer Cash</div>
            <div className="mt-1.5 font-mono tabular-nums text-2xl font-bold text-slate-900">
              {formatMoney(zReport.expectedCashInDrawer)}
            </div>
            <div className="mt-1 text-xs text-slate-500 tabular-nums">
              Float {formatMoney(zReport.openingFloat)} · Sales {formatMoney(zReport.cashSales)}
              {netCashMovements !== 0
                ? ` · In/Out ${netCashMovements > 0 ? '+' : '-'}${formatMoney(Math.abs(netCashMovements))}`
                : ''}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-white border border-slate-200">
            <div className="text-xs text-slate-500">Voided Orders</div>
            <div className="mt-1.5 font-mono tabular-nums text-2xl font-bold text-red-700">
              {zReport.voidedOrdersCount}
            </div>
            <div className="mt-1 text-xs text-slate-500">Supervisor PIN audited</div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6">
          {/* Printable Z-Report Sheet */}
          <section className="lg:col-span-7 printable-area bg-white text-slate-900 rounded-xl p-4 lg:p-6 shadow-xl font-mono text-xs space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-300 pb-4">
              <div>
                <div className="font-display text-lg font-extrabold text-slate-900 flex items-center gap-2">
                  <FileBarChart2 className="w-5 h-5 text-emerald-700" />
                  <span>GRAFINO POS — Z-REPORT</span>
                </div>
                <div className="text-slate-600 mt-1">
                  {activeBranch.name} · {activeRegister.name} ({activeRegister.code})
                </div>
                <div className="text-slate-500">
                  Shift Opened: {new Date(shiftStartedAt).toLocaleString()} · Prepared by{' '}
                  {activeCashier?.name}
                </div>
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="h-9 px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-sans text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer print:hidden"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div className="space-y-1.5 tabular-nums">
                <div className="font-sans font-bold text-slate-900 border-b border-slate-200 pb-1">
                  Sales Summary
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Gross Merchandise</span>
                  <span className="font-semibold">{formatMoney(zReport.grossSales)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Total Discounts</span>
                  <span className={zReport.totalDiscounts > 0 ? 'text-amber-700' : 'text-slate-600'}>
                    {zReport.totalDiscounts > 0
                      ? `-${formatMoney(zReport.totalDiscounts)}`
                      : formatMoney(0)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Tax Collected</span>
                  <span>{formatMoney(zReport.taxCollected)}</span>
                </div>
                <div className="flex justify-between font-bold text-sm text-slate-900 pt-1.5 border-t border-slate-300">
                  <span>Net Sales</span>
                  <span>{formatMoney(zReport.netSales)}</span>
                </div>
              </div>

              <div className="space-y-1.5 tabular-nums">
                <div className="font-sans font-bold text-slate-900 border-b border-slate-200 pb-1">
                  Payment Methods & Drawer
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Cash Sales (Net)</span>
                  <span className="font-semibold">{formatMoney(zReport.cashSales)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Card Terminals</span>
                  <span className="font-semibold">{formatMoney(zReport.cardSales)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Mobile Pay</span>
                  <span className="font-semibold">{formatMoney(zReport.mobileSales)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Cash In / Out</span>
                  <span>
                    {zReport.cashInTotal > 0 ? `+${formatMoney(zReport.cashInTotal)}` : formatMoney(0)} /{' '}
                    {zReport.cashOutTotal > 0
                      ? `-${formatMoney(zReport.cashOutTotal)}`
                      : formatMoney(0)}
                  </span>
                </div>
                <div className="flex justify-between font-bold text-sm text-emerald-800 pt-1.5 border-t border-slate-300">
                  <span>Expected Cash</span>
                  <span>{formatMoney(zReport.expectedCashInDrawer)}</span>
                </div>
              </div>
            </div>

            {/* Category Breakdown */}
            <div className="space-y-2">
              <div className="font-sans font-bold text-slate-900 border-b border-slate-200 pb-1">
                Category Revenue Breakdown
              </div>
              {zReport.categoryBreakdown.length === 0 ? (
                <div className="text-slate-500">No completed sales recorded in this shift.</div>
              ) : (
                <div className="space-y-1.5 tabular-nums">
                  {zReport.categoryBreakdown.map((row) => (
                    <div key={row.categoryId} className="flex justify-between">
                      <span className="text-slate-700 font-sans font-medium">
                        {row.categoryName}{' '}
                        <span className="text-slate-500 font-mono">({row.quantity} qty)</span>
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
            <h2 className="font-display text-base font-bold text-slate-900">
              Blind Cash Count & Close Shift
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              Count physical cash in {activeRegister.name} and compare against expected drawer
              balance before closing out the business day.
            </p>

            <div>
              <label htmlFor="counted-cash-in" className="block text-xs text-slate-700 mb-1">
                Actual Counted Drawer Cash (PKR)
              </label>
              <input
                id="counted-cash-in"
                type="number"
                step="0.01"
                value={countedCash}
                onChange={(e) => setCountedCash(e.target.value)}
                className="w-full h-11 px-4 rounded-lg bg-slate-50 border border-slate-200 font-mono tabular-nums text-lg font-bold text-slate-900"
              />
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-500">Cash Variance (Over / Short)</span>
              <span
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
              <label htmlFor="next-float-in" className="block text-xs text-slate-700 mb-1">
                Next Shift Opening Float (PKR)
              </label>
              <input
                id="next-float-in"
                type="number"
                step="0.01"
                min="0"
                value={nextFloat}
                onChange={(e) => setNextFloat(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 font-mono tabular-nums text-sm text-slate-900"
              />
            </div>

            <button
              type="submit"
              className="w-full h-11 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-display font-bold text-sm cursor-pointer"
            >
              Close Shift & Archive Z-Report
            </button>
          </form>
        </div>
      </main>
    </div>
  );
};
