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
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="Product Catalog & Visual Search"
    >
      <div className="w-full max-w-6xl h-[86vh] bg-white border border-slate-200 rounded-xl shadow-2xl flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-1 min-w-[260px]">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') onClose();
                }}
                placeholder="Filter by product name, SKU, PLU or barcode..."
                className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/15"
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

          <div className="flex items-center gap-3">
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
      </div>
    </div>
  );
};
