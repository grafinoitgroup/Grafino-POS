import React from 'react';
import { Store } from 'lucide-react';
import type { AroniumDocument, Branch, StoreSettings } from '../../types/pos';
import { formatMoney, formatQuantity, roundMoney } from '../../utils/posEngine';
import {
  GRAFINO_POWERED_BY_LINE,
  getCustomReceiptFooter,
} from '../../utils/receiptPrinter';
import { BarcodeSvg } from './BarcodeSvg';

interface PrintViewProps {
  document: AroniumDocument;
  branch: Branch;
  settings: StoreSettings;
  paperSize?: '58mm' | '80mm';
}

const METHOD_LABELS: Record<string, string> = {
  cash: 'Cash',
  card: 'Credit/Debit Card',
  mobile: 'Mobile Wallet',
  credit: 'Customer Credit (Khata)',
  loyalty: 'Loyalty Points',
};

export const ThermalReceipt80mm: React.FC<PrintViewProps> = ({
  document,
  branch,
  settings,
  paperSize = '80mm',
}) => {
  const is58 = paperSize === '58mm';
  const sym = settings.currencySymbol || 'Rs.';
  const totalDiscount = roundMoney(
    document.itemDiscountsTotal + (document.promoDiscountsTotal || 0) + document.cartDiscountAmount
  );

  // Build tax rate breakdown
  const taxBuckets = new Map<number, { taxable: number; tax: number }>();
  for (const line of document.items) {
    const rate = document.taxExempt ? 0 : line.taxRate;
    const prev = taxBuckets.get(rate) ?? { taxable: 0, tax: 0 };
    taxBuckets.set(rate, {
      taxable: roundMoney(prev.taxable + line.netBeforeTax),
      tax: roundMoney(prev.tax + line.taxAmount),
    });
  }

  return (
    <div
      data-testid={is58 ? 'thermal-receipt-58mm' : 'thermal-receipt-80mm'}
      className={`printable-thermal-80mm mx-auto w-full ${
        is58 ? 'max-w-[236px] p-3 text-[10px]' : 'max-w-[320px] p-5 text-[11px]'
      } bg-white text-slate-950 rounded-lg font-mono leading-snug shadow-inner space-y-2.5 border border-slate-200`}
    >
      {/* Store Logo & Header */}
      <div className="text-center border-b border-dashed border-slate-400 pb-2.5 space-y-0.5">
        {settings.showLogoOnReceipt !== false && settings.logoDataUrl ? (
          <div className="flex flex-col items-center gap-1 mb-1">
            <img
              src={settings.logoDataUrl}
              alt={`${settings.companyName || 'Store'} logo`}
              data-testid="receipt-store-logo"
              className={`${is58 ? 'max-h-10 max-w-[130px]' : 'max-h-14 max-w-[180px]'} object-contain mx-auto`}
            />
            <span
              className={`font-display ${
                is58 ? 'text-sm' : 'text-base'
              } font-extrabold tracking-tight text-slate-950`}
            >
              {settings.companyName || 'GRAFINO POS'}
            </span>
          </div>
        ) : (
          <div className="inline-flex items-center justify-center gap-1.5 mb-1">
            <span className="w-6 h-6 rounded bg-slate-950 text-white flex items-center justify-center">
              <Store className="w-3.5 h-3.5" />
            </span>
            <span
              className={`font-display ${
                is58 ? 'text-sm' : 'text-base'
              } font-extrabold tracking-tight text-slate-950`}
            >
              {settings.companyName || 'GRAFINO POS'}
            </span>
          </div>
        )}
        <div className={`${is58 ? 'text-[9px]' : 'text-[10px]'} font-semibold text-slate-700`}>
          {branch.name}
        </div>
        <div className={`${is58 ? 'text-[9px]' : 'text-[10px]'} text-slate-600`}>
          {settings.address || branch.address}
        </div>
        <div className={`${is58 ? 'text-[9px]' : 'text-[10px]'} text-slate-600`}>
          Tel: {settings.phone || branch.phone} · Tax ID: {settings.taxNumber || branch.taxNumber}
        </div>
        {settings.receiptHeader && (
          <div className={`pt-1 ${is58 ? 'text-[9px]' : 'text-[10px]'} italic text-slate-600`}>
            {settings.receiptHeader}
          </div>
        )}
      </div>

      {/* Document Meta */}
      <div className="space-y-0.5 text-[10px] text-slate-700 border-b border-dashed border-slate-400 pb-2.5 tabular-nums">
        <div className="flex justify-between">
          <span>Document:</span>
          <span className="font-bold text-slate-950">
            {document.documentNumber} {document.type === '220' ? '(REFUND)' : ''}
          </span>
        </div>
        <div className="flex justify-between">
          <span>Date:</span>
          <span>{new Date(document.createdAt).toLocaleString()}</span>
        </div>
        <div className="flex justify-between">
          <span>Register:</span>
          <span>{document.registerName}</span>
        </div>
        <div className="flex justify-between">
          <span>Cashier:</span>
          <span>{document.cashierName}</span>
        </div>
        {document.customerName && (
          <div className="flex justify-between">
            <span>Customer:</span>
            <span className="font-semibold text-slate-950">{document.customerName}</span>
          </div>
        )}
        {document.relatedDocumentNumber && (
          <div className="flex justify-between">
            <span>Original Ref:</span>
            <span>{document.relatedDocumentNumber}</span>
          </div>
        )}
      </div>

      {/* Itemized Table with MRP */}
      <div className="border-b border-dashed border-slate-400 pb-2.5">
        <div className="grid grid-cols-12 text-[10px] font-bold text-slate-600 border-b border-slate-200 pb-1 mb-1.5">
          <span className="col-span-6">ITEM</span>
          <span className="col-span-2 text-right">MRP</span>
          <span className="col-span-4 text-right">NET</span>
        </div>
        <div className="space-y-1.5 tabular-nums">
          {document.items.map((line) => (
            <div key={line.lineId}>
              <div className="grid grid-cols-12 gap-1 items-baseline">
                <span className="col-span-6 font-semibold text-slate-950 leading-tight">
                  {line.name}
                </span>
                <span className="col-span-2 text-right text-[10px] text-slate-500">
                  {formatMoney(line.mrp || line.retailPrice, sym)}
                </span>
                <span className="col-span-4 text-right font-bold text-slate-950">
                  {formatMoney(line.lineTotal, sym)}
                </span>
              </div>
              <div className="text-[10px] text-slate-500 flex justify-between">
                <span>
                  {formatQuantity(line.quantity, line.isWeighed, line.unit)} ×{' '}
                  {formatMoney(line.unitPrice, sym)}
                  {line.packLabel ? ` [${line.packLabel}]` : ''}
                </span>
                {line.promoLabel && <span className="text-emerald-700">{line.promoLabel}</span>}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Totals & MRP Savings */}
      <div className="space-y-1 tabular-nums border-b border-dashed border-slate-400 pb-2.5">
        <div className="flex justify-between text-slate-600">
          <span>Gross Subtotal</span>
          <span>{formatMoney(document.subtotal, sym)}</span>
        </div>
        {totalDiscount > 0 && (
          <div className="flex justify-between text-slate-800">
            <span>Discounts & Promos</span>
            <span>-{formatMoney(totalDiscount, sym)}</span>
          </div>
        )}
        <div className="flex justify-between text-slate-600">
          <span>{document.taxExempt ? 'Tax (EXEMPT)' : 'Tax / VAT'}</span>
          <span>{formatMoney(document.taxTotal, sym)}</span>
        </div>
        <div className="flex justify-between text-sm font-extrabold text-slate-950 pt-1.5 border-t border-slate-300">
          <span>{document.type === '220' ? 'REFUND TOTAL' : 'GRAND TOTAL'}</span>
          <span>{formatMoney(document.grandTotal, sym)}</span>
        </div>

        {settings.showMrpSavings && document.totalSavings > 0 && (
          <div className="mt-1.5 py-1 px-2 rounded bg-slate-100 border border-slate-300 text-center font-bold text-[10px] text-slate-900">
            YOU SAVED {formatMoney(document.totalSavings, sym)} ON MRP TODAY!
          </div>
        )}
      </div>

      {/* Tax Breakdown */}
      <div className="space-y-0.5 text-[10px] text-slate-600 border-b border-dashed border-slate-400 pb-2 tabular-nums">
        <div className="font-bold text-slate-800 mb-0.5">Tax Breakdown</div>
        {Array.from(taxBuckets.entries()).map(([rate, bucket]) => (
          <div key={rate} className="flex justify-between">
            <span>VAT {rate}% (Base {formatMoney(bucket.taxable, sym)})</span>
            <span>{formatMoney(bucket.tax, sym)}</span>
          </div>
        ))}
      </div>

      {/* Payment Split */}
      <div className="space-y-0.5 text-[10px] text-slate-700 border-b border-dashed border-slate-400 pb-2.5 tabular-nums">
        <div className="font-bold text-slate-900 mb-0.5">Payment Split</div>
        {document.payments.map((p) => (
          <div key={p.id} className="flex justify-between">
            <span>{p.label || METHOD_LABELS[p.method] || p.method}</span>
            <span className="font-semibold">{formatMoney(p.amount, sym)}</span>
          </div>
        ))}
        <div className="flex justify-between pt-1 border-t border-slate-200 font-semibold text-slate-950">
          <span>Total Tendered</span>
          <span>{formatMoney(document.totalPaid, sym)}</span>
        </div>
        <div className="flex justify-between text-xs font-extrabold text-slate-950">
          <span>CHANGE DUE</span>
          <span>{formatMoney(document.changeDue, sym)}</span>
        </div>
      </div>

      {/* Scannable Receipt Barcode & Custom Footer */}
      {settings.showReceiptBarcode && (
        <div className="pt-1 flex justify-center">
          <BarcodeSvg value={document.documentNumber} height={38} showText={true} />
        </div>
      )}

      {getCustomReceiptFooter(settings.receiptFooter) && (
        <div className="text-center text-[10px] text-slate-600 whitespace-pre-line pt-1">
          {getCustomReceiptFooter(settings.receiptFooter)}
        </div>
      )}
      <div
        data-testid="receipt-powered-by-footer"
        className="text-center text-[9.5px] font-sans font-bold text-slate-950 pt-1"
      >
        {GRAFINO_POWERED_BY_LINE}
      </div>
    </div>
  );
};

export const A4InvoiceView: React.FC<PrintViewProps> = ({ document, branch, settings }) => {
  const sym = settings.currencySymbol || 'Rs.';
  const totalDiscount = roundMoney(
    document.itemDiscountsTotal + (document.promoDiscountsTotal || 0) + document.cartDiscountAmount
  );

  const docTypeLabel: Record<string, string> = {
    '100': 'GOODS RECEIVED NOTE (PURCHASE)',
    '200': 'TAX INVOICE',
    '220': 'CREDIT NOTE / SALES REFUND',
    '230': 'PROFORMA INVOICE',
    '300': 'INVENTORY COUNT SHEET',
    '400': 'LOSS & DAMAGE REPORT',
  };

  return (
    <div
      data-testid="a4-invoice-view"
      className="printable-a4-invoice mx-auto w-full max-w-[780px] bg-white text-slate-950 rounded-lg p-8 font-sans text-xs shadow-xl border border-slate-200 space-y-6"
    >
      {/* Invoice Header */}
      <div className="flex items-start justify-between border-b-2 border-slate-900 pb-5">
        <div>
          <div className="flex items-center gap-3">
            {settings.showLogoOnReceipt !== false && settings.logoDataUrl ? (
              <img
                src={settings.logoDataUrl}
                alt={`${settings.companyName || 'Store'} logo`}
                data-testid="invoice-store-logo"
                className="max-h-12 max-w-[140px] object-contain rounded"
              />
            ) : (
              <div className="w-9 h-9 rounded-lg bg-slate-950 text-white flex items-center justify-center shrink-0">
                <Store className="w-5 h-5" />
              </div>
            )}
            <div>
              <h2 className="font-display text-xl font-extrabold tracking-tight text-slate-950">
                {settings.companyName || 'Grafino POS'}
              </h2>
              <p className="text-[11px] text-slate-500">{settings.tagline}</p>
            </div>
          </div>
          <div className="mt-3 text-[11px] text-slate-600 space-y-0.5">
            <div>{branch.name}</div>
            <div>{settings.address || branch.address}</div>
            <div>
              Phone: {settings.phone || branch.phone} · Email: {settings.email}
            </div>
            <div className="font-mono">Tax / VAT ID: {settings.taxNumber || branch.taxNumber}</div>
          </div>
        </div>

        <div className="text-right space-y-1.5">
          <div className="font-display text-lg font-extrabold tracking-wide text-slate-950">
            {docTypeLabel[document.type] || 'INVOICE'}
          </div>
          <div className="font-mono tabular-nums text-sm font-bold text-emerald-700">
            #{document.documentNumber}
          </div>
          <div className="text-[11px] text-slate-600 tabular-nums">
            Issued: {new Date(document.createdAt).toLocaleString()}
          </div>
          <div className="text-[11px] text-slate-600">
            Register: {document.registerName} · Cashier: {document.cashierName}
          </div>
          <div className="pt-1 flex justify-end">
            <BarcodeSvg value={document.documentNumber} height={28} showText={false} />
          </div>
        </div>
      </div>

      {/* Bill To & Terms */}
      <div className="grid grid-cols-2 gap-6 bg-slate-50 p-4 rounded-lg border border-slate-200">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            {document.type === '100' ? 'Supplier' : 'Bill To'}
          </div>
          <div className="mt-1 font-display text-sm font-bold text-slate-950">
            {document.entityName || document.customerName || 'Walk-In Retail Customer'}
          </div>
          <div className="text-[11px] text-slate-600 capitalize">
            Price Tier: {document.priceTier}
            {document.taxExempt ? ' · Tax Exempt Certificate Applied' : ''}
          </div>
        </div>
        <div className="text-right">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
            Settlement Summary
          </div>
          <div className="mt-1 font-mono tabular-nums text-lg font-extrabold text-slate-950">
            {formatMoney(document.grandTotal, sym)}
          </div>
          <div className="text-[11px] text-slate-600 capitalize">Status: {document.status}</div>
        </div>
      </div>

      {/* Line Items Table */}
      <table className="w-full text-left border-collapse">
        <thead>
          <tr className="bg-slate-900 text-white text-[11px]">
            <th className="py-2.5 px-3 rounded-tl">SKU</th>
            <th className="py-2.5 px-3">Description</th>
            <th className="py-2.5 px-3 text-right">Qty</th>
            <th className="py-2.5 px-3 text-right">MRP</th>
            <th className="py-2.5 px-3 text-right">Unit Price</th>
            <th className="py-2.5 px-3 text-right">Tax</th>
            <th className="py-2.5 px-3 text-right rounded-tr">Line Total</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200 tabular-nums">
          {document.items.map((line) => (
            <tr key={line.lineId}>
              <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500">{line.sku}</td>
              <td className="py-2.5 px-3">
                <div className="font-semibold text-slate-900">{line.name}</div>
                {(line.packLabel || line.promoLabel) && (
                  <div className="text-[10px] text-slate-500">
                    {[line.packLabel, line.promoLabel].filter(Boolean).join(' · ')}
                  </div>
                )}
              </td>
              <td className="py-2.5 px-3 text-right font-mono">
                {formatQuantity(line.quantity, line.isWeighed, line.unit)}
              </td>
              <td className="py-2.5 px-3 text-right font-mono text-slate-500">
                {formatMoney(line.mrp || line.retailPrice, sym)}
              </td>
              <td className="py-2.5 px-3 text-right font-mono">{formatMoney(line.unitPrice, sym)}</td>
              <td className="py-2.5 px-3 text-right font-mono text-slate-600">
                {formatMoney(line.taxAmount, sym)}
              </td>
              <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-950">
                {formatMoney(line.lineTotal, sym)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Payment Details + Financial Totals */}
      <div className="grid grid-cols-12 gap-6 pt-2">
        <div className="col-span-6 space-y-2">
          <div className="font-display text-xs font-bold text-slate-900">Payment Breakdown</div>
          <div className="border border-slate-200 rounded-lg p-3 space-y-1.5 tabular-nums">
            {document.payments.length === 0 ? (
              <div className="text-slate-500">No direct tenders recorded.</div>
            ) : (
              document.payments.map((p) => (
                <div key={p.id} className="flex justify-between">
                  <span className="text-slate-700">
                    {p.label || METHOD_LABELS[p.method] || p.method}
                    {p.reference ? ` (${p.reference})` : ''}
                  </span>
                  <span className="font-mono font-semibold">{formatMoney(p.amount, sym)}</span>
                </div>
              ))
            )}
            <div className="pt-1.5 border-t border-slate-200 flex justify-between font-semibold">
              <span>Total Paid / Change Due</span>
              <span className="font-mono">
                {formatMoney(document.totalPaid, sym)} / {formatMoney(document.changeDue, sym)}
              </span>
            </div>
          </div>
        </div>

        <div className="col-span-6 space-y-1.5 tabular-nums">
          <div className="flex justify-between text-slate-600">
            <span>Gross Subtotal</span>
            <span className="font-mono">{formatMoney(document.subtotal, sym)}</span>
          </div>
          {totalDiscount > 0 && (
            <div className="flex justify-between text-amber-700">
              <span>Total Discounts & Promotions</span>
              <span className="font-mono">-{formatMoney(totalDiscount, sym)}</span>
            </div>
          )}
          <div className="flex justify-between text-slate-600">
            <span>{document.taxExempt ? 'Tax / VAT (EXEMPT)' : 'Tax / VAT'}</span>
            <span className="font-mono">{formatMoney(document.taxTotal, sym)}</span>
          </div>
          {document.totalSavings > 0 && (
            <div className="flex justify-between text-emerald-700 font-semibold">
              <span>Total Savings vs. MRP</span>
              <span className="font-mono">{formatMoney(document.totalSavings, sym)}</span>
            </div>
          )}
          <div className="pt-2 border-t-2 border-slate-900 flex justify-between text-base font-extrabold text-slate-950">
            <span>Grand Total</span>
            <span className="font-mono">{formatMoney(document.grandTotal, sym)}</span>
          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="pt-4 border-t border-slate-200 text-center space-y-1">
        {getCustomReceiptFooter(settings.receiptFooter) && (
          <div className="text-[11px] text-slate-500 whitespace-pre-line">
            {getCustomReceiptFooter(settings.receiptFooter)}
          </div>
        )}
        <div
          data-testid="invoice-powered-by-footer"
          className="text-[11px] font-bold text-slate-950"
        >
          {GRAFINO_POWERED_BY_LINE}
        </div>
      </div>
    </div>
  );
};
