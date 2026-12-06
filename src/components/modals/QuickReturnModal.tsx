import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Printer,
  RotateCcw,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import type { AroniumDocument, PaymentMethod, StaffMember } from '../../types/pos';
import {
  authenticateStaffByPin,
  canAuthorizeRefund,
  formatMoney,
  formatQuantity,
  roundMoney,
} from '../../utils/posEngine';
import { ThermalReceipt80mm } from '../print/ReceiptPrintViews';

interface QuickReturnModalProps {
  onClose: () => void;
}

export const QuickReturnModal: React.FC<QuickReturnModalProps> = ({ onClose }) => {
  const { sales, staff, createRefundDocument, activeBranch, settings } = usePOS();
  const [query, setQuery] = useState('');
  const [selectedSale, setSelectedSale] = useState<AroniumDocument | null>(null);
  const [returnQuantities, setReturnQuantities] = useState<Record<string, number>>({});
  const [restockFlags, setRestockFlags] = useState<Record<string, boolean>>({});
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>('cash');
  const [reason, setReason] = useState('');
  const [supervisorPin, setSupervisorPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [completedRefund, setCompletedRefund] = useState<AroniumDocument | null>(null);

  const completedSales = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sales
      .filter((s) => s.status === 'completed')
      .filter(
        (s) =>
          !q ||
          s.documentNumber.toLowerCase().includes(q) ||
          (s.customerName && s.customerName.toLowerCase().includes(q)) ||
          s.cashierName.toLowerCase().includes(q)
      );
  }, [sales, query]);

  const handleSelectSale = (sale: AroniumDocument) => {
    setSelectedSale(sale);
    const qtyMap: Record<string, number> = {};
    const restockMap: Record<string, boolean> = {};
    for (const line of sale.items) {
      qtyMap[line.lineId] = 0;
      restockMap[line.lineId] = true;
    }
    setReturnQuantities(qtyMap);
    setRestockFlags(restockMap);
    setError(null);
  };

  const refundPreviewTotal = useMemo(() => {
    if (!selectedSale) return 0;
    return roundMoney(
      selectedSale.items.reduce((sum, line) => {
        const qty = returnQuantities[line.lineId] ?? 0;
        if (qty <= 0 || line.quantity <= 0) return sum;
        return sum + (line.lineTotal * qty) / line.quantity;
      }, 0)
    );
  }, [selectedSale, returnQuantities]);

  const handleSubmitRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSale) return;
    setError(null);

    const selectedLines = selectedSale.items
      .map((line) => ({
        line,
        returnQty: Math.min(line.quantity, Math.max(0, returnQuantities[line.lineId] ?? 0)),
        restockUndamaged: restockFlags[line.lineId] ?? true,
      }))
      .filter((r) => r.returnQty > 0);

    if (selectedLines.length === 0) {
      setError('Select at least one item quantity to return.');
      return;
    }

    const supervisor: StaffMember | undefined = await authenticateStaffByPin(supervisorPin, staff);
    if (!supervisor) {
      setError('Invalid 4-digit PIN. Enter an authorized Manager, Admin, or Owner PIN.');
      return;
    }
    if (!canAuthorizeRefund(supervisor)) {
      setError(`${supervisor.name} (${supervisor.role}) does not have Refund authorization.`);
      return;
    }

    setSubmitting(true);
    try {
      const refundDoc = await createRefundDocument({
        originalSale: selectedSale,
        returnedLines: selectedLines,
        refundMethod,
        supervisor,
        reason,
      });
      setCompletedRefund(refundDoc);
    } finally {
      setSubmitting(false);
    }
  };

  if (completedRefund) {
    return (
      <div
        className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-0 md:p-4"
        role="dialog"
        aria-modal="true"
        aria-label="Refund Completed"
      >
        <div className="w-full h-[100dvh] rounded-none md:h-auto md:max-w-lg md:rounded-xl bg-white border-0 md:border border-slate-200 overflow-hidden shadow-2xl flex flex-col md:max-h-[90vh]">
          <div className="no-print safe-top sticky top-0 z-10 shrink-0 px-4 py-3 md:px-5 md:py-4 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <CheckCircle2 className="w-5 h-5 text-amber-700 shrink-0" />
              <div className="min-w-0">
                <h2 className="font-display text-base font-bold text-slate-900 truncate">
                  Refund Issued · {completedRefund.documentNumber}
                </h2>
                <p className="text-xs text-amber-700 truncate">
                  Original Receipt: {completedRefund.relatedDocumentNumber} · Approved by{' '}
                  {completedRefund.approvedBy}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close refund confirmation"
              className="w-10 h-10 md:w-8 md:h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-4 md:p-5 flex-1 min-h-0 md:max-h-[62vh] overflow-y-auto bg-slate-50">
            <ThermalReceipt80mm
              document={completedRefund}
              branch={activeBranch}
              settings={settings}
            />
          </div>

          <div className="no-print sticky bottom-0 z-10 shrink-0 px-4 pt-3 pb-safe md:px-5 md:py-4 bg-slate-50 border-t border-slate-200 flex gap-2.5">
            <button
              type="button"
              onClick={() => window.print()}
              className="flex-1 h-11 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-900 flex items-center justify-center gap-2 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Print Refund Slip</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex-1 h-11 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-display font-bold text-sm cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Quick Return and Refund"
    >
      <div className="w-full h-[100dvh] rounded-none md:h-auto md:max-w-3xl md:rounded-xl bg-white border-0 md:border border-slate-200 overflow-hidden shadow-2xl flex flex-col md:max-h-[90vh]">
        <div className="safe-top sticky top-0 z-10 shrink-0 px-4 py-3 md:px-6 md:py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <RotateCcw className="w-5 h-5 text-amber-700 shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-slate-900 truncate">
                Quick Return / Refund (220)
              </h2>
              <p className="hidden md:block text-xs text-slate-500">
                Scan or search a past 200 Sale receipt, select returned quantities, and authorize with Supervisor PIN.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick return modal"
            className="w-10 h-10 md:w-9 md:h-9 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 md:p-6 overflow-y-auto flex-1 min-h-0 space-y-5">
          {!selectedSale ? (
            <>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  autoFocus={typeof window !== 'undefined' ? window.innerWidth >= 1024 : false}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Scan receipt barcode (e.g. 200-00001) or search customer / cashier..."
                  aria-label="Search past sales receipt"
                  className="w-full h-11 pl-10 pr-4 rounded-lg bg-slate-50 border border-slate-200 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-500 focus:outline-none focus:border-amber-200"
                />
              </div>

              <div className="space-y-2">
                {completedSales.length === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-500">
                    No matching 200 Sales receipts found.
                  </div>
                ) : (
                  completedSales.map((sale) => (
                    <button
                      key={sale.id}
                      type="button"
                      onClick={() => handleSelectSale(sale)}
                      className="w-full p-4 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 flex items-center justify-between text-left transition-colors cursor-pointer"
                    >
                      <div>
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono tabular-nums font-bold text-sm text-[#2563EB]">
                            {sale.documentNumber}
                          </span>
                          <span className="text-xs text-slate-500">
                            {new Date(sale.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <div className="mt-1 text-xs text-slate-700">
                          {sale.customerName || 'Walk-In Customer'} · {sale.items.length} lines ·
                          Cashier: {sale.cashierName}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-mono tabular-nums font-bold text-base text-slate-900">
                          {formatMoney(sale.grandTotal)}
                        </div>
                        <div className="text-[11px] text-amber-700 font-semibold">
                          Select for Return →
                        </div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </>
          ) : (
            <form onSubmit={handleSubmitRefund} className="space-y-5">
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                <div>
                  <span className="text-xs text-slate-500">Refunding Receipt: </span>
                  <strong className="font-mono text-sm text-[#2563EB]">
                    {selectedSale.documentNumber}
                  </strong>
                  <span className="ml-2 text-xs text-slate-500">
                    ({selectedSale.customerName || 'Walk-In'})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedSale(null)}
                  className="text-xs text-slate-700 hover:text-slate-900 underline cursor-pointer"
                >
                  Change Receipt
                </button>
              </div>

              {/* Selectable Return Line Items */}
              <div className="border border-slate-200 rounded-lg overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <th className="py-2.5 px-3">Product</th>
                      <th className="py-2.5 px-3 text-right">Sold Qty</th>
                      <th className="py-2.5 px-3 text-center">Return Qty</th>
                      <th className="py-2.5 px-3 text-center">Restock Stock?</th>
                      <th className="py-2.5 px-3 text-right">Refund Amt</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {selectedSale.items.map((line) => {
                      const retQty = returnQuantities[line.lineId] ?? 0;
                      const restock = restockFlags[line.lineId] ?? true;
                      const lineRefund =
                        line.quantity > 0 ? roundMoney((line.lineTotal * retQty) / line.quantity) : 0;

                      return (
                        <tr key={line.lineId} className="bg-[#F4F6F9]">
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-900">{line.name}</div>
                            <div className="font-mono text-[11px] text-slate-500">
                              {formatMoney(line.unitPrice)} / {line.unit}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                            {formatQuantity(line.quantity, line.isWeighed, line.unit)}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <input
                              type="number"
                              min="0"
                              max={line.quantity}
                              step={line.isWeighed ? '0.05' : '1'}
                              aria-label={`Return quantity for ${line.name}`}
                              value={retQty}
                              onChange={(e) => {
                                const v = Number.parseFloat(e.target.value);
                                setReturnQuantities((prev) => ({
                                  ...prev,
                                  [line.lineId]: Number.isNaN(v)
                                    ? 0
                                    : Math.min(line.quantity, Math.max(0, v)),
                                }));
                              }}
                              className="w-20 h-8 px-2 rounded bg-slate-50 border border-slate-200 font-mono tabular-nums text-center text-slate-900"
                            />
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700">
                              <input
                                type="checkbox"
                                checked={restock}
                                onChange={(e) =>
                                  setRestockFlags((prev) => ({
                                    ...prev,
                                    [line.lineId]: e.target.checked,
                                  }))
                                }
                                className="accent-emerald-500"
                              />
                              <span>Undamaged</span>
                            </label>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-amber-700">
                            {formatMoney(lineRefund)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Refund Method, Reason & Supervisor PIN */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="refund-method" className="block text-xs text-slate-700 mb-1">
                    Refund Payout Method
                  </label>
                  <select
                    id="refund-method"
                    value={refundMethod}
                    onChange={(e) => setRefundMethod(e.target.value as PaymentMethod)}
                    className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900"
                  >
                    <option value="cash">Cash from Drawer</option>
                    <option value="card">Card Reversal</option>
                    <option value="credit">Customer Khata Credit</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="refund-reason" className="block text-xs text-slate-700 mb-1">
                    Return Reason
                  </label>
                  <input
                    id="refund-reason"
                    type="text"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="e.g. Wrong item / Customer return"
                    className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900"
                  />
                </div>

                <div>
                  <label
                    htmlFor="refund-supervisor-pin"
                    className="block text-xs text-amber-700 font-semibold mb-1"
                  >
                    Supervisor 4-Digit PIN
                  </label>
                  <input
                    id="refund-supervisor-pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    required
                    value={supervisorPin}
                    onChange={(e) =>
                      setSupervisorPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                    }
                    placeholder="••••"
                    className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-amber-200 font-mono text-center tracking-[0.4em] text-slate-900"
                  />
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2"
                >
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="sticky bottom-0 z-10 -mx-4 -mb-4 px-4 pt-3 pb-safe md:static md:mx-0 md:mb-0 md:px-0 md:pb-0 md:pt-2 bg-white border-t border-slate-200 flex items-center justify-between gap-3 md:gap-4">
                <div>
                  <div className="text-xs text-slate-500">Refund Credit Note Total</div>
                  <div className="font-mono tabular-nums text-xl md:text-2xl font-extrabold text-amber-700">
                    {formatMoney(refundPreviewTotal)}
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={submitting || refundPreviewTotal <= 0}
                  className="h-12 px-4 md:px-6 rounded-lg bg-amber-600 hover:bg-amber-600 disabled:opacity-45 text-white font-display font-extrabold text-xs md:text-sm cursor-pointer shrink-0"
                >
                  {submitting ? 'Issuing Refund...' : 'Approve & Issue Refund (220)'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
