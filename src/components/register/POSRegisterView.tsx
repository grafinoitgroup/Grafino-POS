import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Asterisk,
  Banknote,
  Barcode,
  BookOpen,
  CreditCard,
  DollarSign,
  FolderOpen,
  Hash,
  Inbox,
  LayoutGrid,
  Lock,
  Minus,
  MoreHorizontal,
  Percent,
  Plus,
  RotateCcw,
  Scale,
  Search,
  ShoppingBasket,
  Tag,
  Trash2,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import type { ComputedLineItem, PaymentMethod, PriceTier, Product, SaleTransaction } from '../../types/pos';
import {
  canAuthorizeRefund,
  canAuthorizeSupervisorAction,
  formatMoney,
  formatQuantity,
} from '../../utils/posEngine';
import { PaymentModal } from '../modals/PaymentModal';
import { HoldOrdersModal } from '../modals/HoldOrdersModal';
import { SupervisorPinModal } from '../modals/SupervisorPinModal';
import { DiscountModal } from '../modals/DiscountModal';
import { NumericKeypadModal } from '../modals/NumericKeypadModal';
import { CustomerModal } from '../modals/CustomerModal';
import { ProductSearchModal } from '../modals/ProductSearchModal';

type SearchMode = 'wildcard' | 'barcode' | 'sku' | 'name';

