import React, { useMemo, useState } from 'react';
import {
  Barcode,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Download,
  Edit3,
  Eye,
  FolderOpen,
  Hash,
  Layers,
  Plus,
  Printer,
  Save,
  Search,
  Tag,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { usePOS } from '../../../../context/POSContext';
import type {
  AroniumDocument,
  Discount,
  DocumentLineItem,
  Entity,
  PaymentSplit,
  Product,
} from '../../../../types/pos';
import {
  AI_DISPLAY_NAME,
  getAIQuotaStatus,
  isAIConfiguredAndEnabled,
  type AIExtractedPurchaseItemRow,
} from '../../../../utils/aiImportEngine';
import {
  computeDocumentPaymentStatus,
  computeDocumentTotals,
  DOCUMENT_PAYMENT_TYPES,
  DOCUMENT_TYPE_CATALOG,
  formatPaymentTypeLabel,
} from '../../../../utils/documentsEngine';
import { formatMoney, roundMoney } from '../../../../utils/posEngine';
import {
  AIBulkImportModal,
  AIQuotaExceededModal,
} from '../../../modals/AIBulkImportModal';
import { AddDocumentItemDrawer } from './AddDocumentItemDrawer';

export interface DocumentEditorTabProps {
  initialDoc: AroniumDocument;
  isNew: boolean;
  initialSubTab?: 'items' | 'payments';
  onSaved: (saved: AroniumDocument) => void;
  onDeleted: (docId: string) => void;
  onPrintPreview: (doc: AroniumDocument) => void;
  onDirtyChange?: (dirty: boolean) => void;
}

type ProductSearchMode = 'all' | 'barcode' | 'code' | 'name';

function fmtMoney(n: number): string {
  return formatMoney(n);
}

function toDateInput(iso?: string): string {
  if (!iso) return new Date().toISOString().slice(0, 10);
  return iso.slice(0, 10);
}

function toDateTimeLocal(iso?: string): string {
  const dt = iso ? new Date(iso) : new Date();
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

export const DocumentEditorTab: React.FC<DocumentEditorTabProps> = ({
  initialDoc,
  isNew,
  initialSubTab = 'items',
  onSaved,
  onDeleted,
  onPrintPreview,
  onDirtyChange,
}) => {
  const {
    products,
    categories,
    entities,
    suppliers,
    aiConfig,
    saveManagedDocument,
    deleteManagedDocument,
    saveEntity,
    showToast,
  } = usePOS();

  const [subTab, setSubTab] = useState<'items' | 'payments'>(initialSubTab);
  const [originalDoc, setOriginalDoc] = useState<AroniumDocument | null>(
    isNew ? null : initialDoc
  );

  // Header state
  const [docNumber, setDocNumber] = useState<string>(initialDoc.documentNumber);
  const [externalDoc, setExternalDoc] = useState<string>(initialDoc.externalDocument ?? '');
  const [entityId, setEntityId] = useState<string>(
    initialDoc.entityId ?? initialDoc.customerId ?? ''
  );
  const [supplierSearch, setSupplierSearch] = useState<string>('');
  const [supplierPickerOpen, setSupplierPickerOpen] = useState(false);
  const [quickAddSupplierOpen, setQuickAddSupplierOpen] = useState(false);
  const [newSupName, setNewSupName] = useState('');
  const [newSupPhone, setNewSupPhone] = useState('');

  const [docDate, setDocDate] = useState<string>(() => toDateInput(initialDoc.createdAt));
  const [dueDate, setDueDate] = useState<string>(() =>
    toDateInput(initialDoc.dueDate || initialDoc.createdAt)
  );
  const [stockDate, setStockDate] = useState<string>(() =>
    toDateTimeLocal(initialDoc.stockDate || initialDoc.createdAt)
  );

  // Line items + selection
  const [items, setItems] = useState<DocumentLineItem[]>(initialDoc.items);
  const [selectedLineId, setSelectedLineId] = useState<string | null>(
    initialDoc.items[0]?.lineId ?? null
  );

  // Document-level discount & notes
  const [discountTiming, setDiscountTiming] = useState<'before_tax' | 'after_tax'>(
    initialDoc.discountTiming ?? 'after_tax'
  );
  const [docDiscountType, setDocDiscountType] = useState<'percent' | 'fixed'>(
    initialDoc.cartDiscount?.type ?? 'percent'
  );
  const [docDiscountValue, setDocDiscountValue] = useState<string>(
    String(initialDoc.cartDiscount?.value ?? 0)
  );
  const [internalNote, setInternalNote] = useState<string>(initialDoc.internalNote ?? '');
  const [printableNote, setPrintableNote] = useState<string>(initialDoc.note ?? '');

  // Payments + selection + form
  const [payments, setPayments] = useState<PaymentSplit[]>(initialDoc.payments);
  const [selectedPaymentId, setSelectedPaymentId] = useState<string | null>(
    initialDoc.payments[0]?.id ?? null
  );
  const [paymentFormOpen, setPaymentFormOpen] = useState(false);
  const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);
  const [payMethod, setPayMethod] = useState<string>('cash');
  const [payDate, setPayDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [payAmount, setPayAmount] = useState<string>('0');
  const [payRounding, setPayRounding] = useState<string>('0');
  const [payReference, setPayReference] = useState<string>('');
  const [payNote, setPayNote] = useState<string>('');

  // Left sidebar product search & tree
  const [productSearchMode, setProductSearchMode] = useState<ProductSearchMode>('all');
  const [productQuery, setProductQuery] = useState('');
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});
  const [drawerProduct, setDrawerProduct] = useState<{
    product: Product;
    existingLine: DocumentLineItem | null;
  } | null>(null);

  const [saving, setSaving] = useState(false);
  const [aiImportOpen, setAiImportOpen] = useState(false);
  const [aiQuotaModalOpen, setAiQuotaModalOpen] = useState(false);

  const aiEnabled = isAIConfiguredAndEnabled(aiConfig);
  const aiQuota = useMemo(() => getAIQuotaStatus(aiConfig), [aiConfig]);

  const typeInfo = DOCUMENT_TYPE_CATALOG[initialDoc.type];
  const isSupplierDoc = typeInfo?.affectsSupplierKhata ?? false;

  const markDirty = () => onDirtyChange?.(true);

  const partyOptions = useMemo(() => {
    const base = isSupplierDoc ? suppliers : entities;
    const q = supplierSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.code.toLowerCase().includes(q) ||
        e.phone.toLowerCase().includes(q)
    );
  }, [isSupplierDoc, suppliers, entities, supplierSearch]);

  const selectedEntity = useMemo(
    () => entities.find((e) => e.id === entityId) ?? null,
    [entities, entityId]
  );

  // Totals & Payment Status Auto-Sync
  const docDiscount: Discount | null = useMemo(() => {
    const val = Number.parseFloat(docDiscountValue) || 0;
    return val > 0 ? { type: docDiscountType, value: val } : null;
  }, [docDiscountType, docDiscountValue]);

  const totals = useMemo(
    () => computeDocumentTotals(items, docDiscount, discountTiming),
    [items, docDiscount, discountTiming]
  );

  const paySummary = useMemo(
    () => computeDocumentPaymentStatus(totals.grandTotal, payments),
    [totals.grandTotal, payments]
  );

  // Filtered products grouped by category for left sidebar
  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (!q) return true;
      if (productSearchMode === 'barcode') {
        return p.barcodes.some((b) => b.code.toLowerCase().includes(q));
      }
      if (productSearchMode === 'code') {
        return p.sku.toLowerCase().includes(q) || (p.plu ?? '').includes(q);
      }
      if (productSearchMode === 'name') {
        return p.name.toLowerCase().includes(q);
      }
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcodes.some((b) => b.code.toLowerCase().includes(q))
      );
    });
  }, [products, productQuery, productSearchMode]);

  const productsByCategory = useMemo(() => {
    const grouped = new Map<string, Product[]>();
    for (const p of filteredProducts) {
      const list = grouped.get(p.categoryId) ?? [];
      list.push(p);
      grouped.set(p.categoryId, list);
    }
    return grouped;
  }, [filteredProducts]);

  // Build snapshot of current document for saving or print preview
  const buildCurrentDocument = (): AroniumDocument => {
    const partyName = selectedEntity?.name ?? (isSupplierDoc ? null : 'Walk-in customer');
    const totalCost = roundMoney(items.reduce((s, l) => s + l.lineCost, 0));
    const mrpTotal = roundMoney(items.reduce((s, l) => s + l.mrpSubtotal, 0));
    return {
      ...initialDoc,
      documentNumber: docNumber,
      receiptNumber: docNumber,
      externalDocument: externalDoc.trim() || undefined,
      status: 'completed',
      paidStatus: paySummary.paidStatus,
      createdAt: `${docDate}T${new Date().toISOString().slice(11)}`,
      dueDate: dueDate || undefined,
      stockDate: stockDate ? new Date(stockDate).toISOString() : new Date().toISOString(),
      entityId: selectedEntity?.id ?? null,
      entityName: partyName,
      customerId: !isSupplierDoc ? selectedEntity?.id ?? null : null,
      customerName: !isSupplierDoc ? partyName : null,
      items,
      mrpTotal,
      subtotal: totals.totalBeforeTax,
      itemDiscountsTotal: totals.itemDiscountsTotal,
      promoDiscountsTotal: 0,
      cartDiscount: docDiscount,
      discountTiming,
      cartDiscountAmount: totals.docDiscountAmount,
      totalSavings: roundMoney(totals.itemDiscountsTotal + totals.docDiscountAmount),
      taxTotal: totals.taxTotal,
      grandTotal: totals.grandTotal,
      totalCost,
      grossProfit:
        initialDoc.type === '200'
          ? roundMoney(totals.grandTotal - totals.taxTotal - totalCost)
          : 0,
      payments,
      totalPaid: paySummary.totalPaid,
      changeDue: roundMoney(Math.max(0, paySummary.totalPaid - totals.grandTotal)),
      internalNote: internalNote.trim() || undefined,
      note: printableNote.trim() || undefined,
    };
  };

  const handleConfirmLine = (line: DocumentLineItem) => {
    setItems((prev) => {
      const exists = prev.some((l) => l.lineId === line.lineId);
      return exists ? prev.map((l) => (l.lineId === line.lineId ? line : l)) : [...prev, line];
    });
    setSelectedLineId(line.lineId);
    setDrawerProduct(null);
    markDirty();
  };

  const handleEditSelectedLine = () => {
    const line = items.find((l) => l.lineId === selectedLineId);
    if (!line) return;
    const prod = products.find((p) => p.id === line.productId);
    if (!prod) return;
    setDrawerProduct({ product: prod, existingLine: line });
  };

  const handleDeleteSelectedLine = () => {
    if (!selectedLineId) return;
    setItems((prev) => prev.filter((l) => l.lineId !== selectedLineId));
    setSelectedLineId(null);
    markDirty();
  };

  const handleCommitAIPurchaseItems = (extracted: AIExtractedPurchaseItemRow[]) => {
    if (extracted.length === 0) return;
    const newLines: DocumentLineItem[] = extracted.map((row, idx) => {
      const normalizedName = row.productName.trim().toLowerCase();
      const matched = products.find(
        (p) =>
          p.name.trim().toLowerCase() === normalizedName ||
          p.name.trim().toLowerCase().includes(normalizedName) ||
          normalizedName.includes(p.name.trim().toLowerCase())
      );
      const qty = Math.max(0.01, Number(row.quantity) || 1);
      const unitCost = roundMoney(Math.max(0, Number(row.unitCost) || 0));
      const lineTotal = roundMoney(
        row.totalCost > 0 ? row.totalCost : qty * unitCost
      );
      const taxRate = matched?.taxRate ?? 0;
      const netBeforeTax =
        taxRate > 0 ? roundMoney(lineTotal / (1 + taxRate / 100)) : lineTotal;
      const taxAmount = roundMoney(lineTotal - netBeforeTax);

      return {
        lineId: `ai-line-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
        productId: matched?.id ?? `ai-item-${Date.now()}-${idx}`,
        sku: matched?.sku ?? `AI-PUR-${idx + 1}`,
        name: matched?.name ?? row.productName.trim(),
        categoryId: matched?.categoryId,
        unit: matched?.unit ?? 'pcs',
        isWeighed: matched?.isWeighed ?? false,
        quantity: qty,
        mrp: matched?.mrp ?? unitCost,
        retailPrice: matched?.retailPrice ?? roundMoney(unitCost * 1.15),
        wholesalePrice: matched?.wholesalePrice ?? unitCost,
        vipPrice: matched?.vipPrice ?? unitCost,
        costPrice: unitCost,
        unitPrice: unitCost,
        priceBeforeTax: taxRate > 0 ? roundMoney(unitCost / (1 + taxRate / 100)) : unitCost,
        taxRate,
        discount: null,
        grossSubtotal: lineTotal,
        mrpSubtotal: roundMoney((matched?.mrp ?? unitCost) * qty),
        promoDiscountAmount: 0,
        discountAmount: 0,
        netBeforeTax,
        taxAmount,
        lineTotal,
        lineCost: lineTotal,
      };
    });

    setItems((prev) => [...prev, ...newLines]);
    if (newLines[0]) setSelectedLineId(newLines[0].lineId);
    markDirty();
    showToast('success', `${AI_DISPLAY_NAME} added ${newLines.length} item(s) to document`);
  };

  // Payment handlers
  const openNewPaymentForm = () => {
    setEditingPaymentId(null);
    setPayMethod('cash');
    setPayDate(new Date().toISOString().slice(0, 10));
    setPayAmount(
      paySummary.remainingBalance > 0 ? paySummary.remainingBalance.toFixed(2) : '0.00'
    );
    setPayRounding('0.00');
    setPayReference('');
    setPayNote('');
    setPaymentFormOpen(true);
  };

  const openEditPaymentForm = () => {
    const existing = payments.find((p) => p.id === selectedPaymentId);
    if (!existing) return;
    setEditingPaymentId(existing.id);
    setPayMethod(existing.method);
    setPayDate(existing.date || new Date().toISOString().slice(0, 10));
    setPayAmount(existing.amount.toFixed(2));
    setPayRounding((existing.roundingAdjustment ?? 0).toFixed(2));
    setPayReference(existing.reference ?? '');
    setPayNote(existing.note ?? '');
    setPaymentFormOpen(true);
  };

  const handleSavePaymentEntry = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = roundMoney(Number.parseFloat(payAmount) || 0);
    const rnd = roundMoney(Number.parseFloat(payRounding) || 0);
    if (amt <= 0) {
      showToast('warning', 'Payment amount must be greater than 0');
      return;
    }

    const entry: PaymentSplit = {
      id: editingPaymentId ?? `pay-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      method: payMethod,
      label: formatPaymentTypeLabel(payMethod),
      amount: amt,
      date: payDate,
      roundingAdjustment: rnd,
      reference: payReference.trim() || undefined,
      note: payNote.trim() || undefined,
    };

    setPayments((prev) =>
      editingPaymentId ? prev.map((p) => (p.id === editingPaymentId ? entry : p)) : [...prev, entry]
    );
    setSelectedPaymentId(entry.id);
    setPaymentFormOpen(false);
    markDirty();
  };

  const handleDeleteSelectedPayment = () => {
    if (!selectedPaymentId) return;
    setPayments((prev) => prev.filter((p) => p.id !== selectedPaymentId));
    setSelectedPaymentId(null);
    markDirty();
  };

  const handleQuickAddSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSupName.trim()) return;
    const newSup: Entity = {
      id: `sup-${Date.now().toString(36)}`,
      name: newSupName.trim(),
      code: `SUP-${Math.floor(510 + Math.random() * 480)}`,
      phone: newSupPhone.trim() || '(555) 000-0000',
      email: '',
      isCustomer: false,
      isSupplier: true,
      defaultTier: 'wholesale',
      creditLimit: 0,
      creditBalance: 0,
      loyaltyPoints: 0,
      creditHistory: [],
    };
    await saveEntity(newSup);
    setEntityId(newSup.id);
    setNewSupName('');
    setNewSupPhone('');
    setQuickAddSupplierOpen(false);
    setSupplierPickerOpen(false);
    markDirty();
  };

  const handleSaveDocument = async () => {
    if (items.length === 0) {
      showToast('warning', 'Add at least one item before saving this document');
      setSubTab('items');
      return;
    }
    if (isSupplierDoc && !entityId) {
      showToast('warning', 'Select a Supplier to link this document to their Khata');
      return;
    }
    setSaving(true);
    try {
      const draft = buildCurrentDocument();
      const saved = await saveManagedDocument(draft, originalDoc);
      setDocNumber(saved.documentNumber);
      setOriginalDoc(saved);
      onDirtyChange?.(false);
      onSaved(saved);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDocument = async () => {
    if (originalDoc) {
      await deleteManagedDocument(originalDoc);
    }
    onDeleted(initialDoc.id);
  };

  const paidBadge =
    paySummary.paidStatus === 'paid'
      ? { label: 'Paid', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
      : paySummary.paidStatus === 'partial'
        ? { label: 'Partially Paid', cls: 'bg-amber-50 text-amber-700 border-amber-200' }
        : { label: 'Unpaid', cls: 'bg-red-50 text-red-700 border-red-200' };

  return (
    <div className="flex flex-col bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
      {/* Header Fields Grid (Aronium Layout in Crisp Light Theme) */}
      <div className="p-3 lg:p-4 bg-slate-50 border-b border-slate-200 grid grid-cols-1 lg:grid-cols-12 gap-3 text-xs">
        {/* Left Column: Number, External Doc, Supplier */}
        <div className="lg:col-span-6 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-12 items-start sm:items-center gap-1 sm:gap-2">
            <label htmlFor="doc-ed-num" className="sm:col-span-4 font-semibold text-slate-600">
              Number
            </label>
            <input
              id="doc-ed-num"
              type="text"
              value={docNumber}
              onChange={(e) => {
                setDocNumber(e.target.value);
                markDirty();
              }}
              className="sm:col-span-8 w-full h-9 px-3 rounded-lg bg-white border border-slate-200 font-mono font-bold text-slate-900"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 items-start sm:items-center gap-1 sm:gap-2">
            <label htmlFor="doc-ed-ext" className="sm:col-span-4 font-semibold text-slate-600">
              External document
            </label>
            <input
              id="doc-ed-ext"
              type="text"
              value={externalDoc}
              onChange={(e) => {
                setExternalDoc(e.target.value);
                markDirty();
              }}
              placeholder="Supplier invoice # (e.g. INV-8841)"
              className="sm:col-span-8 w-full h-9 px-3 rounded-lg bg-white border border-slate-200 font-mono text-slate-900"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 items-start sm:items-center gap-1 sm:gap-2 relative">
            <label className="sm:col-span-4 font-semibold text-slate-600">
              {isSupplierDoc ? 'Supplier *' : 'Customer / Party'}
            </label>
            <div className="sm:col-span-8 w-full flex items-center gap-1.5 relative">
              <button
                type="button"
                aria-label={isSupplierDoc ? 'Select supplier' : 'Select customer'}
                onClick={() => setSupplierPickerOpen((v) => !v)}
                className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-white border border-slate-200 hover:border-[#2563EB] text-left flex items-center justify-between text-slate-900 cursor-pointer"
              >
                <span className="truncate font-medium">
                  {selectedEntity ? `${selectedEntity.name} (${selectedEntity.code})` : isSupplierDoc ? 'Select supplier...' : 'Walk-in customer'}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </button>
              <button
                type="button"
                onClick={() => setQuickAddSupplierOpen((v) => !v)}
                title="Quick-add supplier"
                aria-label="Quick-add supplier"
                className="h-9 w-9 rounded-lg bg-[#EFF6FF] hover:bg-blue-100 border border-[#2563EB]/30 text-[#2563EB] flex items-center justify-center shrink-0 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
              </button>

              {supplierPickerOpen && (
                <div className="absolute left-0 right-10 top-10 z-30 bg-white border border-slate-200 rounded-lg shadow-xl p-2 space-y-1.5">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={supplierSearch}
                      onChange={(e) => setSupplierSearch(e.target.value)}
                      placeholder="Search supplier name or code..."
                      className="w-full h-8 pl-8 pr-2 rounded bg-slate-50 border border-slate-200 text-xs text-slate-900"
                    />
                  </div>
                  <div className="max-h-44 overflow-y-auto divide-y divide-slate-100">
                    {partyOptions.map((ent) => (
                      <button
                        key={ent.id}
                        type="button"
                        onClick={() => {
                          setEntityId(ent.id);
                          setSupplierPickerOpen(false);
                          markDirty();
                        }}
                        className={`w-full px-2.5 py-2 text-left rounded hover:bg-slate-50 flex items-center justify-between cursor-pointer ${
                          ent.id === entityId ? 'bg-[#EFF6FF] text-[#1D4ED8] font-bold' : 'text-slate-800'
                        }`}
                      >
                        <span className="truncate">{ent.name}</span>
                        <span className="font-mono text-[10px] text-slate-400">{ent.code}</span>
                      </button>
                    ))}
                    {partyOptions.length === 0 && (
                      <div className="py-3 text-center text-slate-400">No matches found</div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {quickAddSupplierOpen && (
            <form
              onSubmit={handleQuickAddSupplier}
              className="p-3 rounded-lg bg-[#EFF6FF] border border-[#2563EB]/30 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end"
            >
              <div className="sm:col-span-5">
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  New Supplier Name *
                </label>
                <input
                  type="text"
                  required
                  value={newSupName}
                  onChange={(e) => setNewSupName(e.target.value)}
                  placeholder="e.g. Prime Traders"
                  className="w-full h-8 px-2.5 rounded bg-white border border-slate-200 text-xs text-slate-900"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Phone
                </label>
                <input
                  type="text"
                  value={newSupPhone}
                  onChange={(e) => setNewSupPhone(e.target.value)}
                  placeholder="0300-1234567"
                  className="w-full h-8 px-2.5 rounded bg-white border border-slate-200 text-xs text-slate-900"
                />
              </div>
              <div className="sm:col-span-3 flex gap-1">
                <button
                  type="submit"
                  className="flex-1 h-8 rounded bg-[#2563EB] text-white font-bold text-xs cursor-pointer"
                >
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => setQuickAddSupplierOpen(false)}
                  className="h-8 px-2 rounded bg-white border border-slate-200 text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Right Column: Date, Due Date, Stock Date, Paid Status Toggle */}
        <div className="lg:col-span-6 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-12 items-start sm:items-center gap-1.5 sm:gap-2">
            <label htmlFor="doc-ed-date" className="sm:col-span-3 font-semibold text-slate-600">
              Date
            </label>
            <input
              id="doc-ed-date"
              type="date"
              value={docDate}
              onChange={(e) => {
                setDocDate(e.target.value);
                markDirty();
              }}
              className="sm:col-span-4 w-full h-9 px-2.5 rounded-lg bg-white border border-slate-200 font-mono text-slate-900"
            />
            <div className="sm:col-span-5 flex items-center justify-start sm:justify-end gap-2">
              <div
                className="inline-flex items-center gap-2 px-3 h-9 rounded-lg border bg-white border-slate-200"
                title="Automatically updates from Payments total vs Document total"
              >
                <span
                  className={`w-8 h-4 rounded-full p-0.5 transition-colors flex items-center ${
                    paySummary.isPaid ? 'bg-emerald-500 justify-end' : 'bg-slate-300 justify-start'
                  }`}
                >
                  <span className="w-3 h-3 rounded-full bg-white shadow-xs" />
                </span>
                <span className="font-semibold text-slate-700">Paid</span>
                <span className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${paidBadge.cls}`}>
                  {paidBadge.label}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 items-start sm:items-center gap-1.5 sm:gap-2">
            <label htmlFor="doc-ed-due" className="sm:col-span-3 font-semibold text-slate-600">
              Due date
            </label>
            <input
              id="doc-ed-due"
              type="date"
              value={dueDate}
              onChange={(e) => {
                setDueDate(e.target.value);
                markDirty();
              }}
              className="sm:col-span-4 w-full h-9 px-2.5 rounded-lg bg-white border border-slate-200 font-mono text-slate-900"
            />
            <div className="sm:col-span-5 text-left sm:text-right text-[11px] font-mono tabular-nums text-slate-500">
              Type:{' '}
              <strong className="text-slate-800">{typeInfo?.label ?? initialDoc.type}</strong>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 items-start sm:items-center gap-1.5 sm:gap-2">
            <label htmlFor="doc-ed-stockdate" className="sm:col-span-3 font-semibold text-slate-600">
              Stock date
            </label>
            <input
              id="doc-ed-stockdate"
              type="datetime-local"
              value={stockDate}
              onChange={(e) => {
                setStockDate(e.target.value);
                markDirty();
              }}
              className="sm:col-span-5 w-full h-9 px-2.5 rounded-lg bg-white border border-slate-200 font-mono text-slate-900"
            />
            <div className="sm:col-span-4 text-left sm:text-right text-[11px] font-mono tabular-nums">
              Bal:{' '}
              <strong
                className={
                  paySummary.remainingBalance > 0 ? 'text-amber-700' : 'text-emerald-700'
                }
              >
                {fmtMoney(paySummary.remainingBalance)}
              </strong>
            </div>
          </div>
        </div>
      </div>

      {/* Sub-Tabs Bar: Document items | Payments */}
      <div className="px-3 lg:px-4 pt-2.5 bg-slate-50/70 border-b border-slate-200 flex items-center gap-1 overflow-x-auto">
        <button
          type="button"
          onClick={() => setSubTab('items')}
          className={`px-4 py-2 rounded-t-lg text-xs font-bold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            subTab === 'items'
              ? 'bg-white text-[#2563EB] border-[#2563EB]'
              : 'text-slate-600 hover:text-slate-900 border-transparent'
          }`}
        >
          Document items ({items.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('payments')}
          className={`px-4 py-2 rounded-t-lg text-xs font-bold border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
            subTab === 'payments'
              ? 'bg-white text-[#2563EB] border-[#2563EB]'
              : 'text-slate-600 hover:text-slate-900 border-transparent'
          }`}
        >
          <span>Payments ({payments.length})</span>
          {paySummary.remainingBalance > 0 && (
            <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 font-mono text-[10px]">
              {fmtMoney(paySummary.remainingBalance)} due
            </span>
          )}
        </button>
      </div>

      {/* SUB-TAB 1: DOCUMENT ITEMS */}
      {subTab === 'items' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[430px]">
          {/* Left Sidebar: Product Search + Category Tree */}
          <aside className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-slate-200 bg-slate-50/50 flex flex-col max-h-[280px] lg:max-h-[540px]">
            <div className="p-2.5 border-b border-slate-200 space-y-2 bg-white">
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-1">
                {(
                  [
                    { id: 'all', label: 'All', icon: Layers },
                    { id: 'barcode', label: 'Barcode', icon: Barcode },
                    { id: 'code', label: 'Code', icon: Hash },
                    { id: 'name', label: 'Name', icon: Tag },
                  ] as const
                ).map((m) => {
                  const Icon = m.icon;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setProductSearchMode(m.id)}
                      title={`Search by ${m.label}`}
                      className={`flex-1 h-7 rounded text-[10px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                        productSearchMode === m.id
                          ? 'bg-[#2563EB] text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      <Icon className="w-3 h-3" />
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={productQuery}
                  onChange={(e) => setProductQuery(e.target.value)}
                  placeholder={`Search by ${productSearchMode}...`}
                  className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1 text-xs">
              {categories.map((cat) => {
                const catProducts = productsByCategory.get(cat.id) ?? [];
                if (catProducts.length === 0) return null;
                const isCollapsed = Boolean(collapsedCategories[cat.id]);
                return (
                  <div key={cat.id}>
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedCategories((prev) => ({ ...prev, [cat.id]: !prev[cat.id] }))
                      }
                      className="w-full px-2 py-1.5 rounded hover:bg-slate-100 flex items-center gap-1.5 font-bold text-slate-700 cursor-pointer"
                    >
                      {isCollapsed ? (
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
                      )}
                      <FolderOpen className="w-3.5 h-3.5" style={{ color: cat.color }} />
                      <span className="truncate">{cat.name}</span>
                      <span className="ml-auto text-[10px] font-mono text-slate-400">
                        {catProducts.length}
                      </span>
                    </button>
                    {!isCollapsed && (
                      <div className="pl-4 space-y-0.5 mt-0.5">
                        {catProducts.map((prod) => (
                          <button
                            key={prod.id}
                            type="button"
                            onClick={() =>
                              setDrawerProduct({ product: prod, existingLine: null })
                            }
                            className="w-full px-2.5 py-1.5 rounded-md text-left hover:bg-[#EFF6FF] hover:text-[#1D4ED8] flex items-center justify-between gap-2 text-slate-700 cursor-pointer group"
                          >
                            <span className="truncate font-medium">{prod.name}</span>
                            <span className="font-mono text-[10px] text-slate-400 group-hover:text-[#2563EB] shrink-0">
                              {prod.stockQty} {prod.unit}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
              {filteredProducts.length === 0 && (
                <div className="py-8 text-center text-slate-400">No matching products</div>
              )}
            </div>
          </aside>

          {/* Right Pane: Line Items Grid + Totals + Notes */}
          <div className="lg:col-span-9 flex flex-col">
            {/* Grid Toolbar */}
            <div className="px-4 py-2 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!selectedLineId}
                  onClick={handleEditSelectedLine}
                  className="h-8 px-3 rounded-md bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5 text-[#2563EB]" />
                  <span>Edit</span>
                </button>
                <button
                  type="button"
                  disabled={!selectedLineId}
                  onClick={handleDeleteSelectedLine}
                  className="h-8 px-3 rounded-md bg-white hover:bg-red-50 border border-slate-200 text-xs font-semibold text-red-700 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
                {aiEnabled && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!aiQuota.canRunAction) {
                        setAiQuotaModalOpen(true);
                      } else {
                        setAiImportOpen(true);
                      }
                    }}
                    className="h-8 px-3 rounded-md bg-[#EFF6FF] hover:bg-blue-100 border border-blue-200 text-xs font-bold text-[#1D4ED8] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Cpu className="w-3.5 h-3.5 text-[#2563EB]" />
                    <span>{AI_DISPLAY_NAME} Bulk Import</span>
                  </button>
                )}
              </div>
              <span className="text-[11px] text-slate-500">
                Click any product on the left to add stock to this document
              </span>
            </div>

            {/* Items Table */}
            <div className="w-full flex-1 overflow-x-auto min-h-[210px]">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[10px]">
                  <tr>
                    <th className="py-2 px-2.5 text-left whitespace-nowrap">#</th>
                    <th className="py-2 px-2.5 text-left whitespace-nowrap">Code</th>
                    <th className="py-2 px-2.5 text-left whitespace-nowrap">Name</th>
                    <th className="py-2 px-2.5 text-left whitespace-nowrap">Unit</th>
                    <th className="py-2 px-2.5 text-right whitespace-nowrap">Quantity</th>
                    <th className="py-2 px-2.5 text-right whitespace-nowrap">Price before tax</th>
                    <th className="py-2 px-2.5 text-right whitespace-nowrap">Tax</th>
                    <th className="py-2 px-2.5 text-right whitespace-nowrap">Price</th>
                    <th className="py-2 px-2.5 text-right whitespace-nowrap">Discount</th>
                    <th className="py-2 px-2.5 text-right whitespace-nowrap">Total before tax</th>
                    <th className="py-2 px-2.5 text-right whitespace-nowrap">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                  {items.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="py-12 text-center font-sans text-slate-400">
                        No items added yet. Click a product in the left sidebar to open the Add Stock drawer.
                      </td>
                    </tr>
                  ) : (
                    items.map((line, idx) => {
                      const active = selectedLineId === line.lineId;
                      return (
                        <tr
                          key={line.lineId}
                          onClick={() => setSelectedLineId(line.lineId)}
                          onDoubleClick={() => {
                            setSelectedLineId(line.lineId);
                            const prod = products.find((p) => p.id === line.productId);
                            if (prod) setDrawerProduct({ product: prod, existingLine: line });
                          }}
                          className={`cursor-pointer transition-colors ${
                            active ? 'bg-[#EFF6FF]' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-2 px-2.5 text-slate-500 whitespace-nowrap">{idx + 1}</td>
                          <td className="py-2 px-2.5 text-slate-600 whitespace-nowrap">{line.sku}</td>
                          <td className="py-2 px-2.5 font-sans font-semibold text-slate-900">
                            {line.name}
                            {line.expiryDate && (
                              <span className="ml-1.5 text-[10px] font-mono text-amber-700 whitespace-nowrap">
                                (Exp {line.expiryDate})
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-2.5 text-slate-600 whitespace-nowrap">{line.unit}</td>
                          <td className="py-2 px-2.5 text-right font-semibold text-slate-900 whitespace-nowrap">
                            {line.quantity}
                          </td>
                          <td className="py-2 px-2.5 text-right text-slate-700 whitespace-nowrap">
                            {fmtMoney(line.priceBeforeTax ?? line.unitPrice)}
                          </td>
                          <td className="py-2 px-2.5 text-right text-slate-600 whitespace-nowrap">
                            {line.taxRate}%
                          </td>
                          <td className="py-2 px-2.5 text-right text-slate-700 whitespace-nowrap">
                            {fmtMoney(line.unitPrice)}
                          </td>
                          <td className="py-2 px-2.5 text-right text-amber-700 whitespace-nowrap">
                            {line.discount
                              ? line.discount.type === 'percent'
                                ? `${line.discount.value}%`
                                : fmtMoney(line.discount.value)
                              : '0%'}
                          </td>
                          <td className="py-2 px-2.5 text-right text-slate-700 whitespace-nowrap">
                            {fmtMoney(line.netBeforeTax)}
                          </td>
                          <td className="py-2 px-2.5 text-right font-bold text-[#1D4ED8] whitespace-nowrap">
                            {fmtMoney(line.lineTotal)}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Document Discount & Live Totals Footer */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-end gap-2 text-xs">
                <select
                  aria-label="Document discount timing"
                  value={discountTiming}
                  onChange={(e) => {
                    setDiscountTiming(e.target.value as 'before_tax' | 'after_tax');
                    markDirty();
                  }}
                  className="h-8 px-2.5 rounded-md bg-white border border-slate-200 text-slate-800"
                >
                  <option value="after_tax">Apply discount after tax</option>
                  <option value="before_tax">Apply discount before tax</option>
                </select>
                <select
                  aria-label="Document discount type"
                  value={docDiscountType}
                  onChange={(e) => {
                    setDocDiscountType(e.target.value as 'percent' | 'fixed');
                    markDirty();
                  }}
                  className="h-8 px-2.5 rounded-md bg-white border border-slate-200 text-slate-800"
                >
                  <option value="percent">Discount percent (%)</option>
                  <option value="fixed">Discount fixed (PKR)</option>
                </select>
                <input
                  type="number"
                  aria-label="Document discount value"
                  min="0"
                  step="0.01"
                  value={docDiscountValue}
                  onChange={(e) => {
                    setDocDiscountValue(e.target.value);
                    markDirty();
                  }}
                  className="w-24 h-8 px-2.5 rounded-md bg-white border border-slate-200 font-mono text-right text-slate-900"
                />
              </div>

              <div className="flex flex-col items-end font-mono tabular-nums text-xs space-y-1">
                <div className="flex items-center justify-between w-full sm:w-64 text-slate-600">
                  <span>Total before tax:</span>
                  <span className="font-semibold text-slate-900">
                    {fmtMoney(totals.totalBeforeTax)}
                  </span>
                </div>
                <div className="flex items-center justify-between w-full sm:w-64 text-slate-600">
                  <span>Tax:</span>
                  <span>{fmtMoney(totals.taxTotal)}</span>
                </div>
                {totals.docDiscountAmount > 0 && (
                  <div className="flex items-center justify-between w-full sm:w-64 text-amber-700">
                    <span>Document discount:</span>
                    <span>-{fmtMoney(totals.docDiscountAmount)}</span>
                  </div>
                )}
                <div className="flex items-center justify-between w-full sm:w-64 text-base font-extrabold text-slate-900 pt-1.5 border-t border-slate-200">
                  <span>Grand Total:</span>
                  <span className="text-[#2563EB]">{fmtMoney(totals.grandTotal)}</span>
                </div>
              </div>

              {/* Internal Note + Printable Note */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200 text-xs">
                <div>
                  <label htmlFor="doc-internal-note" className="block font-semibold text-slate-600 mb-1">
                    Internal note (not printed)
                  </label>
                  <textarea
                    id="doc-internal-note"
                    rows={2}
                    value={internalNote}
                    onChange={(e) => {
                      setInternalNote(e.target.value);
                      markDirty();
                    }}
                    placeholder="Private staff notes or delivery instructions..."
                    className="w-full p-2 rounded-lg bg-white border border-slate-200 text-slate-800 resize-none"
                  />
                </div>
                <div>
                  <label htmlFor="doc-public-note" className="block font-semibold text-slate-600 mb-1">
                    Note (shown on printed document)
                  </label>
                  <textarea
                    id="doc-public-note"
                    rows={2}
                    value={printableNote}
                    onChange={(e) => {
                      setPrintableNote(e.target.value);
                      markDirty();
                    }}
                    placeholder="Terms, shipment reference, or invoice note..."
                    className="w-full p-2 rounded-lg bg-white border border-slate-200 text-slate-800 resize-none"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: PAYMENTS (PARTIAL & INSTALLMENT PAYMENTS) */}
      {subTab === 'payments' && (
        <div className="flex flex-col min-h-[430px]">
          <div className="px-3 lg:px-4 py-2.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={openNewPaymentForm}
                className="h-9 px-3.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Payment</span>
              </button>
              <button
                type="button"
                disabled={!selectedPaymentId}
                onClick={openEditPaymentForm}
                className="h-9 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>Edit</span>
              </button>
              <button
                type="button"
                disabled={!selectedPaymentId}
                onClick={handleDeleteSelectedPayment}
                className="h-9 px-3 rounded-lg bg-white hover:bg-red-50 border border-slate-200 text-xs font-semibold text-red-700 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            </div>
            <div className="text-xs text-slate-500">
              Record full or partial installments; Paid status &amp; Supplier Khata update automatically on Save.
            </div>
          </div>

          {/* Inline New / Edit Payment Form */}
          {paymentFormOpen && (
            <form
              onSubmit={handleSavePaymentEntry}
              className="m-4 p-4 rounded-xl bg-[#EFF6FF] border border-[#2563EB]/30 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end text-xs"
            >
              <div className="sm:col-span-3">
                <label htmlFor="pay-type" className="block font-semibold text-slate-700 mb-1">
                  Payment Type
                </label>
                <select
                  id="pay-type"
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg bg-white border border-slate-200 text-slate-900"
                >
                  {DOCUMENT_PAYMENT_TYPES.map((pt) => (
                    <option key={pt.id} value={pt.id}>
                      {pt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="pay-date" className="block font-semibold text-slate-700 mb-1">
                  Date
                </label>
                <input
                  id="pay-date"
                  type="date"
                  required
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg bg-white border border-slate-200 font-mono text-slate-900"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="pay-amount" className="block font-semibold text-slate-700 mb-1">
                  Amount (PKR) *
                </label>
                <input
                  id="pay-amount"
                  type="number"
                  required
                  min="0.01"
                  step="0.01"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg bg-white border border-slate-300 font-mono font-bold text-slate-900"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="pay-rounding" className="block font-semibold text-slate-700 mb-1">
                  Rounding Adj.
                </label>
                <input
                  id="pay-rounding"
                  type="number"
                  step="0.01"
                  value={payRounding}
                  onChange={(e) => setPayRounding(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg bg-white border border-slate-200 font-mono text-slate-900"
                />
              </div>
              <div className="sm:col-span-3 flex items-center gap-1.5">
                <button
                  type="submit"
                  className="flex-1 h-9 px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{editingPaymentId ? 'Update' : 'Add'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentFormOpen(false)}
                  className="h-9 px-3 rounded-lg bg-white border border-slate-200 text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
              <div className="sm:col-span-5">
                <label htmlFor="pay-ref" className="block font-semibold text-slate-600 mb-1">
                  Reference / Cheque # (Optional)
                </label>
                <input
                  id="pay-ref"
                  type="text"
                  value={payReference}
                  onChange={(e) => setPayReference(e.target.value)}
                  placeholder="e.g. TXN-99210 / CHQ-402"
                  className="w-full h-8 px-2.5 rounded-lg bg-white border border-slate-200 font-mono text-slate-900"
                />
              </div>
              <div className="sm:col-span-7">
                <label htmlFor="pay-note" className="block font-semibold text-slate-600 mb-1">
                  Installment Note (Optional)
                </label>
                <input
                  id="pay-note"
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="e.g. 1st installment paid via bank transfer"
                  className="w-full h-8 px-2.5 rounded-lg bg-white border border-slate-200 text-slate-900"
                />
              </div>
            </form>
          )}

          {/* Payments Table */}
          <div className="w-full flex-1 overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[10px]">
                <tr>
                  <th className="py-2.5 px-4 text-left whitespace-nowrap">ID</th>
                  <th className="py-2.5 px-4 text-center whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-4 text-left whitespace-nowrap">Payment Type</th>
                  <th className="py-2.5 px-4 text-left whitespace-nowrap">Date</th>
                  <th className="py-2.5 px-4 text-left whitespace-nowrap">Reference / Note</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Amount</th>
                  <th className="py-2.5 px-4 text-right whitespace-nowrap">Rounding Adjustment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                {payments.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center font-sans text-slate-400">
                      No payments recorded yet. Click <strong>+ New Payment</strong> to log a full or partial installment.
                    </td>
                  </tr>
                ) : (
                  payments.map((p, idx) => {
                    const active = selectedPaymentId === p.id;
                    return (
                      <tr
                        key={p.id}
                        onClick={() => setSelectedPaymentId(p.id)}
                        className={`cursor-pointer transition-colors ${
                          active ? 'bg-[#EFF6FF]' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2.5 px-4 text-slate-500 whitespace-nowrap">{idx + 1}</td>
                        <td className="py-2.5 px-4 text-center whitespace-nowrap">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 inline-block" />
                        </td>
                        <td className="py-2.5 px-4 font-sans font-semibold text-slate-900 whitespace-nowrap">
                          {formatPaymentTypeLabel(p.method)}
                        </td>
                        <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                          {p.date || docDate}
                        </td>
                        <td className="py-2.5 px-4 font-sans text-slate-600">
                          {p.reference || p.note || '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-bold text-slate-900 whitespace-nowrap">
                          {fmtMoney(p.amount)}
                        </td>
                        <td className="py-2.5 px-4 text-right text-slate-600 whitespace-nowrap">
                          {fmtMoney(p.roundingAdjustment ?? 0)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Payments Footer Totals */}
          <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-col items-end font-mono tabular-nums text-xs space-y-1.5">
            <div className="flex items-center justify-between w-full sm:w-72 text-slate-600">
              <span>Document total:</span>
              <span className="font-bold text-slate-900">{fmtMoney(totals.grandTotal)}</span>
            </div>
            <div className="flex items-center justify-between w-full sm:w-72 text-emerald-700">
              <span>Payments total:</span>
              <span className="font-bold">{fmtMoney(paySummary.totalPaid)}</span>
            </div>
            <div className="flex items-center justify-between w-full sm:w-72 text-sm font-extrabold pt-1.5 border-t border-slate-200">
              <span className="text-slate-700">Remaining Balance:</span>
              <span
                className={
                  paySummary.remainingBalance > 0 ? 'text-amber-700' : 'text-emerald-700'
                }
              >
                {fmtMoney(paySummary.remainingBalance)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Document Editor Action Bar */}
      <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleDeleteDocument}
          className="h-9 px-3.5 rounded-lg bg-white hover:bg-red-50 border border-slate-200 text-xs font-semibold text-red-700 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Delete</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onPrintPreview(buildCurrentDocument())}
            className="h-9 px-3.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-[#2563EB]" />
            <span>Save as PDF</span>
          </button>
          <button
            type="button"
            onClick={() => onPrintPreview(buildCurrentDocument())}
            className="h-9 px-3.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5 text-slate-600" />
            <span>Print preview</span>
          </button>
          <button
            type="button"
            onClick={() => onPrintPreview(buildCurrentDocument())}
            className="h-9 px-3.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5 text-slate-600" />
            <span>Print</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveDocument}
            className="h-9 px-5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-display font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save'}</span>
          </button>
        </div>
      </div>

      {/* Add / Edit Item Slide-Over Drawer */}
      {drawerProduct && (
        <AddDocumentItemDrawer
          product={drawerProduct.product}
          existingLine={drawerProduct.existingLine}
          defaultUseCostPrice={isSupplierDoc}
          stockDirection={typeInfo.stockDirection}
          onConfirm={handleConfirmLine}
          onClose={() => setDrawerProduct(null)}
        />
      )}

      {/* Grafino AI 2.0 Bulk Purchase Import Modal */}
      {aiImportOpen && (
        <AIBulkImportModal
          mode="purchaseItems"
          onCommitPurchaseItems={handleCommitAIPurchaseItems}
          onClose={() => setAiImportOpen(false)}
        />
      )}

      {aiQuotaModalOpen && (
        <AIQuotaExceededModal
          monthlyCredits={aiQuota.monthlyCredits}
          usedCredits={aiQuota.usedCredits}
          remainingCredits={aiQuota.remainingCredits}
          onClose={() => setAiQuotaModalOpen(false)}
        />
      )}
    </div>
  );
};
