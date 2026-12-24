import React, { useState } from 'react';
import { BadgePercent, Clock, Gift, Plus, Tag, Trash2, ToggleLeft, ToggleRight } from 'lucide-react';
import { usePOS } from '../../../context/POSContext';
import type { Promotion } from '../../../types/pos';
import { formatMoney } from '../../../utils/posEngine';

export const PromotionsModule: React.FC = () => {
  const { promotions, products, categories, savePromotion, deletePromotion } = usePOS();

  const [name, setName] = useState('');
  const [type, setType] = useState<Promotion['type']>('happy_hour');
  const [startTime, setStartTime] = useState('14:00');
  const [endTime, setEndTime] = useState('18:00');
  const [discountPercent, setDiscountPercent] = useState('15');
  const [buyQty, setBuyQty] = useState('2');
  const [getQty, setGetQty] = useState('1');
  const [targetCategoryId, setTargetCategoryId] = useState('');
  const [targetProductId, setTargetProductId] = useState('');
  const [tierSearch, setTierSearch] = useState('');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const promo: Promotion = {
      id: `promo-${Date.now().toString(36)}`,
      name: name.trim(),
      type,
      active: true,
      ...(type === 'happy_hour'
        ? {
            startTime,
            endTime,
            discountPercent: Math.max(1, Math.min(90, Number.parseFloat(discountPercent) || 10)),
            targetCategoryId: targetCategoryId || null,
          }
        : {
            buyQty: Math.max(1, Number.parseInt(buyQty, 10) || 2),
            getQty: Math.max(1, Number.parseInt(getQty, 10) || 1),
            targetProductId: targetProductId || null,
            targetCategoryId: targetProductId ? null : targetCategoryId || null,
          }),
      minTier: 'all',
    };
    await savePromotion(promo);
    setName('');
  };

  const filteredProducts = products.filter((p) => {
    const q = tierSearch.trim().toLowerCase();
    if (!q) return true;
    return p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-lg font-bold text-slate-900">
          Promotions & Multi-Tier Price Lists
        </h2>
        <p className="text-xs text-slate-500">
          Configure Happy Hour time-window discounts and Buy-X-Get-Y rules that automatically trigger on the POS Register, plus review Retail / Wholesale / VIP price tiers.
        </p>
      </div>

      {/* Create Promotion Form + Active Rules */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <form
          onSubmit={handleCreate}
          className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-xs"
        >
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 border-b border-slate-200 pb-2.5">
            <BadgePercent className="w-4 h-4 text-[#2563EB]" />
            Create Auto-Applied POS Rule
          </div>

          <div>
            <label htmlFor="promo-name" className="block text-slate-700 mb-1">
              Promotion Name
            </label>
            <input
              id="promo-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Afternoon Bakery 20% Off or Buy 2 Get 1"
              className="w-full h-9 px-3 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setType('happy_hour')}
              className={`h-9 rounded-lg font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                type === 'happy_hour'
                  ? 'bg-[#2563EB] text-white' : 'bg-slate-50 text-slate-700 border border-slate-200'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              Happy Hour (%)
            </button>
            <button
              type="button"
              onClick={() => setType('buy_x_get_y')}
              className={`h-9 rounded-lg font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                type === 'buy_x_get_y'
                  ? 'bg-[#2563EB] text-white' : 'bg-slate-50 text-slate-700 border border-slate-200'
              }`}
            >
              <Gift className="w-3.5 h-3.5" />
              Buy X Get Y
            </button>
          </div>

          {type === 'happy_hour' ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <label className="block text-slate-500 mb-1">Start Time</label>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full h-9 px-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">End Time</label>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="w-full h-9 px-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Discount %</label>
                <input
                  type="number"
                  min="1"
                  max="90"
                  value={discountPercent}
                  onChange={(e) => setDiscountPercent(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 tabular-nums"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-slate-500 mb-1">Buy Quantity (X)</label>
                <input
                  type="number"
                  min="1"
                  value={buyQty}
                  onChange={(e) => setBuyQty(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-500 mb-1">Get Free (Y)</label>
                <input
                  type="number"
                  min="1"
                  value={getQty}
                  onChange={(e) => setGetQty(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900 tabular-nums"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="block text-slate-500 mb-1">Target Category (Optional)</label>
              <select
                value={targetCategoryId}
                onChange={(e) => setTargetCategoryId(e.target.value)}
                className="w-full h-9 px-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
              >
                <option value="">All Categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            {type === 'buy_x_get_y' && (
              <div>
                <label className="block text-slate-500 mb-1">Specific Product (Optional)</label>
                <select
                  value={targetProductId}
                  onChange={(e) => setTargetProductId(e.target.value)}
                  className="w-full h-9 px-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
                >
                  <option value="">Any in Category</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <button
            type="submit"
            className="w-full h-9 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Save Promotion Rule
          </button>
        </form>

        {/* Active Promotions List */}
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-900">
            Configured POS Promotions ({promotions.length})
          </div>
          <div className="divide-y divide-slate-200">
            {promotions.map((promo) => {
              const targetCat = categories.find((c) => c.id === promo.targetCategoryId)?.name;
              const targetProd = products.find((p) => p.id === promo.targetProductId)?.name;
              return (
                <div
                  key={promo.id}
                  className="p-4 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 hover:bg-white/[0.02]"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-slate-900">{promo.name}</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          promo.type === 'happy_hour'
                            ? 'bg-amber-50 text-amber-700' : 'bg-sky-50 text-sky-700'
                        }`}
                      >
                        {promo.type === 'happy_hour'
                          ? `Happy Hour -${promo.discountPercent}% (${promo.startTime}–${promo.endTime})`
                          : `Buy ${promo.buyQty} Get ${promo.getQty} Free`}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      Scope: {targetProd ?? targetCat ?? 'Entire Supermarket Catalog'} · Auto-applies at checkout
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => savePromotion({ ...promo, active: !promo.active })}
                      className={`p-1.5 rounded-lg cursor-pointer ${
                        promo.active ? 'text-[#2563EB]' : 'text-slate-500'
                      }`}
                      title={promo.active ? 'Disable promotion' : 'Enable promotion'}
                    >
                      {promo.active ? (
                        <ToggleRight className="w-6 h-6" />
                      ) : (
                        <ToggleLeft className="w-6 h-6" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => deletePromotion(promo.id)}
                      className="p-1.5 rounded-lg hover:bg-red-50 text-red-700 cursor-pointer"
                      title="Delete promotion"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Price Lists Matrix (Retail / Wholesale / VIP) */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-900 flex items-center gap-2">
            <Tag className="w-4 h-4 text-[#2563EB]" />
            Active Price Lists (Retail · Wholesale · VIP)
          </span>
          <input
            type="text"
            value={tierSearch}
            onChange={(e) => setTierSearch(e.target.value)}
            placeholder="Filter catalog..."
            className="h-8 px-3 rounded-lg bg-white border border-slate-200 text-xs text-slate-900 w-full sm:w-48"
          />
        </div>
        <div className="hidden md:block w-full overflow-x-auto max-h-[340px] overflow-y-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase text-[11px] sticky top-0 border-b border-slate-200">
              <tr>
                <th className="py-2 px-3 text-left whitespace-nowrap">SKU / Product</th>
                <th className="py-2 px-3 text-right whitespace-nowrap">MRP</th>
                <th className="py-2 px-3 text-right whitespace-nowrap">Retail Tier</th>
                <th className="py-2 px-3 text-right whitespace-nowrap">VIP Tier</th>
                <th className="py-2 px-3 text-right whitespace-nowrap">Wholesale Tier</th>
                <th className="py-2 px-3 text-right whitespace-nowrap">Wholesale Savings</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredProducts.map((p) => {
                const whlDiff =
                  p.retailPrice > 0
                    ? Math.round(((p.retailPrice - p.wholesalePrice) / p.retailPrice) * 100)
                    : 0;
                return (
                  <tr key={p.id} className="hover:bg-white/[0.03]">
                    <td className="py-2 px-3 whitespace-nowrap">
                      <span className="font-semibold text-slate-900">{p.name}</span>
                      <span className="ml-2 text-[11px] font-mono text-slate-500">{p.sku}</span>
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums text-slate-500 whitespace-nowrap">
                      {formatMoney(p.mrp)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums font-bold text-slate-900 whitespace-nowrap">
                      {formatMoney(p.retailPrice)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums font-semibold text-sky-700 whitespace-nowrap">
                      {formatMoney(p.vipPrice)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums font-semibold text-[#2563EB] whitespace-nowrap">
                      {formatMoney(p.wholesalePrice)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums text-amber-700 whitespace-nowrap">
                      -{whlDiff}%
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile Price List Cards (< md) */}
        <div className="md:hidden divide-y divide-slate-200 max-h-[420px] overflow-y-auto">
          {filteredProducts.length === 0 ? (
            <div className="py-8 px-4 text-center text-xs text-slate-500">
              No products match your filter.
            </div>
          ) : (
            filteredProducts.map((p) => {
              const whlDiff =
                p.retailPrice > 0
                  ? Math.round(((p.retailPrice - p.wholesalePrice) / p.retailPrice) * 100)
                  : 0;
              return (
                <div key={p.id} className="p-3.5 space-y-2.5 bg-white">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-xs text-slate-900 truncate">{p.name}</div>
                      <div className="text-[11px] font-mono text-slate-500 mt-0.5 truncate">
                        {p.sku}
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 font-mono text-[10px] font-bold text-amber-800 shrink-0 tabular-nums">
                      WHL -{whlDiff}%
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-100">
                      <div className="text-[10px] uppercase font-semibold text-slate-400">MRP</div>
                      <div className="font-mono font-semibold text-slate-600 tabular-nums truncate">
                        {formatMoney(p.mrp)}
                      </div>
                    </div>
                    <div className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-100">
                      <div className="text-[10px] uppercase font-semibold text-slate-400">
                        Retail
                      </div>
                      <div className="font-mono font-bold text-slate-900 tabular-nums truncate">
                        {formatMoney(p.retailPrice)}
                      </div>
                    </div>
                    <div className="px-2.5 py-1.5 rounded-lg bg-[#EFF6FF]/60 border border-blue-100">
                      <div className="text-[10px] uppercase font-semibold text-[#2563EB]">
                        Wholesale
                      </div>
                      <div className="font-mono font-bold text-[#2563EB] tabular-nums truncate">
                        {formatMoney(p.wholesalePrice)}
                      </div>
                    </div>
                    <div className="px-2.5 py-1.5 rounded-lg bg-sky-50/70 border border-sky-100">
                      <div className="text-[10px] uppercase font-semibold text-sky-700">VIP</div>
                      <div className="font-mono font-bold text-sky-700 tabular-nums truncate">
                        {formatMoney(p.vipPrice)}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
