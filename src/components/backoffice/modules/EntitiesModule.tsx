import React, { useMemo, useState } from 'react';
import {
  Award,
  Cpu,
  CreditCard,
  Edit3,
  Plus,
  Search,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { usePOS } from '../../../context/POSContext';
import type { Entity, PaymentMethod, PriceTier } from '../../../types/pos';
import {
  AI_DISPLAY_NAME,
  getAIQuotaStatus,
  isAIConfiguredAndEnabled,
} from '../../../utils/aiImportEngine';
import { formatMoney } from '../../../utils/posEngine';
import {
  AIBulkImportModal,
  AIQuotaExceededModal,
} from '../../modals/AIBulkImportModal';

type EntityFilter = 'all' | 'customers' | 'suppliers' | 'khata';

function makeBlankEntity(): Entity {
  return {
    id: `ent-${Date.now().toString(36)}`,
    name: '',
    code: `ENT-${Math.floor(100 + Math.random() * 899)}`,
    phone: '',
    email: '',
    address: '',
    taxId: '',
    isCustomer: true,
    isSupplier: false,
    defaultTier: 'retail',
    creditLimit: 500,
    creditBalance: 0,
    loyaltyPoints: 0,
    creditHistory: [],
  };
}

export const EntitiesModule: React.FC = () => {
  const { entities, aiConfig, saveEntity, deleteEntity, receiveCreditPayment } = usePOS();

  const [filter, setFilter] = useState<EntityFilter>('all');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Entity | null>(null);
  const [payingEntity, setPayingEntity] = useState<Entity | null>(null);
  const [ledgerEntity, setLedgerEntity] = useState<Entity | null>(null);
  const [aiImportOpen, setAiImportOpen] = useState(false);
  const [aiQuotaModalOpen, setAiQuotaModalOpen] = useState(false);

  const aiEnabled = isAIConfiguredAndEnabled(aiConfig);
  const aiQuota = useMemo(() => getAIQuotaStatus(aiConfig), [aiConfig]);

  // Receive Credit Payment modal state
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash');
  const [payNote, setPayNote] = useState('');
  const [submittingPay, setSubmittingPay] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entities.filter((e) => {
      if (filter === 'customers' && !e.isCustomer) return false;
      if (filter === 'suppliers' && !e.isSupplier) return false;
      if (filter === 'khata' && e.creditBalance <= 0) return false;
      if (!q) return true;
      return (
        e.name.toLowerCase().includes(q) ||
        e.code.toLowerCase().includes(q) ||
        e.phone.toLowerCase().includes(q) ||
        e.email.toLowerCase().includes(q)
      );
    });
  }, [entities, filter, search]);

  const totalReceivables = useMemo(
    () => entities.reduce((sum, e) => sum + (e.creditBalance || 0), 0),
    [entities]
  );

  const totalLoyaltyPoints = useMemo(
    () => entities.reduce((sum, e) => sum + (e.loyaltyPoints || 0), 0),
    [entities]
  );

  const openPaymentModal = (entity: Entity) => {
    setPayingEntity(entity);
    setPayAmount(entity.creditBalance.toFixed(2));
    setPayMethod('cash');
    setPayNote('Khata settlement');
  };

  const handleReceivePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingEntity) return;
    const amt = Number.parseFloat(payAmount);
    if (!amt || amt <= 0) return;

    setSubmittingPay(true);
    try {
      await receiveCreditPayment(payingEntity.id, amt, payMethod, payNote);
      setPayingEntity(null);
    } finally {
      setSubmittingPay(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">
            Customers, Suppliers & Khata Credit Ledger
          </h2>
          <p className="text-xs text-slate-500">
            Unified Entities registry with Customer/Supplier flags, credit limits, Khata receivable payments, and loyalty points.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {aiEnabled && (
            <button
              type="button"
              onClick={() => {
                if (!aiQuota.canRunAction) {
                  setAiQuotaModalOpen(true);
                } else {
                  setAiImportOpen(true);
                }
              }}
              className="h-9 px-3.5 rounded-lg bg-[#EFF6FF] hover:bg-blue-100 border border-blue-200 text-xs font-bold text-[#1D4ED8] flex items-center gap-1.5 cursor-pointer"
            >
              <Cpu className="w-3.5 h-3.5 text-[#2563EB]" />
              <span>{AI_DISPLAY_NAME} Bulk Import</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setEditing(makeBlankEntity())}
            className="h-9 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New Entity
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] uppercase text-slate-500 font-semibold">Total Entities</div>
          <div className="text-2xl font-display font-bold text-slate-900 tabular-nums mt-1">
            {entities.length}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {entities.filter((e) => e.isCustomer).length} Customers ·{' '}
            {entities.filter((e) => e.isSupplier).length} Suppliers
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] uppercase text-slate-500 font-semibold">
            Outstanding Khata Receivables
          </div>
          <div className="text-2xl font-display font-bold text-amber-700 tabular-nums mt-1">
            {formatMoney(totalReceivables)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Across {entities.filter((e) => e.creditBalance > 0).length} account(s)
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] uppercase text-slate-500 font-semibold">
            Active Loyalty Points Pool
          </div>
          <div className="text-2xl font-display font-bold text-[#2563EB] tabular-nums mt-1">
            {totalLoyaltyPoints.toLocaleString()} pts
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">Redeemable directly at POS checkout</div>
        </div>
      </div>

      {/* Filters + Search */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'all', label: 'All Entities' },
                { id: 'customers', label: 'Customers' },
                { id: 'suppliers', label: 'Suppliers' },
                { id: 'khata', label: 'With Khata Balance' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`h-8 px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                  filter === f.id
                    ? 'bg-[#2563EB] text-white' : 'bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="relative w-full sm:w-auto sm:min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, code, phone..."
              className="w-full h-8 pl-8 pr-3 rounded-lg bg-white border border-slate-200 text-xs text-slate-900"
            />
          </div>
        </div>

        <div className="hidden md:block w-full overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase text-[11px] border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3 text-left whitespace-nowrap">Entity / Code</th>
                <th className="py-2.5 px-3 text-left whitespace-nowrap">Type</th>
                <th className="py-2.5 px-3 text-left whitespace-nowrap">Price Tier</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Khata Balance / Limit</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Loyalty Points</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filtered.map((e) => (
                <tr key={e.id} className="hover:bg-white/[0.03]">
                  <td className="py-2.5 px-3">
                    <div className="font-semibold text-slate-900">{e.name}</div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      {e.code} · {e.phone || 'No phone'}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <div className="flex items-center gap-1">
                      {e.isCustomer && (
                        <span className="px-1.5 py-0.5 rounded bg-[#EFF6FF] text-[#2563EB] text-[10px] font-bold">
                          CUSTOMER
                        </span>
                      )}
                      {e.isSupplier && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 text-[10px] font-bold">
                          SUPPLIER
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 uppercase font-semibold text-slate-700 whitespace-nowrap">
                    {e.defaultTier}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                    <div
                      className={`font-bold ${
                        e.creditBalance > 0 ? 'text-amber-700' : 'text-slate-700'
                      }`}
                    >
                      {formatMoney(e.creditBalance)}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Limit {formatMoney(e.creditLimit)}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                    <span className="inline-flex items-center gap-1 font-semibold text-[#2563EB]">
                      <Award className="w-3.5 h-3.5" />
                      {e.loyaltyPoints.toLocaleString()}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      {e.creditBalance > 0 && (
                        <button
                          type="button"
                          onClick={() => openPaymentModal(e)}
                          className="px-2.5 py-1 rounded bg-[#EFF6FF] hover:bg-[#1D4ED8]/30 text-[#2563EB] font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
                        >
                          <Wallet className="w-3 h-3" />
                          Receive Payment
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setLedgerEntity(e)}
                        title="View Khata Ledger"
                        className="p-1.5 rounded bg-slate-100 hover:bg-amber-50 text-amber-700 cursor-pointer"
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditing(e)}
                        title="Edit Entity"
                        className="p-1.5 rounded bg-slate-100 hover:bg-white/15 text-slate-800 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteEntity(e.id)}
                        title="Delete Entity"
                        className="p-1.5 rounded bg-slate-100 hover:bg-red-50 text-red-700 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile Entity Cards (< md) */}
        <div className="md:hidden divide-y divide-slate-100">
          {filtered.length === 0 ? (
            <div className="py-10 px-4 text-center text-xs text-slate-400">
              No customers or suppliers match your search.
            </div>
          ) : (
            filtered.map((e) => (
              <div key={e.id} className="p-3.5 space-y-2.5 bg-white">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-slate-900 truncate">{e.name}</div>
                    <div className="text-[11px] text-slate-500 font-mono truncate">
                      {e.code} · {e.phone || 'No phone'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {e.isCustomer && (
                      <span className="px-1.5 py-0.5 rounded bg-[#EFF6FF] text-[#2563EB] text-[10px] font-bold">
                        CUSTOMER
                      </span>
                    )}
                    {e.isSupplier && (
                      <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 text-[10px] font-bold">
                        SUPPLIER
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                  <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-100">
                    <div className="text-[10px] uppercase text-slate-400 font-semibold">Tier</div>
                    <div className="uppercase font-bold text-slate-700 mt-0.5 truncate">
                      {e.defaultTier}
                    </div>
                  </div>
                  <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-100">
                    <div className="text-[10px] uppercase text-slate-400 font-semibold">Khata</div>
                    <div
                      className={`font-bold tabular-nums mt-0.5 truncate ${
                        e.creditBalance > 0 ? 'text-amber-700' : 'text-slate-700'
                      }`}
                    >
                      {formatMoney(e.creditBalance)}
                    </div>
                    <div className="text-[10px] text-slate-400 tabular-nums truncate">
                      Limit {formatMoney(e.creditLimit)}
                    </div>
                  </div>
                  <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-100">
                    <div className="text-[10px] uppercase text-slate-400 font-semibold">Points</div>
                    <div className="inline-flex items-center gap-1 font-bold text-[#2563EB] tabular-nums mt-0.5">
                      <Award className="w-3 h-3 shrink-0" />
                      <span>{e.loyaltyPoints.toLocaleString()}</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-1.5 pt-1">
                  {e.creditBalance > 0 && (
                    <button
                      type="button"
                      onClick={() => openPaymentModal(e)}
                      className="min-h-[38px] px-3 rounded-lg bg-[#EFF6FF] active:bg-blue-100 text-[#2563EB] font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer mr-auto"
                    >
                      <Wallet className="w-3.5 h-3.5" />
                      <span>Receive Payment</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setLedgerEntity(e)}
                    aria-label="View Khata Ledger"
                    className="min-w-[38px] min-h-[38px] rounded-lg bg-slate-100 active:bg-amber-50 text-amber-700 inline-flex items-center justify-center cursor-pointer"
                  >
                    <CreditCard className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditing(e)}
                    aria-label="Edit Entity"
                    className="min-w-[38px] min-h-[38px] rounded-lg bg-slate-100 active:bg-slate-200 text-slate-800 inline-flex items-center justify-center cursor-pointer"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteEntity(e.id)}
                    aria-label="Delete Entity"
                    className="min-w-[38px] min-h-[38px] rounded-lg bg-slate-100 active:bg-red-50 text-red-700 inline-flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Receive Credit Payment Modal */}
      {payingEntity && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Receive Credit Payment"
        >
          <form
            onSubmit={handleReceivePayment}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Wallet className="w-5 h-5 text-[#2563EB]" />
                <h3 className="font-display text-sm font-bold text-slate-900">
                  Receive Khata Credit Payment
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPayingEntity(null)}
                className="text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex justify-between">
                <span className="text-slate-500">{payingEntity.name}</span>
                <span className="font-bold text-amber-700 tabular-nums">
                  Due: {formatMoney(payingEntity.creditBalance)}
                </span>
              </div>
              <div>
                <label htmlFor="khata-amt" className="block text-slate-700 mb-1">
                  Amount Received (PKR)
                </label>
                <input
                  id="khata-amt"
                  type="number"
                  step="0.01"
                  min="0.01"
                  max={payingEntity.creditBalance}
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 tabular-nums font-bold"
                />
              </div>
              <div>
                <label htmlFor="khata-method" className="block text-slate-700 mb-1">
                  Payment Method
                </label>
                <select
                  id="khata-method"
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                  className="w-full h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
                >
                  <option value="cash">Cash</option>
                  <option value="card">Credit / Debit Card</option>
                  <option value="mobile">Mobile Wallet / Bank Transfer</option>
                </select>
              </div>
              <div>
                <label htmlFor="khata-note" className="block text-slate-700 mb-1">
                  Reference / Note
                </label>
                <input
                  id="khata-note"
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
                />
              </div>
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPayingEntity(null)}
                className="h-9 px-4 rounded-lg bg-slate-100 text-xs text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingPay}
                className="h-9 px-5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-bold text-white cursor-pointer"
              >
                {submittingPay ? 'Recording...' : 'Confirm Payment'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Khata History Inspection Modal */}
      {ledgerEntity && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Entity Khata Ledger"
        >
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xl">
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900">
                  {ledgerEntity.name} — Credit Ledger
                </h3>
                <p className="text-xs text-slate-500 tabular-nums">
                  Current Balance: {formatMoney(ledgerEntity.creditBalance)} / Limit:{' '}
                  {formatMoney(ledgerEntity.creditLimit)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLedgerEntity(null)}
                className="text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 max-h-80 overflow-y-auto space-y-2 text-xs">
              {(ledgerEntity.creditHistory ?? []).map((entry) => (
                <div
                  key={entry.id}
                  className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-semibold text-slate-900">
                      {entry.type.toUpperCase()} · {entry.reference}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {new Date(entry.date).toLocaleString()} {entry.note ? `· ${entry.note}` : ''}
                    </div>
                  </div>
                  <div
                    className={`font-bold tabular-nums ${
                      entry.type === 'charge' ? 'text-amber-700' : 'text-[#2563EB]'
                    }`}
                  >
                    {entry.type === 'charge' ? '+' : '-'}
                    {formatMoney(entry.amount)}
                  </div>
                </div>
              ))}
              {(!ledgerEntity.creditHistory || ledgerEntity.creditHistory.length === 0) && (
                <p className="py-8 text-center text-slate-500">No credit ledger entries yet.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Entity Modal */}
      {editing && (
        <div
          className="fixed inset-0 z-[70] flex items-end md:items-center justify-center bg-black/50 backdrop-blur-[1px] p-0 md:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Entity Editor"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!editing.name.trim()) return;
              await saveEntity(editing);
              setEditing(null);
            }}
            className="w-full h-[100dvh] md:h-auto md:max-h-[90vh] md:max-w-lg bg-white md:rounded-2xl md:border md:border-slate-200 shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="shrink-0 pt-[max(0.75rem,env(safe-area-inset-top))] px-4 pb-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Users className="w-4 h-4 text-[#2563EB] shrink-0" />
                <h3 className="font-display text-sm font-bold text-slate-900 truncate">
                  {editing.name ? `Edit ${editing.name}` : 'New Customer / Supplier Entity'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                aria-label="Close entity editor"
                className="w-9 h-9 rounded-lg hover:bg-slate-200/70 flex items-center justify-center text-slate-500 hover:text-slate-900 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-slate-700 mb-1">Full Name / Business</label>
                  <input
                    type="text"
                    required
                    value={editing.name}
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 mb-1">Code</label>
                  <input
                    type="text"
                    required
                    value={editing.code}
                    onChange={(e) => setEditing({ ...editing, code: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 font-mono"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 py-1">
                <label className="flex items-center gap-2 text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editing.isCustomer}
                    onChange={(e) => setEditing({ ...editing, isCustomer: e.target.checked })}
                  />
                  Customer (POS & Khata)
                </label>
                <label className="flex items-center gap-2 text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editing.isSupplier}
                    onChange={(e) => setEditing({ ...editing, isSupplier: e.target.checked })}
                  />
                  Supplier (Purchases GRN)
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 mb-1">Phone</label>
                  <input
                    type="text"
                    value={editing.phone}
                    onChange={(e) => setEditing({ ...editing, phone: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    value={editing.email}
                    onChange={(e) => setEditing({ ...editing, email: e.target.value })}
                    className="w-full h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-700 mb-1">Default Tier</label>
                  <select
                    value={editing.defaultTier}
                    onChange={(e) =>
                      setEditing({ ...editing, defaultTier: e.target.value as PriceTier })
                    }
                    className="w-full h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
                  >
                    <option value="retail">Retail</option>
                    <option value="wholesale">Wholesale</option>
                    <option value="vip">VIP</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-700 mb-1">Credit Limit (PKR)</label>
                  <input
                    type="number"
                    min="0"
                    step="10"
                    value={editing.creditLimit}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        creditLimit: Math.max(0, Number.parseFloat(e.target.value) || 0),
                      })
                    }
                    className="w-full h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 mb-1">Loyalty Points</label>
                  <input
                    type="number"
                    min="0"
                    value={editing.loyaltyPoints}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        loyaltyPoints: Math.max(0, Number.parseInt(e.target.value, 10) || 0),
                      })
                    }
                    className="w-full h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 tabular-nums"
                  />
                </div>
              </div>
            </div>
            <div className="shrink-0 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-slate-200 bg-white flex gap-2 md:justify-end">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="flex-1 md:flex-none min-h-[42px] md:min-h-0 md:h-9 px-4 rounded-lg bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 md:flex-none min-h-[42px] md:min-h-0 md:h-9 px-5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-bold text-white cursor-pointer"
              >
                Save Entity
              </button>
            </div>
          </form>
        </div>
      )}
      {/* Grafino AI 2.0 Bulk Import Modal */}
      {aiImportOpen && (
        <AIBulkImportModal mode="entities" onClose={() => setAiImportOpen(false)} />
      )}

      {aiQuotaModalOpen && (
        <AIQuotaExceededModal
          monthlyCredits={aiQuota.monthlyCredits}
          usedCredits={aiQuota.usedCredits}
          remainingCredits={aiQuota.remainingCredits}
          onClose={() => setAiQuotaModalOpen(false)}
        />
      )}
    </div>
  );
};