export const POSRegisterView: React.FC = () => {
  const {
    activeStore,
    activeRegister,
    activeCashier,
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

  // Live filtered quick-search suggestions
  const searchSuggestions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter((p) => {
        if (!p.active) return false;
        if (searchMode === 'barcode') {
          return (
            p.barcodes.some((b) => b.code.toLowerCase().includes(q)) ||
            (p.plu ?? '').toLowerCase().includes(q)
          );
        }
        if (searchMode === 'sku') {
          return p.sku.toLowerCase().includes(q) || (p.plu ?? '').toLowerCase().includes(q);
        }
        if (searchMode === 'name') {
          return p.name.toLowerCase().includes(q);
        }
        return (
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.plu ?? '').toLowerCase().includes(q) ||
          p.barcodes.some((b) => b.code.toLowerCase().includes(q))
        );
      })
      .slice(0, 8);
  }, [products, searchQuery, searchMode]);

  const anyModalOpen =
    searchModalOpen ||
    paymentOpen ||
    holdModalOpen ||
    voidModalOpen ||
    cartDiscountOpen ||
    Boolean(itemDiscountTarget) ||
    Boolean(keypadLineTarget) ||
    Boolean(weighedProductTarget) ||
    scalePickerOpen ||
    customerModalOpen;

  const refocusScanner = () => {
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
    removeLine(selectedLine.lineId);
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
        'Refunds require Supervisor approval — opening Refund lookup with PIN check.'
      );
    }
    setQuickReturnModalOpen(true);
  };

  const cyclePriceTier = () => {
    const order: PriceTier[] = ['retail', 'wholesale', 'vip'];
    const next = order[(order.indexOf(priceTier) + 1) % order.length];
    setPriceTier(next);
    showToast('info', `Price tier switched to ${next.toUpperCase()}`);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = searchQuery.trim();
    if (!raw) return;

    const scanRes = scanBarcode(raw);
    if (scanRes.ok) {
      setSearchQuery('');
      setDropdownOpen(false);
      return;
    }

    if (searchSuggestions.length === 1) {
      const target = searchSuggestions[0];
      if (target.isWeighed) {
        setWeighedProductTarget(target);
      } else {
        addProductToCart(target, 1, target.barcodes[0]?.code);
      }
      setSearchQuery('');
      setDropdownOpen(false);
      return;
    }

    if (searchSuggestions.length > 1) {
      setDropdownOpen(true);
    } else {
      showToast('warning', scanRes.message);
    }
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
          removeLine(selectedLine.lineId);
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
    removeLine,
    showToast,
  ]);

  const searchPlaceholder = {
    wildcard: 'Search products by name, barcode, SKU or PLU...',
    barcode: 'Scan barcode or EAN-13 scale code (20/21)...',
    sku: 'Search products by SKU or 5-digit PLU code...',
    name: 'Search products by name',
  }[searchMode];

  return (
    <div className="h-screen flex flex-col bg-[#F4F6F9] text-[#0F172A] overflow-hidden select-none">
      {/* Top Search & Mode Strip (Aronium Standard Top Bar in Crisp Light Theme) */}
      <header className="h-12 bg-white border-b border-slate-200 px-3 flex items-center gap-2 shrink-0 z-20">
        {/* 4 Search Mode Toggles (*, Barcode, #, Tag) */}
        <div className="flex items-center gap-0.5 pr-2 border-r border-slate-200">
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

        {/* Auto-Focused Search / Barcode Input with Live Dropdown */}
        <form onSubmit={handleSearchSubmit} className="relative flex-1 max-w-2xl">
          <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={scannerRef}
            type="text"
            autoFocus
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setDropdownOpen(true);
            }}
            onFocus={() => {
              if (searchQuery.trim()) setDropdownOpen(true);
            }}
            onBlur={() => {
              window.setTimeout(() => setDropdownOpen(false), 160);
            }}
            placeholder={searchPlaceholder}
            aria-label="Search products or scan barcode"
            className="w-full h-9 pl-9 pr-8 rounded-md bg-transparent hover:bg-slate-50 focus:bg-white text-sm text-slate-900 placeholder:text-slate-400 border border-transparent focus:border-[#2563EB] focus:outline-none transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setDropdownOpen(false);
                refocusScanner();
              }}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Live Quick Search Dropdown */}
          {dropdownOpen && searchSuggestions.length > 0 && (
            <div className="absolute left-0 right-0 top-10 bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden z-40">
              {searchSuggestions.map((prod) => (
                <button
                  key={prod.id}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    if (prod.isWeighed) {
                      setWeighedProductTarget(prod);
                    } else {
                      addProductToCart(prod, 1, prod.barcodes[0]?.code);
                    }
                    setSearchQuery('');
                    setDropdownOpen(false);
                  }}
                  className="w-full px-3.5 py-2.5 text-left hover:bg-[#EFF6FF] flex items-center justify-between gap-3 border-b border-slate-100 last:border-b-0 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 truncate">{prod.name}</div>
                    <div className="text-[11px] text-slate-500 font-mono">
                      SKU: {prod.sku}
                      {prod.plu ? ` · PLU ${prod.plu}` : ''} · Stock: {prod.stockQty} {prod.unit}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-bold text-[#2563EB] tabular-nums">
                      {formatMoney(
                        priceTier === 'wholesale'
                          ? prod.wholesalePrice
                          : priceTier === 'vip'
                            ? prod.vipPrice
                            : prod.retailPrice
                      )}
                    </div>
                    {prod.isWeighed && (
                      <div className="text-[10px] text-amber-600 font-semibold">Weighed / kg</div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </form>

        {/* Quiet Store · Register · Active User Status */}
        <div className="ml-auto hidden md:flex items-center gap-3 text-xs text-slate-500 shrink-0">
          <span className="font-semibold text-slate-800">{activeStore.name}</span>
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
      </header>

      {/* Main Aronium Split: Left 72% Receipt Table | Right 28% 4-Column Action Keypad */}
      <main className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* LEFT COLUMN (~72%): Full-Height Receipt Table + Bottom-Right Totals */}
        <section className="flex-1 lg:w-[71%] h-full min-h-0 flex flex-col bg-white border-r border-slate-200">
          {/* Table Header with Cobalt Accent Bottom Border */}
          <div className="grid grid-cols-12 px-5 py-2.5 bg-slate-50/90 border-b-2 border-[#2563EB] text-xs font-semibold text-slate-700 shrink-0">
            <div className="col-span-6">Product name</div>
            <div className="col-span-2 text-right">Quantity</div>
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
                      <div className="col-span-6 pr-3 min-w-0">
                        <div className="font-semibold text-slate-900 truncate">{line.name}</div>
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

                      <div className="col-span-2 flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            incrementLine(line.lineId, -1);
                          }}
                          aria-label={`Decrease ${line.name}`}
                          className="w-6 h-6 rounded border border-slate-200 bg-white hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setKeypadLineTarget(line);
                          }}
                          className="min-w-[3.25rem] text-right font-semibold tabular-nums hover:text-[#2563EB] cursor-pointer"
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
                          className="w-6 h-6 rounded border border-slate-200 bg-white hover:bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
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

          {/* Bottom Totals Panel (Matches Reference Bottom Strip) */}
          <div className="border-t border-slate-200 bg-[#F8FAFC] px-6 py-3.5 shrink-0 flex items-end justify-between gap-4">
            {/* Left contextual summary (Customer / Cart Discount / Tier) */}
            <div className="text-xs text-slate-500 space-y-1">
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
              <div className="text-[11px] text-slate-400">
                {cartTotals.lineCount} lines · {priceTier.toUpperCase()} price tier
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

        {/* RIGHT COLUMN (~29%): Aronium Standard 4-Column Light Action Keypad */}
        <aside className="w-full lg:w-[29%] lg:min-w-[360px] lg:max-w-[430px] bg-[#EEF2F6] p-2 flex flex-col gap-1.5 shrink-0">
          {/* Row 1: Delete | F3 Search | F4 Quantity | F8 New sale */}
          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={handleDeleteSelected}
              disabled={!selectedLine}
              className="relative h-[70px] rounded-md bg-white hover:bg-slate-50 disabled:opacity-45 border border-slate-200 flex flex-col items-center justify-center gap-1 text-slate-700 transition-colors cursor-pointer disabled:cursor-not-allowed shadow-2xs"
            >
              <X className="w-5 h-5 text-slate-500" />
              <span className="text-[11px] font-semibold">Delete</span>
            </button>

            <button
              type="button"
              onClick={() => setSearchModalOpen(true)}
              className="relative h-[70px] rounded-md bg-white hover:bg-[#EFF6FF] border border-slate-200 hover:border-[#2563EB]/40 flex flex-col items-center justify-center gap-1 text-slate-800 transition-colors cursor-pointer shadow-2xs"
            >
              <span className="absolute top-1.5 left-2 text-[10px] font-bold text-slate-400">F3</span>
              <Search className="w-5 h-5 text-[#2563EB]" />
              <span className="text-[11px] font-semibold">Search</span>
            </button>

            <button
              type="button"
              onClick={handleOpenQuantity}
              className="relative h-[70px] rounded-md bg-white hover:bg-slate-50 border border-slate-200 flex flex-col items-center justify-center gap-1 text-slate-800 transition-colors cursor-pointer shadow-2xs"
            >
              <span className="absolute top-1.5 left-2 text-[10px] font-bold text-slate-400">F4</span>
              <ShoppingBasket className="w-5 h-5 text-slate-700" />
              <span className="text-[11px] font-semibold">Quantity</span>
            </button>

            <button
              type="button"
              onClick={handleNewSale}
              className="relative h-[70px] rounded-md bg-white hover:bg-slate-50 border border-slate-200 flex flex-col items-center justify-center gap-1 text-slate-800 transition-colors cursor-pointer shadow-2xs"
            >
              <span className="absolute top-1.5 left-2 text-[10px] font-bold text-slate-400">F8</span>
              <Plus className="w-5 h-5 text-slate-700" />
              <span className="text-[11px] font-semibold">New sale</span>
            </button>
          </div>

          {/* Row 2: 4 Quick-Tender Tiles (F12 Cash, Card, Wallet, Credit/Udhar) with Bottom Accent Bars */}
          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={() => openPaymentWithMethod('cash')}
              className="relative h-14 rounded-md bg-white hover:bg-emerald-50/70 border border-slate-200 border-b-[3px] border-b-emerald-600 flex items-center justify-center gap-1 text-slate-800 font-semibold text-xs transition-colors cursor-pointer shadow-2xs"
            >
              <span className="absolute top-1 left-1.5 text-[10px] font-bold text-slate-400">F12</span>
              <Banknote className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Cash</span>
            </button>

            <button
              type="button"
              onClick={() => openPaymentWithMethod('card')}
              className="relative h-14 rounded-md bg-white hover:bg-[#EFF6FF] border border-slate-200 border-b-[3px] border-b-[#2563EB] flex items-center justify-center gap-1 text-slate-800 font-semibold text-xs transition-colors cursor-pointer shadow-2xs"
            >
              <CreditCard className="w-4 h-4 text-[#2563EB] shrink-0" />
              <span>Card</span>
            </button>

            <button
              type="button"
              onClick={() => openPaymentWithMethod('mobile')}
              className="relative h-14 rounded-md bg-white hover:bg-sky-50 border border-slate-200 border-b-[3px] border-b-sky-500 flex items-center justify-center gap-1 text-slate-800 font-semibold text-xs transition-colors cursor-pointer shadow-2xs"
            >
              <Wallet className="w-4 h-4 text-sky-600 shrink-0" />
              <span>Wallet</span>
            </button>

            <button
              type="button"
              data-testid="pos-quick-credit-udhar"
              onClick={() => openPaymentWithMethod('credit')}
              className="relative h-14 rounded-md bg-white hover:bg-amber-50 border border-slate-200 border-b-[3px] border-b-amber-500 flex items-center justify-center gap-1 text-slate-800 font-semibold text-[11px] transition-colors cursor-pointer shadow-2xs px-1"
              title="Checkout with Credit / Udhar"
            >
              <BookOpen className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span className="truncate">Udhar</span>
            </button>
          </div>

          {/* Middle Branded Store Status Card (Clean, Crisp, High-Contrast — No Ghost Watermarks) */}
          <div className="flex-1 min-h-[112px] rounded-md bg-white border border-slate-200 p-4 flex flex-col items-center justify-center text-center shadow-2xs">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[#2563EB] text-white font-display font-bold text-base flex items-center justify-center shadow-xs">
                G
              </div>
              <span className="font-display font-bold text-xl tracking-tight text-slate-900">
                Grafino POS
              </span>
            </div>
            <div className="mt-1.5 text-xs font-semibold text-slate-700">{activeStore.name}</div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              {activeRegister.name} · {activeCashier?.name ?? 'Cashier'}
            </div>

            {/* Retail / Wholesale / VIP Quick Tier Switch */}
            <div className="mt-3 inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5">
              {(['retail', 'wholesale', 'vip'] as PriceTier[]).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setPriceTier(tier)}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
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

          {/* Row 3: Cash drawer | Scale PLU | Catalog | Price Tier */}
          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={triggerOpenCashDrawer}
              className="h-[64px] rounded-md bg-white hover:bg-slate-50 border border-slate-200 flex flex-col items-center justify-center gap-1 text-slate-700 transition-colors cursor-pointer shadow-2xs"
            >
              <Inbox className="w-4 h-4 text-slate-600" />
              <span className="text-[11px] font-semibold">Cash drawer</span>
            </button>

            <button
              type="button"
              onClick={() => setScalePickerOpen(true)}
              className="h-[64px] rounded-md bg-white hover:bg-slate-50 border border-slate-200 flex flex-col items-center justify-center gap-1 text-slate-700 transition-colors cursor-pointer shadow-2xs"
            >
              <Scale className="w-4 h-4 text-[#2563EB]" />
              <span className="text-[11px] font-semibold">Scale / PLU</span>
            </button>

            <button
              type="button"
              onClick={() => setSearchModalOpen(true)}
              className="h-[64px] rounded-md bg-white hover:bg-slate-50 border border-slate-200 flex flex-col items-center justify-center gap-1 text-slate-700 transition-colors cursor-pointer shadow-2xs"
            >
              <LayoutGrid className="w-4 h-4 text-slate-600" />
              <span className="text-[11px] font-semibold">Catalog</span>
            </button>

            <button
              type="button"
              onClick={cyclePriceTier}
              className="h-[64px] rounded-md bg-white hover:bg-slate-50 border border-slate-200 flex flex-col items-center justify-center gap-1 text-slate-700 transition-colors cursor-pointer shadow-2xs"
            >
              <Tag className="w-4 h-4 text-slate-600" />
              <span className="text-[11px] font-semibold capitalize">{priceTier}</span>
            </button>
          </div>

          {/* Row 4: F2 Discount | Price | Customer | Held Orders Count */}
          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={handleOpenDiscount}
              className="relative h-[64px] rounded-md bg-white hover:bg-slate-50 border border-slate-200 flex flex-col items-center justify-center gap-1 text-slate-700 transition-colors cursor-pointer shadow-2xs"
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
              className="h-[64px] rounded-md bg-white hover:bg-slate-50 border border-slate-200 flex flex-col items-center justify-center gap-1 text-slate-700 transition-colors cursor-pointer shadow-2xs"
            >
              <DollarSign className="w-4 h-4 text-slate-600" />
              <span className="text-[11px] font-semibold">Cart Disc</span>
            </button>

            <button
              type="button"
              onClick={() => setCustomerModalOpen(true)}
              className={`h-[64px] rounded-md border flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer shadow-2xs ${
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
              onClick={() => setHoldModalOpen(true)}
              className="h-[64px] rounded-md bg-white hover:bg-amber-50 border border-slate-200 flex flex-col items-center justify-center gap-1 text-slate-700 transition-colors cursor-pointer shadow-2xs"
              title="View held / parked orders"
            >
              <FolderOpen className="w-4 h-4 text-amber-600" />
              <span className="text-xs font-bold tabular-nums">{heldOrders.length}</span>
            </button>
          </div>

          {/* Row 5: F9 Save sale | Refund | Udhar / Credit | F10 Payment (2-col wide Emerald) */}
          <div className="grid grid-cols-5 gap-1.5">
            <button
              type="button"
              onClick={() => setHoldModalOpen(true)}
              className="h-[72px] rounded-md bg-white hover:bg-slate-50 border border-slate-200 flex flex-col items-center justify-center gap-0.5 text-slate-800 transition-colors cursor-pointer shadow-2xs px-1"
            >
              <span className="font-display font-bold text-base leading-none text-slate-900">F9</span>
              <span className="text-[10px] font-semibold text-slate-600 mt-1">Save</span>
            </button>

            <button
              type="button"
              onClick={handleRefundClick}
              className="h-[72px] rounded-md bg-white hover:bg-amber-50 border border-slate-200 flex flex-col items-center justify-center gap-1 text-slate-800 transition-colors cursor-pointer shadow-2xs px-1"
            >
              <RotateCcw className="w-4 h-4 text-amber-600" />
              <span className="text-[10px] font-semibold">Refund</span>
            </button>

            <button
              type="button"
              data-testid="pos-udhar-credit-btn"
              onClick={() => setActiveView('udhar-khata')}
              className="relative h-[72px] rounded-md bg-amber-50/70 hover:bg-amber-100/80 border border-amber-300/80 flex flex-col items-center justify-center gap-1 text-amber-950 transition-colors cursor-pointer shadow-2xs px-1"
              title="Open Customer Udhar / Credit Khata Screen"
            >
              {udharOwingCount > 0 && (
                <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-amber-600 text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                  {udharOwingCount}
                </span>
              )}
              <BookOpen className="w-4 h-4 text-amber-700" />
              <span className="text-[10px] font-bold leading-tight text-center">Udhar</span>
            </button>

            <button
              type="button"
              onClick={() => openPaymentWithMethod('cash')}
              className="col-span-2 h-[72px] rounded-md bg-[#16A34A] hover:bg-[#15803D] text-white flex flex-col items-center justify-center gap-0.5 shadow-sm transition-colors cursor-pointer"
            >
              <span className="font-display font-bold text-xl leading-none">F10</span>
              <span className="text-xs font-semibold tracking-wide mt-0.5">Payment</span>
            </button>
          </div>

          {/* Row 6: Lock | F7 Transfer | Void order (Crimson) | ••• Menu */}
          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={lockTerminal}
              className="h-[68px] rounded-md bg-white hover:bg-slate-50 border border-slate-200 flex flex-col items-center justify-center gap-1 text-slate-800 transition-colors cursor-pointer shadow-2xs"
            >
              <Lock className="w-4 h-4 text-slate-700" />
              <span className="text-[11px] font-semibold">Lock</span>
            </button>

            <button
              type="button"
              onClick={() => setHoldModalOpen(true)}
              className="relative h-[68px] rounded-md bg-white hover:bg-slate-50 border border-slate-200 flex flex-col items-center justify-center gap-1 text-slate-800 transition-colors cursor-pointer shadow-2xs"
            >
              <span className="absolute top-1 left-1.5 text-[10px] font-bold text-slate-400">F7</span>
              <ArrowLeftRight className="w-4 h-4 text-slate-700" />
              <span className="text-[11px] font-semibold">Transfer</span>
            </button>

            <button
              type="button"
              onClick={handleVoidOrder}
              className="h-[68px] rounded-md bg-[#DC2626] hover:bg-[#B91C1C] text-white flex flex-col items-center justify-center gap-1 shadow-sm transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span className="text-[11px] font-semibold">Void order</span>
            </button>

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open Grafino POS Menu"
              className="h-[68px] rounded-md bg-white hover:bg-[#EFF6FF] border border-slate-200 hover:border-[#2563EB]/40 flex flex-col items-center justify-center text-[#2563EB] transition-colors cursor-pointer shadow-2xs"
            >
              <MoreHorizontal className="w-6 h-6" />
              <span className="text-[10px] font-semibold text-slate-600">Menu</span>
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
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Weighed Produce Scale PLU Picker"
        >
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Scale className="w-4 h-4 text-[#2563EB]" />
                <h3 className="font-display font-bold text-sm text-slate-900">
                  Weighed Produce & Scale PLU
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setScalePickerOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-slate-200/70 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 grid grid-cols-2 gap-2.5 max-h-[60vh] overflow-y-auto">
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
          </div>
        </div>
      )}

      {paymentOpen && (
        <PaymentModal
          initialMethod={paymentInitialMethod}
          completedSale={lastCompletedSale}
          onSaleCompleted={(sale) => setLastCompletedSale(sale)}
          onClose={() => {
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
            updateLineQuantity(keypadLineTarget.lineId, val);
            setKeypadLineTarget(null);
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
    </div>
  );
};
