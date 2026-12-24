import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Asterisk,
  BadgePercent,
  Banknote,
  Barcode,
  BookOpen,
  Camera,
  CreditCard,
  FolderOpen,
  Hash,
  Inbox,
  Layers,
  Lock,
  Menu,
  Minus,
  Percent,
  Plus,
  RotateCcw,
  Scale,
  Search,
  ShoppingBasket,
  ShoppingCart,
  Tag,
  Trash2,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import type {
  ComputedLineItem,
  PaymentMethod,
  PriceTier,
  Product,
  ProductVariant,
  SaleTransaction,
} from '../../types/pos';
import {
  canAuthorizeRefund,
  canAuthorizeSupervisorAction,
  formatMoney,
  formatQuantity,
  roundWeight,
} from '../../utils/posEngine';
import { PaymentModal } from '../modals/PaymentModal';
import { HoldOrdersModal } from '../modals/HoldOrdersModal';
import { SupervisorPinModal } from '../modals/SupervisorPinModal';
import { DiscountModal } from '../modals/DiscountModal';
import { NumericKeypadModal } from '../modals/NumericKeypadModal';
import { CustomerModal } from '../modals/CustomerModal';
import { ProductSearchModal } from '../modals/ProductSearchModal';
import { CameraBarcodeScannerModal } from '../modals/CameraBarcodeScannerModal';
import { ProductCatalogPanel } from './ProductCatalogPanel';

type SearchMode = 'wildcard' | 'barcode' | 'sku' | 'name';

