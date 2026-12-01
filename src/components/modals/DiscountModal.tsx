import React, { useState } from 'react';
import { Banknote, Percent, X } from 'lucide-react';
import type { Discount, DiscountType } from '../../types/pos';
import { getActiveCurrencySymbol } from '../../utils/posEngine';

interface DiscountModalProps {
  title: string;
  subtitle: string;
  initialDiscount: Discount | null;
  onApply: (discount: Discount | null) => void;
  onClose: () => void;
}

export const DiscountModal: React.FC<DiscountModalProps> = ({
  title,
  subtitle,
  initialDiscount,
  onApply,
  onClose,
}) => {
  const currencySymbol = getActiveCurrencySymbol();
  const [type, setType] = useState<DiscountType>(initialDiscount?.type ?? 'percent');
  const [valueInput, setValueInput] = useState<string>(
    initialDiscount ? String(initialDiscount.value) : ''
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number.parseFloat(valueInput);
    if (Number.isNaN(numeric) || numeric <= 0) {
      onApply(null);
      return;
    }
    onApply({
      type,
      value: type === 'percent' ? Math.min(100, numeric) : numeric,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-sm bg-white border border-slate-200 rounded-xl overflow-hidden shadow-2xl">
        <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">{title}</h2>
            <p className="text-xs text-slate-500 truncate max-w-[240px]">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close discount modal"
            className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setType('percent')}
              aria-pressed={type === 'percent'}
              className={`h-11 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                type === 'percent'
                  ? 'bg-[#EFF6FF] border-[#2563EB]/40 text-[#2563EB]' : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              <Percent className="w-4 h-4" />
              <span>Percentage (%)</span>
            </button>
            <button
              type="button"
              onClick={() => setType('fixed')}
              aria-pressed={type === 'fixed'}
              className={`h-11 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                type === 'fixed'
                  ? 'bg-[#EFF6FF] border-[#2563EB]/40 text-[#2563EB]' : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              <Banknote className="w-4 h-4" />
              <span>Fixed Amount ({currencySymbol.trim()})</span>
            </button>
          </div>

          <div>
            <label
              htmlFor="discount-value-input"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Discount Value ({type === 'percent' ? '%' : currencySymbol.trim()})
            </label>
            <input
              id="discount-value-input"
              type="number"
              step="0.01"
              min="0"
              max={type === 'percent' ? 100 : undefined}
              value={valueInput}
              onChange={(e) => setValueInput(e.target.value)}
              placeholder={type === 'percent' ? 'e.g., 10' : 'e.g., 5.00'}
              autoFocus
              className="w-full h-12 px-4 rounded-lg bg-slate-50 border border-slate-200 font-mono tabular-nums text-xl font-bold text-slate-900 focus:outline-none focus:border-[#2563EB]/40"
            />
          </div>

          {/* Quick Presets */}
          <div className="grid grid-cols-4 gap-2">
            {(type === 'percent' ? [5, 10, 15, 20] : [1, 2, 5, 10]).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setValueInput(String(preset))}
                className="h-9 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 font-mono tabular-nums text-xs font-semibold text-slate-800 cursor-pointer"
              >
                {type === 'percent' ? `${preset}%` : `${currencySymbol}${preset}`}
              </button>
            ))}
          </div>

          <div className="pt-2 flex items-center gap-2">
            {initialDiscount && (
              <button
                type="button"
                onClick={() => onApply(null)}
                className="h-11 px-3.5 rounded-lg bg-red-50 hover:bg-red-100 border border-red-200 text-xs font-semibold text-red-700 cursor-pointer"
              >
                Clear
              </button>
            )}
            <button
              type="submit"
              className="flex-1 h-11 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-display font-bold text-sm cursor-pointer"
            >
              Apply Discount
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
