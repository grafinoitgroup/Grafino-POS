import React, { useMemo, useState } from 'react';
import { Calendar, Check, Package, X } from 'lucide-react';
import type { Discount, DocumentLineItem, Product } from '../../../../types/pos';
import { computeDocumentLine } from '../../../../utils/documentsEngine';
import { getActiveCurrencySymbol, roundMoney } from '../../../../utils/posEngine';

interface AddDocumentItemDrawerProps {
  product: Product;
  existingLine?: DocumentLineItem | null;
  defaultUseCostPrice: boolean;
  stockDirection?: 1 | -1 | 0;
  onConfirm: (line: DocumentLineItem) => void;
  onClose: () => void;
}

function formatCur(val: number): string {
  const sym = getActiveCurrencySymbol();
  const sign = val < 0 ? '-' : '';
  return `${sign}${sym}${Math.abs(val).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export const AddDocumentItemDrawer: React.FC<AddDocumentItemDrawerProps> = ({
  product,
  existingLine,
  defaultUseCostPrice,
  stockDirection = 0,
  onConfirm,
  onClose,
}) => {
  const initialBasePrice =
    existingLine?.priceBeforeTax ??
    existingLine?.unitPrice ??
    (defaultUseCostPrice ? product.costPrice : product.retailPrice);
  const initialTax = existingLine?.taxRate ?? (defaultUseCostPrice ? 0 : product.taxRate);

  const [quantity, setQuantity] = useState<string>(String(existingLine?.quantity ?? 1));
  const [priceBeforeTax, setPriceBeforeTax] = useState<string>(initialBasePrice.toFixed(2));
  const [taxRate, setTaxRate] = useState<string>(String(initialTax));
  const [priceWithTax, setPriceWithTax] = useState<string>(
    roundMoney(initialBasePrice * (1 + initialTax / 100)).toFixed(2)
  );
  const [discountType, setDiscountType] = useState<'percent' | 'fixed'>(
    existingLine?.discount?.type ?? 'percent'
  );
  const [discountValue, setDiscountValue] = useState<string>(
    String(existingLine?.discount?.value ?? 0)
  );
  const [manufactureDate, setManufactureDate] = useState<string>(
    existingLine?.manufactureDate ?? ''
  );
  const [expiryDate, setExpiryDate] = useState<string>(existingLine?.expiryDate ?? '');
  const [batchNumber, setBatchNumber] = useState<string>(existingLine?.batchNumber ?? '');

  const handlePriceBeforeTaxChange = (raw: string) => {
    setPriceBeforeTax(raw);
    const p = Number.parseFloat(raw);
    const t = Number.parseFloat(taxRate) || 0;
    if (!Number.isNaN(p) && p >= 0) {
      setPriceWithTax(roundMoney(p * (1 + t / 100)).toFixed(2));
    }
  };

  const handleTaxChange = (raw: string) => {
    setTaxRate(raw);
    const p = Number.parseFloat(priceBeforeTax) || 0;
    const t = Number.parseFloat(raw);
    if (!Number.isNaN(t) && t >= 0) {
      setPriceWithTax(roundMoney(p * (1 + t / 100)).toFixed(2));
    }
  };

  const handlePriceWithTaxChange = (raw: string) => {
    setPriceWithTax(raw);
    const pWith = Number.parseFloat(raw);
    const t = Number.parseFloat(taxRate) || 0;
    if (!Number.isNaN(pWith) && pWith >= 0) {
      const before = roundMoney(pWith / (1 + t / 100));
      setPriceBeforeTax(before.toFixed(2));
    }
  };

  const previewLine = useMemo(() => {
    const qtyNum = Math.max(0.001, Number.parseFloat(quantity) || 1);
    const pBefore = Math.max(0, Number.parseFloat(priceBeforeTax) || 0);
    const taxNum = Math.max(0, Number.parseFloat(taxRate) || 0);
    const discVal = Math.max(0, Number.parseFloat(discountValue) || 0);
    const discount: Discount | null =
      discVal > 0 ? { type: discountType, value: discVal } : null;

    return computeDocumentLine({
      lineId: existingLine?.lineId ?? `docline-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      product,
      quantity: qtyNum,
      priceBeforeTax: pBefore,
      taxRate: taxNum,
      discount,
      manufactureDate: manufactureDate.trim() || undefined,
      expiryDate: expiryDate.trim() || undefined,
      batchNumber: batchNumber.trim() || undefined,
    });
  }, [
    existingLine?.lineId,
    product,
    quantity,
    priceBeforeTax,
    taxRate,
    discountType,
    discountValue,
    manufactureDate,
    expiryDate,
    batchNumber,
  ]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if ((Number.parseFloat(quantity) || 0) <= 0) return;
    onConfirm(previewLine);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Add item ${product.name}`}
    >
      <button
        type="button"
        aria-label="Close item drawer"
        onClick={onClose}
        className="flex-1 cursor-default"
      />
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-white border-l border-slate-200 h-full flex flex-col shadow-2xl"
      >
        <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Package className="w-4 h-4 text-[#2563EB] shrink-0" />
              <h3 className="font-display text-sm font-bold text-slate-900 truncate">
                {existingLine ? 'Edit Document Item' : 'Add Stock Item'}
              </h3>
            </div>
            <p className="text-xs text-slate-600 mt-0.5 truncate">
              {product.name}{' '}
              <span className="font-mono text-slate-400">({product.sku})</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="w-8 h-8 rounded-lg hover:bg-slate-200/70 flex items-center justify-center text-slate-600 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 flex-1 overflow-y-auto space-y-4 text-xs">
          {/* Current Stock & Post-Save Stock Preview */}
          <div className="px-3.5 py-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
            <div>
              <div className="text-slate-600">Current Inventory Stock</div>
              {stockDirection !== 0 && (
                <div className="text-[11px] font-semibold mt-0.5 text-emerald-700">
                  {stockDirection > 0 ? 'Stock After Purchase Save:' : 'Stock After Save:'}{' '}
                  <span className="font-mono">
                    {Math.max(
                      0,
                      Math.round(
                        (product.stockQty +
                          stockDirection * (Number.parseFloat(quantity) || 0)) *
                          1000
                      ) / 1000
                    )}{' '}
                    {product.unit}
                  </span>
                </div>
              )}
            </div>
            <span className="font-mono tabular-nums font-bold text-slate-900">
              {product.stockQty} {product.unit}
            </span>
          </div>

          {/* Quantity */}
          <div>
            <label htmlFor="item-drawer-qty" className="block font-semibold text-slate-700 mb-1">
              Quantity ({product.unit}) *
            </label>
            <input
              id="item-drawer-qty"
              type="number"
              required
              autoFocus
              min={product.isWeighed ? '0.01' : '0.01'}
              step={product.isWeighed ? '0.01' : 'any'}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-300 font-mono text-sm font-bold text-slate-900 focus:outline-none focus:border-[#2563EB]"
            />
          </div>

          {/* Price Before Tax + Tax % + Price */}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="item-drawer-pbt" className="block font-semibold text-slate-700 mb-1">
                Price Before Tax
              </label>
              <input
                id="item-drawer-pbt"
                type="number"
                min="0"
                step="0.01"
                value={priceBeforeTax}
                onChange={(e) => handlePriceBeforeTaxChange(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg bg-slate-50 border border-slate-200 font-mono text-sm text-slate-900 focus:outline-none focus:border-[#2563EB]"
              />
            </div>
            <div>
              <label htmlFor="item-drawer-tax" className="block font-semibold text-slate-700 mb-1">
                Tax (%)
              </label>
              <input
                id="item-drawer-tax"
                type="number"
                min="0"
                max="100"
                step="0.25"
                value={taxRate}
                onChange={(e) => handleTaxChange(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg bg-slate-50 border border-slate-200 font-mono text-sm text-slate-900 focus:outline-none focus:border-[#2563EB]"
              />
            </div>
            <div>
              <label htmlFor="item-drawer-price" className="block font-semibold text-slate-700 mb-1">
                Price (Incl. Tax)
              </label>
              <input
                id="item-drawer-price"
                type="number"
                min="0"
                step="0.01"
                value={priceWithTax}
                onChange={(e) => handlePriceWithTaxChange(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg bg-slate-50 border border-slate-200 font-mono text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#2563EB]"
              />
            </div>
          </div>

          {/* Discount (% or fixed) */}
          <div className="grid grid-cols-12 gap-2.5">
            <div className="col-span-5">
              <label htmlFor="item-drawer-disctype" className="block font-semibold text-slate-700 mb-1">
                Discount Type
              </label>
              <select
                id="item-drawer-disctype"
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value as 'percent' | 'fixed')}
                className="w-full h-10 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900"
              >
                <option value="percent">Percent (%)</option>
                <option value="fixed">Fixed ($)</option>
              </select>
            </div>
            <div className="col-span-7">
              <label htmlFor="item-drawer-discval" className="block font-semibold text-slate-700 mb-1">
                Discount Value
              </label>
              <input
                id="item-drawer-discval"
                type="number"
                min="0"
                step="0.01"
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-200 font-mono text-sm text-slate-900 focus:outline-none focus:border-[#2563EB]"
              />
            </div>
          </div>

          {/* Optional Batch, Manufacture & Expiration Dates (FEFO Sync) */}
          <div className="space-y-3 pt-1">
            <div>
              <label htmlFor="item-drawer-batch" className="block font-semibold text-slate-700 mb-1">
                Batch / Lot # (Opt.)
              </label>
              <input
                id="item-drawer-batch"
                type="text"
                value={batchNumber}
                onChange={(e) => setBatchNumber(e.target.value)}
                placeholder="e.g. LOT-2026-01 (auto-generated if blank)"
                className="w-full h-10 px-2.5 rounded-lg bg-slate-50 border border-slate-200 font-mono text-xs text-slate-900"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="item-drawer-mfg" className="flex items-center gap-1 font-semibold text-slate-700 mb-1">
                  <Calendar className="w-3.5 h-3.5 text-slate-500" />
                  <span>Manufacture Date (Opt.)</span>
                </label>
                <input
                  id="item-drawer-mfg"
                  type="date"
                  value={manufactureDate}
                  onChange={(e) => setManufactureDate(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg bg-slate-50 border border-slate-200 font-mono text-xs text-slate-900"
                />
              </div>
              <div>
                <label htmlFor="item-drawer-exp" className="flex items-center gap-1 font-semibold text-slate-700 mb-1">
                  <Calendar className="w-3.5 h-3.5 text-amber-600" />
                  <span>Expiration Date (Opt.)</span>
                </label>
                <input
                  id="item-drawer-exp"
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg bg-slate-50 border border-slate-200 font-mono text-xs text-slate-900"
                />
              </div>
            </div>
          </div>

          {/* Live Calculated Summary */}
          <div className="p-4 rounded-xl bg-[#EFF6FF] border border-[#2563EB]/25 space-y-2 font-mono tabular-nums">
            <div className="flex justify-between text-slate-600">
              <span>Total Before Tax</span>
              <span className="font-semibold text-slate-900">
                {formatCur(previewLine.netBeforeTax)}
              </span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Discount</span>
              <span className="text-amber-700">-{formatCur(previewLine.discountAmount)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Tax ({previewLine.taxRate}%)</span>
              <span>{formatCur(previewLine.taxAmount)}</span>
            </div>
            <div className="flex justify-between text-sm font-extrabold text-[#1D4ED8] pt-2 border-t border-[#2563EB]/20">
              <span>Total</span>
              <span>{formatCur(previewLine.lineTotal)}</span>
            </div>
          </div>
        </div>

        <div className="px-5 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="h-10 px-6 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-display font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>OK</span>
          </button>
        </div>
      </form>
    </div>
  );
};
