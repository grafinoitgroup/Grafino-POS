import type {
  AroniumDocument,
  Entity,
  PaidStatus,
  PaymentMethod,
  PaymentSplit,
} from '../types/pos';
import { formatPaymentTypeLabel } from './documentsEngine';
import { roundMoney } from './posEngine';

export interface CustomerSaleUdharStatus {
  grandTotal: number;
  collectedAmount: number;
  creditCharged: number;
  remainingDue: number;
  paidStatus: PaidStatus;
  isOverdue: boolean;
  displayStatus: 'Paid' | 'Partial' | 'Unpaid' | 'Overdue';
}

export interface CustomerUdharInvoiceItem {
  doc: AroniumDocument;
  status: CustomerSaleUdharStatus;
}

export interface CustomerUdharLedgerEntry {
  id: string;
  date: string;
  documentId?: string;
  documentNumber: string;
  entryType: 'sale' | 'payment' | 'refund' | 'opening';
  description: string;
  paymentMethod?: string;
  udharAmount: number; // increases customer Udhar due
  paidAmount: number; // decreases customer Udhar due
  runningBalance: number;
  dueDate?: string;
  displayStatus?: CustomerSaleUdharStatus['displayStatus'];
}

export interface CustomerUdharSummary {
  customerId: string;
  totalUdharBilled: number;
  totalCollected: number;
  remainingUdharDue: number;
  overdueAmount: number;
  openInvoiceCount: number;
  nextDueDate: string | null;
  openInvoices: CustomerUdharInvoiceItem[];
  allUdharInvoices: CustomerUdharInvoiceItem[];
  ledgerEntries: CustomerUdharLedgerEntry[];
}

export function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function addDaysIsoDate(days: number, fromDate: Date = new Date()): string {
  const next = new Date(fromDate);
  next.setDate(next.getDate() + days);
  return next.toISOString().slice(0, 10);
}

/**
 * Computes exact Udhar / Accounts Receivable payment status for a customer 200 Sale document.
 * Any `method === 'credit'` split represents Udhar debt (unpaid), NOT cash collected.
 */
export function computeCustomerSaleUdharStatus(
  doc: AroniumDocument,
  todayIso: string = getTodayIsoDate()
): CustomerSaleUdharStatus {
  const grandTotal = roundMoney(Math.max(0, doc.grandTotal));
  const nonCreditPaid = roundMoney(
    (doc.payments ?? [])
      .filter((p) => p.method !== 'credit')
      .reduce((sum, p) => sum + (p.amount || 0) + (p.roundingAdjustment || 0), 0)
  );
  const creditCharged = roundMoney(
    (doc.payments ?? [])
      .filter((p) => p.method === 'credit')
      .reduce((sum, p) => sum + (p.amount || 0), 0)
  );

  // If legacy sale has no payments array but has totalPaid, respect totalPaid unless explicitly unpaid
  const effectiveCollected =
    doc.payments && doc.payments.length > 0
      ? nonCreditPaid
      : doc.paidStatus === 'unpaid'
        ? 0
        : roundMoney(Math.max(0, doc.totalPaid || 0));

  const collectedAmount = roundMoney(Math.min(grandTotal, effectiveCollected));
  const remainingDue = roundMoney(Math.max(0, grandTotal - effectiveCollected));

  let paidStatus: PaidStatus;
  if (grandTotal === 0) {
    paidStatus = collectedAmount > 0 ? 'paid' : 'unpaid';
  } else if (remainingDue <= 0.005) {
    paidStatus = 'paid';
  } else if (collectedAmount > 0.005) {
    paidStatus = 'partial';
  } else {
    paidStatus = 'unpaid';
  }

  const isOverdue = remainingDue > 0.005 && Boolean(doc.dueDate) && (doc.dueDate as string) < todayIso;
  const displayStatus: CustomerSaleUdharStatus['displayStatus'] = isOverdue
    ? 'Overdue'
    : paidStatus === 'paid'
      ? 'Paid'
      : paidStatus === 'partial'
        ? 'Partial'
        : 'Unpaid';

  return {
    grandTotal,
    collectedAmount,
    creditCharged,
    remainingDue: remainingDue <= 0.005 ? 0 : remainingDue,
    paidStatus,
    isOverdue,
    displayStatus,
  };
}

