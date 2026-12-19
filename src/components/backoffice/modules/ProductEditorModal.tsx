import React, { useState } from 'react';
import {
  AlertTriangle,
  Barcode,
  Calendar,
  CheckCircle2,
  DollarSign,
  Image as ImageIcon,
  Layers,
  Lock,
  Package,
  Plus,
  RefreshCw,
  Trash2,
  Unlock,
  Warehouse,
  Wrench,
  X,
} from 'lucide-react';
import type { Category, Product, ProductBarcode, ProductBatch, ProductVariant } from '../../../types/pos';
import {
  computeEan13CheckDigit,
  computeMarkupPercent,
  computePriceFromMarkup,
  generateInternalEan13,
  isValidEan13,
} from '../../../utils/posEngine';
import { BarcodeSvg, resolveBarcodeFormat } from '../../print/BarcodeSvg';

interface ProductEditorModalProps {
  product: Product;
  categories: Category[];
  batches: ProductBatch[];
  onSave: (product: Product, newBatches: ProductBatch[]) => Promise<void>;
  onClose: () => void;
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getFutureIso(daysAhead: number): string {
  const dt = new Date();
  dt.setDate(dt.getDate() + daysAhead);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function makeSuggestedBatchNumber(sku: string): string {
  const cleanSku = (sku || 'LOT').replace(/[^A-Za-z0-9]/g, '').slice(0, 5).toUpperCase();
  const now = new Date();
  const ym = `${String(now.getFullYear()).slice(-2)}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const suffix = Math.random().toString(36).slice(2, 5).toUpperCase();
  return `${cleanSku}-${ym}-${suffix}`;
}

type EditorTab = 'general' | 'pricing' | 'barcodes' | 'stock' | 'visual';

const COLOR_SWATCHES = ['#10B981', '#38BDF8', '#F59E0B', '#818CF8', '#F472B6', '#FB7185', '#14B8A6', '#A78BFA'];

export const ProductEditorModal: React.FC<ProductEditorModalProps> = ({
  product,
  categories,
  batches,
  onSave,
  onClose,
}) => {
  const [tab, setTab] = useState<EditorTab>('general');
  const [form, setForm] = useState<Product>(structuredClone(product));
  const [markupPct, setMarkupPct] = useState<string>(
    computeMarkupPercent(product.costPrice, product.retailPrice).toFixed(1)
  );
  const [saving, setSaving] = useState(false);

  // Custom Manufacture / Expiry & Batch staging state
  const [pendingBatches, setPendingBatches] = useState<ProductBatch[]>([]);
  const [customBatchNumber, setCustomBatchNumber] = useState<string>(() =>
    makeSuggestedBatchNumber(product.sku)
  );
  const [customBatchQty, setCustomBatchQty] = useState<string>(
    String(product.stockQty > 0 ? product.stockQty : 10)
  );
  const [batchError, setBatchError] = useState<string | null>(null);

  const handleCostChange = (cost: number) => {
    const safe = Number.isNaN(cost) ? 0 : Math.max(0, cost);
    setForm((prev) => ({ ...prev, costPrice: safe }));
    setMarkupPct(computeMarkupPercent(safe, form.retailPrice).toFixed(1));
  };

  const handleRetailChange = (retail: number) => {
    const safe = Number.isNaN(retail) ? 0 : Math.max(0, retail);
    setForm((prev) => ({ ...prev, retailPrice: safe }));
    setMarkupPct(computeMarkupPercent(form.costPrice, safe).toFixed(1));
  };

  const handleMarkupChange = (val: string) => {
    setMarkupPct(val);
    const num = Number.parseFloat(val);
    if (!Number.isNaN(num) && form.costPrice > 0) {
      setForm((prev) => ({
        ...prev,
        retailPrice: computePriceFromMarkup(prev.costPrice, num),
      }));
    }
  };

  const addBarcodeRow = () => {
    const next: ProductBarcode = {
      code: generateInternalEan13(),
      packMultiplier: form.barcodes.length === 0 ? 1 : 12,
      label: form.barcodes.length === 0 ? 'Single' : 'Carton (x12)',
    };
    setForm((prev) => ({ ...prev, barcodes: [...prev.barcodes, next] }));
  };

  const handleGenerateEan13ForRow = (idx: number) => {
    updateBarcode(idx, { code: generateInternalEan13() });
  };

  const handleFixCheckDigitForRow = (idx: number, rawCode: string) => {
    const trimmed = rawCode.trim();
    if (/^\d{12}$/.test(trimmed)) {
      updateBarcode(idx, { code: `${trimmed}${computeEan13CheckDigit(trimmed)}` });
    } else if (/^\d{13}$/.test(trimmed)) {
      const base12 = trimmed.slice(0, 12);
      updateBarcode(idx, { code: `${base12}${computeEan13CheckDigit(base12)}` });
    }
  };

  const updateBarcode = (idx: number, patch: Partial<ProductBarcode>) => {
    setForm((prev) => ({
      ...prev,
      barcodes: prev.barcodes.map((b, i) => (i === idx ? { ...b, ...patch } : b)),
    }));
  };

  const removeBarcode = (idx: number) => {
    setForm((prev) => ({
      ...prev,
      barcodes: prev.barcodes.filter((_, i) => i !== idx),
    }));
  };

  const addVariantRow = () => {
    const existing = form.variants ?? [];
    const defaultExamples = ['Small - Red', 'Medium - Blue', 'Large - Black'];
    const suggestedLabel = existing.length < defaultExamples.length ? defaultExamples[existing.length] : '';
    const nextVariant: ProductVariant = {
      id: `var-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: suggestedLabel,
      sku: form.sku ? `${form.sku}-V${existing.length + 1}` : '',
      barcode: generateInternalEan13(),
      salePrice: form.retailPrice || 0,
      costPrice: form.costPrice || 0,
      stock: 0,
    };
    setForm((prev) => ({
      ...prev,
      variants: [...(prev.variants ?? []), nextVariant],
    }));
  };

