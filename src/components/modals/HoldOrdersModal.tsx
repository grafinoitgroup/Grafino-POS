import React, { useState } from 'react';
import { Clock, PauseCircle, PlayCircle, Trash2, X } from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import { formatMoney } from '../../utils/posEngine';

interface HoldOrdersModalProps {
  onClose: () => void;
}

export const HoldOrdersModal: React.FC<HoldOrdersModalProps> = ({ onClose }) => {
  const {
    cartTotals,
    heldOrders,
    holdCurrentOrder,
    resumeHeldOrder,
    deleteHeldOrder,
  } = usePOS();

  const [referenceName, setReferenceName] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const handleParkOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cartTotals.lines.length === 0) return;
    setSaving(true);
    try {
      await holdCurrentOrder(referenceName, note);
      setReferenceName('');
      setNote('');
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Held Orders Manager"
    >
      <div className="w-full h-[100dvh] rounded-none md:h-auto md:max-w-2xl md:rounded-xl bg-white border-0 md:border border-slate-200 overflow-hidden shadow-2xl flex flex-col md:max-h-[90vh]">
        <div className="safe-top sticky top-0 z-10 shrink-0 px-4 py-3 md:px-6 md:py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <PauseCircle className="w-5 h-5 text-[#F59E0B] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-base md:text-lg font-bold text-slate-900 truncate">
                Hold & Resume Orders
              </h2>
              <p className="hidden md:block text-xs text-slate-500">
                Park active baskets to Firestore <code className="font-mono">held_orders</code> and
                resume at any counter.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close held orders modal"
            className="w-10 h-10 md:w-9 md:h-9 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 md:p-6 space-y-6 flex-1 min-h-0 md:max-h-[75vh] overflow-y-auto">
          {/* Park Current Cart Form */}
          {cartTotals.lines.length > 0 && (
            <form
              onSubmit={handleParkOrder}
              className="p-4 rounded-lg bg-slate-50 border border-amber-200 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-amber-700">
                  Park Current Basket ({cartTotals.lineCount} items ·{' '}
                  {formatMoney(cartTotals.grandTotal)})
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="hold-ref-name"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Reference Name
                  </label>
                  <input
                    id="hold-ref-name"
                    type="text"
                    value={referenceName}
                    onChange={(e) => setReferenceName(e.target.value)}
                    placeholder="e.g., Basket #7 — Sarah"
                    className="w-full h-10 px-3 rounded-lg bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                  />
                </div>
                <div>
                  <label
                    htmlFor="hold-note"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Optional Note
                  </label>
                  <input
                    id="hold-note"
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Forgot produce / checking card..."
                    className="w-full h-10 px-3 rounded-lg bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="h-10 px-5 rounded-lg bg-amber-600 hover:bg-amber-400 text-white font-display font-bold text-xs cursor-pointer"
                >
                  {saving ? 'Parking Order...' : 'Park Current Order'}
                </button>
              </div>
            </form>
          )}

          {/* Parked Orders List */}
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900 mb-3">
              Parked Orders ({heldOrders.length})
            </h3>
            {heldOrders.length === 0 ? (
              <div className="py-10 text-center rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-500">
                No parked orders waiting in queue.
              </div>
            ) : (
              <div className="space-y-2.5">
                {heldOrders.map((order) => (
                  <div
                    key={order.id}
                    className="p-4 rounded-lg bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-display text-sm font-bold text-slate-900">
                        {order.referenceName}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />
                          {new Date(order.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        <span>·</span>
                        <span>{order.items.length} lines</span>
                        <span>·</span>
                        <span>Cashier: {order.cashierName}</span>
                      </div>
                      {order.note && (
                        <p className="mt-1 text-xs text-amber-700/90">{order.note}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono tabular-nums text-base font-bold text-[#2563EB] mr-2">
                        {formatMoney(order.totalAmount)}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          await resumeHeldOrder(order.id);
                          onClose();
                        }}
                        aria-label={`Resume ${order.referenceName}`}
                        className="h-9 px-3.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-display font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <PlayCircle className="w-4 h-4" />
                        <span>Resume</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteHeldOrder(order.id)}
                        aria-label={`Delete held order ${order.referenceName}`}
                        className="h-9 w-9 rounded-lg bg-white hover:bg-red-50 border border-slate-200 text-slate-500 hover:text-red-700 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="md:hidden sticky bottom-0 z-10 shrink-0 px-4 pt-2.5 pb-safe bg-slate-50 border-t border-slate-200">
          <button
            type="button"
            onClick={onClose}
            className="w-full h-11 rounded-lg bg-white border border-slate-300 text-sm font-semibold text-slate-700 cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
