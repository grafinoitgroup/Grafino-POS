import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Barcode,
  Cloud,
  CloudOff,
  HardDrive,
  Menu,
  RefreshCw,
  Scale,
  Search,
  Store,
  X,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import type { Product } from '../../types/pos';
import { formatMoney, getProductPriceForTier } from '../../utils/posEngine';

interface TopUtilityBarProps {
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  onSelectWeighedProduct?: (product: Product) => void;
  scannerInputRef?: React.RefObject<HTMLInputElement | null>;
}

const SAMPLE_BARCODES = [
  {
    code: '2000101012504',
    label: 'Bananas · 1.250 kg',
    tag: 'EAN-13 Weight (20)',
  },
  {
    code: '2100102008985',
    label: 'Honeycrisp Apples · Rs. 8.98',
    tag: 'EAN-13 Price (21)',
  },
  {
    code: '4901234561014',
    label: 'Whole Milk · Crate (x12)',
    tag: 'Carton Multiplier',
  },
  {
    code: '4901234562134',
    label: 'Spring Water · Carton (x24)',
    tag: 'Carton Multiplier',
  },
  {
    code: '4901234560017',
    label: 'Whole Milk · Single 1L',
    tag: 'Standard EAN-13',
  },
];

export const TopUtilityBar: React.FC<TopUtilityBarProps> = ({
  searchQuery,
  onSearchQueryChange,
  onSelectWeighedProduct,
  scannerInputRef,
}) => {
  const {
    activeRegister,
    activeCashier,
    syncStatus,
    setDrawerOpen,
    scanBarcode,
    products,
    addProductToCart,
    priceTier,
    showToast,
  } = usePOS();

  const internalRef = useRef<HTMLInputElement | null>(null);
  const inputRef = scannerInputRef ?? internalRef;
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [presetsOpen, setPresetsOpen] = useState(false);

  // Auto-focus scanner bar on register mount
  useEffect(() => {
    inputRef.current?.focus();
  }, [inputRef]);

  const quickMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || /^\d{8,}$/.test(q)) return [];
    return products
      .filter(
        (p) =>
          p.active &&
          (p.name.toLowerCase().includes(q) ||
            p.sku.toLowerCase().includes(q) ||
            (p.plu && p.plu.includes(q)) ||
            p.barcodes.some((b) => b.code.includes(q)))
      )
      .slice(0, 6);
  }, [searchQuery, products]);

  const handleScanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    if (!trimmed) return;

    // Try exact barcode / EAN-13 weight / carton / SKU / PLU first
    const result = scanBarcode(trimmed);
    if (result.ok) {
      onSearchQueryChange('');
      setDropdownOpen(false);
      return;
    }

    // If there is a single obvious name search match, add it directly
    if (quickMatches.length === 1) {
      const match = quickMatches[0];
      if (match.isWeighed && onSelectWeighedProduct) {
        onSelectWeighedProduct(match);
      } else {
        addProductToCart(match, 1);
      }
      onSearchQueryChange('');
      setDropdownOpen(false);
      return;
    }

    showToast('warning', result.message);
  };

  const handlePresetScan = (code: string) => {
    const res = scanBarcode(code);
    if (!res.ok) {
      showToast('warning', res.message);
    }
    setPresetsOpen(false);
    inputRef.current?.focus();
  };

  const syncMeta = {
    synced: {
      icon: Cloud,
      label: 'Cloud Synced',
      color: 'text-emerald-400',
    },
    syncing: {
      icon: RefreshCw,
      label: 'Syncing...',
      color: 'text-sky-400',
    },
    offline: {
      icon: CloudOff,
      label: 'Offline Cache',
      color: 'text-amber-400',
    },
    demo: {
      icon: HardDrive,
      label: 'Local Cache Sync',
      color: 'text-emerald-400',
    },
  }[syncStatus];

  const SyncIcon = syncMeta.icon;

  return (
    <header className="h-14 bg-slate-50 border-b border-slate-200 px-4 flex items-center justify-between gap-4 shrink-0 relative z-30">
      {/* Zone 1: Brand Wordmark */}
      <div className="flex items-center gap-2.5 shrink-0">
        <div className="w-8 h-8 rounded-lg bg-[#2563EB] flex items-center justify-center text-white">
          <Store className="w-4.5 h-4.5 stroke-[2.25]" />
        </div>
        <span className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap">
          Grafino POS
        </span>
      </div>

      {/* Zone 2: Auto-focused Barcode / SKU / Name Scanner Input */}
      <div className="flex-1 max-w-2xl relative">
        <form onSubmit={handleScanSubmit} className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              aria-label="Scan barcode, EAN-13 scale code, SKU, or search product name"
              value={searchQuery}
              onChange={(e) => {
                onSearchQueryChange(e.target.value);
                setDropdownOpen(true);
              }}
              onFocus={() => setDropdownOpen(true)}
              onBlur={() => window.setTimeout(() => setDropdownOpen(false), 160)}
              placeholder="Scan barcode, EAN-13 scale (20/21), SKU, or search product..."
              className="w-full h-10 pl-9 pr-9 rounded-lg bg-white border border-slate-200 font-mono text-sm text-white placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:ring-1 focus:ring-[#10B981]"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search input"
                onClick={() => {
                  onSearchQueryChange('');
                  inputRef.current?.focus();
                }}
                className="w-7 h-7 rounded flex items-center justify-center text-slate-400 hover:text-white absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <button
            type="submit"
            aria-label="Submit barcode scan"
            className="h-10 px-3.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Barcode className="w-4 h-4 text-emerald-400" />
            <span className="hidden sm:inline">Scan</span>
          </button>

          {/* Scale / Carton Sample Barcode Quick Tester */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setPresetsOpen((prev) => !prev)}
              aria-expanded={presetsOpen}
              aria-label="Sample scale and carton barcodes"
              title="Test EAN-13 Weight (20/21) & Carton Barcodes"
              className="h-10 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-medium text-slate-300 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <Scale className="w-4 h-4 text-amber-400" />
              <span className="hidden xl:inline">Scale Test</span>
            </button>

            {presetsOpen && (
              <div className="absolute right-0 mt-2 w-80 bg-white border border-slate-200 rounded-xl shadow-2xl p-2 z-50">
                <div className="px-2.5 py-1.5 border-b border-slate-200 flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">
                    Simulate Barcode Scan
                  </span>
                  <button
                    type="button"
                    onClick={() => setPresetsOpen(false)}
                    aria-label="Close barcode test menu"
                    className="text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="mt-1 space-y-1">
                  {SAMPLE_BARCODES.map((sample) => (
                    <button
                      key={sample.code}
                      type="button"
                      onClick={() => handlePresetScan(sample.code)}
                      className="w-full px-2.5 py-2 rounded-lg hover:bg-slate-100 text-left transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-white">{sample.label}</span>
                        <span className="text-[11px] text-emerald-400">{sample.tag}</span>
                      </div>
                      <div className="mt-0.5 font-mono tabular-nums text-[11px] text-slate-400">
                        {sample.code}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </form>

        {/* Live Search Dropdown */}
        {dropdownOpen && quickMatches.length > 0 && (
          <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden z-50">
            {quickMatches.map((prod) => {
              const unitPrice = getProductPriceForTier(prod, priceTier);
              return (
                <button
                  key={prod.id}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    if (prod.isWeighed && onSelectWeighedProduct) {
                      onSelectWeighedProduct(prod);
                    } else {
                      addProductToCart(prod, 1);
                    }
                    onSearchQueryChange('');
                    setDropdownOpen(false);
                  }}
                  className="w-full px-3.5 py-2.5 hover:bg-slate-100 flex items-center justify-between text-left border-b border-slate-200 last:border-b-0 cursor-pointer"
                >
                  <div className="min-w-0 pr-3">
                    <div className="text-sm font-medium text-white truncate">{prod.name}</div>
                    <div className="text-xs text-slate-400 font-mono tabular-nums">
                      {prod.sku}
                      {prod.plu ? ` · PLU ${prod.plu}` : ''}
                      {prod.barcodes[0] ? ` · ${prod.barcodes[0].code}` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono tabular-nums text-sm font-semibold text-emerald-400">
                      {formatMoney(unitPrice)}
                      {prod.isWeighed ? '/kg' : ''}
                    </div>
                    <div className="text-[11px] text-slate-400 tabular-nums">
                      Stock: {prod.stock} {prod.unit}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Zone 3: Cloud Sync Status, Active Register & Hamburger Menu */}
      <div className="flex items-center gap-3 shrink-0">
        <div
          className="hidden md:flex items-center gap-3 text-xs text-slate-300"
          aria-live="polite"
        >
          <span className={`flex items-center gap-1.5 font-medium whitespace-nowrap ${syncMeta.color}`}>
            <SyncIcon
              className={`w-3.5 h-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`}
            />
            <span>{syncMeta.label}</span>
          </span>
          <span className="text-slate-600" aria-hidden="true">
            ·
          </span>
          <span className="whitespace-nowrap">
            <strong className="text-white font-semibold">{activeRegister.name}</strong>
            {activeCashier ? ` (${activeCashier.name.split(' ')[0]})` : ''}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="Open navigation menu"
          className="w-10 h-10 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 flex items-center justify-center text-white transition-colors cursor-pointer shrink-0"
        >
          <Menu className="w-5 h-5" />
        </button>
      </div>
    </header>
  );
};
