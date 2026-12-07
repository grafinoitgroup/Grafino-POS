import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CreditCard,
  Plus,
  Printer,
  Search,
  Truck,
  UserPlus,
  X,
} from 'lucide-react';
import { usePOS } from '../../../../context/POSContext';
import type { AroniumDocument, Entity } from '../../../../types/pos';
import { buildSupplierKhataLedger, type SupplierKhataSummary } from '../../../../utils/documentsEngine';
import { formatMoney } from '../../../../utils/posEngine';

interface SupplierKhataViewProps {
  onOpenDocumentPayments: (doc: AroniumDocument) => void;
  onCreatePurchaseForSupplier: (supplierId: string) => void;
  onPrintKhata: (supplier: Entity, summary: SupplierKhataSummary) => void;
}

function fmtMoney(n: number): string {
  return formatMoney(n);
}

export const SupplierKhataView: React.FC<SupplierKhataViewProps> = ({
  onOpenDocumentPayments,
  onCreatePurchaseForSupplier,
  onPrintKhata,
}) => {
  const { suppliers, documents, saveEntity } = usePOS();
  const [search, setSearch] = useState('');
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>(
    suppliers[1]?.id ?? suppliers[0]?.id ?? ''
  );
  const [addingSupplier, setAddingSupplier] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newAddress, setNewAddress] = useState('');

  const supplierSummaries = useMemo(() => {
    const map = new Map<string, SupplierKhataSummary>();
    for (const s of suppliers) {
      map.set(s.id, buildSupplierKhataLedger(s.id, documents));
    }
    return map;
  }, [suppliers, documents]);

  const filteredSuppliers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return suppliers;
    return suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        s.phone.toLowerCase().includes(q)
    );
  }, [suppliers, search]);

  const activeSupplier = useMemo(
    () =>
      suppliers.find((s) => s.id === selectedSupplierId) ??
      filteredSuppliers[0] ??
      suppliers[0] ??
      null,
    [suppliers, filteredSuppliers, selectedSupplierId]
  );

  const activeSummary = useMemo(
    () =>
      activeSupplier
        ? supplierSummaries.get(activeSupplier.id) ??
          buildSupplierKhataLedger(activeSupplier.id, documents)
        : null,
    [activeSupplier, supplierSummaries, documents]
  );

  const handleAddSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const entity: Entity = {
      id: `sup-${Date.now().toString(36)}`,
      name: newName.trim(),
      code: `SUP-${Math.floor(510 + Math.random() * 480)}`,
      phone: newPhone.trim() || '(555) 000-0000',
      email: '',
      address: newAddress.trim() || undefined,
      isCustomer: false,
      isSupplier: true,
      defaultTier: 'wholesale',
      creditLimit: 0,
      creditBalance: 0,
      loyaltyPoints: 0,
      creditHistory: [],
    };
    await saveEntity(entity);
    setSelectedSupplierId(entity.id);
    setNewName('');
    setNewPhone('');
    setNewAddress('');
    setAddingSupplier(false);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      {/* Left Supplier Directory */}
      <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#2563EB]" />
            <h3 className="font-display text-sm font-bold text-slate-900">
              Suppliers ({suppliers.length})
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setAddingSupplier((v) => !v)}
            className="h-8 px-2.5 rounded-lg bg-[#EFF6FF] hover:bg-blue-100 border border-[#2563EB]/30 text-xs font-bold text-[#2563EB] inline-flex items-center gap-1 cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        </div>

        {addingSupplier && (
          <form
            onSubmit={handleAddSupplier}
            className="p-3 bg-[#EFF6FF]/60 border-b border-slate-200 space-y-2 text-xs"
          >
            <div className="flex items-center justify-between font-bold text-slate-800">
              <span>New Supplier Account</span>
              <button
                type="button"
                onClick={() => setAddingSupplier(false)}
                className="text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Supplier business name *"
              className="w-full h-8 px-2.5 rounded bg-white border border-slate-200 text-slate-900"
            />
            <input
              type="text"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              placeholder="Phone number"
              className="w-full h-8 px-2.5 rounded bg-white border border-slate-200 text-slate-900"
            />
            <input
              type="text"
              value={newAddress}
              onChange={(e) => setNewAddress(e.target.value)}
              placeholder="Address (optional)"
              className="w-full h-8 px-2.5 rounded bg-white border border-slate-200 text-slate-900"
            />
            <button
              type="submit"
              className="w-full h-8 rounded-lg bg-[#2563EB] text-white font-bold cursor-pointer"
            >
              Create Supplier
            </button>
          </form>
        )}

        <div className="p-2.5 border-b border-slate-200">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search suppliers..."
              className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900"
            />
          </div>
        </div>

        <div className="divide-y divide-slate-200 max-h-[260px] lg:max-h-[540px] overflow-y-auto">
          {filteredSuppliers.map((sup) => {
            const sum = supplierSummaries.get(sup.id);
            const active = activeSupplier?.id === sup.id;
            const payable = sum?.totalPayable ?? 0;
            return (
              <button
                key={sup.id}
                type="button"
                onClick={() => setSelectedSupplierId(sup.id)}
                className={`w-full p-3.5 text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                  active ? 'bg-[#EFF6FF] border-l-4 border-l-[#2563EB]' : 'hover:bg-slate-50'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 truncate">{sup.name}</div>
                  <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                    {sup.code} · {sum?.documentCount ?? 0} bill(s)
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div
                    className={`font-mono tabular-nums text-xs font-extrabold ${
                      payable > 0 ? 'text-amber-700' : 'text-emerald-700'
                    }`}
                  >
                    {fmtMoney(payable)}
                  </div>
                  <div className="text-[10px] font-semibold text-slate-500">
                    {payable > 0 ? 'Payable' : 'Settled'}
                  </div>
                </div>
              </button>
            );
          })}
          {filteredSuppliers.length === 0 && (
            <div className="py-10 text-center text-xs text-slate-400">No suppliers found</div>
          )}
        </div>
      </aside>

      {/* Right Supplier Khata Ledger Detail */}
      <section className="lg:col-span-8 space-y-4">
        {!activeSupplier || !activeSummary ? (
          <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
            Select a supplier on the left to inspect their Khata ledger.
          </div>
        ) : (
          <>
            {/* Supplier Header & Actions */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] border border-[#2563EB]/25 flex items-center justify-center text-[#2563EB]">
                  <Truck className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900">
                    {activeSupplier.name}
                  </h2>
                  <div className="text-xs text-slate-500 font-mono">
                    {activeSupplier.code} · {activeSupplier.phone}
                    {activeSupplier.address ? ` · ${activeSupplier.address}` : ''}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onCreatePurchaseForSupplier(activeSupplier.id)}
                  className="h-9 px-3.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New Purchase Bill</span>
                </button>
                <button
                  type="button"
                  onClick={() => onPrintKhata(activeSupplier, activeSummary)}
                  className="h-9 px-3.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5 text-[#2563EB]" />
                  <span>Print / PDF Statement</span>
                </button>
              </div>
            </div>

            {/* 3 Khata Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
                <div className="text-xs font-semibold text-slate-500">Total Purchases</div>
                <div className="mt-1.5 font-mono tabular-nums text-2xl font-extrabold text-slate-900">
                  {fmtMoney(activeSummary.totalPurchases)}
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  {activeSummary.documentCount} document(s)
                  {activeSummary.totalReturns > 0
                    ? ` · Returns -${fmtMoney(activeSummary.totalReturns)}`
                    : ''}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
                <div className="text-xs font-semibold text-slate-500">Total Paid</div>
                <div className="mt-1.5 font-mono tabular-nums text-2xl font-extrabold text-emerald-700">
                  {fmtMoney(activeSummary.totalPaid)}
                </div>
                <div className="mt-1 text-[11px] text-slate-500">
                  All logged installment payments
                </div>
              </div>

              <div
                className={`border rounded-xl p-4 shadow-xs ${
                  activeSummary.totalPayable > 0
                    ? 'bg-amber-50/50 border-amber-200'
                    : 'bg-emerald-50/40 border-emerald-200'
                }`}
              >
                <div className="text-xs font-semibold text-slate-600">
                  Total Payable (Remaining Balance)
                </div>
                <div
                  className={`mt-1.5 font-mono tabular-nums text-2xl font-extrabold ${
                    activeSummary.totalPayable > 0 ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {fmtMoney(activeSummary.totalPayable)}
                </div>
                <div className="mt-1 text-[11px] flex items-center gap-1 text-slate-600">
                  {activeSummary.overdueAmount > 0 ? (
                    <>
                      <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                      <span className="text-red-700 font-semibold">
                        {fmtMoney(activeSummary.overdueAmount)} overdue
                      </span>
                    </>
                  ) : (
                    <span>
                      {activeSummary.unpaidDocumentCount} open bill(s) awaiting settlement
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Chronological Ledger Table */}
            <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
              <div className="px-3.5 lg:px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-bold text-slate-900">
                    Chronological Khata Ledger
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Click any row to jump directly to that document&apos;s Payments tab and record the next installment.
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-500 whitespace-nowrap">
                  {activeSummary.entries.length} entry(s)
                </span>
              </div>

              <div className="w-full overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[10px]">
                    <tr>
                      <th className="py-2.5 px-3 text-left whitespace-nowrap">Date</th>
                      <th className="py-2.5 px-3 text-left whitespace-nowrap">Document #</th>
                      <th className="py-2.5 px-3 text-left whitespace-nowrap">Ledger Entry</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">+ Bill Amount</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">- Paid Amount</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Running Balance</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                    {activeSummary.entries.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-12 text-center font-sans text-slate-400">
                          No purchase bills or installments logged for this supplier yet.
                        </td>
                      </tr>
                    ) : (
                      activeSummary.entries.map((entry) => {
                        const targetDoc = documents.find((d) => d.id === entry.documentId);
                        return (
                          <tr
                            key={entry.id}
                            onClick={() => {
                              if (targetDoc) onOpenDocumentPayments(targetDoc);
                            }}
                            className="hover:bg-[#EFF6FF]/60 cursor-pointer transition-colors"
                          >
                            <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                              {entry.date}
                            </td>
                            <td className="py-2.5 px-3 font-bold text-slate-900 whitespace-nowrap">
                              {entry.documentNumber}
                            </td>
                            <td className="py-2.5 px-3 font-sans">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                    entry.entryType === 'purchase'
                                      ? 'bg-blue-50 text-[#2563EB]'
                                      : entry.entryType === 'return'
                                        ? 'bg-purple-50 text-purple-700'
                                        : 'bg-emerald-50 text-emerald-700'
                                  }`}
                                >
                                  {entry.entryType === 'purchase'
                                    ? 'Bill'
                                    : entry.entryType === 'return'
                                      ? 'Return'
                                      : 'Installment'}
                                </span>
                                <span className="text-slate-800 font-medium">
                                  {entry.description}
                                </span>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-semibold text-slate-900 whitespace-nowrap">
                              {entry.billAmount > 0 ? `+${fmtMoney(entry.billAmount)}` : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-semibold text-emerald-700 whitespace-nowrap">
                              {entry.paidAmount > 0 ? `-${fmtMoney(entry.paidAmount)}` : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right font-extrabold text-slate-900 whitespace-nowrap">
                              {fmtMoney(entry.runningBalance)}
                            </td>
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              {targetDoc && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenDocumentPayments(targetDoc);
                                  }}
                                  className="px-2.5 py-1 rounded bg-[#EFF6FF] hover:bg-[#2563EB] text-[#2563EB] hover:text-white border border-[#2563EB]/30 font-sans text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                                >
                                  <CreditCard className="w-3 h-3" />
                                  <span>Pay / Open</span>
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
};
