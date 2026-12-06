import React, { useState } from 'react';
import { Delete, X } from 'lucide-react';

interface NumericKeypadModalProps {
  title: string;
  subtitle: string;
  unitLabel: string;
  allowDecimals: boolean;
  initialValue: number;
  onConfirm: (value: number) => void;
  onClose: () => void;
}

export const NumericKeypadModal: React.FC<NumericKeypadModalProps> = ({
  title,
  subtitle,
  unitLabel,
  allowDecimals,
  initialValue,
  onConfirm,
  onClose,
}) => {
  const [raw, setRaw] = useState<string>(
    allowDecimals ? initialValue.toFixed(3) : String(initialValue)
  );
  const [freshInput, setFreshInput] = useState<boolean>(true);

  const appendChar = (ch: string) => {
    if (ch === '.' && !allowDecimals) return;
    if (freshInput) {
      setFreshInput(false);
      setRaw(ch === '.' ? '0.' : ch);
      return;
    }
    if (ch === '.' && raw.includes('.')) return;
    setRaw((prev) => (prev === '0' && ch !== '.' ? ch : prev + ch));
  };

  const handleConfirm = (e?: React.FormEvent) => {
    e?.preventDefault();
    const parsed = Number.parseFloat(raw);
    if (Number.isNaN(parsed)) return;
    onConfirm(parsed);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[1px] flex items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full h-[100dvh] rounded-none md:h-auto md:max-w-xs md:rounded-xl bg-white border-0 md:border border-slate-200 overflow-hidden shadow-2xl flex flex-col">
        <div className="safe-top sticky top-0 z-10 shrink-0 px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="min-w-0 pr-2">
            <h2 className="font-display text-sm font-bold text-slate-900">{title}</h2>
            <p className="text-xs text-slate-500 truncate">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close numeric keypad"
            className="w-10 h-10 md:w-8 md:h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-700 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="flex-1 min-h-0 flex flex-col">
          <div className="p-4 space-y-3 flex-1 min-h-0 overflow-y-auto">
            <div className="relative">
              <input
                type="text"
                inputMode="decimal"
                aria-label={`${title} value`}
                value={raw}
                onChange={(e) => {
                  setFreshInput(false);
                  setRaw(e.target.value.replace(allowDecimals ? /[^0-9.]/g : /[^0-9]/g, ''));
                }}
                className="w-full h-14 pl-4 pr-14 rounded-lg bg-slate-50 border border-slate-200 font-mono tabular-nums text-2xl font-bold text-right text-slate-900 focus:outline-none focus:border-[#2563EB]/40"
              />
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 font-mono text-xs font-semibold text-[#2563EB]">
                {unitLabel}
              </span>
            </div>

            {allowDecimals && (
              <div className="grid grid-cols-4 gap-1.5">
                {[0.25, 0.5, 1.0, 1.5].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setFreshInput(false);
                      setRaw(preset.toFixed(3));
                    }}
                    className="h-11 md:h-8 rounded bg-slate-50 hover:bg-slate-100 border border-slate-200 font-mono tabular-nums text-[11px] font-semibold text-slate-700 cursor-pointer"
                  >
                    {preset} kg
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              {['7', '8', '9', '4', '5', '6', '1', '2', '3'].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => appendChar(d)}
                  className="h-14 md:h-12 rounded-lg bg-slate-50 hover:bg-slate-100 active:bg-slate-200 border border-slate-200 font-mono text-lg font-semibold text-slate-900 cursor-pointer"
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                onClick={() => (allowDecimals ? appendChar('.') : setRaw(''))}
                className="h-14 md:h-12 rounded-lg bg-slate-50 hover:bg-slate-100 active:bg-slate-200 border border-slate-200 font-mono text-lg font-semibold text-slate-800 cursor-pointer"
              >
                {allowDecimals ? '.' : 'C'}
              </button>
              <button
                type="button"
                onClick={() => appendChar('0')}
                className="h-14 md:h-12 rounded-lg bg-slate-50 hover:bg-slate-100 active:bg-slate-200 border border-slate-200 font-mono text-lg font-semibold text-slate-900 cursor-pointer"
              >
                0
              </button>
              <button
                type="button"
                onClick={() => {
                  setFreshInput(false);
                  setRaw((prev) => prev.slice(0, -1) || '0');
                }}
                aria-label="Backspace quantity"
                className="h-14 md:h-12 rounded-lg bg-slate-50 hover:bg-slate-100 active:bg-slate-200 border border-slate-200 flex items-center justify-center text-slate-700 cursor-pointer"
              >
                <Delete className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="sticky bottom-0 z-10 shrink-0 px-4 pt-3 pb-safe md:p-4 md:pt-0 bg-white border-t border-slate-200 md:border-t-0">
            <button
              type="submit"
              className="w-full h-12 md:h-11 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-display font-bold text-sm cursor-pointer"
            >
              Confirm Quantity
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