  const updateVariant = (id: string, patch: Partial<ProductVariant>) => {
    setForm((prev) => ({
      ...prev,
      variants: (prev.variants ?? []).map((v) => (v.id === id ? { ...v, ...patch } : v)),
    }));
  };

  const removeVariant = (id: string) => {
    setForm((prev) => {
      const next = (prev.variants ?? []).filter((v) => v.id !== id);
      return {
        ...prev,
        variants: next.length > 0 ? next : undefined,
      };
    });
  };

  const handleToggleTrackExpiry = (checked: boolean) => {
    setBatchError(null);
    setForm((prev) => ({
      ...prev,
      trackExpiry: checked,
      manufactureDate: checked ? prev.manufactureDate || getTodayIso() : prev.manufactureDate,
      expiryDate: checked ? prev.expiryDate || getFutureIso(90) : prev.expiryDate,
    }));
  };

  const handleAddCustomBatch = () => {
    const mfg = form.manufactureDate?.trim() || '';
    const exp = form.expiryDate?.trim() || '';
    const bNum = customBatchNumber.trim();
    const qty = Number.parseFloat(customBatchQty);

    if (!bNum) {
      setBatchError('Enter a batch number before adding.');
      return;
    }
    if (!exp) {
      setBatchError('Select a custom expiry date.');
      return;
    }
    if (mfg && exp < mfg) {
      setBatchError('Expiry date must be on or after the manufacture date.');
      return;
    }
    if (Number.isNaN(qty) || qty <= 0) {
      setBatchError('Batch quantity must be greater than 0.');
      return;
    }

    const created: ProductBatch = {
      id: `batch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      productId: form.id,
      batchNumber: bNum,
      manufactureDate: mfg || undefined,
      expiryDate: exp,
      quantity: qty,
      costPrice: form.costPrice,
      receivedAt: new Date().toISOString(),
      status: 'active',
    };
    setPendingBatches((prev) => [...prev, created]);
    setCustomBatchNumber(makeSuggestedBatchNumber(form.sku));
    setBatchError(null);
  };

  const handleRemovePendingBatch = (id: string) => {
    setPendingBatches((prev) => prev.filter((b) => b.id !== id));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.sku.trim()) return;

    if (form.trackExpiry && form.manufactureDate && form.expiryDate && form.expiryDate < form.manufactureDate) {
      setTab('stock');
      setBatchError('Expiry date must be on or after the manufacture date.');
      return;
    }

    // If Track Batch & Expiry is enabled and user set a custom expiry date without manually clicking "Add Batch",
    // automatically create an active batch when the product has no batches yet.
    const batchesToSave = [...pendingBatches];
    if (
      form.trackExpiry &&
      form.expiryDate &&
      batches.length === 0 &&
      batchesToSave.length === 0
    ) {
      const qty = Math.max(1, Number.parseFloat(customBatchQty) || form.stockQty || 1);
      batchesToSave.push({
        id: `batch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        productId: form.id,
        batchNumber: customBatchNumber.trim() || makeSuggestedBatchNumber(form.sku),
        manufactureDate: form.manufactureDate || undefined,
        expiryDate: form.expiryDate,
        quantity: qty,
        costPrice: form.costPrice,
        receivedAt: new Date().toISOString(),
        status: 'active',
      });
    }

    const cleanedVariants: ProductVariant[] = (form.variants ?? [])
      .map((v) => ({
        id: v.id || `var-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label: v.label.trim(),
        ...(v.sku?.trim() ? { sku: v.sku.trim() } : {}),
        ...(v.barcode?.trim() ? { barcode: v.barcode.trim() } : {}),
        salePrice: Math.max(0, Number.isFinite(v.salePrice) ? v.salePrice : form.retailPrice || 0),
        ...(typeof v.costPrice === 'number' && Number.isFinite(v.costPrice) && v.costPrice >= 0
          ? { costPrice: v.costPrice }
          : {}),
        stock: Math.max(0, Number.isFinite(v.stock) ? v.stock : 0),
      }))
      .filter((v) => v.label.length > 0);

    const syncedStock =
      cleanedVariants.length > 0
        ? Math.round(cleanedVariants.reduce((sum, v) => sum + v.stock, 0) * 100) / 100
        : form.stockQty;

    setSaving(true);
    try {
      const payload: Product = {
        ...form,
        name: form.name.trim(),
        sku: form.sku.trim(),
        stockQty: syncedStock,
        stock: syncedStock,
      };
      if (cleanedVariants.length > 0) {
        payload.variants = cleanedVariants;
      } else {
        delete payload.variants;
      }
      await onSave(payload, batchesToSave);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const tabs: Array<{ id: EditorTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'general', label: '1. General', icon: Package },
    { id: 'pricing', label: '2. Prices & Tax', icon: DollarSign },
    { id: 'barcodes', label: '3. Barcodes & Packs', icon: Barcode },
    { id: 'stock', label: '4. Stock & Expiry', icon: Warehouse },
    { id: 'visual', label: '5. Badge & Image', icon: ImageIcon },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Product 5-Tab Editor"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full h-[100dvh] rounded-none md:h-auto md:max-w-3xl md:max-h-[90vh] md:rounded-xl bg-white border-0 md:border md:border-slate-200 overflow-hidden shadow-2xl flex flex-col"
      >
        <div className="safe-top sticky top-0 z-10 shrink-0 px-4 md:px-6 py-3 md:py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-slate-900 truncate">
              {product.name ? `Edit Product — ${product.name}` : 'Create New Product'}
            </h2>
            <p className="text-xs text-slate-500 truncate md:whitespace-normal">
              Aronium 5-tab catalog configuration · Synced to Firestore <code className="font-mono">products</code>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close product editor"
            className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-700 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 5 Tabs */}
        <div className="shrink-0 px-3 md:px-4 pt-2.5 md:pt-3 bg-slate-50 border-b border-slate-200 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3 py-2 rounded-t-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer border-b-2 transition-colors ${
                  active
                    ? 'bg-white text-[#2563EB] border-[#2563EB]/40' : 'text-slate-500 hover:text-slate-900 border-transparent'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab Body */}
        <div className="p-4 md:p-6 overflow-y-auto flex-1 min-h-0 space-y-4 text-xs">
          {tab === 'general' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label htmlFor="pe-name" className="block text-slate-700 mb-1">
                  Product Name *
                </label>
                <input
                  id="pe-name"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900"
                />
              </div>

              <div>
                <label htmlFor="pe-sku" className="block text-slate-700 mb-1">
                  SKU Code *
                </label>
                <input
                  id="pe-sku"
                  required
                  value={form.sku}
                  onChange={(e) => setForm({ ...form, sku: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 font-mono text-sm text-slate-900"
                />
              </div>

              <div>
                <label htmlFor="pe-plu" className="block text-slate-700 mb-1">
                  5-Digit Scale PLU (for Weighed EAN-13)
                </label>
                <input
                  id="pe-plu"
                  maxLength={5}
                  value={form.plu ?? ''}
                  onChange={(e) => setForm({ ...form, plu: e.target.value.replace(/\D/g, '').slice(0, 5) })}
                  placeholder="e.g. 00107"
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 font-mono text-sm text-slate-900"
                />
              </div>

              <div>
                <label htmlFor="pe-cat" className="block text-slate-700 mb-1">
                  Category
                </label>
                <select
                  id="pe-cat"
                  value={form.categoryId}
                  onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="pe-unit" className="block text-slate-700 mb-1">
                  Base Unit of Measure
                </label>
                <select
                  id="pe-unit"
                  value={form.unit}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      unit: e.target.value as Product['unit'],
                      isWeighed: e.target.value === 'kg' ? true : form.isWeighed,
                    })
                  }
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900"
                >
                  <option value="pcs">pcs (Piece)</option>
                  <option value="kg">kg (Kilogram — Scale)</option>
                  <option value="pack">pack (Pack / Box)</option>
                  <option value="L">L (Liter)</option>
                </select>
              </div>

              <div className="sm:col-span-2 flex flex-wrap gap-6 pt-2">
                <label className="inline-flex items-center gap-2 cursor-pointer text-slate-800">
                  <input
                    type="checkbox"
                    checked={form.isWeighed}
                    onChange={(e) => setForm({ ...form, isWeighed: e.target.checked })}
                    className="accent-emerald-500"
                  />
                  <span>Sold by Weight (Scale PLU Item)</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer text-slate-800">
                  <input
                    type="checkbox"
                    checked={form.active}
                    onChange={(e) => setForm({ ...form, active: e.target.checked })}
                    className="accent-emerald-500"
                  />
                  <span>Active in POS Register</span>
                </label>
              </div>

              {/* Optional Product Variants (Size / Color) */}
              {!form.isCombo && (
                <div className="sm:col-span-2 mt-2 p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Layers className="w-4 h-4 text-[#2563EB] shrink-0" />
                        <span className="font-display font-bold text-slate-900">
                          Product Variants (Size / Color)
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-600 text-[10px] font-semibold">
                          Optional
                        </span>
                        {(form.variants?.length ?? 0) > 0 && (
                          <span className="px-2 py-0.5 rounded bg-[#EFF6FF] border border-[#2563EB]/30 text-[#2563EB] text-[10px] font-bold tabular-nums">
                            {form.variants!.length} variant{form.variants!.length === 1 ? '' : 's'} · Total Stock:{' '}
                            {Math.round(
                              form.variants!.reduce((s, v) => s + Math.max(0, v.stock || 0), 0) * 100
                            ) / 100}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        For garments, footwear, or cosmetics — set individual price, stock, and scannable barcode per size or color.
                      </p>
                    </div>
                    <button
                      type="button"
                      data-testid="add-variant-btn"
                      onClick={addVariantRow}
                      className="h-8 px-3 rounded-lg bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#2563EB]/40 text-[#2563EB] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Variant</span>
                    </button>
                  </div>

                  {(form.variants?.length ?? 0) === 0 ? (
                    <div className="px-3 py-2.5 rounded-lg bg-white border border-dashed border-slate-200 text-[11px] text-slate-500">
                      No variants added. Leave empty for standard single-item products, or click{' '}
                      <strong className="text-slate-700">Add Variant</strong> to add options like{' '}
                      <span className="font-mono text-slate-700">Small - Red</span>,{' '}
                      <span className="font-mono text-slate-700">Medium - Blue</span>, or{' '}
                      <span className="font-mono text-slate-700">Large - Black</span>.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {form.variants!.map((variant, vIdx) => (
                        <div
                          key={variant.id}
                          className="p-3 rounded-lg bg-white border border-slate-200 space-y-2"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                            <div className="sm:col-span-4">
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                Variant Label *
                              </label>
                              <input
                                type="text"
                                data-testid={`variant-label-${vIdx}`}
                                value={variant.label}
                                onChange={(e) =>
                                  updateVariant(variant.id, { label: e.target.value })
                                }
                                placeholder="e.g. Small - Red"
                                className="w-full h-9 px-2.5 rounded bg-slate-50 border border-slate-200 text-slate-900 font-medium focus:outline-none focus:border-[#2563EB]"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                Sale Price
                              </label>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                data-testid={`variant-price-${vIdx}`}
                                value={variant.salePrice}
                                onChange={(e) =>
                                  updateVariant(variant.id, {
                                    salePrice: Math.max(0, Number.parseFloat(e.target.value) || 0),
                                  })
                                }
                                className="w-full h-9 px-2.5 rounded bg-slate-50 border border-slate-200 font-mono text-slate-900 font-semibold tabular-nums focus:outline-none focus:border-[#2563EB]"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                Stock
                              </label>
                              <input
                                type="number"
                                step="1"
                                min="0"
                                data-testid={`variant-stock-${vIdx}`}
                                value={variant.stock}
                                onChange={(e) =>
                                  updateVariant(variant.id, {
                                    stock: Math.max(0, Number.parseFloat(e.target.value) || 0),
                                  })
                                }
                                className="w-full h-9 px-2.5 rounded bg-slate-50 border border-slate-200 font-mono text-slate-900 tabular-nums focus:outline-none focus:border-[#2563EB]"
                              />
                            </div>
                            <div className="sm:col-span-3">
                              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                Barcode
                              </label>
                              <div className="flex items-center gap-1">
                                <input
                                  type="text"
                                  data-testid={`variant-barcode-${vIdx}`}
                                  value={variant.barcode ?? ''}
                                  onChange={(e) =>
                                    updateVariant(variant.id, { barcode: e.target.value })
                                  }
                                  placeholder="Scan or Gen"
                                  className="flex-1 min-w-0 h-9 px-2 rounded bg-slate-50 border border-slate-200 font-mono text-[11px] text-slate-900 focus:outline-none focus:border-[#2563EB]"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateVariant(variant.id, { barcode: generateInternalEan13() })
                                  }
                                  title="Generate internal EAN-13 barcode"
                                  className="h-9 px-2 rounded bg-slate-50 hover:bg-[#EFF6FF] border border-slate-200 hover:border-[#2563EB]/40 text-[#2563EB] inline-flex items-center justify-center shrink-0 cursor-pointer"
                                >
                                  <RefreshCw className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                            <div className="sm:col-span-1 flex justify-end">
                              <button
                                type="button"
                                onClick={() => removeVariant(variant.id)}
                                aria-label={`Remove variant ${variant.label || vIdx + 1}`}
                                className="h-9 w-9 rounded hover:bg-red-50 text-slate-500 hover:text-red-700 flex items-center justify-center cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-12 gap-2 pt-1 border-t border-slate-100">
                            <div className="sm:col-span-4 flex items-center gap-1.5">
                              <span className="text-[10px] font-medium text-slate-500 shrink-0">
                                SKU:
                              </span>
                              <input
                                type="text"
                                value={variant.sku ?? ''}
                                onChange={(e) => updateVariant(variant.id, { sku: e.target.value })}
                                placeholder="Optional SKU"
                                className="flex-1 min-w-0 h-7 px-2 rounded bg-slate-50 border border-slate-200 font-mono text-[11px] text-slate-700 focus:outline-none focus:border-[#2563EB]"
                              />
                            </div>
                            <div className="sm:col-span-4 flex items-center gap-1.5">
                              <span className="text-[10px] font-medium text-slate-500 shrink-0">
                                Cost:
                              </span>
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={variant.costPrice ?? form.costPrice}
                                onChange={(e) =>
                                  updateVariant(variant.id, {
                                    costPrice: Math.max(0, Number.parseFloat(e.target.value) || 0),
                                  })
                                }
                                className="flex-1 min-w-0 h-7 px-2 rounded bg-slate-50 border border-slate-200 font-mono text-[11px] text-slate-700 tabular-nums focus:outline-none focus:border-[#2563EB]"
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {tab === 'pricing' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="pe-cost" className="block text-slate-700 mb-1">
                  Purchase Cost Price (PKR)
                </label>
                <input
                  id="pe-cost"
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.costPrice}
                  onChange={(e) => handleCostChange(Number.parseFloat(e.target.value))}
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 font-mono text-sm text-slate-900"
                />
              </div>

              <div>
                <label htmlFor="pe-markup" className="block text-[#2563EB] font-semibold mb-1">
                  Auto-Markup (%)
                </label>
                <input
                  id="pe-markup"
                  type="number"
                  step="0.1"
                  value={markupPct}
                  onChange={(e) => handleMarkupChange(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-[#2563EB]/40 font-mono text-sm text-[#2563EB]"
                />
              </div>

              <div>
                <label htmlFor="pe-retail" className="block text-slate-700 mb-1">
                  Retail Sell Price (PKR)
                </label>
                <input
                  id="pe-retail"
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.retailPrice}
                  onChange={(e) => handleRetailChange(Number.parseFloat(e.target.value))}
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 font-mono text-sm font-bold text-slate-900"
                />
              </div>

              <div>
                <label htmlFor="pe-mrp" className="block text-slate-700 mb-1">
                  MRP / List Price (PKR)
                </label>
                <input
                  id="pe-mrp"
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.mrp}
                  onChange={(e) =>
                    setForm({ ...form, mrp: Number.parseFloat(e.target.value) || 0 })
                  }
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 font-mono text-sm text-slate-900"
                />
              </div>

              <div>
                <label htmlFor="pe-wholesale" className="block text-slate-700 mb-1">
                  Wholesale Tier Price (PKR)
                </label>
                <input
                  id="pe-wholesale"
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.wholesalePrice}
                  onChange={(e) =>
                    setForm({ ...form, wholesalePrice: Number.parseFloat(e.target.value) || 0 })
                  }
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 font-mono text-sm text-slate-900"
                />
              </div>

              <div>
                <label htmlFor="pe-vip" className="block text-slate-700 mb-1">
                  VIP Tier Price (PKR)
                </label>
                <input
                  id="pe-vip"
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.vipPrice}
                  onChange={(e) =>
                    setForm({ ...form, vipPrice: Number.parseFloat(e.target.value) || 0 })
                  }
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 font-mono text-sm text-slate-900"
                />
              </div>

              <div>
                <label htmlFor="pe-tax" className="block text-slate-700 mb-1">
                  Tax / VAT Rate (%)
                </label>
                <input
                  id="pe-tax"
                  type="number"
                  step="0.25"
                  min="0"
                  max="50"
                  value={form.taxRate}
                  onChange={(e) =>
                    setForm({ ...form, taxRate: Number.parseFloat(e.target.value) || 0 })
                  }
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 font-mono text-sm text-slate-900"
                />
              </div>
            </div>
          )}

          {tab === 'barcodes' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-800">
                    GS1 EAN-13 &amp; Multi-Pack Barcodes
                  </p>
                  <p className="text-slate-500">
                    Auto-generates valid prefix-29 in-store EAN-13 codes with Modulo-10 check digits. Non-EAN codes fall back safely to CODE128.
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="add-barcode-row-btn"
                  onClick={addBarcodeRow}
                  className="h-9 px-3 rounded-lg bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#2563EB]/40 text-[#2563EB] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Barcode / Pack</span>
                </button>
              </div>

              <div className="space-y-2.5">
                {form.barcodes.map((bc, idx) => {
                  const trimmed = bc.code.trim();
                  const validEan = isValidEan13(trimmed);
                  const is12Digits = /^\d{12}$/.test(trimmed);
                  const is13InvalidDigits = /^\d{13}$/.test(trimmed) && !validEan;
                  const canFixCheckDigit = is12Digits || is13InvalidDigits;
                  const expectedDigit = canFixCheckDigit
                    ? computeEan13CheckDigit(trimmed.slice(0, 12))
                    : null;

                  return (
                    <div
                      key={idx}
                      className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                        <div className="sm:col-span-5 flex items-center gap-1.5">
                          <input
                            aria-label={`Barcode ${idx + 1}`}
                            data-testid={`barcode-input-${idx}`}
                            value={bc.code}
                            onChange={(e) => updateBarcode(idx, { code: e.target.value })}
                            placeholder="13-digit EAN-13 or Code128"
                            className={`flex-1 min-w-0 h-9 px-2.5 rounded bg-white border font-mono text-slate-900 focus:outline-none focus:border-[#2563EB] ${
                              is13InvalidDigits
                                ? 'border-red-300 bg-red-50/40'
                                : validEan
                                  ? 'border-emerald-300'
                                  : 'border-slate-200'
                            }`}
                          />
                          <button
                            type="button"
                            data-testid={`generate-ean13-btn-${idx}`}
                            onClick={() => handleGenerateEan13ForRow(idx)}
                            title="Generate valid internal EAN-13 (prefix 29)"
                            className="h-9 px-2.5 rounded bg-white hover:bg-[#EFF6FF] border border-slate-300 hover:border-[#2563EB]/40 text-[#2563EB] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">Gen</span>
                          </button>
                        </div>
                        <input
                          aria-label={`Pack multiplier ${idx + 1}`}
                          type="number"
                          min="1"
                          step="1"
                          value={bc.packMultiplier}
                          onChange={(e) =>
                            updateBarcode(idx, {
                              packMultiplier: Math.max(1, Number.parseInt(e.target.value, 10) || 1),
                            })
                          }
                          className="sm:col-span-2 h-9 px-2.5 rounded bg-white border border-slate-200 font-mono text-center text-slate-900"
                        />
                        <input
                          aria-label={`Pack label ${idx + 1}`}
                          value={bc.label}
                          onChange={(e) => updateBarcode(idx, { label: e.target.value })}
                          placeholder="e.g. Carton (x12)"
                          className="sm:col-span-4 h-9 px-2.5 rounded bg-white border border-slate-200 text-slate-900"
                        />
                        <button
                          type="button"
                          onClick={() => removeBarcode(idx)}
                          aria-label={`Remove barcode ${idx + 1}`}
                          className="sm:col-span-1 h-9 rounded hover:bg-red-50 text-slate-500 hover:text-red-700 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      {/* Live GS1 EAN-13 Validation & One-Click Fix Bar */}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        {validEan ? (
                          <span
                            data-testid={`barcode-status-${idx}`}
                            className="inline-flex items-center gap-1 font-semibold text-emerald-700"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Valid GS1 EAN-13 (Modulo-10 verified)</span>
                          </span>
                        ) : canFixCheckDigit ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              data-testid={`barcode-status-${idx}`}
                              className="inline-flex items-center gap-1 font-semibold text-amber-700"
                            >
                              <AlertTriangle className="w-3.5 h-3.5" />
                              <span>
                                {is12Digits
                                  ? `12 digits entered — check digit should be ${expectedDigit}`
                                  : `Invalid EAN-13 check digit — expected ${expectedDigit}`}
                              </span>
                            </span>
                            <button
                              type="button"
                              data-testid={`fix-ean13-btn-${idx}`}
                              onClick={() => handleFixCheckDigitForRow(idx, trimmed)}
                              className="h-6 px-2 rounded bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-900 font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Wrench className="w-3 h-3" />
                              <span>Fix Check Digit</span>
                            </button>
                          </div>
                        ) : (
                          <span
                            data-testid={`barcode-status-${idx}`}
                            className="inline-flex items-center gap-1 font-medium text-slate-500"
                          >
                            <Barcode className="w-3.5 h-3.5" />
                            <span>
                              {trimmed
                                ? `Non-EAN code · renders as ${resolveBarcodeFormat(trimmed)}`
                                : 'Empty — click Gen for a prefix-29 EAN-13'}
                            </span>
                          </span>
                        )}
                        <span className="font-mono text-[10px] uppercase px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600">
                          {trimmed ? resolveBarcodeFormat(trimmed) : 'NONE'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Live Scannable JsBarcode Preview */}
              {form.barcodes[0]?.code?.trim() && (
                <div className="p-3.5 rounded-lg bg-white border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="font-semibold text-slate-800">Live Primary Barcode Preview</div>
                    <div className="text-[11px] text-slate-500">
                      Rendered with JsBarcode (#000000 on #FFFFFF) · Format:{' '}
                      <strong className="font-mono text-slate-800">
                        {resolveBarcodeFormat(form.barcodes[0].code)}
                      </strong>
                    </div>
                  </div>
                  <div className="p-2 rounded border border-slate-200 bg-white">
                    <BarcodeSvg
                      value={form.barcodes[0].code}
                      height={38}
                      width={1.5}
                      fontSize={11}
                      showText={true}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'stock' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="pe-stock" className="block text-slate-700 mb-1">
                    Current Stock ({form.unit})
                  </label>
                  <input
                    id="pe-stock"
                    type="number"
                    step={form.isWeighed ? '0.01' : '1'}
                    min="0"
                    value={form.stockQty}
                    onChange={(e) => {
                      const val = Number.parseFloat(e.target.value) || 0;
                      setForm({ ...form, stockQty: val, stock: val });
                    }}
                    className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 font-mono text-sm text-slate-900"
                  />
                </div>
                <div>
                  <label htmlFor="pe-minstock" className="block text-slate-700 mb-1">
                    Low-Stock Alert Level
                  </label>
                  <input
                    id="pe-minstock"
                    type="number"
                    min="0"
                    value={form.minStock}
                    onChange={(e) =>
                      setForm({ ...form, minStock: Number.parseFloat(e.target.value) || 0 })
                    }
                    className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 font-mono text-sm text-slate-900"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 cursor-pointer text-slate-800 font-medium">
                    <input
                      type="checkbox"
                      checked={form.trackExpiry}
                      onChange={(e) => handleToggleTrackExpiry(e.target.checked)}
                      className="accent-[#2563EB] w-4 h-4 cursor-pointer"
                    />
                    <span>Track Batch & Expiry (FEFO)</span>
                  </label>
                </div>
              </div>

              <div
                className={`p-4 rounded-lg border space-y-4 transition-colors ${
                  form.trackExpiry
                    ? 'bg-slate-50 border-[#2563EB]/30'
                    : 'bg-slate-50/70 border-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {form.trackExpiry ? (
                      <Unlock className="w-4 h-4 text-[#2563EB]" />
                    ) : (
                      <Lock className="w-4 h-4 text-slate-400" />
                    )}
                    <span className="font-display font-bold text-slate-900">
                      Custom Manufacture &amp; Expiry (FEFO Batches)
                    </span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide ${
                      form.trackExpiry
                        ? 'bg-[#EFF6FF] text-[#2563EB] border border-[#2563EB]/30'
                        : 'bg-slate-200/80 text-slate-500'
                    }`}
                  >
                    {form.trackExpiry ? 'Unlocked' : 'Locked'}
                  </span>
                </div>

                {!form.trackExpiry ? (
                  <p className="text-slate-500">
                    Check <strong className="text-slate-700">Track Batch &amp; Expiry (FEFO)</strong> above to unlock custom Manufacture Date (MFG), Expiry Date (EXP), and batch entry.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {/* Custom Manufacture & Expiry Date Inputs */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg bg-white border border-slate-200">
                      <div>
                        <label
                          htmlFor="pe-mfg-date"
                          className="flex items-center gap-1.5 text-slate-700 font-semibold mb-1"
                        >
                          <Calendar className="w-3.5 h-3.5 text-[#2563EB]" />
                          <span>Custom Manufacture Date (MFG)</span>
                        </label>
                        <input
                          id="pe-mfg-date"
                          type="date"
                          value={form.manufactureDate ?? ''}
                          onChange={(e) => {
                            setBatchError(null);
                            setForm({ ...form, manufactureDate: e.target.value });
                          }}
                          className="w-full h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-200 font-mono text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="pe-exp-date"
                          className="flex items-center gap-1.5 text-slate-700 font-semibold mb-1"
                        >
                          <Calendar className="w-3.5 h-3.5 text-amber-600" />
                          <span>Custom Expiry Date (EXP)</span>
                        </label>
                        <input
                          id="pe-exp-date"
                          type="date"
                          value={form.expiryDate ?? ''}
                          min={form.manufactureDate || undefined}
                          onChange={(e) => {
                            setBatchError(null);
                            setForm({ ...form, expiryDate: e.target.value });
                          }}
                          className="w-full h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-200 font-mono text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                        />
                      </div>

                      {/* Batch # & Quantity to log custom batch immediately */}
                      <div>
                        <label htmlFor="pe-batch-num" className="block text-slate-600 mb-1">
                          Batch / Lot Number
                        </label>
                        <input
                          id="pe-batch-num"
                          type="text"
                          value={customBatchNumber}
                          onChange={(e) => {
                            setBatchError(null);
                            setCustomBatchNumber(e.target.value);
                          }}
                          placeholder="e.g. MLK-2611-A1"
                          className="w-full h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-200 font-mono text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                        />
                      </div>
                      <div className="flex items-end gap-2">
                        <div className="flex-1">
                          <label htmlFor="pe-batch-qty" className="block text-slate-600 mb-1">
                            Batch Qty ({form.unit})
                          </label>
                          <input
                            id="pe-batch-qty"
                            type="number"
                            min={form.isWeighed ? '0.01' : '1'}
                            step={form.isWeighed ? '0.01' : '1'}
                            value={customBatchQty}
                            onChange={(e) => {
                              setBatchError(null);
                              setCustomBatchQty(e.target.value);
                            }}
                            className="w-full h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-200 font-mono text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={handleAddCustomBatch}
                          className="h-9 px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add Batch</span>
                        </button>
                      </div>

                      {batchError && (
                        <div className="sm:col-span-2 text-[11px] font-semibold text-red-600 bg-red-50 border border-red-200 rounded-md px-2.5 py-1.5">
                          {batchError}
                        </div>
                      )}
                    </div>

                    {/* Combined Existing + Newly Staged Batches */}
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-semibold text-slate-600 uppercase tracking-wide">
                        Active Batches ({batches.length + pendingBatches.length})
                      </div>
                      {batches.length === 0 && pendingBatches.length === 0 ? (
                        <p className="text-slate-500">
                          Set your custom Manufacture &amp; Expiry dates above and click <strong>Add Batch</strong> (or Save Product) to track this batch.
                        </p>
                      ) : (
                        <div className="space-y-1.5 font-mono tabular-nums">
                          {batches.map((b) => (
                            <div
                              key={b.id}
                              className="flex items-center justify-between gap-2 px-3 py-2 rounded-md bg-white border border-slate-200 text-slate-700"
                            >
                              <span>
                                <strong className="text-slate-900">{b.batchNumber}</strong>
                                {b.manufactureDate ? ` · MFG ${b.manufactureDate}` : ''}
                                {` · Exp ${b.expiryDate}`}
                              </span>
                              <span className="text-[#2563EB] font-semibold shrink-0">
                                {b.quantity} {form.unit}
                              </span>
                            </div>
                          ))}
                          {pendingBatches.map((b) => (
                            <div
                              key={b.id}
                              className="flex items-center justify-between gap-2 px-3 py-2 rounded-md bg-[#EFF6FF] border border-[#2563EB]/30 text-slate-800"
                            >
                              <span>
                                <strong className="text-[#1D4ED8]">{b.batchNumber}</strong>
                                {b.manufactureDate ? ` · MFG ${b.manufactureDate}` : ''}
                                {` · Exp ${b.expiryDate}`}
                                <span className="ml-2 text-[10px] font-sans font-semibold text-[#2563EB]">
                                  (New)
                                </span>
                              </span>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="text-[#2563EB] font-semibold">
                                  {b.quantity} {form.unit}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleRemovePendingBatch(b.id)}
                                  aria-label={`Remove batch ${b.batchNumber}`}
                                  className="p-1 rounded hover:bg-red-50 text-slate-500 hover:text-red-700 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'visual' && (
            <div className="space-y-4">
              <div>
                <div className="text-slate-700 mb-2">POS Touch Tile Accent Color</div>
                <div className="flex flex-wrap gap-2.5">
                  {COLOR_SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setForm({ ...form, color: hex })}
                      aria-label={`Select badge color ${hex}`}
                      className={`w-10 h-10 rounded-lg border-2 cursor-pointer transition-transform ${
                        form.color === hex ? 'border-white scale-110' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="pe-img" className="block text-slate-700 mb-1">
                  Product Image URL (Optional)
                </label>
                <input
                  id="pe-img"
                  type="url"
                  value={form.imageUrl ?? ''}
                  onChange={(e) => setForm({ ...form, imageUrl: e.target.value })}
                  placeholder="https://..."
                  className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900"
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="sticky bottom-0 z-10 shrink-0 px-4 md:px-6 pt-3 pb-safe md:py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="h-11 md:h-10 px-4 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 md:border-0 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="flex-1 md:flex-none h-11 md:h-10 px-6 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-display font-bold text-xs cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Product'}
          </button>
        </div>
      </form>
    </div>
  );
};
