import React, { useMemo, useState } from 'react';
import {
  Apple,
  ChevronRight,
  CupSoda,
  FolderOpen,
  LayoutGrid,
  List,
  Milk,
  Package,
  Plus,
  Scale,
  Tag,
  Wheat,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import type { Category, Product } from '../../types/pos';
import { formatMoney, getProductPriceForTier } from '../../utils/posEngine';

interface ProductCatalogPanelProps {
  searchQuery: string;
  onSelectWeighedProduct: (product: Product) => void;
}

const CATEGORY_ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  Apple,
  Milk,
  Wheat,
  CupSoda,
  Tag,
};

export const ProductCatalogPanel: React.FC<ProductCatalogPanelProps> = ({
  searchQuery,
  onSelectWeighedProduct,
}) => {
  const {
    categories,
    products,
    cartTotals,
    catalogViewMode,
    setCatalogViewMode,
    addProductToCart,
    priceTier,
  } = usePOS();

  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(0);
  const [tappedProductId, setTappedProductId] = useState<string | null>(null);

  const activeProducts = useMemo(() => products.filter((p) => p.active), [products]);

  const cartQtyByProductId = useMemo(() => {
    const map = new Map<string, number>();
    for (const line of cartTotals.lines) {
      map.set(line.productId, (map.get(line.productId) ?? 0) + line.quantity);
    }
    return map;
  }, [cartTotals.lines]);

  const selectedCategory: Category | null = useMemo(
    () => categories.find((c) => c.id === selectedCategoryId) ?? null,
    [categories, selectedCategoryId]
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeProducts.filter((p) => {
      if (selectedCategoryId && p.categoryId !== selectedCategoryId) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.plu && p.plu.includes(q)) ||
        p.barcodes.some((b) => b.code.toLowerCase().includes(q))
      );
    });
  }, [activeProducts, selectedCategoryId, searchQuery]);

  const productCountByCategory = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of activeProducts) {
      counts.set(p.categoryId, (counts.get(p.categoryId) ?? 0) + 1);
    }
    return counts;
  }, [activeProducts]);

  const handleProductClick = (product: Product) => {
    setTappedProductId(product.id);
    window.setTimeout(() => {
      setTappedProductId((prev) => (prev === product.id ? null : prev));
    }, 180);
    if (product.isWeighed) {
      onSelectWeighedProduct(product);
    } else {
      addProductToCart(product, 1);
    }
  };

  const handleListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (filteredProducts.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) => Math.min(filteredProducts.length - 1, prev + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) => Math.max(0, prev - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredProducts[highlightedIndex];
      if (target) handleProductClick(target);
    }
  };

  return (
    <section
      aria-label="Product Catalog"
      className="flex flex-col h-full min-h-0 bg-[#F4F6F9] select-none"
    >
      {/* Desktop Catalog Sub-Header: Category Breadcrumb & View Mode Switch */}
      <div className="hidden lg:flex px-4 py-2.5 border-b border-slate-200 items-center justify-between gap-3 shrink-0 bg-white">
        <div className="flex items-center gap-1.5 text-sm min-w-0">
          <button
            type="button"
            onClick={() => setSelectedCategoryId(null)}
            className={`font-display font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              selectedCategoryId === null
                ? 'text-slate-900'
                : 'text-slate-500 hover:text-[#2563EB]'
            }`}
          >
            All Categories
          </button>
          {selectedCategory && (
            <>
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              <span className="font-display font-semibold text-[#2563EB] truncate">
                {selectedCategory.name}
              </span>
            </>
          )}
          <span className="ml-2 text-xs text-slate-500 tabular-nums whitespace-nowrap">
            ({filteredProducts.length} items)
          </span>
        </div>

        {/* Toggle: Visual Touch Grid vs Compact Keyboard List */}
        <div
          className="flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200 shrink-0"
          role="group"
          aria-label="Catalog display mode"
        >
          <button
            type="button"
            onClick={() => setCatalogViewMode('grid')}
            aria-pressed={catalogViewMode === 'grid'}
            className={`px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
              catalogViewMode === 'grid'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>Visual Grid</span>
          </button>
          <button
            type="button"
            onClick={() => setCatalogViewMode('list')}
            aria-pressed={catalogViewMode === 'list'}
            className={`px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
              catalogViewMode === 'list'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            <span>Compact List</span>
          </button>
        </div>
      </div>

      {/* Mobile / Tablet (< lg) Horizontally Scrollable Category Pills */}
      <div
        className="lg:hidden shrink-0 bg-white border-b border-slate-200 px-3 py-2 flex items-center gap-2 overflow-x-auto no-scrollbar"
        aria-label="Product Categories"
      >
        <button
          type="button"
          onClick={() => setSelectedCategoryId(null)}
          aria-pressed={selectedCategoryId === null}
          className={`shrink-0 px-3.5 py-2 rounded-full border text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer ${
            selectedCategoryId === null
              ? 'bg-[#2563EB] border-[#2563EB] text-white shadow-xs'
              : 'bg-slate-50 border-slate-200 text-slate-700 active:bg-slate-100'
          }`}
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span>All</span>
          <span
            className={`font-mono tabular-nums text-[11px] ${
              selectedCategoryId === null ? 'text-blue-100' : 'text-slate-400'
            }`}
          >
            {activeProducts.length}
          </span>
        </button>

        {categories.map((cat) => {
          const Icon = CATEGORY_ICON_MAP[cat.icon] ?? Package;
          const isSelected = selectedCategoryId === cat.id;
          const count = productCountByCategory.get(cat.id) ?? 0;

          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategoryId(isSelected ? null : cat.id)}
              aria-pressed={isSelected}
              className={`shrink-0 px-3.5 py-2 rounded-full border text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer ${
                isSelected
                  ? 'bg-[#2563EB] border-[#2563EB] text-white shadow-xs'
                  : 'bg-white border-slate-200 text-slate-700 active:bg-slate-50'
              }`}
            >
              <span style={{ color: isSelected ? '#ffffff' : cat.color }}>
                <Icon className="w-3.5 h-3.5" />
              </span>
              <span className="whitespace-nowrap">{cat.name}</span>
              <span
                className={`font-mono tabular-nums text-[11px] ${
                  isSelected ? 'text-blue-100' : 'text-slate-400'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Desktop (lg+) Pinned Colored Category Folder Tiles */}
      <div className="hidden lg:block shrink-0 px-4 py-3 border-b border-slate-200 bg-slate-50/80">
        <div
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5"
          aria-label="Product Categories"
        >
          <button
            type="button"
            onClick={() => setSelectedCategoryId(null)}
            aria-pressed={selectedCategoryId === null}
            className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
              selectedCategoryId === null
                ? 'bg-[#EFF6FF] border-[#2563EB] text-slate-900 shadow-2xs'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            <div className="flex items-center justify-between">
              <FolderOpen className="w-4 h-4 text-[#2563EB]" />
              <span className="font-mono tabular-nums text-[11px] text-slate-500">
                {activeProducts.length}
              </span>
            </div>
            <div className="mt-1.5 font-display text-xs font-semibold truncate">All Items</div>
          </button>

          {categories.map((cat) => {
            const Icon = CATEGORY_ICON_MAP[cat.icon] ?? Package;
            const isSelected = selectedCategoryId === cat.id;
            const count = productCountByCategory.get(cat.id) ?? 0;

            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategoryId(isSelected ? null : cat.id)}
                aria-pressed={isSelected}
                className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer relative overflow-hidden ${
                  isSelected
                    ? 'bg-[#EFF6FF] border-[#2563EB] text-slate-900 shadow-2xs'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-0 h-1"
                  style={{ backgroundColor: cat.color }}
                />
                <div className="flex items-center justify-between pt-0.5">
                  <span style={{ color: cat.color }}>
                    <Icon className="w-4 h-4" />
                  </span>
                  <span className="font-mono tabular-nums text-[11px] text-slate-500">{count}</span>
                </div>
                <div className="mt-1.5 font-display text-xs font-semibold truncate">{cat.name}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Scrollable Catalog Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 pb-24 lg:p-4">
        {filteredProducts.length === 0 ? (
          <div className="py-16 text-center bg-white border border-slate-200 rounded-xl">
            <Package className="w-9 h-9 text-slate-400 mx-auto" />
            <p className="mt-3 font-display text-sm font-semibold text-slate-900">
              No matching products found
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Try clearing your search filter or switching categories.
            </p>
            {selectedCategoryId && (
              <button
                type="button"
                onClick={() => setSelectedCategoryId(null)}
                className="mt-4 px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Show All Categories
              </button>
            )}
          </div>
        ) : (
          <>
            {/* VISUAL TOUCH GRID (always shown below lg, or when grid mode is active on lg+) */}
            <div
              className={`${
                catalogViewMode === 'grid' ? 'grid' : 'grid lg:hidden'
              } grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5 lg:gap-3`}
              data-testid="product-grid"
            >
              {filteredProducts.map((product) => {
                const unitPrice = getProductPriceForTier(product, priceTier);
                const isLowStock = product.stock <= product.minStock;
                const cartonOption = product.barcodes.find((b) => b.packMultiplier > 1);
                const cat = categories.find((c) => c.id === product.categoryId);
                const Icon = (cat && CATEGORY_ICON_MAP[cat.icon]) || Package;
                const inCartQty = cartQtyByProductId.get(product.id) ?? 0;
                const isTapped = tappedProductId === product.id;

                return (
                  <div
                    key={product.id}
                    className={`relative bg-white border rounded-lg overflow-hidden flex flex-col transition-all shadow-2xs ${
                      isTapped
                        ? 'scale-[0.97] border-[#2563EB] ring-2 ring-[#2563EB]/25 bg-[#EFF6FF]'
                        : inCartQty > 0
                          ? 'border-[#2563EB]/50'
                          : 'border-slate-200 hover:border-[#2563EB]'
                    }`}
                  >
                    {inCartQty > 0 && (
                      <span className="lg:hidden absolute top-2 right-2 z-10 min-w-[22px] h-[22px] px-1.5 rounded-full bg-[#2563EB] text-white text-[11px] font-bold font-mono tabular-nums flex items-center justify-center shadow-xs pointer-events-none">
                        {product.isWeighed ? inCartQty.toFixed(1) : inCartQty}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleProductClick(product)}
                      aria-label={`Add ${product.name} at ${formatMoney(unitPrice)}${product.isWeighed ? ' per kg' : ''}`}
                      className="p-3 lg:p-3.5 text-left flex-1 flex flex-col justify-between cursor-pointer hover:bg-[#F8FAFC] active:bg-[#EFF6FF] active:scale-[0.98] transition-all"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-2 lg:mb-2.5">
                          <div
                            className="w-8 h-8 rounded-md flex items-center justify-center shrink-0"
                            style={{
                              backgroundColor: `${product.color}18`,
                              color: product.color,
                            }}
                          >
                            {product.isWeighed ? (
                              <Scale className="w-4 h-4" />
                            ) : (
                              <Icon className="w-4 h-4" />
                            )}
                          </div>
                          <div
                            className={`text-right font-mono tabular-nums text-[11px] leading-tight ${
                              inCartQty > 0 ? 'pr-6 lg:pr-0' : ''
                            }`}
                          >
                            <div className={isLowStock ? 'text-amber-600 font-semibold' : 'text-slate-500'}>
                              {product.stock} {product.unit}
                            </div>
                            {product.isWeighed && (
                              <div className="text-[#2563EB] font-semibold">
                                kg · PLU {product.plu}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="font-display text-sm font-semibold text-slate-900 leading-snug line-clamp-2 min-h-[2.5rem]">
                          {product.name}
                        </div>
                      </div>

                      <div className="mt-2.5 lg:mt-3 pt-2 lg:pt-2.5 border-t border-slate-100 flex items-baseline justify-between gap-2">
                        <span className="font-mono tabular-nums text-sm lg:text-base font-bold text-[#2563EB]">
                          {formatMoney(unitPrice)}
                          {product.isWeighed && (
                            <span className="text-[11px] font-normal text-slate-500">/kg</span>
                          )}
                        </span>
                        <span className="font-mono tabular-nums text-[10px] lg:text-[11px] text-slate-400 truncate">
                          {product.sku}
                        </span>
                      </div>
                    </button>

                    {cartonOption && (
                      <button
                        type="button"
                        onClick={() =>
                          addProductToCart(
                            product,
                            cartonOption.packMultiplier,
                            cartonOption.code,
                            cartonOption.label
                          )
                        }
                        aria-label={`Add ${product.name} ${cartonOption.label}`}
                        className="min-h-[40px] lg:min-h-0 lg:h-8 px-3 bg-slate-50 hover:bg-[#EFF6FF] active:bg-blue-100 border-t border-slate-200 text-[11px] font-semibold text-slate-700 hover:text-[#2563EB] flex items-center justify-between transition-colors cursor-pointer"
                      >
                        <span className="truncate">+ {cartonOption.label}</span>
                        <span className="font-mono tabular-nums text-slate-500 shrink-0 ml-1">
                          {formatMoney(unitPrice * cartonOption.packMultiplier)}
                        </span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {catalogViewMode === 'list' && (
              /* COMPACT KEYBOARD LIST (Desktop lg+) */
              <div
                tabIndex={0}
                onKeyDown={handleListKeyDown}
                data-testid="product-list"
                className="hidden lg:block bg-white border border-slate-200 rounded-lg overflow-hidden focus:outline-none focus:ring-2 focus:ring-[#2563EB]/25"
              >
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-2.5 px-3">SKU / PLU</th>
                  <th className="py-2.5 px-3">Product Name</th>
                  <th className="py-2.5 px-3">Barcode</th>
                  <th className="py-2.5 px-3 text-right">Stock</th>
                  <th className="py-2.5 px-3 text-right">
                    {priceTier === 'wholesale' ? 'Wholesale' : priceTier === 'vip' ? 'VIP' : 'Retail'}
                  </th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredProducts.map((product, index) => {
                  const unitPrice = getProductPriceForTier(product, priceTier);
                  const isHighlighted = index === highlightedIndex;
                  const isLowStock = product.stock <= product.minStock;
                  const primaryBarcode = product.barcodes[0]?.code ?? '-';

                  return (
                    <tr
                      key={product.id}
                      onMouseEnter={() => setHighlightedIndex(index)}
                      className={`transition-colors ${
                        isHighlighted ? 'bg-[#EFF6FF]' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-2 px-3 font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                        {product.sku}
                        {product.isWeighed && product.plu && (
                          <span className="ml-1.5 text-[#2563EB] font-semibold">({product.plu})</span>
                        )}
                      </td>
                      <td className="py-2 px-3 font-medium text-slate-900">
                        <span>{product.name}</span>
                        {product.isWeighed && (
                          <span className="ml-2 text-xs text-[#2563EB] font-mono">kg</span>
                        )}
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-xs text-slate-500">
                        {primaryBarcode}
                      </td>
                      <td
                        className={`py-2 px-3 text-right font-mono tabular-nums text-xs whitespace-nowrap ${
                          isLowStock ? 'text-amber-600 font-semibold' : 'text-slate-600'
                        }`}
                      >
                        {product.stock} {product.unit}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-[#2563EB] whitespace-nowrap">
                        {formatMoney(unitPrice)}
                        {product.isWeighed ? '/kg' : ''}
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleProductClick(product)}
                          aria-label={`Add ${product.name} to cart`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold transition-colors cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
            )}
          </>
        )}
      </div>
    </section>
  );
};
