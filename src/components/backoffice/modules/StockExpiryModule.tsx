import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  ClipboardCheck,
  History,
  PackageX,
  Percent,
  Warehouse,
} from 'lucide-react';
import { usePOS } from '../../../context/POSContext';
import {
  classifyExpiringBatches,
  formatMoney,
  roundMoney,
} from '../../../utils/posEngine';

type StockSubTab = 'batches' | 'ledger' | 'inventory-count' | 'loss-damage';

export const StockExpiryModule: React.FC = () => {
  const {
    products,
    productBatches,
    documents,
    applyBatchClearance,
    createInventoryCount,
    createLossDamage,
    showToast,
  } = usePOS();

  const [subTab, setSubTab] = useState<StockSubTab>('batches');
  const [selectedLedgerProductId, setSelectedLedgerProductId] = useState<string>(
    products[0]?.id ?? ''
  );

  // Inventory Count (300) state: productId -> countedQty string
  const [countedMap, setCountedMap] = useState<Record<string, string>>({});
  const [countNote, setCountNote] = useState('');
  const [submittingCount, setSubmittingCount] = useState(false);

  // Loss & Damage (400) state
  const [lossProductId, setLossProductId] = useState<string>(products[0]?.id ?? '');
  const [lossQty, setLossQty] = useState('1');
  const [lossNote, setLossNote] = useState('Damaged packaging / Spoilage');
  const [submittingLoss, setSubmittingLoss] = useState(false);

  // Live Inventory Valuation
  const valuation = useMemo(() => {
    let totalCost = 0;
    let totalRetail = 0;
    let totalUnits = 0;
    let lowStockCount = 0;
    for (const p of products) {
      totalCost += p.stockQty * p.costPrice;
      totalRetail += p.stockQty * p.retailPrice;
      totalUnits += p.stockQty;
      if (p.stockQty <= p.minStock) lowStockCount += 1;
    }
    return {
      totalCost: roundMoney(totalCost),
      totalRetail: roundMoney(totalRetail),
      potentialProfit: roundMoney(totalRetail - totalCost),
      totalUnits,
      lowStockCount,
    };
  }, [products]);

  const expiring = useMemo(() => classifyExpiringBatches(productBatches), [productBatches]);

  // Stock Movement Ledger derived from Aronium documents
  const ledgerRows = useMemo(() => {
    const rows: Array<{
      id: string;
      date: string;
      docNumber: string;
      docType: string;
      delta: number;
      unitCost: number;
      actor: string;
      note: string;
    }> = [];

    documents.forEach((doc) => {
      if (doc.status === 'voided') return;
      doc.items.forEach((line) => {
        if (selectedLedgerProductId && line.productId !== selectedLedgerProductId) return;
        let delta = 0;
        let label: string = doc.type;
        if (doc.type === '100') {
          delta = line.quantity;
          label = '100 Purchase GRN';
        } else if (doc.type === '200') {
          delta = -line.quantity;
          label = '200 Sale';
        } else if (doc.type === '220') {
          delta = line.restockUndamaged !== false ? line.quantity : 0;
          label = '220 Refund';
        } else if (doc.type === '300') {
          delta = line.quantity; // variance already signed
          label = '300 Inventory Count';
        } else if (doc.type === '400') {
          delta = -line.quantity;
          label = '400 Loss & Damage';
        }
        rows.push({
          id: `${doc.id}-${line.lineId}`,
          date: doc.createdAt,
          docNumber: doc.documentNumber,
          docType: label,
          delta,
          unitCost: line.costPrice,
          actor: doc.cashierName,
          note: doc.note ?? line.batchNumber ?? '—',
        });
      });
    });

    return rows.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [documents, selectedLedgerProductId]);

  const handleSubmitInventoryCount = async () => {
    const counts = products
      .filter((p) => countedMap[p.id] !== undefined && countedMap[p.id].trim() !== '')
      .map((p) => ({
        product: p,
        countedQty: Math.max(0, Number.parseFloat(countedMap[p.id]) || 0),
      }))
      .filter((entry) => Math.abs(entry.countedQty - entry.product.stockQty) > 0.0001);

    if (counts.length === 0) {
      showToast('info', 'Enter at least one changed physical count to reconcile.');
      return;
    }

    setSubmittingCount(true);
    try {
      await createInventoryCount({
        note: countNote || 'Cycle count reconciliation',
        counts,
      });
      setCountedMap({});
      setCountNote('');
    } finally {
      setSubmittingCount(false);
    }
  };

  const handleSubmitLossDamage = async (e: React.FormEvent) => {
    e.preventDefault();
    const prod = products.find((p) => p.id === lossProductId);
    const qty = Number.parseFloat(lossQty);
    if (!prod || !qty || qty <= 0) return;

    setSubmittingLoss(true);
    try {
      await createLossDamage({
        note: lossNote,
        entries: [{ product: prod, quantity: qty }],
      });
      setLossQty('1');
    } finally {
      setSubmittingLoss(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-display text-lg font-bold text-slate-900">Stock Valuation & Expiry Control</h2>
        <p className="text-xs text-slate-500">
          Real-time inventory valuation, FEFO batch expiration clearance, stock movement audit trail, and Document 300/400 reconciliation.
        </p>
      </div>

      {/* Valuation Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] uppercase text-slate-500 font-semibold">Inventory Cost Value</div>
          <div className="text-2xl font-display font-bold text-slate-900 tabular-nums mt-1">
            {formatMoney(valuation.totalCost)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            Across {products.length} active SKUs
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] uppercase text-slate-500 font-semibold">Inventory Retail Value</div>
          <div className="text-2xl font-display font-bold text-[#2563EB] tabular-nums mt-1">
            {formatMoney(valuation.totalRetail)}
          </div>
          <div className="text-[11px] text-[#2563EB]/80 mt-0.5 tabular-nums">
            Potential Gross Profit: {formatMoney(valuation.potentialProfit)}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] uppercase text-slate-500 font-semibold">Expiring Within 15 Days</div>
          <div className="text-2xl font-display font-bold text-amber-700 tabular-nums mt-1">
            {expiring.expired.length + expiring.within7.length + expiring.within15.length}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            {expiring.within7.length} critical (≤7d) · {expiring.within30.length} in 30d
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-[11px] uppercase text-slate-500 font-semibold">Low Stock SKUs</div>
          <div className="text-2xl font-display font-bold text-red-700 tabular-nums mt-1">
            {valuation.lowStockCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">At or below min stock threshold</div>
        </div>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {(
          [
            { id: 'batches', label: 'Batches & Expiry Clearance', icon: CalendarClock },
            { id: 'ledger', label: 'Stock Movement Ledger', icon: History },
            { id: 'inventory-count', label: 'Inventory Count (300)', icon: ClipboardCheck },
            { id: 'loss-damage', label: 'Loss & Damage (400)', icon: PackageX },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`h-9 px-3.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                active
                  ? 'bg-[#2563EB] text-white' : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: Batches & 1-Click Clearance */}
      {subTab === 'batches' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-3.5 lg:px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-900 flex items-center gap-2">
              <Warehouse className="w-4 h-4 text-[#2563EB]" />
              FEFO Active Product Batches ({productBatches.length})
            </span>
            <span className="text-[11px] text-slate-500">
              1-click Clearance automatically applies a POS line discount to fast-move expiring stock
            </span>
          </div>
          <div className="hidden md:block w-full overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[11px] border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3 text-left whitespace-nowrap">Product</th>
                  <th className="py-2.5 px-3 text-left whitespace-nowrap">Batch #</th>
                  <th className="py-2.5 px-3 text-left whitespace-nowrap">Expiry Date</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Batch Qty</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Unit Cost</th>
                  <th className="py-2.5 px-3 text-left whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">1-Click Clearance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {productBatches.map((b) => {
                  const prod = products.find((p) => p.id === b.productId);
                  const daysLeft = Math.ceil(
                    (new Date(b.expiryDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
                  );
                  const urgencyColor =
                    daysLeft <= 7
                      ? 'text-red-400'
                      : daysLeft <= 15
                        ? 'text-amber-400'
                        : daysLeft <= 30
                          ? 'text-yellow-300' : 'text-[#2563EB]';

                  return (
                    <tr key={b.id} className="hover:bg-white/[0.03]">
                      <td className="py-2.5 px-3 font-semibold text-slate-900">
                        {prod?.name ?? b.productId}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-700 whitespace-nowrap">
                        <div>{b.batchNumber}</div>
                        {b.manufactureDate && (
                          <div className="text-[10px] text-slate-500">MFG {b.manufactureDate}</div>
                        )}
                      </td>
                      <td className={`py-2.5 px-3 font-mono tabular-nums font-semibold whitespace-nowrap ${urgencyColor}`}>
                        {b.expiryDate} ({daysLeft <= 0 ? 'EXPIRED' : `${daysLeft}d`})
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-slate-900 font-semibold whitespace-nowrap">
                        {b.quantity} {prod?.unit ?? ''}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-slate-700 whitespace-nowrap">
                        {formatMoney(b.costPrice)}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            b.status === 'active'
                              ? 'bg-[#EFF6FF] text-[#2563EB]'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {b.status}
                        </span>
                        {b.clearanceDiscountPercent ? (
                          <span className="ml-1.5 text-[10px] font-bold text-amber-700">
                            -{b.clearanceDiscountPercent}% Active
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => applyBatchClearance(b, 25)}
                            className="px-2.5 py-1 rounded bg-amber-50 hover:bg-amber-100 text-amber-700 font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
                          >
                            <Percent className="w-3 h-3" />
                            -25%
                          </button>
                          <button
                            type="button"
                            onClick={() => applyBatchClearance(b, 50)}
                            className="px-2.5 py-1 rounded bg-red-50 hover:bg-red-100 text-red-700 font-semibold text-[11px] cursor-pointer"
                          >
                            -50%
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile FEFO Batches Cards (< md) */}
          <div className="md:hidden space-y-2.5 p-3">
            {productBatches.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                No active product batches found.
              </div>
            ) : (
              productBatches.map((b) => {
                const prod = products.find((p) => p.id === b.productId);
                const daysLeft = Math.ceil(
                  (new Date(b.expiryDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24)
                );
                const expiryBadgeCls =
                  daysLeft <= 0
                    ? 'bg-red-50 text-red-700 border-red-200'
                    : daysLeft <= 7
                      ? 'bg-red-50 text-red-700 border-red-200'
                      : daysLeft <= 15
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : daysLeft <= 30
                          ? 'bg-yellow-50 text-yellow-800 border-yellow-200'
                          : 'bg-[#EFF6FF] text-[#1D4ED8] border-blue-200';

                return (
                  <div
                    key={b.id}
                    className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">
                          {prod?.name ?? b.productId}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 mt-0.5 truncate">
                          {prod?.sku ? `${prod.sku} · ` : ''}Batch {b.batchNumber}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase shrink-0 ${
                          b.status === 'active'
                            ? 'bg-[#EFF6FF] text-[#2563EB] border-blue-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        {b.status}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded border font-mono text-[10px] font-bold ${expiryBadgeCls}`}
                      >
                        Exp {b.expiryDate} · {daysLeft <= 0 ? 'EXPIRED' : `${daysLeft}d left`}
                      </span>
                      {b.manufactureDate && (
                        <span className="px-2 py-0.5 rounded bg-slate-50 border border-slate-200 font-mono text-[10px] text-slate-600">
                          MFG {b.manufactureDate}
                        </span>
                      )}
                      {b.clearanceDiscountPercent ? (
                        <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-[10px] font-bold text-amber-800">
                          -{b.clearanceDiscountPercent}% Active
                        </span>
                      ) : null}
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-100">
                        <div className="text-[10px] uppercase font-semibold text-slate-400">Qty</div>
                        <div className="font-mono font-bold text-slate-900 tabular-nums truncate">
                          {b.quantity} {prod?.unit ?? ''}
                        </div>
                      </div>
                      <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-100">
                        <div className="text-[10px] uppercase font-semibold text-slate-400">
                          Unit Cost
                        </div>
                        <div className="font-mono font-bold text-slate-700 tabular-nums truncate">
                          {formatMoney(b.costPrice)}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => applyBatchClearance(b, 25)}
                        className="min-h-[38px] rounded-lg bg-amber-50 active:bg-amber-100 border border-amber-200 text-amber-800 font-bold text-xs flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <Percent className="w-3.5 h-3.5" />
                        <span>Clear -25%</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => applyBatchClearance(b, 50)}
                        className="min-h-[38px] rounded-lg bg-red-50 active:bg-red-100 border border-red-200 text-red-700 font-bold text-xs flex items-center justify-center cursor-pointer"
                      >
                        Clear -50%
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Stock Movement Ledger */}
      {subTab === 'ledger' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <label htmlFor="ledger-prod-select" className="text-xs text-slate-500 whitespace-nowrap">
                Product Filter:
              </label>
              <select
                id="ledger-prod-select"
                value={selectedLedgerProductId}
                onChange={(e) => setSelectedLedgerProductId(e.target.value)}
                className="h-8 px-2.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-900 max-w-full"
              >
                <option value="">All Products</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku} — {p.name} (Stock: {p.stockQty})
                  </option>
                ))}
              </select>
            </div>
            <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap">{ledgerRows.length} movement(s)</span>
          </div>
          <div className="hidden md:block w-full overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[11px] border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3 text-left whitespace-nowrap">Timestamp</th>
                  <th className="py-2.5 px-3 text-left whitespace-nowrap">Document #</th>
                  <th className="py-2.5 px-3 text-left whitespace-nowrap">Type</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Qty Delta</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Unit Cost</th>
                  <th className="py-2.5 px-3 text-left whitespace-nowrap">Staff</th>
                  <th className="py-2.5 px-3 text-left whitespace-nowrap">Ref / Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {ledgerRows.map((row) => (
                  <tr key={row.id} className="hover:bg-white/[0.03]">
                    <td className="py-2 px-3 text-slate-500 tabular-nums whitespace-nowrap">
                      {new Date(row.date).toLocaleString()}
                    </td>
                    <td className="py-2 px-3 font-mono font-semibold text-slate-900 whitespace-nowrap">{row.docNumber}</td>
                    <td className="py-2 px-3 text-slate-700 whitespace-nowrap">{row.docType}</td>
                    <td
                      className={`py-2 px-3 text-right font-bold tabular-nums whitespace-nowrap ${
                        row.delta >= 0 ? 'text-[#2563EB]' : 'text-red-700'
                      }`}
                    >
                      {row.delta >= 0 ? `+${row.delta}` : row.delta}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums text-slate-700 whitespace-nowrap">
                      {formatMoney(row.unitCost)}
                    </td>
                    <td className="py-2 px-3 text-slate-700 whitespace-nowrap">{row.actor}</td>
                    <td className="py-2 px-3 text-slate-500 truncate max-w-[200px]">{row.note}</td>
                  </tr>
                ))}
                {ledgerRows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500">
                      No stock movements recorded for this product yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Stock Movement Ledger Cards (< md) */}
          <div className="md:hidden space-y-2.5 p-3">
            {ledgerRows.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                No stock movements recorded for this product yet.
              </div>
            ) : (
              ledgerRows.map((row) => (
                <div
                  key={row.id}
                  className="rounded-xl border border-slate-200 bg-white p-3 space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono font-bold text-slate-900 truncate">
                        {row.docNumber}
                      </div>
                      <div className="text-[11px] font-medium text-slate-600 truncate">
                        {row.docType}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded font-mono text-xs font-bold tabular-nums shrink-0 ${
                        row.delta >= 0
                          ? 'bg-[#EFF6FF] text-[#2563EB]'
                          : 'bg-red-50 text-red-700'
                      }`}
                    >
                      {row.delta >= 0 ? `+${row.delta}` : row.delta}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span>{new Date(row.date).toLocaleString()}</span>
                    <span className="font-mono font-semibold text-slate-700">
                      {formatMoney(row.unitCost)}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 truncate">
                    By {row.actor} · {row.note}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Inventory Count (Document 300) */}
      {subTab === 'inventory-count' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Physical Inventory Count Reconciliation (Document 300)
              </h3>
              <p className="text-xs text-slate-500">
                Enter physical shelf counts for audited items; Grafino posts an atomic 300-XXXXX variance document and updates live stock.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <input
                type="text"
                value={countNote}
                onChange={(e) => setCountNote(e.target.value)}
                placeholder="Audit note (e.g. Aisle 2 weekly audit)"
                className="h-9 px-3 rounded-lg bg-white border border-slate-200 text-xs text-slate-900 w-full sm:w-56"
              />
              <button
                type="button"
                disabled={submittingCount}
                onClick={handleSubmitInventoryCount}
                className="h-9 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-bold text-white cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {submittingCount ? 'Posting...' : 'Post Count (300)'}
              </button>
            </div>
          </div>

          <div className="hidden md:block w-full overflow-x-auto max-h-[460px] overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[11px] sticky top-0 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3 text-left whitespace-nowrap">Product</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">System Expected</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Physical Counted</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Variance</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">Cost Impact</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {products.map((p) => {
                  const raw = countedMap[p.id];
                  const hasInput = raw !== undefined && raw.trim() !== '';
                  const counted = hasInput ? Number.parseFloat(raw) || 0 : p.stockQty;
                  const variance = hasInput ? Math.round((counted - p.stockQty) * 1000) / 1000 : 0;
                  const impact = roundMoney(variance * p.costPrice);

                  return (
                    <tr key={p.id} className="hover:bg-white/[0.03]">
                      <td className="py-2 px-3">
                        <span className="font-semibold text-slate-900">{p.name}</span>
                        <span className="ml-2 text-[11px] font-mono text-slate-500 whitespace-nowrap">{p.sku}</span>
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums text-slate-700 whitespace-nowrap">
                        {p.stockQty} {p.unit}
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        <input
                          type="number"
                          step={p.isWeighed ? '0.01' : '1'}
                          min="0"
                          value={raw ?? ''}
                          placeholder={String(p.stockQty)}
                          onChange={(e) =>
                            setCountedMap((prev) => ({ ...prev, [p.id]: e.target.value }))
                          }
                          className="w-24 h-8 px-2 rounded bg-slate-50 border border-slate-200 text-right text-slate-900 tabular-nums focus:outline-none focus:border-[#2563EB]/40"
                        />
                      </td>
                      <td
                        className={`py-2 px-3 text-right font-bold tabular-nums whitespace-nowrap ${
                          variance > 0
                            ? 'text-[#2563EB]'
                            : variance < 0
                              ? 'text-red-700' : 'text-slate-500'
                        }`}
                      >
                        {variance === 0 ? '—' : variance > 0 ? `+${variance}` : variance}
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums text-slate-700 whitespace-nowrap">
                        {variance === 0 ? '—' : formatMoney(impact)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Inventory Count Cards (< md) */}
          <div className="md:hidden space-y-2.5 p-3 max-h-[460px] overflow-y-auto">
            {products.map((p) => {
              const raw = countedMap[p.id];
              const hasInput = raw !== undefined && raw.trim() !== '';
              const counted = hasInput ? Number.parseFloat(raw) || 0 : p.stockQty;
              const variance = hasInput ? Math.round((counted - p.stockQty) * 1000) / 1000 : 0;
              const impact = roundMoney(variance * p.costPrice);

              return (
                <div
                  key={p.id}
                  className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 truncate">{p.name}</div>
                      <div className="font-mono text-[11px] text-slate-500 mt-0.5 truncate">
                        {p.sku}
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px] font-semibold text-slate-700 shrink-0 tabular-nums">
                      Sys: {p.stockQty} {p.unit}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 items-end">
                    <div>
                      <label className="block text-[10px] uppercase font-semibold text-slate-400 mb-1">
                        Counted
                      </label>
                      <input
                        type="number"
                        step={p.isWeighed ? '0.01' : '1'}
                        min="0"
                        value={raw ?? ''}
                        placeholder={String(p.stockQty)}
                        onChange={(e) =>
                          setCountedMap((prev) => ({ ...prev, [p.id]: e.target.value }))
                        }
                        className="w-full h-9 px-2 rounded-lg bg-slate-50 border border-slate-200 text-right font-mono text-slate-900 tabular-nums focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                    <div className="px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-100 text-right">
                      <div className="text-[10px] uppercase font-semibold text-slate-400">
                        Variance
                      </div>
                      <div
                        className={`font-mono font-bold tabular-nums mt-0.5 ${
                          variance > 0
                            ? 'text-[#2563EB]'
                            : variance < 0
                              ? 'text-red-700'
                              : 'text-slate-500'
                        }`}
                      >
                        {variance === 0 ? '—' : variance > 0 ? `+${variance}` : variance}
                      </div>
                    </div>
                    <div className="px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-100 text-right">
                      <div className="text-[10px] uppercase font-semibold text-slate-400">
                        Impact
                      </div>
                      <div className="font-mono font-semibold text-slate-700 tabular-nums mt-0.5 truncate">
                        {variance === 0 ? '—' : formatMoney(impact)}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 4: Loss & Damage (Document 400) */}
      {subTab === 'loss-damage' && (
        <form
          onSubmit={handleSubmitLossDamage}
          className="bg-white border border-slate-200 rounded-xl p-4 lg:p-5 max-w-xl space-y-4"
        >
          <div className="flex items-center gap-2 text-red-700">
            <AlertTriangle className="w-5 h-5" />
            <h3 className="font-display text-sm font-bold text-slate-900">
              Record Spoilage / Shrinkage Write-Off (Document 400)
            </h3>
          </div>
          <div className="space-y-3 text-xs">
            <div>
              <label htmlFor="loss-product" className="block text-slate-700 mb-1">
                Product
              </label>
              <select
                id="loss-product"
                value={lossProductId}
                onChange={(e) => setLossProductId(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku} — {p.name} (Stock: {p.stockQty} {p.unit})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="loss-qty" className="block text-slate-700 mb-1">
                  Write-Off Quantity
                </label>
                <input
                  id="loss-qty"
                  type="number"
                  step="0.1"
                  min="0.1"
                  required
                  value={lossQty}
                  onChange={(e) => setLossQty(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 tabular-nums"
                />
              </div>
              <div>
                <label htmlFor="loss-note" className="block text-slate-700 mb-1">
                  Reason
                </label>
                <input
                  id="loss-note"
                  type="text"
                  required
                  value={lossNote}
                  onChange={(e) => setLossNote(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
                />
              </div>
            </div>
          </div>
          <button
            type="submit"
            disabled={submittingLoss}
            className="h-9 px-4 rounded-lg bg-red-500 hover:bg-red-600 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
          >
            {submittingLoss ? 'Posting...' : 'Post Loss & Damage (400)'}
          </button>
        </form>
      )}
    </div>
  );
};
