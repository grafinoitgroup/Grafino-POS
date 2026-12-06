import React, { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Wallet, X } from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { formatMoney } from '../../utils/posEngine';

interface CashInOutModalProps {
  onClose: () => void;
}

const CASH_IN_PRESETS = ['Float Replenishment', 'Small Bills Added', 'Manager Safe Drop'];
const CASH_OUT_PRESETS = ['Safe Skim Drop', 'Supplier Cash Delivery', 'Petty Cash Expense'];

export const CashInOutModal: React.FC<CashInOutModalProps> = ({ onClose }) => {
  const { cashMovements, recordCashMovement, zReport, activeRegister } = usePOS();
  const [type, setType] = useState<'cash_in' | 'cash_out'>('cash_out');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState(CASH_OUT_PRESETS[0]);
  const [note, setNote] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number.parseFloat(amount);
    if (Number.isNaN(numeric) || numeric <= 0 || !reason.trim()) return;
    await recordCashMovement(type, numeric, reason, note);
    setAmount('');
    setNote('');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Cash In and Out Modal"
    >
      <div className="w-full h-[100dvh] rounded-none md:h-auto md:max-w-2xl md:rounded-xl bg-white border-0 md:border border-slate-200 overflow-hidden shadow-2xl flex flex-col md:max-h-[88vh]">
        <div className="safe-top sticky top-0 z-10 shrink-0 px-4 py-3 md:px-6 md:py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Wallet className="w-5 h-5 text-[#2563EB] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-slate-900 truncate">
                Cash In / Out — {activeRegister.name}
              </h2>
              <p className="text-xs text-slate-500">
                Expected Drawer Cash:{' '}
                <strong className="font-mono text-[#2563EB]">
                  {formatMoney(zReport.expectedCashInDrawer)}
                </strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cash in/out modal"
            className="w-10 h-10 md:w-9 md:h-9 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 md:p-6 flex-1 min-h-0 overflow-y-auto grid grid-cols-1 md:grid-cols-12 gap-5">
          <form id="cash-inout-form" onSubmit={handleSubmit} className="md:col-span-6 space-y-3.5">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setType('cash_in');
                  setReason(CASH_IN_PRESETS[0]);
                }}
                aria-pressed={type === 'cash_in'}
                className={`h-11 rounded-lg border font-display text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                  type === 'cash_in'
                    ? 'bg-[#EFF6FF] border-[#2563EB]/40 text-[#2563EB]' : 'bg-slate-50 border-slate-200 text-slate-500'
                }`}
              >
                <ArrowDownLeft className="w-4 h-4" />
                <span>Cash In</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setType('cash_out');
                  setReason(CASH_OUT_PRESETS[0]);
                }}
                aria-pressed={type === 'cash_out'}
                className={`h-11 rounded-lg border font-display text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                  type === 'cash_out'
                    ? 'bg-amber-50 border-amber-200 text-amber-700' : 'bg-slate-50 border-slate-200 text-slate-500'
                }`}
              >
                <ArrowUpRight className="w-4 h-4" />
                <span>Cash Out</span>
              </button>
            </div>

            <div>
              <label htmlFor="modal-cash-amt" className="block text-xs text-slate-700 mb-1">
                Amount (PKR)
              </label>
              <input
                id="modal-cash-amt"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="w-full h-11 px-3 rounded-lg bg-slate-50 border border-slate-200 font-mono tabular-nums text-lg font-bold text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="modal-cash-reason" className="block text-xs text-slate-700 mb-1">
                Reason
              </label>
              <input
                id="modal-cash-reason"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900"
              />
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {(type === 'cash_in' ? CASH_IN_PRESETS : CASH_OUT_PRESETS).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setReason(preset)}
                    className="px-2 py-1 rounded bg-slate-50 hover:bg-slate-100 border border-slate-200 text-[11px] text-slate-700 cursor-pointer"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="modal-cash-note" className="block text-xs text-slate-700 mb-1">
                Note (Optional)
              </label>
              <input
                id="modal-cash-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Voucher # or vendor name"
                className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900"
              />
            </div>

            <button
              type="submit"
              className={`hidden md:block w-full h-11 rounded-lg font-display font-bold text-sm cursor-pointer ${
                type === 'cash_in'
                  ? 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white' : 'bg-amber-600 hover:bg-amber-600 text-white'
              }`}
            >
              {type === 'cash_in' ? 'Record Petty Cash In' : 'Record Petty Cash Out'}
            </button>
          </form>

          {/* Recent Shift Movements */}
          <div className="md:col-span-6 bg-slate-50 border border-slate-200 rounded-lg p-4 flex flex-col">
            <div className="flex items-center justify-between text-xs pb-2.5 border-b border-slate-200">
              <span className="font-display font-bold text-slate-900">Shift Cash Log</span>
              <span className="font-mono text-slate-500">
                +{formatMoney(zReport.cashInTotal)} / -{formatMoney(zReport.cashOutTotal)}
              </span>
            </div>
            <div className="mt-2.5 space-y-2 overflow-y-auto max-h-64">
              {cashMovements.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  No petty cash entries yet.
                </div>
              ) : (
                cashMovements.map((m) => (
                  <div
                    key={m.id}
                    className="p-2.5 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">{m.reason}</div>
                      <div className="text-[11px] text-slate-500">
                        {m.cashierName} ·{' '}
                        {new Date(m.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>
                    <span
                      className={`font-mono tabular-nums text-xs font-bold shrink-0 ${
                        m.type === 'cash_in' ? 'text-[#2563EB]' : 'text-amber-700'
                      }`}
                    >
                      {m.type === 'cash_in' ? '+' : '-'}
                      {formatMoney(m.amount)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <div className="md:hidden sticky bottom-0 z-10 shrink-0 px-4 pt-3 pb-safe bg-white border-t border-slate-200 flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-11 px-4 rounded-lg bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            Close
          </button>
          <button
            type="submit"
            form="cash-inout-form"
            className={`flex-1 h-11 rounded-lg font-display font-bold text-sm cursor-pointer ${
              type === 'cash_in'
                ? 'bg-[#2563EB] active:bg-[#1D4ED8] text-white' : 'bg-amber-600 active:bg-amber-700 text-white'
            }`}
          >
            {type === 'cash_in' ? 'Record Petty Cash In' : 'Record Petty Cash Out'}
          </button>
        </div>
      </div>
    </div>
  );
};
