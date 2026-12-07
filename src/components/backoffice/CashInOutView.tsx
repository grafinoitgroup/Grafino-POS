import React, { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Banknote } from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { formatMoney } from '../../utils/posEngine';
import { BackOfficeHeader } from './BackOfficeHeader';

export const CashInOutView: React.FC = () => {
  const { cashMovements, recordCashMovement, zReport, triggerOpenCashDrawer } = usePOS();

  const [type, setType] = useState<'cash_in' | 'cash_out'>('cash_in');
  const [amountInput, setAmountInput] = useState('');
  const [reason, setReason] = useState('Change Replenishment');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const presetReasons =
    type === 'cash_in'
      ? ['Change Replenishment', 'Opening Float Top-Up', 'Petty Cash Return']
      : ['Safe Drop', 'Supplier COD Payout', 'Store Supplies Expense'];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number.parseFloat(amountInput);
    if (Number.isNaN(amount) || amount <= 0 || !reason.trim()) return;

    setSaving(true);
    try {
      await recordCashMovement(type, amount, reason, note);
      setAmountInput('');
      setNote('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6F9] text-slate-900 flex flex-col">
      <BackOfficeHeader
        title="Cash In / Out Management"
        subtitle="Record mid-shift drawer float additions, safe drops, and supplier payouts."
      />

      <main className="flex-1 max-w-6xl w-full mx-auto p-3 sm:p-4 lg:p-6 space-y-4 lg:space-y-6">
        {/* Summary Metrics Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4">
          <div className="p-4 rounded-xl bg-white border border-slate-200">
            <div className="text-xs text-slate-500">Opening Float</div>
            <div className="mt-1.5 font-mono tabular-nums text-xl font-bold text-slate-900">
              {formatMoney(zReport.openingFloat)}
            </div>
          </div>
          <div className="p-4 rounded-xl bg-white border border-slate-200">
            <div className="text-xs text-slate-500">Total Cash In</div>
            <div className="mt-1.5 font-mono tabular-nums text-xl font-bold text-[#2563EB]">
              +{formatMoney(zReport.cashInTotal)}
            </div>
          </div>
          <div className="p-4 rounded-xl bg-white border border-slate-200">
            <div className="text-xs text-slate-500">Total Cash Out</div>
            <div className="mt-1.5 font-mono tabular-nums text-xl font-bold text-amber-700">
              -{formatMoney(zReport.cashOutTotal)}
            </div>
          </div>
          <div className="p-4 rounded-xl bg-white border border-[#2563EB]/40">
            <div className="text-xs text-[#2563EB]">Expected Drawer Cash</div>
            <div className="mt-1.5 font-mono tabular-nums text-xl font-extrabold text-slate-900">
              {formatMoney(zReport.expectedCashInDrawer)}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6">
          {/* Cash Entry Form */}
          <form
            onSubmit={handleSubmit}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-4 lg:p-6 space-y-4 h-fit"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-slate-900">Record Drawer Entry</h2>
              <button
                type="button"
                onClick={triggerOpenCashDrawer}
                className="text-xs font-semibold text-[#2563EB] hover:text-[#2563EB] inline-flex items-center gap-1 cursor-pointer"
              >
                <Banknote className="w-3.5 h-3.5" />
                <span>Kick Drawer</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setType('cash_in');
                  setReason('Change Replenishment');
                }}
                aria-pressed={type === 'cash_in'}
                className={`h-11 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                  type === 'cash_in'
                    ? 'bg-[#EFF6FF] border-[#2563EB]/40 text-[#2563EB]' : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                <ArrowDownLeft className="w-4 h-4" />
                <span>Cash In (Pay In)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setType('cash_out');
                  setReason('Safe Drop');
                }}
                aria-pressed={type === 'cash_out'}
                className={`h-11 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                  type === 'cash_out'
                    ? 'bg-amber-50 border-amber-200 text-amber-700' : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                <ArrowUpRight className="w-4 h-4" />
                <span>Cash Out (Payout)</span>
              </button>
            </div>

            <div>
              <label htmlFor="cash-amount" className="block text-xs text-slate-700 mb-1">
                Amount (PKR)
              </label>
              <input
                id="cash-amount"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="0.00"
                className="w-full h-12 px-4 rounded-lg bg-slate-50 border border-slate-200 font-mono tabular-nums text-xl font-bold text-slate-900 focus:outline-none focus:border-[#2563EB]/40"
              />
            </div>

            <div>
              <label htmlFor="cash-reason" className="block text-xs text-slate-700 mb-1">
                Reason
              </label>
              <select
                id="cash-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900"
              >
                {presetReasons.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="cash-note" className="block text-xs text-slate-700 mb-1">
                Note (Optional)
              </label>
              <input
                id="cash-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Reference or receipt number..."
                className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full h-11 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-display font-bold text-sm cursor-pointer"
            >
              {saving ? 'Recording...' : `Record ${type === 'cash_in' ? 'Cash In' : 'Cash Out'}`}
            </button>
          </form>

          {/* Ledger Table */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200">
              <h2 className="font-display text-sm font-bold text-slate-900">
                Shift Cash Drawer Ledger ({cashMovements.length})
              </h2>
            </div>

            {cashMovements.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                No cash in/out adjustments logged yet in this shift.
              </div>
            ) : (
              <div className="w-full overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                      <th className="py-2.5 px-4 whitespace-nowrap">Type & Reason</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Cashier / Time</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {cashMovements.map((m) => (
                      <tr key={m.id}>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{m.reason}</div>
                          {m.note && <div className="text-xs text-slate-500">{m.note}</div>}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap">
                          <div>{m.cashierName}</div>
                          <div className="font-mono tabular-nums">
                            {new Date(m.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </div>
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                            m.type === 'cash_in' ? 'text-[#2563EB]' : 'text-amber-700'
                          }`}
                        >
                          {m.type === 'cash_in' ? '+' : '-'}
                          {formatMoney(m.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};