export const POSRegisterView: React.FC = () => {
  const {
    activeStore,
    activeRegister,
    activeCashier,
    syncStatus,
    products,
    customers,
    heldOrders,
    cartTotals,
    selectedLineId,
    setSelectedLineId,
    cartDiscount,
    priceTier,
    setPriceTier,
    attachedCustomer,
    pendingVariantProduct,
    setPendingVariantProduct,
    addProductToCart,
    scanBarcode,
    updateLineQuantity,
    incrementLine,
    removeLine,
    applyItemDiscount,
    applyCartDiscount,
    clearCart,
    voidCurrentOrder,
    triggerOpenCashDrawer,
    setDrawerOpen,
    setActiveView,
    setQuickReturnModalOpen,
    lockTerminal,
    showToast,
  } = usePOS();

  const udharOwingCount = useMemo(
    () => customers.filter((c) => c.isCustomer && (c.creditBalance || 0) > 0.005).length,
    [customers]
  );

  const scannerRef = useRef<HTMLInputElement | null>(null);
  const [searchMode, setSearchMode] = useState<SearchMode>('name');
  const [searchQuery, setSearchQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  // Modal states
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentInitialMethod, setPaymentInitialMethod] = useState<PaymentMethod>('cash');
  const [lastCompletedSale, setLastCompletedSale] = useState<SaleTransaction | null>(null);
  const [holdModalOpen, setHoldModalOpen] = useState(false);
  const [voidModalOpen, setVoidModalOpen] = useState(false);
  const [cartDiscountOpen, setCartDiscountOpen] = useState(false);
  const [itemDiscountTarget, setItemDiscountTarget] = useState<ComputedLineItem | null>(null);
  const [keypadLineTarget, setKeypadLineTarget] = useState<ComputedLineItem | null>(null);
  const [weighedProductTarget, setWeighedProductTarget] = useState<Product | null>(null);
  const [scalePickerOpen, setScalePickerOpen] = useState(false);
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [cameraScannerOpen, setCameraScannerOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  const requestLineQuantityOrRemove = useCallback(
    (line: ComputedLineItem, targetQty: number) => {
      const safeTarget = line.isWeighed
        ? roundWeight(Math.max(0, targetQty))
        : Math.max(0, Math.round(targetQty * 100) / 100);

      if (safeTarget <= 0) {
        removeLine(line.lineId);
      } else {
        updateLineQuantity(line.lineId, safeTarget);
      }
    },
    [removeLine, updateLineQuantity]
  );

  const selectedLine = useMemo(
    () =>
      cartTotals.lines.find((l) => l.lineId === selectedLineId) ??
      cartTotals.lines[0] ??
      null,
    [cartTotals.lines, selectedLineId]
  );

  const weighedProducts = useMemo(
    () => products.filter((p) => p.active && p.isWeighed),
    [products]
  );

  const quickFavoriteProducts = useMemo(
    () => products.filter((p) => p.active).slice(0, 6),
    [products]
  );

  const getTierPrice = (prod: Product) =>
    priceTier === 'wholesale'
      ? prod.wholesalePrice
      : priceTier === 'vip'
        ? prod.vipPrice
        : prod.retailPrice;

  // Live filtered quick-search suggestions
  const searchSuggestions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter((p) => {
        if (!p.active) return false;
        const variants = p.variants ?? [];
        if (searchMode === 'barcode') {
          return (
            p.barcodes.some((b) => b.code.toLowerCase().includes(q)) ||
            variants.some((v) => (v.barcode ?? '').toLowerCase().includes(q)) ||
            (p.plu ?? '').toLowerCase().includes(q)
          );
        }
        if (searchMode === 'sku') {
          return (
            p.sku.toLowerCase().includes(q) ||
            variants.some((v) => (v.sku ?? '').toLowerCase().includes(q)) ||
            (p.plu ?? '').toLowerCase().includes(q)
          );
        }
        if (searchMode === 'name') {
          return (
            p.name.toLowerCase().includes(q) ||
            variants.some((v) => v.label.toLowerCase().includes(q))
          );
        }
        return (
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.plu ?? '').toLowerCase().includes(q) ||
          p.barcodes.some((b) => b.code.toLowerCase().includes(q)) ||
          variants.some(
            (v) =>
              v.label.toLowerCase().includes(q) ||
              (v.barcode ?? '').toLowerCase().includes(q) ||
              (v.sku ?? '').toLowerCase().includes(q)
          )
        );
      })
      .slice(0, 8);
  }, [products, searchQuery, searchMode]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [searchSuggestions]);

  const anyModalOpen =
    searchModalOpen ||
    paymentOpen ||
    holdModalOpen ||
    voidModalOpen ||
    cartDiscountOpen ||
    Boolean(itemDiscountTarget) ||
    Boolean(keypadLineTarget) ||
    Boolean(weighedProductTarget) ||
    Boolean(pendingVariantProduct) ||
    scalePickerOpen ||
    customerModalOpen ||
    cameraScannerOpen;

  const refocusScanner = () => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) return;
    window.setTimeout(() => scannerRef.current?.focus(), 60);
  };

  const openPaymentWithMethod = (method: PaymentMethod) => {
    if (cartTotals.lines.length === 0) {
      showToast('info', 'Add products to the receipt before taking payment.');
      return;
    }
    setLastCompletedSale(null);
    setPaymentInitialMethod(method);
    setPaymentOpen(true);
  };

  const handleDeleteSelected = () => {
    if (!selectedLine) return;
    requestLineQuantityOrRemove(selectedLine, 0);
  };

  const handleOpenQuantity = () => {
    if (!selectedLine) {
      showToast('info', 'Select a line item first to edit quantity.');
      return;
    }
    setKeypadLineTarget(selectedLine);
  };

  const handleOpenDiscount = () => {
    if (cartTotals.lines.length === 0) {
      showToast('info', 'Add items to receipt before applying a discount.');
      return;
    }
    if (selectedLine) {
      setItemDiscountTarget(selectedLine);
    } else {
      setCartDiscountOpen(true);
    }
  };

  const handleNewSale = () => {
    if (cartTotals.lines.length === 0) {
      refocusScanner();
      return;
    }
    if (activeCashier && canAuthorizeSupervisorAction(activeCashier)) {
      clearCart();
      showToast('info', 'Started a fresh sale');
      refocusScanner();
    } else {
      setVoidModalOpen(true);
    }
  };

  const handleVoidOrder = () => {
    if (cartTotals.lines.length === 0) {
      showToast('info', 'Receipt is already empty.');
      return;
    }
    setVoidModalOpen(true);
  };

  const handleRefundClick = () => {
    if (activeCashier && !canAuthorizeRefund(activeCashier)) {
      showToast(
        'warning',
        'Refunds require Supervisor approval: opening Refund lookup with PIN check.'
      );
    }
    setQuickReturnModalOpen(true);
  };

  const selectQuickProduct = (prod: Product) => {
    if (prod.isWeighed) {
      setWeighedProductTarget(prod);
    } else if (Array.isArray(prod.variants) && prod.variants.length > 0) {
      setPendingVariantProduct(prod);
    } else {
      addProductToCart(prod, 1, prod.barcodes[0]?.code);
    }
  };

  const handleSelectVariant = (variant: ProductVariant) => {
    if (!pendingVariantProduct) return;
    addProductToCart(pendingVariantProduct, 1, variant.barcode, undefined, 1, variant);
    showToast('success', `Added ${pendingVariantProduct.name} (${variant.label})`);
    setPendingVariantProduct(null);
    refocusScanner();
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      if (searchSuggestions.length > 0) {
        e.preventDefault();
        setDropdownOpen(true);
        setHighlightedIndex((prev) => (prev + 1) % searchSuggestions.length);
      }
    } else if (e.key === 'ArrowUp') {
      if (searchSuggestions.length > 0) {
        e.preventDefault();
        setDropdownOpen(true);
        setHighlightedIndex((prev) =>
          (prev - 1 + searchSuggestions.length) % searchSuggestions.length
        );
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setSearchQuery('');
      setDropdownOpen(false);
      setHighlightedIndex(0);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = searchQuery.trim();
    if (!raw) return;

    const scanRes = scanBarcode(raw);
    if (scanRes.ok) {
      setSearchQuery('');
      setDropdownOpen(false);
      setHighlightedIndex(0);
      return;
    }

    if (searchSuggestions.length > 0) {
      const target = searchSuggestions[highlightedIndex] ?? searchSuggestions[0];
      selectQuickProduct(target);
      setSearchQuery('');
      setDropdownOpen(false);
      setHighlightedIndex(0);
      return;
    }

    showToast('warning', scanRes.message);
  };

  // Global Aronium Standard Function Key Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (anyModalOpen) return;

      if (e.key === 'F2') {
        e.preventDefault();
        if (cartTotals.lines.length > 0) setCartDiscountOpen(true);
      } else if (e.key === 'F3') {
        e.preventDefault();
        setSearchModalOpen(true);
      } else if (e.key === 'F4') {
        e.preventDefault();
        if (selectedLine) setKeypadLineTarget(selectedLine);
      } else if (e.key === 'F7') {
        e.preventDefault();
        setHoldModalOpen(true);
      } else if (e.key === 'F8') {
        e.preventDefault();
        if (cartTotals.lines.length > 0) {
          if (activeCashier && canAuthorizeSupervisorAction(activeCashier)) {
            clearCart();
            showToast('info', 'Started a fresh sale');
          } else {
            setVoidModalOpen(true);
          }
        }
      } else if (e.key === 'F9') {
        e.preventDefault();
        setHoldModalOpen(true);
      } else if (e.key === 'F10') {
        e.preventDefault();
        if (cartTotals.lines.length > 0) {
          setLastCompletedSale(null);
          setPaymentInitialMethod('cash');
          setPaymentOpen(true);
        }
      } else if (e.key === 'F12') {
        e.preventDefault();
        if (cartTotals.lines.length > 0) {
          setLastCompletedSale(null);
          setPaymentInitialMethod('cash');
          setPaymentOpen(true);
        }
      } else if (e.key === 'Delete') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && selectedLine) {
          e.preventDefault();
          requestLineQuantityOrRemove(selectedLine, 0);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    anyModalOpen,
    cartTotals.lines.length,
    selectedLine,
    activeCashier,
    clearCart,
    requestLineQuantityOrRemove,
    showToast,
  ]);

  const searchPlaceholder = {
    wildcard: 'Search products by name, barcode, SKU or PLU...',
    barcode: 'Scan barcode or EAN-13 scale code (20/21)...',
    sku: 'Search products by SKU or 5-digit PLU code...',
    name: 'Search products by name',
  }[searchMode];

  const syncMeta = {
    synced: {
      label: 'Synced',
      dotClass: 'bg-emerald-500',
      pillClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    },
    syncing: {
      label: 'Syncing',
      dotClass: 'bg-sky-500',
      pillClass: 'bg-sky-50 text-sky-700 border-sky-200',
    },
    offline: {
      label: 'Offline',
      dotClass: 'bg-amber-500',
      pillClass: 'bg-amber-50 text-amber-700 border-amber-200',
    },
    demo: {
      label: 'Local',
      dotClass: 'bg-slate-400',
      pillClass: 'bg-slate-100 text-slate-600 border-slate-200',
    },
  }[syncStatus];

  return (
    <div className="h-[100dvh] lg:h-screen flex flex-col bg-[#F4F6F9] text-[#0F172A] overflow-hidden select-none">
      {/* Top Search & Mode Strip (Aronium Standard Top Bar on Desktop, Compact Single Row below lg) */}
      <header className="safe-top min-h-[56px] lg:min-h-0 lg:h-12 bg-white border-b border-slate-200 px-2 lg:px-3 flex items-center gap-1.5 lg:gap-2 shrink-0 z-20">
        {/* Mobile/Tablet Menu Button (< lg) */}
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="Open Grafino POS Menu"
          className="lg:hidden h-11 w-11 rounded-lg bg-slate-50 active:bg-[#EFF6FF] border border-slate-200 flex items-center justify-center text-slate-700 shrink-0 cursor-pointer"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* Desktop 4 Search Mode Toggles (*, Barcode, #, Tag) */}
        <div className="hidden lg:flex items-center gap-0.5 pr-2 border-r border-slate-200 shrink-0">
          {(
            [
              { id: 'wildcard', icon: Asterisk, label: 'All fields (*)' },
              { id: 'barcode', icon: Barcode, label: 'Barcode scan' },
              { id: 'sku', icon: Hash, label: 'SKU / PLU code (#)' },
              { id: 'name', icon: Tag, label: 'Product name' },
            ] as const
          ).map(({ id, icon: Icon, label }) => {
            const active = searchMode === id;
            return (
              <button
                key={id}
                type="button"
                title={label}
                aria-label={label}
                onClick={() => {
                  setSearchMode(id);
                  refocusScanner();
                }}
                className={`w-8 h-8 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#EFF6FF] text-[#2563EB] font-semibold'
                    : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
                }`}
              >
                <Icon className="w-4 h-4" />
              </button>
            );
          })}
        </div>

        {/* Auto-Focused Search / Barcode Input (autoFocus disabled below 1024px so Android keyboard stays closed on load) */}
        <form onSubmit={handleSearchSubmit} className="relative flex-1 min-w-0 lg:max-w-2xl">
          <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={scannerRef}
            type="text"
            autoFocus={typeof window !== 'undefined' ? window.innerWidth >= 1024 : false}
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setDropdownOpen(true);
            }}
            onKeyDown={handleSearchKeyDown}
            onFocus={() => {
              if (searchQuery.trim()) setDropdownOpen(true);
            }}
            onBlur={() => {
              window.setTimeout(() => setDropdownOpen(false), 160);
            }}
            placeholder={searchPlaceholder}
            aria-label="Search products or scan barcode"
            className="w-full h-11 lg:h-9 pl-9 pr-8 rounded-lg lg:rounded-md bg-slate-50 lg:bg-transparent hover:bg-slate-50 focus:bg-white text-sm text-slate-900 placeholder:text-slate-400 border border-slate-200 lg:border-transparent focus:border-[#2563EB] focus:outline-none transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              data-touch-exempt="true"
              onClick={() => {
                setSearchQuery('');
                setDropdownOpen(false);
                setHighlightedIndex(0);
                refocusScanner();
              }}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Live Quick Search Dropdown */}
          {dropdownOpen && searchSuggestions.length > 0 && (
            <div className="absolute left-0 right-0 top-12 lg:top-10 bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden z-40">
              {searchSuggestions.map((prod, idx) => {
                const isHighlighted = idx === highlightedIndex;
                return (
                  <button
                    key={prod.id}
                    type="button"
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      selectQuickProduct(prod);
                      setSearchQuery('');
                      setDropdownOpen(false);
                      setHighlightedIndex(0);
                    }}
                    className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 border-b border-slate-100 last:border-b-0 cursor-pointer transition-colors ${
                      isHighlighted
                        ? 'bg-[#EFF6FF] ring-1 ring-inset ring-[#2563EB]/30'
                        : 'bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-sm font-medium text-slate-900 truncate">{prod.name}</span>
                        {prod.variants && prod.variants.length > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-[#EFF6FF] border border-[#2563EB]/30 text-[10px] font-bold text-[#2563EB] shrink-0">
                            {prod.variants.length} variants
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        SKU: {prod.sku}
                        {prod.plu ? ` · PLU ${prod.plu}` : ''} · Stock: {prod.stockQty} {prod.unit}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-sm font-bold text-[#2563EB] tabular-nums">
                        {formatMoney(getTierPrice(prod))}
                      </div>
                      {prod.isWeighed && (
                        <div className="text-[10px] text-amber-600 font-semibold">Weighed / kg</div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </form>

        {/* Phone Camera Barcode Scan Trigger */}
        <button
          type="button"
          onClick={() => setCameraScannerOpen(true)}
          title="Scan barcode with camera"
          aria-label="Scan barcode with camera"
          className="h-11 w-11 lg:h-9 lg:w-9 rounded-lg lg:rounded-md bg-[#EFF6FF] hover:bg-blue-100 active:bg-blue-200 border border-blue-200 text-[#2563EB] flex items-center justify-center transition-colors cursor-pointer shrink-0"
        >
          <Camera className="w-5 h-5 lg:w-4 lg:h-4" />
        </button>

        {/* Desktop Right Header: Store, Register, Cashier, Live Sync Pill, and Menu Button */}
        <div className="hidden lg:flex ml-auto items-center gap-2.5 shrink-0">
          <div className="hidden lg:flex items-center gap-2 text-xs text-slate-500 whitespace-nowrap">
            <span className="font-semibold text-slate-800 max-w-[180px] truncate">
              {activeStore.name}
            </span>
            <span className="text-slate-300">·</span>
            <span>{activeRegister.name}</span>
            <span className="text-slate-300">·</span>
            <span className="text-slate-700 font-medium">
              {activeCashier?.name ?? 'Cashier'}{' '}
              <span className="text-[#2563EB] uppercase text-[10px] font-bold">
                ({activeCashier?.role ?? 'cashier'})
              </span>
            </span>
          </div>

          <span
            title={`Data sync status: ${syncMeta.label}`}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold whitespace-nowrap shrink-0 ${syncMeta.pillClass}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${syncMeta.dotClass}`} />
            <span>{syncMeta.label}</span>
          </span>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open Grafino POS Menu"
            className="h-8 px-2.5 rounded-md bg-white hover:bg-[#EFF6FF] border border-slate-200 hover:border-[#2563EB]/40 flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-[#2563EB] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Menu className="w-4 h-4" />
            <span>Menu</span>
          </button>
        </div>
      </header>

      {/* Mobile / Tablet (< lg) Product Grid + Sticky Bottom Cart Bar */}
      <div className="flex lg:hidden flex-1 min-h-0 flex-col overflow-hidden relative pb-24">
        <ProductCatalogPanel
          searchQuery={searchQuery}
          onSelectWeighedProduct={(prod) => setWeighedProductTarget(prod)}
        />

        {/* Sticky Bottom Cart Bar with Safe-Area Bottom Padding */}
        <div className="fixed inset-x-0 bottom-0 z-30 lg:hidden bg-white border-t border-slate-200 shadow-[0_-4px_20px_rgba(15,23,42,0.1)] px-3 pt-2.5 pb-safe flex items-center justify-between gap-3">
          <div className="min-w-0 flex items-center gap-2.5">
            <div className="w-11 h-11 rounded-xl bg-[#EFF6FF] border border-blue-200 text-[#2563EB] flex flex-col items-center justify-center shrink-0">
              <ShoppingCart className="w-4 h-4" />
              <span className="text-[10px] font-bold font-mono tabular-nums leading-none mt-0.5">
                {cartTotals.itemCount}
              </span>
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-slate-500 truncate">
                {cartTotals.itemCount} {cartTotals.itemCount === 1 ? 'item' : 'items'}
                {attachedCustomer ? ` · ${attachedCustomer.name.split(' ')[0]}` : ''}
              </div>
              <div className="font-display font-bold text-lg text-slate-900 tabular-nums leading-tight truncate">
                {formatMoney(cartTotals.grandTotal)}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setMobileCartOpen(true)}
            className="min-h-[48px] px-4 rounded-xl bg-[#16A34A] active:bg-[#15803D] text-white font-display font-bold text-sm flex items-center gap-2 shadow-sm shrink-0 cursor-pointer transition-transform active:scale-[0.98]"
          >
            <span>View Cart / Pay</span>
          </button>
        </div>
      </div>

      {/* Full-Screen Mobile Cart Sheet (< lg) */}
      {mobileCartOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden bg-[#F4F6F9] flex flex-col h-[100dvh]"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile Cart"
        >
          {/* Sticky Cart Header */}
          <div className="safe-top bg-white border-b border-slate-200 px-3 py-2 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMobileCartOpen(false)}
              className="px-3 py-2 rounded-lg bg-slate-100 active:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Products</span>
            </button>

            <div className="font-display font-bold text-sm text-slate-900 tabular-nums">
              Cart ({cartTotals.itemCount})
            </div>

            <button
              type="button"
              onClick={handleVoidOrder}
              disabled={cartTotals.lines.length === 0}
              aria-label="Void order"
              className="px-2.5 py-2 rounded-lg bg-red-50 active:bg-red-100 disabled:opacity-40 text-[#DC2626] text-xs font-bold flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>Void</span>
            </button>
          </div>

          {/* Quick Order Action Bar: Customer, Discount, Hold Order, Scale */}
          <div className="bg-white border-b border-slate-200 px-3 py-2 grid grid-cols-4 gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setCustomerModalOpen(true)}
              className={`rounded-lg border px-1.5 py-2 flex flex-col items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer ${
                attachedCustomer
                  ? 'bg-[#EFF6FF] border-[#2563EB]/40 text-[#1D4ED8]'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              <User className="w-4 h-4" />
              <span className="truncate max-w-full">
                {attachedCustomer ? attachedCustomer.name.split(' ')[0] : 'Customer'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (cartTotals.lines.length > 0) setCartDiscountOpen(true);
                else showToast('info', 'Add items before applying a discount.');
              }}
              className={`rounded-lg border px-1.5 py-2 flex flex-col items-center justify-center gap-1 text-[11px] font-semibold cursor-pointer ${
                cartDiscount
                  ? 'bg-amber-50 border-amber-300 text-amber-800'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              <Percent className="w-4 h-4" />
              <span>Discount</span>
            </button>

            <button
              type="button"
              onClick={() => setHoldModalOpen(true)}
              className="relative rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-2 flex flex-col items-center justify-center gap-1 text-[11px] font-semibold text-slate-700 cursor-pointer"
            >
              {heldOrders.length > 0 && (
                <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                  {heldOrders.length}
                </span>
              )}
              <FolderOpen className="w-4 h-4 text-amber-600" />
              <span>Hold Order</span>
            </button>

            <button
              type="button"
              onClick={() => setScalePickerOpen(true)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-2 flex flex-col items-center justify-center gap-1 text-[11px] font-semibold text-slate-700 cursor-pointer"
            >
              <Scale className="w-4 h-4 text-[#2563EB]" />
              <span>Scale</span>
            </button>
          </div>

          {/* Scrollable Cart Items */}
          <div className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-2.5">
            {cartTotals.lines.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-6 py-12 bg-white rounded-xl border border-slate-200">
                <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mb-3">
                  <ShoppingBasket className="w-6 h-6" />
                </div>
                <h2 className="font-display font-bold text-lg text-slate-800">Cart is empty</h2>
                <p className="mt-1 text-xs text-slate-500">
                  Tap products or scan barcodes to add items to this receipt.
                </p>
                <button
                  type="button"
                  onClick={() => setMobileCartOpen(false)}
                  className="mt-4 px-5 py-2.5 rounded-xl bg-[#2563EB] text-white font-semibold text-sm cursor-pointer"
                >
                  Back to Products
                </button>
              </div>
            ) : (
              cartTotals.lines.map((line) => (
                <div
                  key={line.lineId}
                  onClick={() => setSelectedLineId(line.lineId)}
                  className="bg-white rounded-xl border border-slate-200 p-3 shadow-2xs space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-display font-semibold text-sm text-slate-900 leading-snug">
                        {line.name}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                        <span className="font-mono">{formatMoney(line.unitPrice)}</span>
                        {line.packLabel && (
                          <span className="text-[#2563EB] font-medium">· {line.packLabel}</span>
                        )}
                        {line.discount && (
                          <span className="text-amber-700 font-semibold">
                            · Disc:{' '}
                            {line.discount.type === 'percent'
                              ? `${line.discount.value}%`
                              : formatMoney(line.discount.value)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setItemDiscountTarget(line);
                        }}
                        aria-label={`Discount ${line.name}`}
                        className="w-11 h-11 rounded-lg bg-slate-50 active:bg-amber-50 border border-slate-200 flex items-center justify-center text-slate-600 cursor-pointer"
                      >
                        <BadgePercent className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          requestLineQuantityOrRemove(line, 0);
                        }}
                        aria-label={`Remove ${line.name}`}
                        className="w-11 h-11 rounded-lg bg-red-50 active:bg-red-100 border border-red-200 flex items-center justify-center text-[#DC2626] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const step = line.isWeighed ? 0.25 : 1;
                          requestLineQuantityOrRemove(line, line.quantity - step);
                        }}
                        aria-label={`Decrease ${line.name}`}
                        className="w-11 h-11 rounded-lg border border-slate-200 bg-slate-50 active:bg-slate-200 flex items-center justify-center text-slate-800 cursor-pointer"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setKeypadLineTarget(line);
                        }}
                        className="min-w-[3.75rem] h-11 px-2.5 rounded-lg border border-slate-200 bg-white font-mono font-bold text-sm text-slate-900 tabular-nums cursor-pointer"
                      >
                        {formatQuantity(line.quantity, line.isWeighed, line.unit)}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          incrementLine(line.lineId, 1);
                        }}
                        aria-label={`Increase ${line.name}`}
                        className="w-11 h-11 rounded-lg border border-slate-200 bg-slate-50 active:bg-slate-200 flex items-center justify-center text-slate-800 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="font-mono font-bold text-base text-slate-900 tabular-nums">
                      {formatMoney(line.lineTotal)}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Sticky Bottom Checkout Bar */}
          <div className="bg-white border-t border-slate-200 px-4 pt-3 pb-safe shrink-0 space-y-2.5 shadow-[0_-4px_16px_rgba(15,23,42,0.06)]">
            <div className="space-y-1 text-xs">
              <div className="flex items-center justify-between text-slate-500">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">
                  {formatMoney(cartTotals.subtotalAfterItemDiscounts)}
                </span>
              </div>
              {cartTotals.cartDiscountAmount > 0 && (
                <div className="flex items-center justify-between text-amber-700 font-medium">
                  <span>Cart Discount</span>
                  <span className="font-mono tabular-nums">
                    -{formatMoney(cartTotals.cartDiscountAmount)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between text-slate-500">
                <span>Tax</span>
                <span className="font-mono tabular-nums">{formatMoney(cartTotals.taxTotal)}</span>
              </div>
              <div className="pt-1.5 border-t border-dashed border-slate-200 flex items-baseline justify-between">
                <span className="font-display font-bold text-base text-slate-900">Total</span>
                <span className="font-display font-bold text-2xl text-slate-900 tabular-nums">
                  {formatMoney(cartTotals.grandTotal)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                disabled={cartTotals.lines.length === 0}
                onClick={() => openPaymentWithMethod('card')}
                className="min-h-[42px] rounded-lg border border-slate-200 bg-slate-50 active:bg-[#EFF6FF] disabled:opacity-45 text-xs font-semibold text-slate-800 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <CreditCard className="w-4 h-4 text-[#2563EB]" />
                <span>Card</span>
              </button>
              <button
                type="button"
                disabled={cartTotals.lines.length === 0}
                onClick={() => openPaymentWithMethod('mobile')}
                className="min-h-[42px] rounded-lg border border-slate-200 bg-slate-50 active:bg-sky-50 disabled:opacity-45 text-xs font-semibold text-slate-800 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Wallet className="w-4 h-4 text-sky-600" />
                <span>Wallet</span>
              </button>
              <button
                type="button"
                disabled={cartTotals.lines.length === 0}
                onClick={() => openPaymentWithMethod('credit')}
                className="min-h-[42px] rounded-lg border border-amber-200 bg-amber-50 active:bg-amber-100 disabled:opacity-45 text-xs font-semibold text-amber-900 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <BookOpen className="w-4 h-4 text-amber-600" />
                <span>Udhar</span>
              </button>
            </div>

            <button
              type="button"
              disabled={cartTotals.lines.length === 0}
              onClick={() => openPaymentWithMethod('cash')}
              className="w-full min-h-[52px] rounded-xl bg-[#16A34A] active:bg-[#15803D] disabled:opacity-45 text-white font-display font-bold text-base flex items-center justify-center gap-2 shadow-sm cursor-pointer"
            >
              <Banknote className="w-5 h-5" />
              <span>Checkout · {formatMoney(cartTotals.grandTotal)}</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Aronium Split (Desktop lg+ Untouched): Left 71% Receipt Table | Right 29% 4-Column Action Keypad */}
      <main className="hidden lg:flex flex-1 min-h-0 flex-row overflow-hidden">
        {/* LEFT COLUMN (~71%): Full-Height Receipt Table + Bottom Totals */}
        <section className="flex-1 lg:w-[71%] h-full min-h-0 flex flex-col bg-white border-r border-slate-200">
          {/* Table Header with Cobalt Accent Bottom Border */}
          <div className="grid grid-cols-12 px-5 py-2.5 bg-slate-50/90 border-b-2 border-[#2563EB] text-xs font-semibold text-slate-700 shrink-0">
            <div className="col-span-5">Product name</div>
            <div className="col-span-3 text-right">Quantity</div>
            <div className="col-span-2 text-right">Price</div>
            <div className="col-span-2 text-right">Amount</div>
          </div>

          {/* Receipt Lines / Centered Empty State */}
          <div className="flex-1 min-h-0 overflow-y-auto">
            {cartTotals.lines.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-6 py-12">
                <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mb-3">
                  <ShoppingBasket className="w-6 h-6" />
                </div>
                <h2 className="font-display font-bold text-xl text-slate-700">No items</h2>
                <p className="mt-1.5 text-sm text-slate-500 max-w-md">
                  Add products to receipt using barcode, code or search by pressing{' '}
                  <button
                    type="button"
                    onClick={() => setSearchModalOpen(true)}
                    className="font-semibold text-[#2563EB] hover:underline cursor-pointer"
                  >
                    F3 button
                  </button>
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {cartTotals.lines.map((line) => {
                  const isSelected = selectedLine?.lineId === line.lineId;
                  return (
                    <div
                      key={line.lineId}
                      onClick={() => setSelectedLineId(line.lineId)}
                      className={`grid grid-cols-12 items-center px-5 py-3 text-sm cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[#EFF6FF] text-slate-900'
                          : 'bg-white hover:bg-slate-50 text-slate-800'
                      }`}
                    >
                      <div className="col-span-5 pr-3 min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <div className="font-semibold text-slate-900 truncate">{line.name}</div>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                          <span className="font-mono">{line.sku}</span>
                          {line.packLabel && (
                            <span className="text-[#2563EB] font-medium">{line.packLabel}</span>
                          )}
                          {line.discount && (
                            <span className="text-amber-700 font-semibold">
                              Disc:{' '}
                              {line.discount.type === 'percent'
                                ? `${line.discount.value}%`
                                : formatMoney(line.discount.value)}
                            </span>
                          )}
                          {line.promoLabel && (
                            <span className="text-emerald-700 font-semibold">{line.promoLabel}</span>
                          )}
                        </div>
                      </div>

                      <div className="col-span-3 flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const step = line.isWeighed ? 0.25 : 1;
                            requestLineQuantityOrRemove(line, line.quantity - step);
                          }}
                          aria-label={`Decrease ${line.name}`}
                          className="w-9 h-9 rounded-md border border-slate-200 bg-white hover:bg-slate-100 active:bg-slate-200 flex items-center justify-center text-slate-700 transition-colors cursor-pointer shrink-0"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setKeypadLineTarget(line);
                          }}
                          className="h-9 min-w-[3.25rem] px-1.5 rounded-md hover:bg-white/80 text-right font-semibold tabular-nums hover:text-[#2563EB] transition-colors cursor-pointer"
                        >
                          {formatQuantity(line.quantity, line.isWeighed, line.unit)}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            incrementLine(line.lineId, 1);
                          }}
                          aria-label={`Increase ${line.name}`}
                          className="w-9 h-9 rounded-md border border-slate-200 bg-white hover:bg-slate-100 active:bg-slate-200 flex items-center justify-center text-slate-700 transition-colors cursor-pointer shrink-0"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="col-span-2 text-right font-medium text-slate-600 tabular-nums">
                        {formatMoney(line.unitPrice)}
                      </div>

                      <div className="col-span-2 text-right font-bold text-slate-900 tabular-nums">
                        {formatMoney(line.lineTotal)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Bottom Totals Panel */}
          <div className="border-t border-slate-200 bg-[#F8FAFC] px-6 py-3.5 shrink-0 flex items-end justify-between gap-4">
            {/* Left contextual summary (You Save / Customer / Cart Discount / Units & Tier) */}
            <div className="text-xs text-slate-500 space-y-1.5">
              {cartTotals.totalSavings > 0 && (
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold tabular-nums">
                  <span>You Save</span>
                  <span className="font-bold">{formatMoney(cartTotals.totalSavings)}</span>
                </div>
              )}
              {attachedCustomer && (
                <div className="text-slate-700 font-medium">
                  Customer: <span className="text-[#2563EB] font-semibold">{attachedCustomer.name}</span>{' '}
                  · {attachedCustomer.loyaltyPoints} pts
                </div>
              )}
              {cartDiscount && (
                <div className="text-amber-700 font-medium">
                  Cart Discount:{' '}
                  {cartDiscount.type === 'percent'
                    ? `${cartDiscount.value}%`
                    : formatMoney(cartDiscount.value)}{' '}
                  (-{formatMoney(cartTotals.cartDiscountAmount)})
                </div>
              )}
              <div className="text-xs font-medium text-slate-500 tabular-nums">
                {cartTotals.lineCount} lines ·{' '}
                <span className="font-semibold text-slate-700">{cartTotals.itemCount} items</span> ·{' '}
                {priceTier.toUpperCase()} price tier
              </div>
            </div>

            {/* Right stacked Subtotal / Tax / Dashed Divider / Total */}
            <div className="w-72 max-w-full space-y-1.5">
              <div className="flex items-center justify-between text-sm text-slate-600">
                <span>Subtotal</span>
                <span className="font-medium tabular-nums">
                  {formatMoney(cartTotals.subtotalAfterItemDiscounts)}
                </span>
              </div>
              <div className="flex items-center justify-between text-sm text-slate-600">
                <span>Tax</span>
                <span className="font-medium tabular-nums">{formatMoney(cartTotals.taxTotal)}</span>
              </div>
              <div className="border-t border-dashed border-slate-300 pt-2 flex items-baseline justify-between">
                <span className="font-display font-bold text-lg text-slate-900">Total</span>
                <span className="font-display font-bold text-3xl text-slate-900 tabular-nums tracking-tight">
                  {formatMoney(cartTotals.grandTotal)}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* RIGHT COLUMN (~29%): Strictly Aligned 4-Column Commercial POS Action Keypad */}
        <aside className="w-full lg:w-[29%] lg:min-w-[360px] lg:max-w-[430px] bg-[#EEF2F6] p-2 flex flex-col gap-1.5 shrink-0">
          {/* Row 1: Delete | F3 Search | F4 Quantity | F8 New sale */}
          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={handleDeleteSelected}
              disabled={!selectedLine}
              className="relative h-[64px] rounded-md bg-white hover:bg-slate-50 disabled:opacity-45 border border-slate-200 flex flex-col items-center justify-center gap-1 text-slate-700 transition-colors cursor-pointer disabled:cursor-not-allowed shadow-2xs"
            >
              <X className="w-5 h-5 text-slate-500" />
              <span className="text-[11px] font-semibold">Delete</span>
            </button>

            <button
              type="button"
              onClick={() => setSearchModalOpen(true)}
              className="relative h-[64px] rounded-md bg-white hover:bg-[#EFF6FF] border border-slate-200 hover:border-[#2563EB]/40 flex flex-col items-center justify-center gap-1 text-slate-800 transition-colors cursor-pointer shadow-2xs"
            >
              <span className="absolute top-1 left-1.5 text-[10px] font-bold text-slate-400">F3</span>
              <Search className="w-5 h-5 text-[#2563EB]" />
              <span className="text-[11px] font-semibold">Search</span>
            </button>

            <button
              type="button"
              onClick={handleOpenQuantity}
              className="relative h-[64px] rounded-md bg-white hover:bg-slate-50 border border-slate-200 flex flex-col items-center justify-center gap-1 text-slate-800 transition-colors cursor-pointer shadow-2xs"
            >
              <span className="absolute top-1 left-1.5 text-[10px] font-bold text-slate-400">F4</span>
              <ShoppingBasket className="w-5 h-5 text-slate-700" />
              <span className="text-[11px] font-semibold">Quantity</span>
            </button>

            <button
              type="button"
              onClick={handleNewSale}
              className="relative h-[64px] rounded-md bg-white hover:bg-slate-50 border border-slate-200 flex flex-col items-center justify-center gap-1 text-slate-800 transition-colors cursor-pointer shadow-2xs"
            >
              <span className="absolute top-1 left-1.5 text-[10px] font-bold text-slate-400">F8</span>
              <Plus className="w-5 h-5 text-slate-700" />
              <span className="text-[11px] font-semibold">New sale</span>
            </button>
          </div>

          {/* Row 2 (Quick Tender): F12 Cash | Card | Wallet | Udhar */}
          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={() => openPaymentWithMethod('cash')}
              className="relative h-[52px] rounded-md bg-white hover:bg-emerald-50/70 border border-slate-200 border-b-[3px] border-b-emerald-600 flex items-center justify-center gap-1 text-slate-800 font-semibold text-xs transition-colors cursor-pointer shadow-2xs"
            >
              <span className="absolute top-1 left-1.5 text-[9px] font-bold text-slate-400">F12</span>
              <Banknote className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Cash</span>
            </button>

            <button
              type="button"
              onClick={() => openPaymentWithMethod('card')}
              className="relative h-[52px] rounded-md bg-white hover:bg-[#EFF6FF] border border-slate-200 border-b-[3px] border-b-[#2563EB] flex items-center justify-center gap-1 text-slate-800 font-semibold text-xs transition-colors cursor-pointer shadow-2xs"
            >
              <CreditCard className="w-4 h-4 text-[#2563EB] shrink-0" />
              <span>Card</span>
            </button>

            <button
              type="button"
              onClick={() => openPaymentWithMethod('mobile')}
              className="relative h-[52px] rounded-md bg-white hover:bg-sky-50 border border-slate-200 border-b-[3px] border-b-sky-500 flex items-center justify-center gap-1 text-slate-800 font-semibold text-xs transition-colors cursor-pointer shadow-2xs"
            >
              <Wallet className="w-4 h-4 text-sky-600 shrink-0" />
              <span>Wallet</span>
            </button>

            <button
              type="button"
              data-testid="pos-quick-credit-udhar"
              onClick={() => openPaymentWithMethod('credit')}
              className="relative h-[52px] rounded-md bg-white hover:bg-amber-50 border border-slate-200 border-b-[3px] border-b-amber-500 flex items-center justify-center gap-1 text-slate-800 font-semibold text-xs transition-colors cursor-pointer shadow-2xs px-1"
              title="Checkout with Credit / Udhar"
            >
              <BookOpen className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span className="truncate">Udhar</span>
            </button>
          </div>

          {/* Middle Quick Items Card + Retail / Wholesale / VIP Segmented Switch */}
          <div className="flex-1 min-h-[168px] rounded-md bg-white border border-slate-200 p-2.5 flex flex-col gap-2 shadow-2xs overflow-hidden">
            <div className="flex items-center justify-between gap-2 shrink-0">
              <span className="text-xs font-bold text-slate-800 whitespace-nowrap">Quick Items</span>
              <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5 shrink-0">
                {(['retail', 'wholesale', 'vip'] as PriceTier[]).map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => setPriceTier(tier)}
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      priceTier === tier
                        ? 'bg-[#2563EB] text-white shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tier === 'vip' ? 'VIP' : tier === 'wholesale' ? 'Wholesale' : 'Retail'}
                  </button>
                ))}
              </div>
            </div>

            {quickFavoriteProducts.length === 0 ? (
              <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
                No active products available
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-1.5 flex-1 min-h-0">
                {quickFavoriteProducts.map((prod) => (
                  <button
                    key={prod.id}
                    type="button"
                    onClick={() => selectQuickProduct(prod)}
                    className="px-2.5 py-2 rounded-md border border-slate-200 bg-slate-50/70 hover:bg-[#EFF6FF] hover:border-[#2563EB]/40 text-left flex flex-col justify-between transition-colors cursor-pointer min-w-0"
                  >
                    <span className="text-xs font-semibold text-slate-800 truncate w-full">
                      {prod.name}
                    </span>
                    <div className="flex items-center justify-between gap-1 mt-0.5">
                      <span className="text-[11px] font-bold text-[#2563EB] tabular-nums">
                        {formatMoney(getTierPrice(prod))}
                        {prod.isWeighed ? (
                          <span className="text-[10px] font-medium text-amber-600"> /kg</span>
                        ) : null}
                      </span>
                      {prod.variants && prod.variants.length > 0 && (
                        <span className="px-1.5 py-0.2 rounded bg-blue-50 text-[#2563EB] text-[9px] font-bold shrink-0">
                          {prod.variants.length} var
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Row 3: F2 Discount | Cart Disc | Customer | Scale / PLU */}
          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={handleOpenDiscount}
              className="relative h-[60px] rounded-md bg-white hover:bg-slate-50 border border-slate-200 flex flex-col items-center justify-center gap-1 text-slate-700 transition-colors cursor-pointer shadow-2xs"
            >
              <span className="absolute top-1 left-1.5 text-[10px] font-bold text-slate-400">F2</span>
              <Percent className="w-4 h-4 text-slate-700" />
              <span className="text-[11px] font-semibold">Discount</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (cartTotals.lines.length > 0) setCartDiscountOpen(true);
                else showToast('info', 'Add items to adjust order discount or price.');
              }}
              className="h-[60px] rounded-md bg-white hover:bg-slate-50 border border-slate-200 flex flex-col items-center justify-center gap-1 text-slate-700 transition-colors cursor-pointer shadow-2xs"
            >
              <BadgePercent className="w-4 h-4 text-slate-600" />
              <span className="text-[11px] font-semibold">Cart Disc</span>
            </button>

            <button
              type="button"
              onClick={() => setCustomerModalOpen(true)}
              className={`h-[60px] rounded-md border flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer shadow-2xs px-1 ${
                attachedCustomer
                  ? 'bg-[#EFF6FF] border-[#2563EB]/40 text-[#1D4ED8]'
                  : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              <User className="w-4 h-4" />
              <span className="text-[11px] font-semibold truncate max-w-[78px]">
                {attachedCustomer ? attachedCustomer.name.split(' ')[0] : 'Customer'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setScalePickerOpen(true)}
              className="h-[60px] rounded-md bg-white hover:bg-slate-50 border border-slate-200 flex flex-col items-center justify-center gap-1 text-slate-700 transition-colors cursor-pointer shadow-2xs"
            >
              <Scale className="w-4 h-4 text-[#2563EB]" />
              <span className="text-[11px] font-semibold">Scale / PLU</span>
            </button>
          </div>

          {/* Row 4: F9 Hold | Refund | Udhar Khata | Cash drawer */}
          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={() => setHoldModalOpen(true)}
              title="Hold, save, or resume parked orders (F9 / F7)"
              className="relative h-[60px] rounded-md bg-white hover:bg-amber-50 border border-slate-200 flex flex-col items-center justify-center gap-1 text-slate-800 transition-colors cursor-pointer shadow-2xs"
            >
              <span className="absolute top-1 left-1.5 text-[10px] font-bold text-slate-400">F9</span>
              <span
                className={`absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full text-[9px] font-bold flex items-center justify-center tabular-nums ${
                  heldOrders.length > 0
                    ? 'bg-amber-500 text-white'
                    : 'bg-slate-200 text-slate-600'
                }`}
              >
                {heldOrders.length}
              </span>
              <FolderOpen className="w-4 h-4 text-amber-600" />
              <span className="text-[11px] font-semibold">Hold</span>
            </button>

            <button
              type="button"
              onClick={handleRefundClick}
              className="h-[60px] rounded-md bg-white hover:bg-amber-50 border border-slate-200 flex flex-col items-center justify-center gap-1 text-slate-800 transition-colors cursor-pointer shadow-2xs"
            >
              <RotateCcw className="w-4 h-4 text-amber-600" />
              <span className="text-[11px] font-semibold">Refund</span>
            </button>

            <button
              type="button"
              data-testid="pos-udhar-credit-btn"
              onClick={() => setActiveView('udhar-khata')}
              className="relative h-[60px] rounded-md bg-amber-50/70 hover:bg-amber-100/80 border border-amber-300/80 flex flex-col items-center justify-center gap-1 text-amber-950 transition-colors cursor-pointer shadow-2xs px-1"
              title="Open Customer Udhar Khata Screen"
            >
              {udharOwingCount > 0 && (
                <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-amber-600 text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                  {udharOwingCount}
                </span>
              )}
              <BookOpen className="w-4 h-4 text-amber-700" />
              <span className="text-[10px] font-bold leading-tight text-center whitespace-nowrap">
                Udhar Khata
              </span>
            </button>

            <button
              type="button"
              onClick={triggerOpenCashDrawer}
              className="h-[60px] rounded-md bg-white hover:bg-slate-50 border border-slate-200 flex flex-col items-center justify-center gap-1 text-slate-700 transition-colors cursor-pointer shadow-2xs px-1"
            >
              <Inbox className="w-4 h-4 text-slate-600" />
              <span className="text-[11px] font-semibold whitespace-nowrap">Cash drawer</span>
            </button>
          </div>

          {/* Row 5: Lock | Void order (Crimson) | F10 Payment (col-span-2 Emerald) */}
          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={lockTerminal}
              className="h-[64px] rounded-md bg-white hover:bg-slate-50 border border-slate-200 flex flex-col items-center justify-center gap-1 text-slate-800 transition-colors cursor-pointer shadow-2xs"
            >
              <Lock className="w-4 h-4 text-slate-700" />
              <span className="text-[11px] font-semibold">Lock</span>
            </button>

            <button
              type="button"
              onClick={handleVoidOrder}
              className="h-[64px] rounded-md bg-[#DC2626] hover:bg-[#B91C1C] text-white flex flex-col items-center justify-center gap-1 shadow-sm transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span className="text-[11px] font-semibold">Void order</span>
            </button>

            <button
              type="button"
              onClick={() => openPaymentWithMethod('cash')}
              className="col-span-2 h-[64px] rounded-md bg-[#16A34A] hover:bg-[#15803D] text-white flex flex-col items-center justify-center gap-0.5 shadow-sm transition-colors cursor-pointer"
            >
              <span className="font-display font-bold text-xl leading-none">F10</span>
              <span className="text-xs font-semibold tracking-wide mt-0.5">Payment</span>
            </button>
          </div>
        </aside>
      </main>

      {/* Modals */}
      {searchModalOpen && (
        <ProductSearchModal
          initialQuery={searchQuery}
          onSelectWeighedProduct={(prod) => setWeighedProductTarget(prod)}
          onClose={() => {
            setSearchModalOpen(false);
            refocusScanner();
          }}
        />
      )}

      {scalePickerOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-0 md:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Weighed Produce Scale PLU Picker"
        >
          <div className="w-full h-[100dvh] rounded-none md:h-auto md:max-w-lg md:rounded-xl bg-white border-0 md:border border-slate-200 shadow-2xl overflow-hidden flex flex-col">
            <div className="safe-top px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between shrink-0 sticky top-0 z-10">
              <div className="flex items-center gap-2">
                <Scale className="w-4 h-4 text-[#2563EB]" />
                <h3 className="font-display font-bold text-sm text-slate-900">
                  Weighed Produce & Scale PLU
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setScalePickerOpen(false)}
                className="w-10 h-10 md:w-8 md:h-8 rounded-lg hover:bg-slate-200/70 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 grid grid-cols-2 gap-2.5 flex-1 min-h-0 md:max-h-[60vh] overflow-y-auto content-start">
              {weighedProducts.map((prod) => (
                <button
                  key={prod.id}
                  type="button"
                  onClick={() => {
                    setScalePickerOpen(false);
                    setWeighedProductTarget(prod);
                  }}
                  className="p-3 rounded-lg border border-slate-200 hover:border-[#2563EB] hover:bg-[#EFF6FF] text-left transition-colors cursor-pointer"
                >
                  <div className="font-semibold text-sm text-slate-900 truncate">{prod.name}</div>
                  <div className="mt-1 flex items-center justify-between text-xs">
                    <span className="font-mono text-slate-500">PLU {prod.plu}</span>
                    <span className="font-bold text-[#2563EB] tabular-nums">
                      {formatMoney(prod.retailPrice)}/kg
                    </span>
                  </div>
                </button>
              ))}
            </div>
            <div className="md:hidden px-4 pt-2.5 pb-safe border-t border-slate-200 bg-slate-50 shrink-0 sticky bottom-0">
              <button
                type="button"
                onClick={() => setScalePickerOpen(false)}
                className="w-full py-2.5 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-700 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {paymentOpen && (
        <PaymentModal
          initialMethod={paymentInitialMethod}
          completedSale={lastCompletedSale}
          onSaleCompleted={(sale) => setLastCompletedSale(sale)}
          onClose={() => {
            if (lastCompletedSale) {
              setMobileCartOpen(false);
            }
            setPaymentOpen(false);
            setLastCompletedSale(null);
            refocusScanner();
          }}
        />
      )}

      {holdModalOpen && (
        <HoldOrdersModal
          onClose={() => {
            setHoldModalOpen(false);
            refocusScanner();
          }}
        />
      )}

      {voidModalOpen && (
        <SupervisorPinModal
          actionTitle="Authorize Order Void"
          actionDescription={
            import.meta.env.VITE_DEMO_MODE === 'true'
              ? 'Voiding an active basket requires an Owner (1234), Admin (1000), or Manager (2222) supervisor PIN.'
              : 'Voiding an active basket requires an authorized Owner, Admin, or Manager supervisor PIN.'
          }
          confirmLabel="Void Order"
          onAuthorized={async (supervisor, reason) => {
            await voidCurrentOrder(supervisor, reason);
            setVoidModalOpen(false);
            refocusScanner();
          }}
          onClose={() => {
            setVoidModalOpen(false);
            refocusScanner();
          }}
        />
      )}

      {cartDiscountOpen && (
        <DiscountModal
          title="Cart-Level Discount"
          subtitle={`Applied to order subtotal (${cartTotals.subtotalAfterItemDiscounts.toFixed(2)})`}
          initialDiscount={cartDiscount}
          onApply={(disc) => {
            applyCartDiscount(disc);
            setCartDiscountOpen(false);
            refocusScanner();
          }}
          onClose={() => {
            setCartDiscountOpen(false);
            refocusScanner();
          }}
        />
      )}

      {itemDiscountTarget && (
        <DiscountModal
          title="Item-Level Discount"
          subtitle={itemDiscountTarget.name}
          initialDiscount={itemDiscountTarget.discount}
          onApply={(disc) => {
            applyItemDiscount(itemDiscountTarget.lineId, disc);
            setItemDiscountTarget(null);
            refocusScanner();
          }}
          onClose={() => {
            setItemDiscountTarget(null);
            refocusScanner();
          }}
        />
      )}

      {keypadLineTarget && (
        <NumericKeypadModal
          title="Edit Quantity"
          subtitle={keypadLineTarget.name}
          unitLabel={keypadLineTarget.isWeighed ? 'kg' : keypadLineTarget.unit}
          allowDecimals={keypadLineTarget.isWeighed}
          initialValue={keypadLineTarget.quantity}
          onConfirm={(val) => {
            const target = keypadLineTarget;
            setKeypadLineTarget(null);
            requestLineQuantityOrRemove(target, val);
            refocusScanner();
          }}
          onClose={() => {
            setKeypadLineTarget(null);
            refocusScanner();
          }}
        />
      )}

      {weighedProductTarget && (
        <NumericKeypadModal
          title="Enter Scale Weight (kg)"
          subtitle={`${weighedProductTarget.name} · PLU ${weighedProductTarget.plu ?? 'N/A'}`}
          unitLabel="kg"
          allowDecimals={true}
          initialValue={1.0}
          onConfirm={(val) => {
            if (val > 0) {
              addProductToCart(
                weighedProductTarget,
                val,
                weighedProductTarget.plu,
                `${val.toFixed(3)} kg scale`
              );
            }
            setWeighedProductTarget(null);
            refocusScanner();
          }}
          onClose={() => {
            setWeighedProductTarget(null);
            refocusScanner();
          }}
        />
      )}

      {customerModalOpen && (
        <CustomerModal
          onClose={() => {
            setCustomerModalOpen(false);
            refocusScanner();
          }}
        />
      )}

      {pendingVariantProduct && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-0 md:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Select Product Variant"
          onClick={() => {
            setPendingVariantProduct(null);
            refocusScanner();
          }}
        >
          <div
            className="w-full h-[100dvh] rounded-none md:h-auto md:max-w-lg md:rounded-xl bg-white border-0 md:border border-slate-200 shadow-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="safe-top px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2 shrink-0 sticky top-0 z-10">
              <div className="min-w-0 flex items-center gap-2">
                <Layers className="w-4 h-4 text-[#2563EB] shrink-0" />
                <div className="min-w-0">
                  <h3 className="font-display font-bold text-sm text-slate-900">
                    Select Variant
                  </h3>
                  <p className="text-xs text-slate-500 truncate">{pendingVariantProduct.name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPendingVariantProduct(null);
                  refocusScanner();
                }}
                aria-label="Close variant picker"
                className="w-10 h-10 md:w-8 md:h-8 rounded-lg hover:bg-slate-200/70 flex items-center justify-center text-slate-500 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5 flex-1 min-h-0 md:max-h-[60vh] overflow-y-auto content-start">
              {(pendingVariantProduct.variants ?? []).map((variant) => {
                const isOut = variant.stock <= 0;
                const isLow = variant.stock > 0 && variant.stock <= 5;
                return (
                  <button
                    key={variant.id}
                    type="button"
                    data-testid={`pick-variant-${variant.id}`}
                    onClick={() => handleSelectVariant(variant)}
                    className="p-3 rounded-lg border border-slate-200 hover:border-[#2563EB] hover:bg-[#EFF6FF] active:bg-blue-100 text-left transition-colors cursor-pointer flex flex-col justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-slate-900 truncate">
                        {variant.label}
                      </div>
                      {(variant.barcode || variant.sku) && (
                        <div className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                          {variant.barcode || variant.sku}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                      <span className="font-bold text-sm text-[#2563EB] tabular-nums">
                        {formatMoney(variant.salePrice)}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-bold tabular-nums ${
                          isOut
                            ? 'bg-red-50 text-red-700 border border-red-200'
                            : isLow
                              ? 'bg-amber-50 text-amber-700 border border-amber-200'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        }`}
                      >
                        {isOut ? 'Out of stock' : `Stock: ${variant.stock}`}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="px-4 py-3 pb-safe md:pb-3 border-t border-slate-200 bg-slate-50 shrink-0 flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500">
                Tip: Scan a variant barcode directly to skip this popup.
              </span>
              <button
                type="button"
                onClick={() => {
                  setPendingVariantProduct(null);
                  refocusScanner();
                }}
                className="h-9 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer shrink-0"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {cameraScannerOpen && (
        <CameraBarcodeScannerModal
          defaultContinuous={true}
          cartItemCount={cartTotals.itemCount}
          cartTotalFormatted={formatMoney(cartTotals.grandTotal)}
          onScan={(barcode) => {
            const clean = barcode.trim();
            if (!clean) return { ok: false, message: 'Empty barcode' };
            const scanRes = scanBarcode(clean);
            if (scanRes.ok) {
              setSearchQuery('');
              setDropdownOpen(false);
              setHighlightedIndex(0);
            } else {
              showToast('warning', scanRes.message);
            }
            return scanRes;
          }}
          onClose={() => {
            setCameraScannerOpen(false);
            refocusScanner();
          }}
        />
      )}
    </div>
  );
};
