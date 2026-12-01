import React from 'react';
import { Download, Printer, X } from 'lucide-react';
import type { AroniumDocument, Branch, Entity, StoreSettings } from '../../../../types/pos';
import {
  DOCUMENT_TYPE_CATALOG,
  formatPaymentTypeLabel,
  getDocumentPaidStatus,
  type SupplierKhataSummary,
} from '../../../../utils/documentsEngine';

import { getActiveCurrencySymbol } from '../../../../utils/posEngine';

interface DocumentPrintModalProps {
  mode: 'document' | 'khata';
  document?: AroniumDocument | null;
  supplier?: Entity | null;
  khata?: SupplierKhataSummary | null;
  branch: Branch;
  settings: StoreSettings;
  onClose: () => void;
}

function fmtMoney(n: number): string {
  const sym = getActiveCurrencySymbol();
  const sign = n < 0 ? '-' : '';
  return `${sign}${sym}${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export const DocumentPrintModal: React.FC<DocumentPrintModalProps> = ({
  mode,
  document,
  supplier,
  khata,
  branch,
  settings,
  onClose,
}) => {
  const docPay = document ? getDocumentPaidStatus(document) : null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'document' ? 'Document Print Preview' : 'Supplier Khata Print Preview'}
    >
      <div className="w-full max-w-4xl bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Toolbar */}
        <div className="no-print px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-bold text-slate-900">
              {mode === 'document' && document
                ? `Print Preview — ${document.documentNumber}`
                : `Supplier Khata Statement — ${supplier?.name ?? ''}`}
            </h3>
            <p className="text-xs text-slate-500">
              Print directly or choose &ldquo;Save as PDF&rdquo; in your browser print dialog.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="h-9 px-3.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#2563EB]" />
              <span>Save as PDF</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="h-9 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-display font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close print preview"
              className="w-9 h-9 rounded-lg hover:bg-slate-200/70 flex items-center justify-center text-slate-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Sheet */}
        <div className="p-6 overflow-y-auto bg-slate-100 flex-1">
          <div className="bg-white border border-slate-200 rounded-lg p-8 shadow-sm text-slate-900 max-w-3xl mx-auto space-y-6">
            {/* Store Header */}
            <div className="flex items-start justify-between gap-4 pb-5 border-b border-slate-200">
              <div className="flex items-start gap-3">
                {settings.showLogoOnReceipt !== false && settings.logoDataUrl && (
                  <img
                    src={settings.logoDataUrl}
                    alt={`${settings.companyName || branch.name} logo`}
                    className="max-h-12 max-w-[130px] object-contain rounded shrink-0"
                  />
                )}
                <div>
                  <div className="font-display text-xl font-extrabold text-slate-900">
                    {settings.companyName || branch.name}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">{settings.address || branch.address}</div>
                  <div className="text-xs text-slate-500">
                    Tel: {settings.phone || branch.phone} · Tax ID: {settings.taxNumber || branch.taxNumber}
                  </div>
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs font-bold uppercase tracking-wider text-[#2563EB]">
                  {mode === 'document' && document
                    ? DOCUMENT_TYPE_CATALOG[document.type]?.label ?? document.type
                    : 'Supplier Khata Statement'}
                </div>
                {mode === 'document' && document && (
                  <>
                    <div className="font-mono text-lg font-extrabold text-slate-900 mt-0.5">
                      {document.documentNumber}
                    </div>
                    {document.externalDocument && (
                      <div className="text-xs text-slate-500 font-mono">
                        Ext Ref: {document.externalDocument}
                      </div>
                    )}
                  </>
                )}
                <div className="text-xs text-slate-500 mt-1">
                  Printed: {new Date().toLocaleDateString()}
                </div>
              </div>
            </div>

            {mode === 'document' && document && docPay && (
              <>
                {/* Document Metadata Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs p-4 rounded-lg bg-slate-50 border border-slate-200">
                  <div>
                    <div className="text-slate-500">Supplier / Party</div>
                    <div className="font-bold text-slate-900 mt-0.5">
                      {document.entityName || document.customerName || 'Walk-in'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Document Date</div>
                    <div className="font-mono font-semibold text-slate-900 mt-0.5">
                      {document.createdAt.slice(0, 10)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Due Date</div>
                    <div className="font-mono font-semibold text-slate-900 mt-0.5">
                      {document.dueDate || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Payment Status</div>
                    <div className="font-bold uppercase mt-0.5 text-[#2563EB]">
                      {docPay.paidStatus === 'paid'
                        ? 'Paid'
                        : docPay.paidStatus === 'partial'
                          ? 'Partially Paid'
                          : 'Unpaid'}
                    </div>
                  </div>
                </div>

                {/* Line Items Table */}
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b-2 border-slate-200 text-slate-500 uppercase text-[10px]">
                      <th className="py-2 text-left">Code</th>
                      <th className="py-2 text-left">Item</th>
                      <th className="py-2 text-right">Qty</th>
                      <th className="py-2 text-right">Price Ex-Tax</th>
                      <th className="py-2 text-right">Tax</th>
                      <th className="py-2 text-right">Discount</th>
                      <th className="py-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {document.items.map((l) => (
                      <tr key={l.lineId}>
                        <td className="py-2 text-slate-600">{l.sku}</td>
                        <td className="py-2 font-sans font-semibold text-slate-900">
                          {l.name}
                          {l.expiryDate && (
                            <span className="ml-2 text-[10px] font-mono text-slate-400">
                              Exp {l.expiryDate}
                            </span>
                          )}
                        </td>
                        <td className="py-2 text-right">
                          {l.quantity} {l.unit}
                        </td>
                        <td className="py-2 text-right">
                          {fmtMoney(l.priceBeforeTax ?? l.unitPrice)}
                        </td>
                        <td className="py-2 text-right">{l.taxRate}%</td>
                        <td className="py-2 text-right text-amber-700">
                          {l.discountAmount > 0 ? `-${fmtMoney(l.discountAmount)}` : '0.00'}
                        </td>
                        <td className="py-2 text-right font-bold text-slate-900">
                          {fmtMoney(l.lineTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {/* Payment History + Totals Summary */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-4 border-t border-slate-200">
                  <div>
                    <div className="text-xs font-bold uppercase text-slate-600 mb-2">
                      Payment History ({document.payments.length})
                    </div>
                    {document.payments.length === 0 ? (
                      <p className="text-xs text-slate-400">No installments recorded yet.</p>
                    ) : (
                      <div className="space-y-1.5 text-xs font-mono tabular-nums">
                        {document.payments.map((p) => (
                          <div
                            key={p.id}
                            className="flex items-center justify-between py-1 border-b border-slate-100"
                          >
                            <span className="font-sans text-slate-700">
                              {p.date || document.createdAt.slice(0, 10)} ·{' '}
                              {formatPaymentTypeLabel(p.method)}
                            </span>
                            <span className="font-bold text-emerald-700">
                              {fmtMoney(p.amount + (p.roundingAdjustment || 0))}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    {document.note && (
                      <div className="mt-4 text-xs text-slate-600">
                        <strong className="text-slate-800">Note:</strong> {document.note}
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5 text-xs font-mono tabular-nums bg-slate-50 p-4 rounded-lg border border-slate-200">
                    <div className="flex justify-between text-slate-600">
                      <span>Total Before Tax</span>
                      <span>{fmtMoney(document.subtotal)}</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Tax</span>
                      <span>{fmtMoney(document.taxTotal)}</span>
                    </div>
                    {document.cartDiscountAmount > 0 && (
                      <div className="flex justify-between text-amber-700">
                        <span>Document Discount</span>
                        <span>-{fmtMoney(document.cartDiscountAmount)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-sm font-extrabold text-slate-900 pt-2 border-t border-slate-200">
                      <span>Grand Total</span>
                      <span>{fmtMoney(document.grandTotal)}</span>
                    </div>
                    <div className="flex justify-between text-emerald-700 font-bold">
                      <span>Total Paid</span>
                      <span>{fmtMoney(docPay.totalPaid)}</span>
                    </div>
                    <div className="flex justify-between text-sm font-extrabold text-[#2563EB] pt-1.5 border-t border-slate-200">
                      <span>Remaining Balance</span>
                      <span>{fmtMoney(docPay.remainingBalance)}</span>
                    </div>
                  </div>
                </div>
              </>
            )}

            {mode === 'khata' && supplier && khata && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs p-4 rounded-lg bg-slate-50 border border-slate-200">
                  <div>
                    <div className="text-slate-500">Supplier Account</div>
                    <div className="font-bold text-base text-slate-900 mt-0.5">{supplier.name}</div>
                    <div className="text-slate-600 mt-0.5">
                      Code: {supplier.code} · {supplier.phone}
                    </div>
                    {supplier.address && <div className="text-slate-500">{supplier.address}</div>}
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-right font-mono tabular-nums">
                    <div>
                      <div className="font-sans text-[10px] uppercase text-slate-500">Purchases</div>
                      <div className="font-bold text-slate-900 mt-1">
                        {fmtMoney(khata.totalPurchases)}
                      </div>
                    </div>
                    <div>
                      <div className="font-sans text-[10px] uppercase text-slate-500">Paid</div>
                      <div className="font-bold text-emerald-700 mt-1">
                        {fmtMoney(khata.totalPaid)}
                      </div>
                    </div>
                    <div>
                      <div className="font-sans text-[10px] uppercase text-slate-500">Payable</div>
                      <div className="font-extrabold text-[#2563EB] mt-1">
                        {fmtMoney(khata.totalPayable)}
                      </div>
                    </div>
                  </div>
                </div>

                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b-2 border-slate-200 text-slate-500 uppercase text-[10px]">
                      <th className="py-2 text-left">Date</th>
                      <th className="py-2 text-left">Document / Ref</th>
                      <th className="py-2 text-left">Description</th>
                      <th className="py-2 text-right">+ Bill</th>
                      <th className="py-2 text-right">- Paid</th>
                      <th className="py-2 text-right">Running Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {khata.entries.map((row) => (
                      <tr key={row.id}>
                        <td className="py-2 text-slate-600 whitespace-nowrap">{row.date}</td>
                        <td className="py-2 font-semibold text-slate-900 whitespace-nowrap">
                          {row.documentNumber}
                        </td>
                        <td className="py-2 font-sans text-slate-700">{row.description}</td>
                        <td className="py-2 text-right text-slate-900">
                          {row.billAmount > 0 ? `+${fmtMoney(row.billAmount)}` : '—'}
                        </td>
                        <td className="py-2 text-right text-emerald-700">
                          {row.paidAmount > 0 ? `-${fmtMoney(row.paidAmount)}` : '—'}
                        </td>
                        <td className="py-2 text-right font-bold text-slate-900">
                          {fmtMoney(row.runningBalance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
