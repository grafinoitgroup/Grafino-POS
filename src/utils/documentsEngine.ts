import type {
  AroniumDocument,
  Discount,
  DocumentLineItem,
  DocumentType,
  PaidStatus,
  PaymentSplit,
  Product,
} from '../types/pos';
import { roundMoney, roundWeight } from './posEngine';

export interface DocumentTypeInfo {
  type: DocumentType;
  category: 'Expenses' | 'Sales' | 'Inventory' | 'Loss';
  label: string;
  shortLabel: string;
  description: string;
  stockDirection: 1 | -1 | 0; // +1 adds stock, -1 deducts stock, 0 neutral
  affectsSupplierKhata: boolean;
}

export const DOCUMENT_TYPE_CATALOG: Record<DocumentType, DocumentTypeInfo> = {
  '100': {
    type: '100',
    category: 'Expenses',
    label: '100 - Purchase',
    shortLabel: 'Purchase',
    description: 'Adds purchased stock to inventory and creates a supplier payable (Khata bill).',
    stockDirection: 1,
    affectsSupplierKhata: true,
  },
  '120': {
    type: '120',
    category: 'Expenses',
    label: '120 - Stock Return',
    shortLabel: 'Stock Return',
    description: 'Returns goods to supplier, deducts stock, and reduces supplier payable balance.',
    stockDirection: -1,
    affectsSupplierKhata: true,
  },
  '200': {
    type: '200',
    category: 'Sales',
    label: '200 - Sale',
    shortLabel: 'Sale',
    description: 'Customer sales invoice deducting inventory stock.',
    stockDirection: -1,
    affectsSupplierKhata: false,
  },
  '220': {
    type: '220',
    category: 'Sales',
    label: '220 - Refund',
    shortLabel: 'Refund',
    description: 'Customer return / refund document.',
    stockDirection: 1,
    affectsSupplierKhata: false,
  },
  '230': {
    type: '230',
    category: 'Sales',
    label: '230 - Proforma',
    shortLabel: 'Proforma',
    description: 'Quotation / Proforma invoice without stock impact.',
    stockDirection: 0,
    affectsSupplierKhata: false,
  },
  '300': {
    type: '300',
    category: 'Inventory',
    label: '300 - Inventory Count',
    shortLabel: 'Inventory Count',
    description: 'Physical stock count reconciliation document.',
    stockDirection: 0,
    affectsSupplierKhata: false,
  },
  '400': {
    type: '400',
    category: 'Loss',
    label: '400 - Loss & Damage',
    shortLabel: 'Loss & Damage',
    description: 'Write-off for damaged, expired, or lost inventory stock.',
    stockDirection: -1,
    affectsSupplierKhata: false,
  },
};

export const DOCUMENT_PAYMENT_TYPES: Array<{ id: string; label: string }> = [
  { id: 'cash', label: 'Cash' },
  { id: 'bank_transfer', label: 'Bank Transfer' },
  { id: 'jazzcash_easypaisa', label: 'JazzCash / EasyPaisa' },
  { id: 'cheque', label: 'Cheque' },
  { id: 'card', label: 'Credit / Debit Card' },
];

