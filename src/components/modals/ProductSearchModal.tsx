import React, { useState } from 'react';
import { Scale, Search, X } from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import type { Product } from '../../types/pos';
import { ProductCatalogPanel } from '../register/ProductCatalogPanel';

interface ProductSearchModalProps {
  initialQuery?: string;
  onSelectWeighedProduct: (product: Product) => void;
  onClose: () => void;
}

export const ProductSearchModal: React.FC<ProductSearchModalProps> = ({
  initialQuery = '',
  onSelectWeighedProduct,
  onClose,
}) => {
  const { scanBarcode, cartTotals } = usePOS();
  const [query, setQuery] = useState(initialQuery);

  const handleQuickScaleDemo = (ean13: string) => {
    scanBarcode(ean13);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-0 md:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Product Catalog & Visual Search"
    >
      <div className="w-full h-[100dvh] rounded-none md:max-w-6xl md:h-[86vh] md:rounded-xl bg-white border-0 md:border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="safe-top sticky top-0 z-10 shrink-0 px-3 py-2.5 md:px-5 md:py-3.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 md:gap-3">
          <div className="flex items-center gap-3 flex-1 min-w-0 md:min-w-[260px]">
            <div className="relative flex-1 md:max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus={typeof window !== 'undefined' ? window.innerWidth >= 1024 : false}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') onClose();
                }}
                placeholder="Filter by product name, SKU, PLU or barcode..."
                className="w-full h-11 md:h-10 pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
              />
            </div>

            {/* Quick Scale EAN-13 Test Chips */}
            <div className="hidden lg:flex items-center gap-1.5 text-xs">
              <span className="inline-flex items-center gap-1 text-slate-500 font-medium">
                <Scale className="w-3.5 h-3.5 text-[#2563EB]" />
                Scale PLU:
              </span>
              <button
                type="button"
                onClick={() => handleQuickScaleDemo('2000101012504')}
                className="px-2 py-1 rounded border border-slate-300 bg-white hover:border-[#2563EB] hover:text-[#2563EB] text-slate-700 font-mono text-[11px] cursor-pointer"
                title="Scan 1.250 kg Organic Cavendish Bananas (EAN-13 weight barcode)"
              >
                Bananas 1.25kg
              </button>
              <button
                type="button"
                onClick={() => handleQuickScaleDemo('2000102008506')}
                className="px-2 py-1 rounded border border-slate-300 bg-white hover:border-[#2563EB] hover:text-[#2563EB] text-slate-700 font-mono text-[11px] cursor-pointer"
                title="Scan 0.850 kg Honeycrisp Apples (EAN-13 weight barcode)"
              >
                Apples 0.85kg
              </button>
            </div>
          </div>

          <div className="hidden md:flex items-center gap-3">
            <div className="text-xs text-slate-600 tabular-nums">
              In receipt:{' '}
              <span className="font-bold text-slate-900">{cartTotals.lineCount} lines</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <span>Done (Esc)</span>
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close product search"
            className="md:hidden w-11 h-11 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-700 shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Embedded Light-Theme Product Catalog */}
        <div className="flex-1 min-h-0 overflow-hidden">
          <ProductCatalogPanel
            searchQuery={query}
            onSelectWeighedProduct={(prod) => {
              onClose();
              onSelectWeighedProduct(prod);
            }}
          />
        </div>

        <div className="md:hidden sticky bottom-0 z-10 shrink-0 px-4 pt-2.5 pb-safe bg-white border-t border-slate-200 flex items-center justify-between gap-3">
          <span className="text-xs font-semibold text-slate-600 tabular-nums">
            In receipt: <strong className="text-slate-900">{cartTotals.lineCount} lines</strong>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="h-11 px-5 rounded-lg bg-[#2563EB] active:bg-[#1D4ED8] text-white text-xs font-bold cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
