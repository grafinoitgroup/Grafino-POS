import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Barcode,
  Check,
  Minus,
  PackagePlus,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { Category, ComboItem, Product } from '../../types/pos';
import {
  computeComboAvailableStock,
  computeComboEconomics,
  formatMoney,
  generateInternalEan13,
  isValidEan13,
  roundMoney,
} from '../../utils/posEngine';

export interface ComboBuilderModalProps {
  products: Product[];
  categories: Category[];
  initialCombo?: Product | null;
  defaultCategoryId?: string;
  onSave: (comboProduct: Product) => Promise<void> | void;
  onClose: () => void;
}

export const ComboBuilderModal: React.FC<ComboBuilderModalProps> = ({
  products,
  categories,
  initialCombo = null,
  defaultCategoryId,
  onSave,
  onClose,
}) => {
  const isEditing = Boolean(initialCombo?.id);

  const [name, setName] = useState(initialCombo?.name ?? '');
  const [sku, setSku] = useState(
    initialCombo?.sku ?? `COMBO-${Math.floor(100 + Math.random() * 899)}`
  );
  const [categoryId, setCategoryId] = useState(
    initialCombo?.categoryId ?? defaultCategoryId ?? categories[0]?.id ?? 'cat-groceries'
  );
  const [barcode, setBarcode] = useState(
    initialCombo?.barcodes?.[0]?.code ?? generateInternalEan13()
  );
  const [comboItems, setComboItems] = useState<ComboItem[]>(
    initialCombo?.comboItems ? initialCombo.comboItems.map((item) => ({ ...item })) : []
  );
  const [salePriceInput, setSalePriceInput] = useState<string>(
    initialCombo ? String(initialCombo.retailPrice) : ''
  );
  const [taxRateInput, setTaxRateInput] = useState<string>(
    initialCombo ? String(initialCombo.taxRate) : '0'
  );
  const [childSearch, setChildSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const productById = useMemo(
    () => new Map<string, Product>(products.map((p) => [p.id, p])),
    [products]
  );

  // Eligible non-combo child products
  const selectableProducts = useMemo(() => {
    const q = childSearch.trim().toLowerCase();
    return products
      .filter((p) => {
        if (!p.active || p.isCombo) return false;
        if (initialCombo && p.id === initialCombo.id) return false;
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.barcodes.some((b) => b.code.toLowerCase().includes(q))
        );
      })
      .slice(0, 30);
  }, [products, childSearch, initialCombo]);

  const parsedSalePrice = useMemo(() => {
    const num = Number.parseFloat(salePriceInput);
    return Number.isFinite(num) && num >= 0 ? roundMoney(num) : 0;
  }, [salePriceInput]);

  const parsedTaxRate = useMemo(() => {
    const num = Number.parseFloat(taxRateInput);
    return Number.isFinite(num) && num >= 0 ? Math.min(100, num) : 0;
  }, [taxRateInput]);

  const economics = useMemo(
    () => computeComboEconomics(comboItems, products, parsedSalePrice),
    [comboItems, products, parsedSalePrice]
  );

  const buildablePacks = useMemo(
    () =>
      computeComboAvailableStock(
        { isCombo: true, comboItems, stockQty: 0 },
        products
      ),
    [comboItems, products]
  );

  const barcodeIsValidEan13 = useMemo(() => isValidEan13(barcode), [barcode]);

  const handleAddChildProduct = (prod: Product) => {
    setErrorMsg(null);
    setComboItems((prev) => {
      const idx = prev.findIndex((item) => item.productId === prod.id);
      if (idx >= 0) {
        return prev.map((item, i) =>
          i === idx ? { ...item, qty: roundMoney(item.qty + 1) } : item
        );
      }
      return [...prev, { productId: prod.id, name: prod.name, qty: 1 }];
    });
  };

  const handleUpdateChildQty = (productId: string, nextQty: number) => {
    if (!Number.isFinite(nextQty)) return;
    if (nextQty <= 0) {
      setComboItems((prev) => prev.filter((item) => item.productId !== productId));
      return;
    }
    setComboItems((prev) =>
      prev.map((item) =>
        item.productId === productId ? { ...item, qty: Math.round(nextQty * 1000) / 1000 } : item
      )
    );
  };

  const handleRemoveChild = (productId: string) => {
    setComboItems((prev) => prev.filter((item) => item.productId !== productId));
  };

  const handleApplySuggestedPrice = (discountPercent: number) => {
    if (economics.totalRetailValue <= 0) return;
    const discounted = roundMoney(economics.totalRetailValue * (1 - discountPercent / 100));
    setSalePriceInput(discounted.toFixed(2));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanBarcode = barcode.trim();

    if (!cleanName) {
      setErrorMsg('Please enter a combo name.');
      return;
    }
    if (comboItems.length === 0) {
      setErrorMsg('Select at least one child product to include in this combo.');
      return;
    }
    if (parsedSalePrice <= 0) {
      setErrorMsg('Please enter a combo sale price greater than 0.');
      return;
    }
    if (!cleanBarcode) {
      setErrorMsg('Please generate or enter a barcode for the combo.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);

    try {
      const mrpValue = roundMoney(Math.max(economics.totalRetailValue, parsedSalePrice));
      const comboProduct: Product = {
        id: initialCombo?.id ?? `combo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sku: sku.trim() || `COMBO-${Math.floor(100 + Math.random() * 899)}`,
        name: cleanName,
        categoryId,
        mrp: mrpValue,
        retailPrice: parsedSalePrice,
        wholesalePrice: initialCombo?.wholesalePrice ?? parsedSalePrice,
        vipPrice: initialCombo?.vipPrice ?? parsedSalePrice,
        costPrice: economics.totalCost,
        taxRate: parsedTaxRate,
        stock: buildablePacks,
        stockQty: buildablePacks,
        minStock: initialCombo?.minStock ?? 5,
        unit: 'pack',
        isWeighed: false,
        trackExpiry: false,
        color: initialCombo?.color ?? '#059669',
        barcodes: [
          {
            code: cleanBarcode,
            packMultiplier: 1,
            label: 'Combo Pack',
          },
        ],
        isCombo: true,
        comboItems: comboItems.map((item) => ({
          productId: item.productId,
          name: productById.get(item.productId)?.name ?? item.name,
          qty: item.qty,
        })),
        active: true,
      };

      await onSave(comboProduct);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save combo product.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Combo Builder"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full h-[100dvh] rounded-none md:h-auto md:max-h-[90vh] md:max-w-3xl md:rounded-xl bg-white border-0 md:border md:border-slate-200 shadow-2xl overflow-hidden flex flex-col"
      >
        {/* Sticky Header */}
        <div className="safe-top sticky top-0 z-10 shrink-0 px-4 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <PackagePlus className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-display font-bold text-base text-slate-900 truncate">
                {isEditing ? 'Edit Combo Bundle' : 'Create Product Combo / Bundle'}
              </h3>
              <p className="text-[11px] text-slate-500 truncate">
                Bundle multiple items under one EAN-13 barcode with automatic child stock deduction
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Combo Builder"
            className="w-9 h-9 rounded-lg hover:bg-slate-200/80 flex items-center justify-center text-slate-500 hover:text-slate-800 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 md:p-5 space-y-5">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-semibold text-red-700 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Section 1: Combo Identity & Auto EAN-13 Barcode */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-6 space-y-1">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                Combo Name *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Family Tea & Biscuit Pack"
                className="w-full h-10 px-3 rounded-lg bg-white border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div className="md:col-span-3 space-y-1">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                SKU Code
              </label>
              <input
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="COMBO-101"
                className="w-full h-10 px-3 rounded-lg bg-white border border-slate-300 text-sm font-mono text-slate-900 focus:outline-none focus:border-[#2563EB]"
              />
            </div>

            <div className="md:col-span-3 space-y-1">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                Category
              </label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg bg-white border border-slate-300 text-xs font-medium text-slate-900 focus:outline-none focus:border-[#2563EB]"
              >
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-6 space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 flex items-center gap-1">
                  <Barcode className="w-3.5 h-3.5 text-[#2563EB]" />
                  <span>Auto EAN-13 Barcode *</span>
                </label>
                {barcodeIsValidEan13 && (
                  <span className="text-[10px] font-semibold text-emerald-700">Valid GS1 EAN-13</span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  required
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  className="flex-1 h-10 px-3 rounded-lg bg-slate-50 border border-slate-300 text-sm font-mono text-slate-900 focus:bg-white focus:outline-none focus:border-[#2563EB]"
                />
                <button
                  type="button"
                  onClick={() => setBarcode(generateInternalEan13())}
                  title="Generate new EAN-13 barcode"
                  className="h-10 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>New</span>
                </button>
              </div>
            </div>

            <div className="md:col-span-4 space-y-1">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                Combo Sale Price *
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={salePriceInput}
                onChange={(e) => setSalePriceInput(e.target.value)}
                placeholder="0.00"
                className="w-full h-10 px-3 rounded-lg bg-white border border-slate-300 text-sm font-bold font-mono text-slate-900 focus:outline-none focus:border-[#2563EB]"
              />
              {economics.totalRetailValue > 0 && (
                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                  <button
                    type="button"
                    data-touch-exempt="true"
                    onClick={() => handleApplySuggestedPrice(5)}
                    className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-[10px] font-semibold text-slate-700 cursor-pointer"
                  >
                    -5% ({formatMoney(economics.totalRetailValue * 0.95)})
                  </button>
                  <button
                    type="button"
                    data-touch-exempt="true"
                    onClick={() => handleApplySuggestedPrice(10)}
                    className="px-2 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 text-[10px] font-semibold text-emerald-700 cursor-pointer"
                  >
                    -10% ({formatMoney(economics.totalRetailValue * 0.9)})
                  </button>
                </div>
              )}
            </div>

            <div className="md:col-span-2 space-y-1">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                Tax %
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                max="100"
                value={taxRateInput}
                onChange={(e) => setTaxRateInput(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-white border border-slate-300 text-sm font-mono text-slate-900 focus:outline-none focus:border-[#2563EB]"
              />
            </div>
          </div>

          {/* Section 2: Child Products Selector & Selected Bundle Contents */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Left: Product Picker */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 overflow-hidden flex flex-col">
              <div className="p-2.5 bg-white border-b border-slate-200 space-y-2">
                <div className="text-xs font-bold text-slate-800">
                  1. Select Child Products
                </div>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={childSearch}
                    onChange={(e) => setChildSearch(e.target.value)}
                    placeholder="Search item name, SKU, or barcode..."
                    className="w-full h-9 pl-8 pr-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
              </div>

              <div className="max-h-60 overflow-y-auto divide-y divide-slate-200/80">
                {selectableProducts.map((prod) => {
                  const existing = comboItems.find((i) => i.productId === prod.id);
                  return (
                    <button
                      key={prod.id}
                      type="button"
                      onClick={() => handleAddChildProduct(prod)}
                      className="w-full px-3 py-2.5 bg-white hover:bg-[#EFF6FF] active:bg-blue-100 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 truncate">
                          {prod.name}
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono tabular-nums">
                          Cost {formatMoney(prod.costPrice)} · Retail {formatMoney(prod.retailPrice)}{' '}
                          · Stock {prod.stockQty} {prod.unit}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-1 rounded-md text-[11px] font-bold shrink-0 inline-flex items-center gap-1 ${
                          existing
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : 'bg-[#EFF6FF] text-[#2563EB]'
                        }`}
                      >
                        <Plus className="w-3 h-3" />
                        <span>{existing ? `×${existing.qty}` : 'Add'}</span>
                      </span>
                    </button>
                  );
                })}
                {selectableProducts.length === 0 && (
                  <div className="p-6 text-center text-xs text-slate-500">
                    No matching products found.
                  </div>
                )}
              </div>
            </div>

            {/* Right: Selected Combo Items + Qty */}
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col">
              <div className="px-3 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800">
                  2. Items Inside Combo ({comboItems.length})
                </span>
                <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
                  Buildable: {buildablePacks} pack{buildablePacks === 1 ? '' : 's'}
                </span>
              </div>

              <div className="flex-1 max-h-60 overflow-y-auto divide-y divide-slate-100">
                {comboItems.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    Tap products on the left to build this combo bundle.
                  </div>
                ) : (
                  comboItems.map((item) => {
                    const prod = productById.get(item.productId);
                    const unitCost = prod?.costPrice ?? 0;
                    const unitRetail = prod?.retailPrice ?? 0;
                    return (
                      <div
                        key={item.productId}
                        className="px-3 py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-slate-900 truncate">
                            {prod?.name ?? item.name}
                          </div>
                          <div className="text-[10px] text-slate-500 font-mono tabular-nums">
                            Cost {formatMoney(unitCost * item.qty)} · Reg{' '}
                            {formatMoney(unitRetail * item.qty)}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            data-touch-exempt="true"
                            onClick={() => handleUpdateChildQty(item.productId, item.qty - 1)}
                            aria-label={`Decrease quantity of ${item.name}`}
                            className="w-7 h-7 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <input
                            type="number"
                            min="0.1"
                            step={prod?.isWeighed ? '0.1' : '1'}
                            value={item.qty}
                            onChange={(e) =>
                              handleUpdateChildQty(
                                item.productId,
                                Number.parseFloat(e.target.value) || 0
                              )
                            }
                            aria-label={`Quantity of ${item.name}`}
                            className="w-12 h-7 text-center rounded-md border border-slate-200 text-xs font-mono font-bold text-slate-900"
                          />
                          <button
                            type="button"
                            data-touch-exempt="true"
                            onClick={() => handleUpdateChildQty(item.productId, item.qty + 1)}
                            aria-label={`Increase quantity of ${item.name}`}
                            className="w-7 h-7 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            data-touch-exempt="true"
                            onClick={() => handleRemoveChild(item.productId)}
                            aria-label={`Remove ${item.name}`}
                            className="w-7 h-7 rounded-md hover:bg-red-50 flex items-center justify-center text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Section 3: Live Cost, Value & Profit Summary */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Total Cost
              </div>
              <div className="mt-0.5 text-sm font-bold font-mono text-slate-900 tabular-nums">
                {formatMoney(economics.totalCost)}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Regular Value
              </div>
              <div className="mt-0.5 text-sm font-bold font-mono text-slate-700 tabular-nums">
                {formatMoney(economics.totalRetailValue)}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Combo Profit
              </div>
              <div
                className={`mt-0.5 text-sm font-bold font-mono tabular-nums ${
                  economics.profit >= 0 ? 'text-emerald-700' : 'text-red-600'
                }`}
              >
                {formatMoney(economics.profit)}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Margin / Savings
              </div>
              <div className="mt-0.5 text-sm font-bold font-mono tabular-nums text-[#2563EB]">
                {economics.marginPercent.toFixed(1)}%
                {economics.bundleSavings > 0 ? (
                  <span className="ml-1 text-[10px] font-sans font-semibold text-emerald-700">
                    (Saves {formatMoney(economics.bundleSavings)})
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        </div>

        {/* Sticky Bottom Action Bar */}
        <div className="sticky bottom-0 z-10 shrink-0 px-4 py-3 pb-safe bg-white border-t border-slate-200 flex items-center justify-between gap-2">
          <div className="text-[11px] text-slate-500 hidden sm:block">
            Selling 1 combo automatically deducts each child item&apos;s quantity from stock.
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="h-11 md:h-9 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-11 md:h-9 px-5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Check className="w-4 h-4" />
              <span>{saving ? 'Saving...' : isEditing ? 'Update Combo' : 'Save Combo'}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