export function formatPaymentTypeLabel(method: string): string {
  const found = DOCUMENT_PAYMENT_TYPES.find((m) => m.id === method);
  if (found) return found.label;
  if (method === 'mobile') return 'Mobile Wallet';
  if (method === 'credit') return 'Credit / Udhar';
  if (method === 'loyalty') return 'Loyalty Points';
  return method.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Formats document numbers in Aronium's YY-TTT-XXXXXX format (e.g. 26-100-000001).
 */
export function formatAroniumDocumentNumber(
  type: DocumentType,
  sequence: number,
  date: Date = new Date()
): string {
  const yy = String(date.getFullYear()).slice(-2);
  return `${yy}-${type}-${String(sequence).padStart(6, '0')}`;
}

export function formatDraftDocumentNumber(
  type: DocumentType,
  date: Date = new Date()
): string {
  const yy = String(date.getFullYear()).slice(-2);
  return `${yy}-${type}-??????`;
}

export function getNextYearlyDocumentSequence(
  documents: AroniumDocument[],
  type: DocumentType,
  date: Date = new Date()
): number {
  const yy = String(date.getFullYear()).slice(-2);
  let maxSeq = 0;
  for (const doc of documents) {
    if (doc.type !== type) continue;
    // Matches both YY-100-000001 and legacy 100-00001
    const yearlyMatch = doc.documentNumber.match(/^(\d{2})-(\d{3})-(\d+)$/);
    if (yearlyMatch && yearlyMatch[1] === yy && yearlyMatch[2] === type) {
      const n = Number.parseInt(yearlyMatch[3], 10);
      if (!Number.isNaN(n) && n > maxSeq) maxSeq = n;
      continue;
    }
    const legacyMatch = doc.documentNumber.match(/^(\d{3})-(\d+)$/);
    if (legacyMatch && legacyMatch[1] === type) {
      const n = Number.parseInt(legacyMatch[2], 10);
      if (!Number.isNaN(n) && n > maxSeq) maxSeq = n;
    }
  }
  return maxSeq + 1;
}

/**
 * Auto-sync payment status rules:
 * - Payments Total <= 0 -> 'unpaid' (isPaid = false)
 * - 0 < Payments Total < Document Total -> 'partial' (isPaid = false)
 * - Payments Total >= Document Total -> 'paid' (isPaid = true)
 */
export function computeDocumentPaymentStatus(
  grandTotal: number,
  payments: PaymentSplit[]
): {
  totalPaid: number;
  remainingBalance: number;
  paidStatus: PaidStatus;
  isPaid: boolean;
} {
  const safeTotal = roundMoney(Math.max(0, grandTotal));
  const totalPaid = roundMoney(
    payments.reduce((sum, p) => sum + (p.amount || 0) + (p.roundingAdjustment || 0), 0)
  );
  const remainingBalance = roundMoney(Math.max(0, safeTotal - totalPaid));

  if (safeTotal === 0) {
    return {
      totalPaid,
      remainingBalance: 0,
      paidStatus: totalPaid > 0 ? 'paid' : 'unpaid',
      isPaid: totalPaid > 0,
    };
  }

  if (totalPaid <= 0) {
    return {
      totalPaid: 0,
      remainingBalance: safeTotal,
      paidStatus: 'unpaid',
      isPaid: false,
    };
  }

  if (totalPaid + 0.005 >= safeTotal) {
    return {
      totalPaid,
      remainingBalance: 0,
      paidStatus: 'paid',
      isPaid: true,
    };
  }

  return {
    totalPaid,
    remainingBalance,
    paidStatus: 'partial',
    isPaid: false,
  };
}

export function getDocumentPaidStatus(doc: AroniumDocument): {
  totalPaid: number;
  remainingBalance: number;
  paidStatus: PaidStatus;
  isPaid: boolean;
} {
  if (doc.payments && doc.payments.length > 0) {
    // On customer 200 Sales, 'credit' (Credit / Udhar) splits represent unpaid customer debt, not cash collected
    const effectivePayments =
      doc.type === '200' ? doc.payments.filter((p) => p.method !== 'credit') : doc.payments;
    return computeDocumentPaymentStatus(doc.grandTotal, effectivePayments);
  }
  // Fallback for legacy completed documents without split entries
  if (doc.totalPaid > 0 && doc.paidStatus !== 'unpaid') {
    return computeDocumentPaymentStatus(doc.grandTotal, [
      { id: 'legacy', method: 'cash', amount: doc.totalPaid },
    ]);
  }
  return computeDocumentPaymentStatus(doc.grandTotal, []);
}

export function computeDocumentLine(params: {
  lineId: string;
  product: Product;
  quantity: number;
  priceBeforeTax: number;
  taxRate: number;
  discount: Discount | null;
  expiryDate?: string;
  manufactureDate?: string;
  batchNumber?: string;
}): DocumentLineItem {
  const qty = Math.max(0.001, params.product.isWeighed ? roundWeight(params.quantity) : roundWeight(params.quantity));
  const priceBeforeTax = roundMoney(Math.max(0, params.priceBeforeTax));
  const taxRate = Math.max(0, params.taxRate);
  const unitPriceWithTax = roundMoney(priceBeforeTax * (1 + taxRate / 100));

  const grossBeforeTax = roundMoney(priceBeforeTax * qty);
  let discountAmount = 0;
  if (params.discount && params.discount.value > 0) {
    if (params.discount.type === 'percent') {
      discountAmount = roundMoney(grossBeforeTax * (Math.min(100, params.discount.value) / 100));
    } else {
      discountAmount = roundMoney(Math.min(grossBeforeTax, params.discount.value));
    }
  }

  const netBeforeTax = roundMoney(Math.max(0, grossBeforeTax - discountAmount));
  const taxAmount = roundMoney(netBeforeTax * (taxRate / 100));
  const lineTotal = roundMoney(netBeforeTax + taxAmount);

  return {
    lineId: params.lineId,
    productId: params.product.id,
    sku: params.product.sku,
    name: params.product.name,
    categoryId: params.product.categoryId,
    unit: params.product.unit,
    isWeighed: params.product.isWeighed,
    quantity: qty,
    packMultiplier: 1,
    mrp: params.product.mrp,
    retailPrice: params.product.retailPrice,
    wholesalePrice: params.product.wholesalePrice,
    vipPrice: params.product.vipPrice,
    costPrice: priceBeforeTax,
    priceBeforeTax,
    unitPrice: unitPriceWithTax,
    taxRate,
    discount: params.discount,
    grossSubtotal: grossBeforeTax,
    mrpSubtotal: roundMoney(params.product.mrp * qty),
    promoDiscountAmount: 0,
    discountAmount,
    netBeforeTax,
    taxAmount,
    lineTotal,
    lineCost: netBeforeTax,
    batchNumber: params.batchNumber,
    manufactureDate: params.manufactureDate,
    expiryDate: params.expiryDate,
  };
}

export function computeDocumentTotals(
  items: DocumentLineItem[],
  docDiscount: Discount | null,
  discountTiming: 'before_tax' | 'after_tax' = 'after_tax'
): {
  totalBeforeTax: number;
  itemDiscountsTotal: number;
  docDiscountAmount: number;
  taxTotal: number;
  grandTotal: number;
} {
  const sumBeforeTax = roundMoney(items.reduce((s, l) => s + l.netBeforeTax, 0));
  const itemDiscountsTotal = roundMoney(items.reduce((s, l) => s + l.discountAmount, 0));
  const sumTax = roundMoney(items.reduce((s, l) => s + l.taxAmount, 0));
  const sumWithTax = roundMoney(sumBeforeTax + sumTax);

  if (!docDiscount || docDiscount.value <= 0 || sumBeforeTax <= 0) {
    return {
      totalBeforeTax: sumBeforeTax,
      itemDiscountsTotal,
      docDiscountAmount: 0,
      taxTotal: sumTax,
      grandTotal: sumWithTax,
    };
  }

  if (discountTiming === 'before_tax') {
    const discAmt =
      docDiscount.type === 'percent'
        ? roundMoney(sumBeforeTax * (Math.min(100, docDiscount.value) / 100))
        : roundMoney(Math.min(sumBeforeTax, docDiscount.value));
    const ratio = sumBeforeTax > 0 ? Math.max(0, (sumBeforeTax - discAmt) / sumBeforeTax) : 0;
    const adjustedBeforeTax = roundMoney(sumBeforeTax - discAmt);
    const adjustedTax = roundMoney(sumTax * ratio);
    return {
      totalBeforeTax: adjustedBeforeTax,
      itemDiscountsTotal,
      docDiscountAmount: discAmt,
      taxTotal: adjustedTax,
      grandTotal: roundMoney(adjustedBeforeTax + adjustedTax),
    };
  }

  // 'after_tax'
  const discAmt =
    docDiscount.type === 'percent'
      ? roundMoney(sumWithTax * (Math.min(100, docDiscount.value) / 100))
      : roundMoney(Math.min(sumWithTax, docDiscount.value));

  return {
    totalBeforeTax: sumBeforeTax,
    itemDiscountsTotal,
    docDiscountAmount: discAmt,
    taxTotal: sumTax,
    grandTotal: roundMoney(Math.max(0, sumWithTax - discAmt)),
  };
}

/**
 * Computes exact per-product inventory stock deltas when creating, editing, or deleting a document.
 * - Create (previousDoc = null, nextDoc = doc): applies full stock effect (+qty for 100 Purchase, -qty for 120 Return)
 * - Edit (previousDoc = old, nextDoc = updated): applies exact net difference (nextEffect - prevEffect)
 * - Delete (previousDoc = old, nextDoc = null): reverses stock effect (-prevEffect)
 */
export function computeStockDeltasForDocumentChange(
  previousDoc: AroniumDocument | null,
  nextDoc: AroniumDocument | null
): Map<string, number> {
  const effectOf = (doc: AroniumDocument | null): Map<string, number> => {
    const map = new Map<string, number>();
    if (!doc || doc.status === 'voided' || doc.status === 'draft') return map;
    const dir = DOCUMENT_TYPE_CATALOG[doc.type]?.stockDirection ?? 0;
    if (dir === 0) return map;

    for (const item of doc.items) {
      const prev = map.get(item.productId) ?? 0;
      map.set(item.productId, roundWeight(prev + dir * item.quantity));
    }
    return map;
  };

  const prevMap = effectOf(previousDoc);
  const nextMap = effectOf(nextDoc);
  const allProductIds = new Set([...prevMap.keys(), ...nextMap.keys()]);
  const deltas = new Map<string, number>();

  for (const productId of allProductIds) {
    const delta = roundWeight((nextMap.get(productId) ?? 0) - (prevMap.get(productId) ?? 0));
    if (Math.abs(delta) > 0.0001) {
      deltas.set(productId, delta);
    }
  }
  return deltas;
}

export interface SupplierKhataEntry {
  id: string;
  date: string;
  documentId: string;
  documentNumber: string;
  externalDocument?: string;
  entryType: 'purchase' | 'return' | 'payment';
  description: string;
  paymentMethod?: string;
  billAmount: number; // positive increases payable
  paidAmount: number; // positive decreases payable
  runningBalance: number;
  paidStatus?: PaidStatus;
  dueDate?: string;
}

export interface SupplierKhataSummary {
  supplierId: string;
  totalPurchases: number; // net of 120 stock returns
  totalReturns: number;
  totalPaid: number;
  totalPayable: number;
  overdueAmount: number;
  documentCount: number;
  unpaidDocumentCount: number;
  entries: SupplierKhataEntry[];
  documents: AroniumDocument[];
}

export function buildSupplierKhataLedger(
  supplierId: string,
  documents: AroniumDocument[],
  todayIso: string = new Date().toISOString().slice(0, 10)
): SupplierKhataSummary {
  const supplierDocs = documents
    .filter(
      (d) =>
        d.status !== 'voided' &&
        (d.type === '100' || d.type === '120') &&
        d.entityId === supplierId
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  let totalPurchasesGross = 0;
  let totalReturns = 0;
  let totalPaid = 0;
  let overdueAmount = 0;
  let unpaidDocumentCount = 0;

  interface RawEntry {
    sortKey: string;
    orderRank: number;
    entry: Omit<SupplierKhataEntry, 'runningBalance'>;
  }

  const rawEntries: RawEntry[] = [];

  for (const doc of supplierDocs) {
    const payInfo = getDocumentPaidStatus(doc);

    if (doc.type === '100') {
      totalPurchasesGross = roundMoney(totalPurchasesGross + doc.grandTotal);
      if (payInfo.paidStatus !== 'paid') {
        unpaidDocumentCount += 1;
        if (doc.dueDate && doc.dueDate < todayIso) {
          overdueAmount = roundMoney(overdueAmount + payInfo.remainingBalance);
        }
      }

      rawEntries.push({
        sortKey: doc.createdAt.slice(0, 10),
        orderRank: 1,
        entry: {
          id: `bill-${doc.id}`,
          date: doc.createdAt.slice(0, 10),
          documentId: doc.id,
          documentNumber: doc.documentNumber,
          externalDocument: doc.externalDocument,
          entryType: 'purchase',
          description: `Purchase Bill ${doc.documentNumber}${
            doc.externalDocument ? ` (Ext: ${doc.externalDocument})` : ''
          }`,
          billAmount: doc.grandTotal,
          paidAmount: 0,
          paidStatus: payInfo.paidStatus,
          dueDate: doc.dueDate,
        },
      });

      // Emit each payment installment as its own chronological credit row
      for (const pay of doc.payments) {
        const payAmt = roundMoney((pay.amount || 0) + (pay.roundingAdjustment || 0));
        if (payAmt <= 0) continue;
        totalPaid = roundMoney(totalPaid + payAmt);
        const payDate = pay.date || doc.createdAt.slice(0, 10);
        rawEntries.push({
          sortKey: payDate,
          orderRank: 2,
          entry: {
            id: `pay-${doc.id}-${pay.id}`,
            date: payDate,
            documentId: doc.id,
            documentNumber: doc.documentNumber,
            externalDocument: pay.reference,
            entryType: 'payment',
            description: `Payment (${formatPaymentTypeLabel(pay.method)}) for ${doc.documentNumber}${
              pay.note ? ` — ${pay.note}` : ''
            }`,
            paymentMethod: formatPaymentTypeLabel(pay.method),
            billAmount: 0,
            paidAmount: payAmt,
            paidStatus: payInfo.paidStatus,
          },
        });
      }
    } else if (doc.type === '120') {
      totalReturns = roundMoney(totalReturns + doc.grandTotal);
      rawEntries.push({
        sortKey: doc.createdAt.slice(0, 10),
        orderRank: 1,
        entry: {
          id: `ret-${doc.id}`,
          date: doc.createdAt.slice(0, 10),
          documentId: doc.id,
          documentNumber: doc.documentNumber,
          externalDocument: doc.externalDocument,
          entryType: 'return',
          description: `Stock Return ${doc.documentNumber}${
            doc.externalDocument ? ` (Ref: ${doc.externalDocument})` : ''
          }`,
          billAmount: 0,
          paidAmount: doc.grandTotal,
          paidStatus: 'paid',
        },
      });
    }
  }

  rawEntries.sort((a, b) => {
    const cmp = a.sortKey.localeCompare(b.sortKey);
    if (cmp !== 0) return cmp;
    return a.orderRank - b.orderRank;
  });

  let runningBalance = 0;
  const entries: SupplierKhataEntry[] = rawEntries.map(({ entry }) => {
    runningBalance = roundMoney(runningBalance + entry.billAmount - entry.paidAmount);
    return {
      ...entry,
      runningBalance,
    };
  });

  const totalPurchases = roundMoney(totalPurchasesGross - totalReturns);
  const totalPayable = roundMoney(Math.max(0, totalPurchases - totalPaid));

  return {
    supplierId,
    totalPurchases,
    totalReturns,
    totalPaid,
    totalPayable,
    overdueAmount,
    documentCount: supplierDocs.length,
    unpaidDocumentCount,
    entries,
    documents: [...supplierDocs].reverse(),
  };
}
