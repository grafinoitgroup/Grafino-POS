import React, { useMemo, useState } from 'react';
import { Check, ChevronRight, X } from 'lucide-react';
import type { DocumentType } from '../../../../types/pos';
import { DOCUMENT_TYPE_CATALOG, type DocumentTypeInfo } from '../../../../utils/documentsEngine';

interface SelectDocumentTypeModalProps {
  onSelect: (type: DocumentType) => void;
  onClose: () => void;
}

const CATEGORIES: Array<DocumentTypeInfo['category']> = ['Expenses', 'Sales', 'Inventory', 'Loss'];

export const SelectDocumentTypeModal: React.FC<SelectDocumentTypeModalProps> = ({
  onSelect,
  onClose,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<DocumentTypeInfo['category']>('Expenses');
  const [selectedType, setSelectedType] = useState<DocumentType>('100');

  const typesInCategory = useMemo(
    () =>
      Object.values(DOCUMENT_TYPE_CATALOG).filter(
        (info) => info.category === selectedCategory
      ),
    [selectedCategory]
  );

  const handleCategoryPick = (cat: DocumentTypeInfo['category']) => {
    setSelectedCategory(cat);
    const first = Object.values(DOCUMENT_TYPE_CATALOG).find((i) => i.category === cat);
    if (first) setSelectedType(first.type);
  };

  const activeInfo = DOCUMENT_TYPE_CATALOG[selectedType];

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Select document type"
    >
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden flex flex-col">
        <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">Select document type</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Choose a document category and transaction type to open in a new editor tab.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close document type selector"
            className="w-8 h-8 rounded-lg hover:bg-slate-200/70 flex items-center justify-center text-slate-600 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Two-column Aronium picker */}
        <div className="p-5">
          <div className="grid grid-cols-12 border border-slate-200 rounded-lg overflow-hidden min-h-[250px] bg-white">
            {/* Left Column: Categories */}
            <div
              className="col-span-4 bg-slate-50 border-r border-slate-200 divide-y divide-slate-200/70"
              role="listbox"
              aria-label="Document categories"
            >
              {CATEGORIES.map((cat) => {
                const active = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => handleCategoryPick(cat)}
                    className={`w-full px-4 py-3 text-left text-sm font-semibold flex items-center justify-between transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#2563EB] text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span>{cat}</span>
                    {active && <ChevronRight className="w-4 h-4 shrink-0" />}
                  </button>
                );
              })}
            </div>

            {/* Right Column: Types in Selected Category */}
            <div
              className="col-span-8 p-2 space-y-1.5 bg-white"
              role="listbox"
              aria-label="Document types"
            >
              {typesInCategory.map((info) => {
                const active = selectedType === info.type;
                return (
                  <button
                    key={info.type}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => setSelectedType(info.type)}
                    onDoubleClick={() => onSelect(info.type)}
                    className={`w-full px-4 py-3 rounded-lg text-left transition-colors cursor-pointer border ${
                      active
                        ? 'bg-[#EFF6FF] border-[#2563EB] text-[#1D4ED8]'
                        : 'bg-white border-transparent hover:bg-slate-50 text-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-sm">{info.label}</span>
                      {info.stockDirection !== 0 && (
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                            info.stockDirection > 0
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-amber-50 text-amber-700 border border-amber-200'
                          }`}
                        >
                          {info.stockDirection > 0 ? '+ Adds Stock' : '- Deducts Stock'}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-500">{info.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {activeInfo && (
            <div className="mt-3 px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-center justify-between gap-2">
              <span>
                Selected: <strong className="text-slate-900 font-mono">{activeInfo.label}</strong>
              </span>
              {activeInfo.affectsSupplierKhata && (
                <span className="text-[11px] font-semibold text-[#2563EB]">
                  Auto-syncs with Supplier Khata (Accounts Payable)
                </span>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={() => onSelect(selectedType)}
            className="h-10 px-6 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-display font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>OK</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <X className="w-4 h-4" />
            <span>Cancel</span>
          </button>
        </div>
      </div>
    </div>
  );
};
