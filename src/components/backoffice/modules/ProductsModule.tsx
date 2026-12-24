import React, { useMemo, useRef, useState } from 'react';
import {
  Cpu,
  Download,
  Edit3,
  Folder,
  FolderPlus,
  Layers,
  PackagePlus,
  Plus,
  Search,
  ShieldAlert,
  Tag,
  Trash2,
  Upload,
} from 'lucide-react';
import { usePOS } from '../../../context/POSContext';
import type { Category, Product } from '../../../types/pos';
import {
  AI_DISPLAY_NAME,
  getAIQuotaStatus,
  isAIConfiguredAndEnabled,
} from '../../../utils/aiImportEngine';
import {
  computeComboAvailableStock,
  computeMarkupPercent,
  formatMoney,
  generateInternalEan13,
  roundMoney,
} from '../../../utils/posEngine';
import { GrafinoAIAdvisorPanel } from '../../ai/GrafinoAIAdvisorPanel';
import {
  AIBulkImportModal,
  AIQuotaExceededModal,
} from '../../modals/AIBulkImportModal';
import { ComboBuilderModal } from '../../modals/ComboBuilderModal';
import { ProductEditorModal } from './ProductEditorModal';

interface ProductsModuleProps {
  onOpenBarcodePrinter?: (productId: string) => void;
}