/**
 * Builds the complete Customer Udhar Khata summary, open unpaid/partial invoices,
 * and chronological running-balance ledger for a customer.
 */
export function buildCustomerUdharSummary(
  customer: Entity,
  documents: AroniumDocument[],
  todayIso: string = getTodayIsoDate()
): CustomerUdharSummary {
  const customerSales = documents
    .filter(
      (d) =>
        d.type === '200' &&
        d.status === 'completed' &&
        (d.customerId === customer.id || d.entityId === customer.id)
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const udharInvoices: CustomerUdharInvoiceItem[] = [];
  for (const doc of customerSales) {
    const status = computeCustomerSaleUdharStatus(doc, todayIso);
    const isUdharInvolved =
      status.creditCharged > 0.005 ||
      status.remainingDue > 0.005 ||
      doc.paidStatus === 'unpaid' ||
      doc.paidStatus === 'partial';
    if (isUdharInvolved) {
      udharInvoices.push({ doc, status });
    }
  }

  const openInvoices = udharInvoices
    .filter((item) => item.status.remainingDue > 0.005)
    .sort((a, b) => {
      const dueA = a.doc.dueDate || a.doc.createdAt.slice(0, 10);
      const dueB = b.doc.dueDate || b.doc.createdAt.slice(0, 10);
      return dueA.localeCompare(dueB);
    });

  let totalUdharBilled = 0;
  let totalCollected = 0;
  let openDocsRemainingSum = 0;
  let overdueAmount = 0;

  interface RawLedgerRow {
    sortKey: string;
    orderRank: number;
    entry: Omit<CustomerUdharLedgerEntry, 'runningBalance'>;
  }
  const rawRows: RawLedgerRow[] = [];

  for (const { doc, status } of udharInvoices) {
    totalUdharBilled = roundMoney(totalUdharBilled + status.grandTotal);
    totalCollected = roundMoney(totalCollected + status.collectedAmount);
    openDocsRemainingSum = roundMoney(openDocsRemainingSum + status.remainingDue);
    if (status.isOverdue) {
      overdueAmount = roundMoney(overdueAmount + status.remainingDue);
    }

    const saleDate = doc.createdAt.slice(0, 10);
    rawRows.push({
      sortKey: saleDate,
      orderRank: 1,
      entry: {
        id: `udhar-sale-${doc.id}`,
        date: saleDate,
        documentId: doc.id,
        documentNumber: doc.documentNumber,
        entryType: 'sale',
        description: `Sale Invoice ${doc.documentNumber}${
          doc.dueDate ? ` · Promise Due ${doc.dueDate}` : ''
        }${doc.note ? ` — ${doc.note}` : ''}`,
        udharAmount: status.grandTotal,
        paidAmount: 0,
        dueDate: doc.dueDate,
        displayStatus: status.displayStatus,
      },
    });

    for (const pay of doc.payments) {
      if (pay.method === 'credit') continue;
      const amt = roundMoney((pay.amount || 0) + (pay.roundingAdjustment || 0));
      if (amt <= 0) continue;
      const payDate = pay.date || saleDate;
      rawRows.push({
        sortKey: payDate,
        orderRank: 2,
        entry: {
          id: `udhar-pay-${doc.id}-${pay.id}`,
          date: payDate,
          documentId: doc.id,
          documentNumber: doc.documentNumber,
          entryType: 'payment',
          description: `${pay.note ? pay.note : 'Payment Received'} (${formatPaymentTypeLabel(
            pay.method
          )}) for ${doc.documentNumber}`,
          paymentMethod: formatPaymentTypeLabel(pay.method),
          udharAmount: 0,
          paidAmount: amt,
          displayStatus: status.displayStatus,
        },
      });
    }
  }

  // Account for any legacy/opening customer creditBalance not represented by open 200 sales
  const unlinkedBalance = roundMoney(Math.max(0, (customer.creditBalance || 0) - openDocsRemainingSum));
  if (unlinkedBalance > 0.01) {
    totalUdharBilled = roundMoney(totalUdharBilled + unlinkedBalance);
    rawRows.push({
      sortKey: '0000-00-00',
      orderRank: 0,
      entry: {
        id: `udhar-opening-${customer.id}`,
        date: todayIso,
        documentNumber: 'OPENING',
        entryType: 'opening',
        description: 'Previous / Opening Udhar Balance',
        udharAmount: unlinkedBalance,
        paidAmount: 0,
        displayStatus: 'Unpaid',
      },
    });
  } else if (udharInvoices.length === 0 && (customer.creditHistory?.length ?? 0) > 0) {
    // Fallback to entity creditHistory if no 200 docs exist
    for (const h of [...(customer.creditHistory ?? [])].reverse()) {
      const hDate = h.date.slice(0, 10);
      if (h.type === 'charge') {
        totalUdharBilled = roundMoney(totalUdharBilled + h.amount);
        rawRows.push({
          sortKey: hDate,
          orderRank: 1,
          entry: {
            id: `hist-${h.id}`,
            date: hDate,
            documentNumber: h.reference,
            entryType: 'sale',
            description: h.note || `Credit Charge ${h.reference}`,
            udharAmount: h.amount,
            paidAmount: 0,
          },
        });
      } else {
        totalCollected = roundMoney(totalCollected + h.amount);
        rawRows.push({
          sortKey: hDate,
          orderRank: 2,
          entry: {
            id: `hist-${h.id}`,
            date: hDate,
            documentNumber: h.reference,
            entryType: h.type === 'refund' ? 'refund' : 'payment',
            description: h.note || `Payment (${formatPaymentTypeLabel(h.method || 'cash')})`,
            paymentMethod: h.method ? formatPaymentTypeLabel(h.method) : undefined,
            udharAmount: 0,
            paidAmount: h.amount,
          },
        });
      }
    }
  }

  rawRows.sort((a, b) => {
    const cmp = a.sortKey.localeCompare(b.sortKey);
    if (cmp !== 0) return cmp;
    return a.orderRank - b.orderRank;
  });

  let runningBalance = 0;
  const ledgerEntries: CustomerUdharLedgerEntry[] = rawRows.map(({ entry }) => {
    runningBalance = roundMoney(Math.max(0, runningBalance + entry.udharAmount - entry.paidAmount));
    return {
      ...entry,
      runningBalance,
    };
  });

  const remainingUdharDue = roundMoney(openDocsRemainingSum + unlinkedBalance);
  const nextDueDate = openInvoices.find((i) => i.doc.dueDate)?.doc.dueDate ?? null;

  return {
    customerId: customer.id,
    totalUdharBilled,
    totalCollected,
    remainingUdharDue,
    overdueAmount,
    openInvoiceCount: openInvoices.length,
    nextDueDate,
    openInvoices,
    allUdharInvoices: [...udharInvoices].reverse(),
    ledgerEntries,
  };
}

export interface UdharPaymentAllocation {
  documentId: string;
  documentNumber: string;
  appliedAmount: number;
  remainingAfter: number;
  nextPaidStatus: PaidStatus;
}

export interface ApplyUdharPaymentParams {
  customerId: string;
  amount: number;
  method: PaymentMethod;
  date: string; // YYYY-MM-DD
  reference?: string;
  note?: string;
  targetDocumentId?: string | null;
  nextPromiseDate?: string | null;
  documents: AroniumDocument[];
}

export interface ApplyUdharPaymentResult {
  updatedDocuments: AroniumDocument[];
  touchedDocuments: AroniumDocument[];
  appliedAllocations: UdharPaymentAllocation[];
  totalApplied: number;
  remainingUnallocated: number;
}

/**
 * Applies a customer Udhar installment payment onto the target invoice first (if specified)
 * and then FIFO across the customer's oldest open unpaid/partial 200 Sale documents.
 * Automatically recalculates paidStatus (unpaid -> partial -> paid) and updates next promised dueDate.
 */
export function applyCustomerUdharPaymentToDocuments(
  params: ApplyUdharPaymentParams
): ApplyUdharPaymentResult {
  const cleanAmount = roundMoney(Math.max(0, params.amount));
  if (cleanAmount <= 0) {
    return {
      updatedDocuments: params.documents,
      touchedDocuments: [],
      appliedAllocations: [],
      totalApplied: 0,
      remainingUnallocated: 0,
    };
  }

  const openDocs = params.documents
    .filter(
      (d) =>
        d.type === '200' &&
        d.status === 'completed' &&
        (d.customerId === params.customerId || d.entityId === params.customerId)
    )
    .map((doc) => ({ doc, status: computeCustomerSaleUdharStatus(doc, params.date) }))
    .filter(({ status }) => status.remainingDue > 0.005)
    .sort((a, b) => a.doc.createdAt.localeCompare(b.doc.createdAt));

  if (params.targetDocumentId) {
    openDocs.sort((a, b) => {
      if (a.doc.id === params.targetDocumentId) return -1;
      if (b.doc.id === params.targetDocumentId) return 1;
      return a.doc.createdAt.localeCompare(b.doc.createdAt);
    });
  }

  let remainingToAllocate = cleanAmount;
  const touchedById = new Map<string, AroniumDocument>();
  const appliedAllocations: UdharPaymentAllocation[] = [];

  for (const { doc, status } of openDocs) {
    if (remainingToAllocate <= 0.005) break;
    const applied = roundMoney(Math.min(remainingToAllocate, status.remainingDue));
    if (applied <= 0) continue;

    const paymentSplit: PaymentSplit = {
      id: `upay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      method: params.method,
      label: formatPaymentTypeLabel(params.method),
      amount: applied,
      date: params.date,
      roundingAdjustment: 0,
      reference: params.reference?.trim() || `UDHAR-${doc.documentNumber}`,
      note: params.note?.trim() || 'Udhar installment received',
    };

    const nextPayments = [...doc.payments, paymentSplit];
    const nextStatus = computeCustomerSaleUdharStatus(
      { ...doc, payments: nextPayments },
      params.date
    );

    const updatedDoc: AroniumDocument = {
      ...doc,
      payments: nextPayments,
      totalPaid: nextStatus.collectedAmount,
      paidStatus: nextStatus.paidStatus,
      dueDate:
        nextStatus.remainingDue > 0.005 && params.nextPromiseDate?.trim()
          ? params.nextPromiseDate.trim()
          : doc.dueDate,
    };

    touchedById.set(doc.id, updatedDoc);
    appliedAllocations.push({
      documentId: doc.id,
      documentNumber: doc.documentNumber,
      appliedAmount: applied,
      remainingAfter: nextStatus.remainingDue,
      nextPaidStatus: nextStatus.paidStatus,
    });
    remainingToAllocate = roundMoney(Math.max(0, remainingToAllocate - applied));
  }

  const updatedDocuments = params.documents.map((doc) => touchedById.get(doc.id) ?? doc);
  const touchedDocuments = Array.from(touchedById.values());
  const totalApplied = roundMoney(cleanAmount - remainingToAllocate);

  return {
    updatedDocuments,
    touchedDocuments,
    appliedAllocations,
    totalApplied,
    remainingUnallocated: remainingToAllocate <= 0.005 ? 0 : remainingToAllocate,
  };
}