function makeBlankProduct(defaultCategoryId: string): Product {
  const num = Math.floor(100 + Math.random() * 899);
  return {
    id: `prod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    sku: `SKU-${num}`,
    name: '',
    categoryId: defaultCategoryId,
    mrp: 5.5,
    retailPrice: 4.99,
    wholesalePrice: 4.2,
    vipPrice: 4.49,
    costPrice: 3.1,
    taxRate: 5,
    stock: 25,
    stockQty: 25,
    minStock: 10,
    unit: 'pcs',
    isWeighed: false,
    trackExpiry: false,
    color: '#10B981',
    barcodes: [
      {
        code: generateInternalEan13(),
        packMultiplier: 1,
        label: 'Single',
      },
    ],
    active: true,
  };
}

export const ProductsModule: React.FC<ProductsModuleProps> = ({
  onOpenBarcodePrinter,
}) => {
  const {
    products,
    categories,
    productBatches,
    activeCashier,
    aiConfig,
    saveProduct,
    saveBatch,
    deleteProduct,
    saveCategory,
    setActiveManagementModule,
    showToast,
  } = usePOS();

  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatParent, setNewCatParent] = useState<string>('');
  const [newCatColor, setNewCatColor] = useState('#10B981');
  const [aiImportOpen, setAiImportOpen] = useState(false);
  const [aiHealthOpen, setAiHealthOpen] = useState(false);
  const [aiQuotaModalOpen, setAiQuotaModalOpen] = useState(false);
  const [comboBuilderOpen, setComboBuilderOpen] = useState(false);
  const [editingCombo, setEditingCombo] = useState<Product | null>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);

  const aiEnabled = isAIConfiguredAndEnabled(aiConfig);
  const aiQuota = useMemo(() => getAIQuotaStatus(aiConfig), [aiConfig]);
  const aiHealthQuota = useMemo(
    () => getAIQuotaStatus(aiConfig, 'catalog_audit'),
    [aiConfig]
  );

  const canViewCost = activeCashier?.permissions?.canViewCostPrice ?? true;

  // Build nested category tree
  const rootCategories = useMemo(
    () => categories.filter((c) => !c.parentId),
    [categories]
  );

  const childrenByParent = useMemo(() => {
    const map = new Map<string, Category[]>();
    categories.forEach((c) => {
      if (c.parentId) {
        const list = map.get(c.parentId) ?? [];
        list.push(c);
        map.set(c.parentId, list);
      }
    });
    return map;
  }, [categories]);

  const matchingCategoryIds = useMemo(() => {
    if (selectedCategoryId === 'all') return null;
    const set = new Set<string>([selectedCategoryId]);
    const subs = childrenByParent.get(selectedCategoryId) ?? [];
    subs.forEach((s) => set.add(s.id));
    return set;
  }, [selectedCategoryId, childrenByParent]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (matchingCategoryIds && !matchingCategoryIds.has(p.categoryId)) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.plu ?? '').includes(q) ||
        p.barcodes.some((b) => b.code.toLowerCase().includes(q))
      );
    });
  }, [products, matchingCategoryIds, search]);

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    await saveCategory({
      id: `cat-${Date.now().toString(36)}`,
      name: newCatName.trim(),
      parentId: newCatParent || null,
      color: newCatColor,
      icon: 'package',
      sortOrder: categories.length + 1,
    });
    setNewCatName('');
    setNewCatParent('');
    setAddingCategory(false);
  };

  const handleExportCsv = () => {
    const headers = [
      'SKU',
      'Name',
      'Category',
      'MRP',
      'RetailPrice',
      'WholesalePrice',
      'VIPPrice',
      'CostPrice',
      'TaxRate',
      'StockQty',
      'Unit',
      'PrimaryBarcode',
    ];
    const rows = filteredProducts.map((p) => {
      const catName = categories.find((c) => c.id === p.categoryId)?.name ?? '';
      return [
        p.sku,
        `"${p.name.replace(/"/g, '""')}"`,
        `"${catName.replace(/"/g, '""')}"`,
        p.mrp.toFixed(2),
        p.retailPrice.toFixed(2),
        p.wholesalePrice.toFixed(2),
        p.vipPrice.toFixed(2),
        p.costPrice.toFixed(2),
        p.taxRate.toString(),
        p.stockQty.toString(),
        p.unit,
        p.barcodes[0]?.code ?? '',
      ].join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `grafino-products-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    showToast('success', `Exported ${filteredProducts.length} products to CSV`);
  };

  const handleImportCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) {
        showToast('warning', 'CSV file has no data rows');
        return;
      }
      let importedCount = 0;
      const defaultCatId = categories[0]?.id ?? 'cat-groceries';

      for (let i = 1; i < lines.length; i += 1) {
        const cols = lines[i].split(',').map((c) => c.replace(/^"|"$/g, '').trim());
        if (cols.length < 4 || !cols[1]) continue;
        const [
          sku,
          name,
          catName,
          mrpStr,
          retailStr,
          wholesaleStr,
          vipStr,
          costStr,
          taxStr,
          stockStr,
          unitStr,
          barcodeStr,
        ] = cols;

        const matchedCat =
          categories.find((c) => c.name.toLowerCase() === (catName ?? '').toLowerCase())?.id ??
          defaultCatId;
        const retail = roundMoney(Number.parseFloat(retailStr) || 1);
        const mrp = roundMoney(Number.parseFloat(mrpStr) || retail * 1.1);
        const wholesale = roundMoney(Number.parseFloat(wholesaleStr) || retail * 0.85);
        const vip = roundMoney(Number.parseFloat(vipStr) || retail * 0.9);
        const cost = roundMoney(Number.parseFloat(costStr) || retail * 0.65);
        const tax = Number.parseFloat(taxStr) || 0;
        const stock = Number.parseFloat(stockStr) || 0;
        const unit = (['pcs', 'kg', 'L', 'pack'].includes(unitStr) ? unitStr : 'pcs') as Product['unit'];

        const existing = products.find((p) => p.sku.toLowerCase() === sku.toLowerCase());
        const prod: Product = existing
          ? {
              ...existing,
              name,
              categoryId: matchedCat,
              mrp,
              retailPrice: retail,
              wholesalePrice: wholesale,
              vipPrice: vip,
              costPrice: cost,
              taxRate: tax,
              stock,
              stockQty: stock,
              unit,
              isWeighed: unit === 'kg',
            }
          : {
              ...makeBlankProduct(matchedCat),
              sku: sku || `IMP-${i}`,
              name,
              mrp,
              retailPrice: retail,
              wholesalePrice: wholesale,
              vipPrice: vip,
              costPrice: cost,
              taxRate: tax,
              stock,
              stockQty: stock,
              unit,
              isWeighed: unit === 'kg',
              barcodes: barcodeStr
                ? [{ code: barcodeStr, packMultiplier: 1, label: 'Single' }]
                : [],
            };
        await saveProduct(prod);
        importedCount += 1;
      }
      showToast('success', `Imported ${importedCount} product(s) from CSV`);
    } catch {
      showToast('error', 'Could not parse CSV file');
    } finally {
      if (csvInputRef.current) csvInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900">Products & Categories</h2>
          <p className="text-xs text-slate-500">
            Nested category hierarchy, 5-tab item editor, multi-pack barcodes, CSV sync, and sticky barcode labels.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={csvInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleImportCsv}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => csvInputRef.current?.click()}
            className="h-9 min-h-[42px] md:min-h-0 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-medium text-slate-800 flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Import CSV
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="h-9 min-h-[42px] md:min-h-0 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-medium text-slate-800 flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          {aiEnabled && (
            <>
              <button
                type="button"
                data-testid="products-ai-health-btn"
                onClick={() => {
                  if (!aiHealthQuota.canRunAction) {
                    setAiQuotaModalOpen(true);
                  } else {
                    setAiHealthOpen(true);
                  }
                }}
                className="h-9 min-h-[42px] md:min-h-0 px-3 rounded-lg bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-xs font-bold text-indigo-700 flex items-center gap-1.5 cursor-pointer"
              >
                <ShieldAlert className="w-3.5 h-3.5 text-indigo-600" />
                <span>AI Health Check</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!aiQuota.canRunAction) {
                    setAiQuotaModalOpen(true);
                  } else {
                    setAiImportOpen(true);
                  }
                }}
                className="h-9 min-h-[42px] md:min-h-0 px-3.5 rounded-lg bg-[#EFF6FF] hover:bg-blue-100 border border-blue-200 text-xs font-bold text-[#1D4ED8] flex items-center gap-1.5 cursor-pointer"
              >
                <Cpu className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>{AI_DISPLAY_NAME} Bulk Import</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              setEditingCombo(null);
              setComboBuilderOpen(true);
            }}
            className="h-9 min-h-[42px] md:min-h-0 px-3.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-xs font-bold text-emerald-700 flex items-center gap-1.5 cursor-pointer"
          >
            <PackagePlus className="w-3.5 h-3.5 text-emerald-600" />
            <span>Create Combo</span>
          </button>
          <button
            type="button"
            onClick={() =>
              setEditingProduct(
                makeBlankProduct(
                  selectedCategoryId === 'all'
                    ? categories[0]?.id ?? 'cat-groceries'
                    : selectedCategoryId
                )
              )
            }
            className="h-9 min-h-[42px] md:min-h-0 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New Product
          </button>
        </div>
      </div>

      {/* Main Split: Category Tree (Left) + Product Table (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Nested Category Tree */}
        <div className="lg:col-span-3 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#2563EB]" />
              Category Tree
            </span>
            <button
              type="button"
              onClick={() => setAddingCategory((v) => !v)}
              title="Add category"
              className="w-7 h-7 rounded-md bg-slate-100 hover:bg-slate-100 flex items-center justify-center text-[#2563EB] cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" />
            </button>
          </div>

          {addingCategory && (
            <form
              onSubmit={handleAddCategory}
              className="p-3 bg-slate-50 border-b border-slate-200 space-y-2"
            >
              <input
                type="text"
                required
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="Category name"
                className="w-full h-8 px-2.5 rounded bg-slate-50 border border-slate-200 text-xs text-slate-900"
              />
              <select
                value={newCatParent}
                onChange={(e) => setNewCatParent(e.target.value)}
                className="w-full h-8 px-2 rounded bg-slate-50 border border-slate-200 text-xs text-slate-700"
              >
                <option value="">Root Category</option>
                {rootCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    Subcategory of {c.name}
                  </option>
                ))}
              </select>
              <div className="flex items-center justify-between gap-2">
                <input
                  type="color"
                  value={newCatColor}
                  onChange={(e) => setNewCatColor(e.target.value)}
                  className="w-8 h-7 rounded bg-transparent border-0 cursor-pointer"
                />
                <button
                  type="submit"
                  className="px-3 h-7 rounded bg-[#2563EB] text-white text-xs font-bold cursor-pointer"
                >
                  Save
                </button>
              </div>
            </form>
          )}

          <div className="p-2 space-y-1 max-h-[220px] lg:max-h-[540px] overflow-y-auto">
            <button
              type="button"
              onClick={() => setSelectedCategoryId('all')}
              className={`w-full px-3 py-2 rounded-lg text-left text-xs font-semibold flex items-center justify-between cursor-pointer ${
                selectedCategoryId === 'all'
                  ? 'bg-[#EFF6FF] text-[#2563EB] border border-[#2563EB]/40' : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span className="flex items-center gap-2">
                <Folder className="w-3.5 h-3.5" />
                All Products
              </span>
              <span className="tabular-nums text-[11px] opacity-80">{products.length}</span>
            </button>

            {rootCategories.map((cat) => {
              const subs = childrenByParent.get(cat.id) ?? [];
              const count = products.filter(
                (p) => p.categoryId === cat.id || subs.some((s) => s.id === p.categoryId)
              ).length;
              const isSelected = selectedCategoryId === cat.id;

              return (
                <div key={cat.id} className="space-y-0.5">
                  <button
                    type="button"
                    onClick={() => setSelectedCategoryId(cat.id)}
                    className={`w-full px-3 py-2 rounded-lg text-left text-xs font-medium flex items-center justify-between cursor-pointer ${
                      isSelected
                        ? 'bg-[#EFF6FF] text-[#2563EB] border border-[#2563EB]/40' : 'text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: cat.color }}
                      />
                      <span className="truncate">{cat.name}</span>
                    </span>
                    <span className="tabular-nums text-[11px] text-slate-500">{count}</span>
                  </button>
                  {subs.map((sub) => {
                    const subCount = products.filter((p) => p.categoryId === sub.id).length;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => setSelectedCategoryId(sub.id)}
                        className={`w-full pl-7 pr-3 py-1.5 rounded-lg text-left text-xs flex items-center justify-between cursor-pointer ${
                          selectedCategoryId === sub.id
                            ? 'bg-[#EFF6FF] text-[#2563EB]' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
                        }`}
                      >
                        <span className="truncate">└ {sub.name}</span>
                        <span className="tabular-nums text-[11px]">{subCount}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>

        {/* Product Grid / Table */}
        <div className="lg:col-span-9 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-0 sm:min-w-[220px]">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search SKU, barcode, PLU, or product name..."
                className="w-full h-9 pl-9 pr-3 rounded-lg bg-white border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]/40"
              />
            </div>
            <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
              {filteredProducts.length} product(s)
            </span>
          </div>

          {/* Mobile Product Cards (< md) */}
          <div className="md:hidden p-3 space-y-2.5 bg-slate-50/50">
            {filteredProducts.length === 0 ? (
              <div className="py-10 px-4 text-center text-xs text-slate-500 bg-white rounded-xl border border-slate-200">
                No products match the current category or search filter.
              </div>
            ) : (
              filteredProducts.map((p) => {
                const markup = computeMarkupPercent(p.costPrice, p.retailPrice);
                const displayStock = p.isCombo
                  ? computeComboAvailableStock(p, products)
                  : p.stockQty;
                const lowStock = displayStock <= p.minStock;
                const activeBatchCount = productBatches.filter(
                  (b) => b.productId === p.id && b.status === 'active'
                ).length;

                return (
                  <div
                    key={p.id}
                    className="w-full max-w-full overflow-hidden bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs space-y-3"
                  >
                    {/* Top row: Avatar, Name, SKU, Barcode & Stock badge */}
                    <div className="flex items-start justify-between gap-2.5 min-w-0">
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <span
                          className="w-10 h-10 rounded-lg flex items-center justify-center text-xs font-bold text-slate-900 shrink-0"
                          style={{ backgroundColor: p.color }}
                        >
                          {p.name.slice(0, 2).toUpperCase()}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-semibold text-sm text-slate-900 break-words leading-snug">
                              {p.name}
                            </p>
                            {p.isCombo && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-700 shrink-0">
                                COMBO
                              </span>
                            )}
                          </div>
                          <div className="mt-1 text-[11px] font-mono text-slate-500 break-all tabular-nums">
                            {p.sku}
                            {p.plu ? ` · PLU ${p.plu}` : ''}
                          </div>
                          <div className="mt-0.5 text-[11px] font-mono text-slate-600 break-all tabular-nums">
                            {p.barcodes[0]?.code ? `BC: ${p.barcodes[0].code}` : 'No barcode'}
                            {p.barcodes.length > 1 && (
                              <span className="ml-1 text-[#2563EB] font-sans font-medium">
                                (+{p.barcodes.length - 1})
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-md border text-[11px] font-bold font-mono tabular-nums whitespace-nowrap ${
                            lowStock
                              ? 'bg-amber-50 border-amber-200 text-amber-700'
                              : 'bg-blue-50 border-blue-200 text-[#1D4ED8]'
                          }`}
                        >
                          {p.isWeighed ? displayStock.toFixed(1) : displayStock} {p.unit}
                        </span>
                        {activeBatchCount > 0 && (
                          <div className="mt-0.5 text-[10px] text-slate-500 whitespace-nowrap">
                            {activeBatchCount} batch(es)
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Middle row: Cost Price, Sale Price (and VIP if set) */}
                    <div className="grid grid-cols-2 gap-2 pt-2.5 border-t border-slate-100 text-xs">
                      <div className="p-2 rounded-lg bg-slate-50 border border-slate-200/80 min-w-0">
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                          {canViewCost ? 'Cost Price' : 'Wholesale'}
                        </div>
                        {canViewCost ? (
                          <div className="mt-0.5 font-mono font-bold text-slate-800 tabular-nums">
                            {formatMoney(p.costPrice)}
                            <span className="ml-1 text-[10px] font-semibold text-[#2563EB]">
                              +{markup.toFixed(0)}%
                            </span>
                          </div>
                        ) : (
                          <div className="mt-0.5 font-mono font-bold text-slate-800 tabular-nums">
                            {formatMoney(p.wholesalePrice)}
                          </div>
                        )}
                      </div>

                      <div className="p-2 rounded-lg bg-blue-50/50 border border-blue-200/70 min-w-0">
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-[#1D4ED8]">
                          Sale Price
                        </div>
                        <div className="mt-0.5 font-mono font-bold text-slate-900 tabular-nums">
                          {formatMoney(p.retailPrice)}
                        </div>
                        {p.vipPrice > 0 && (
                          <div className="text-[10px] font-mono text-sky-700 tabular-nums">
                            VIP {formatMoney(p.vipPrice)}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Bottom row: Full touch-friendly action buttons */}
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          if (onOpenBarcodePrinter) {
                            onOpenBarcodePrinter(p.id);
                          } else {
                            setActiveManagementModule('barcode-labels');
                          }
                        }}
                        className="min-h-[42px] px-2 rounded-lg bg-slate-50 active:bg-sky-50 border border-slate-200 text-sky-700 text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Tag className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Barcode</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (p.isCombo) {
                            setEditingCombo(p);
                            setComboBuilderOpen(true);
                          } else {
                            setEditingProduct(p);
                          }
                        }}
                        className="min-h-[42px] px-2 rounded-lg bg-[#EFF6FF] active:bg-blue-100 border border-[#2563EB]/25 text-[#1D4ED8] text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteProduct(p.id)}
                        className="min-h-[42px] px-2 rounded-lg bg-red-50 active:bg-red-100 border border-red-200 text-red-700 text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Delete</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Product Table (md+ unchanged) */}
          <div className="hidden md:block">
            <div className="w-full overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase text-[11px] border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3 text-left whitespace-nowrap">Product / SKU</th>
                    <th className="py-2.5 px-3 text-left whitespace-nowrap">Barcodes</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Retail / MRP</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Whl / VIP</th>
                    {canViewCost && <th className="py-2.5 px-3 text-right whitespace-nowrap">Cost / Markup</th>}
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Stock</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredProducts.map((p) => {
                    const markup = computeMarkupPercent(p.costPrice, p.retailPrice);
                    const displayStock = p.isCombo
                      ? computeComboAvailableStock(p, products)
                      : p.stockQty;
                    const lowStock = displayStock <= p.minStock;
                    const activeBatchCount = productBatches.filter(
                      (b) => b.productId === p.id && b.status === 'active'
                    ).length;

                    return (
                      <tr key={p.id} className="hover:bg-white/[0.03]">
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2.5">
                            <span
                              className="w-8 h-8 rounded-lg flex items-center justify-center text-[11px] font-bold text-slate-900 shrink-0"
                              style={{ backgroundColor: p.color }}
                            >
                              {p.name.slice(0, 2).toUpperCase()}
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <p className="font-semibold text-slate-900 truncate max-w-[200px]">
                                  {p.name}
                                </p>
                                {p.isCombo && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-700 shrink-0">
                                    COMBO · {p.comboItems?.length ?? 0}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                                {p.sku}
                                {p.plu ? ` · PLU ${p.plu}` : ''}
                                {p.clearanceDiscountPercent ? (
                                  <span className="ml-1.5 text-amber-700 font-sans font-semibold">
                                    (-{p.clearanceDiscountPercent}% CLR)
                                  </span>
                                ) : null}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-700 tabular-nums whitespace-nowrap">
                          <div>{p.barcodes[0]?.code ?? '—'}</div>
                          {p.barcodes.length > 1 && (
                            <div className="text-[10px] text-[#2563EB]">
                              +{p.barcodes.length - 1} pack barcode(s)
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                          <div className="font-bold text-slate-900">{formatMoney(p.retailPrice)}</div>
                          <div className="text-[10px] text-slate-500">
                            MRP {formatMoney(p.mrp)}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-slate-700 whitespace-nowrap">
                          <div>{formatMoney(p.wholesalePrice)}</div>
                          <div className="text-[10px] text-sky-700">VIP {formatMoney(p.vipPrice)}</div>
                        </td>
                        {canViewCost && (
                          <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                            <div className="text-slate-800">{formatMoney(p.costPrice)}</div>
                            <div className="text-[10px] text-[#2563EB]">
                              +{markup.toFixed(0)}%
                            </div>
                          </td>
                        )}
                        <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                          <div
                            className={`font-bold ${
                              lowStock ? 'text-amber-700' : 'text-[#2563EB]'
                            }`}
                          >
                            {p.isWeighed ? displayStock.toFixed(1) : displayStock} {p.unit}
                          </div>
                          {p.isCombo && (
                            <div className="text-[10px] text-emerald-700">from child stock</div>
                          )}
                          {activeBatchCount > 0 && (
                            <div className="text-[10px] text-slate-500">
                              {activeBatchCount} batch(es)
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                if (onOpenBarcodePrinter) {
                                  onOpenBarcodePrinter(p.id);
                                } else {
                                  setActiveManagementModule('barcode-labels');
                                }
                              }}
                              title="Open Barcode Printing Screen"
                              className="p-1.5 rounded-md bg-slate-100 hover:bg-sky-50 text-sky-700 cursor-pointer"
                            >
                              <Tag className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (p.isCombo) {
                                  setEditingCombo(p);
                                  setComboBuilderOpen(true);
                                } else {
                                  setEditingProduct(p);
                                }
                              }}
                              title={p.isCombo ? 'Edit Combo Bundle' : 'Edit Product (5 Tabs)'}
                              className="p-1.5 rounded-md bg-slate-100 hover:bg-[#1D4ED8]/20 text-[#2563EB] cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteProduct(p.id)}
                              title="Delete Product"
                              className="p-1.5 rounded-md bg-slate-100 hover:bg-red-50 text-red-700 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredProducts.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-500">
                        No products match the current category or search filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {/* 5-Tab Product Editor Modal */}
      {editingProduct && (
        <ProductEditorModal
          product={editingProduct}
          categories={categories}
          batches={productBatches.filter((b) => b.productId === editingProduct.id)}
          onSave={async (updated, newBatches) => {
            await saveProduct(updated);
            for (const batch of newBatches) {
              await saveBatch(batch);
            }
            setEditingProduct(null);
          }}
          onClose={() => setEditingProduct(null)}
        />
      )}

      {/* Combo Builder Modal */}
      {comboBuilderOpen && (
        <ComboBuilderModal
          products={products}
          categories={categories}
          initialCombo={editingCombo}
          defaultCategoryId={
            selectedCategoryId === 'all'
              ? categories[0]?.id ?? 'cat-groceries'
              : selectedCategoryId
          }
          onSave={async (comboProduct) => {
            await saveProduct(comboProduct);
            setComboBuilderOpen(false);
            setEditingCombo(null);
            showToast(
              'success',
              `${editingCombo ? 'Updated' : 'Created'} combo "${comboProduct.name}" (${comboProduct.barcodes[0]?.code ?? ''})`
            );
          }}
          onClose={() => {
            setComboBuilderOpen(false);
            setEditingCombo(null);
          }}
        />
      )}

      {/* Grafino AI 2.0 Bulk Import Modal */}
      {aiImportOpen && (
        <AIBulkImportModal mode="products" onClose={() => setAiImportOpen(false)} />
      )}

      {/* Grafino AI 2.0 Catalog Health Check Drawer */}
      <GrafinoAIAdvisorPanel
        open={aiHealthOpen}
        initialTab="health"
        onClose={() => setAiHealthOpen(false)}
      />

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
