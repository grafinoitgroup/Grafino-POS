import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Download,
  Edit3,
  Eye,
  FileText,
  FilterX,
  PackagePlus,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { usePOS } from '../../../context/POSContext';
import type {
  AroniumDocument,
  DocumentType,
  Entity,
  PaidStatus,
} from '../../../types/pos';
import {
  buildSupplierKhataLedger,
  DOCUMENT_TYPE_CATALOG,
  formatDraftDocumentNumber,
  getDocumentPaidStatus,
  type SupplierKhataSummary,
} from '../../../utils/documentsEngine';
import { formatMoney } from '../../../utils/posEngine';
import { DocumentEditorTab } from './documents/DocumentEditorTab';
import { DocumentPrintModal } from './documents/DocumentPrintModal';
import { SelectDocumentTypeModal } from './documents/SelectDocumentTypeModal';
import { SupplierKhataView } from './documents/SupplierKhataView';

interface EditorTabState {
  tabId: string;
  doc: AroniumDocument;
  isNew: boolean;
  initialSubTab: 'items' | 'payments';
  mountNonce: number;
  dirty: boolean;
}

interface FilterState {
  productId: string;
  entityId: string;
  documentNumber: string;
  externalDocument: string;
  documentType: 'all' | DocumentType;
  userId: string;
  paidStatus: 'all' | PaidStatus;
  dateFrom: string;
  dateTo: string;
}

const EMPTY_FILTERS: FilterState = {
  productId: 'all',
  entityId: 'all',
  documentNumber: '',
  externalDocument: '',
  documentType: 'all',
  userId: 'all',
  paidStatus: 'all',
  dateFrom: '',
  dateTo: '',
};

function fmtMoney(n: number): string {
  return formatMoney(n);
}

export const DocumentsLedgerModule: React.FC = () => {
  const {
    documents,
    products,
    entities,
    suppliers,
    staff,
    activeBranch,
    activeRegister,
    activeCashier,
    settings,
    deleteManagedDocument,
    showToast,
  } = usePOS();

  // Workspace tabs: 'view' | 'khata' | editor tabId
  const [activeTabId, setActiveTabId] = useState<string>('view');
  const [editorTabs, setEditorTabs] = useState<EditorTabState[]>([]);

  // Filter state
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState<FilterState>(EMPTY_FILTERS);

  // Selection in View Documents master table
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);

  // Modals
  const [typeModalOpen, setTypeModalOpen] = useState(false);
  const [deleteConfirmDocs, setDeleteConfirmDocs] = useState<AroniumDocument[] | null>(null);
  const [printState, setPrintState] = useState<
    | { mode: 'document'; doc: AroniumDocument }
    | { mode: 'khata'; supplier: Entity; khata: SupplierKhataSummary }
    | null
  >(null);

  // Supplier payable badge count for Supplier Khata tab
  const suppliersWithBalanceCount = useMemo(() => {
    return suppliers.filter((s) => buildSupplierKhataLedger(s.id, documents).totalPayable > 0)
      .length;
  }, [suppliers, documents]);

  // Filtered documents list (sorted newest first, with supplier purchase docs prioritized cleanly by timestamp)
  const filteredDocs = useMemo(() => {
    const numQuery = appliedFilters.documentNumber.trim().toLowerCase();
    const extQuery = appliedFilters.externalDocument.trim().toLowerCase();

    return [...documents]
      .filter((doc) => {
        if (appliedFilters.documentType !== 'all' && doc.type !== appliedFilters.documentType) {
          return false;
        }
        if (appliedFilters.productId !== 'all') {
          const hasProduct = doc.items.some((i) => i.productId === appliedFilters.productId);
          if (!hasProduct) return false;
        }
        if (appliedFilters.entityId !== 'all') {
          const docPartyId = doc.entityId ?? doc.customerId ?? '';
          if (docPartyId !== appliedFilters.entityId) return false;
        }
        if (appliedFilters.userId !== 'all' && doc.cashierId !== appliedFilters.userId) {
          return false;
        }
        if (numQuery && !doc.documentNumber.toLowerCase().includes(numQuery)) {
          return false;
        }
        if (extQuery && !(doc.externalDocument ?? '').toLowerCase().includes(extQuery)) {
          return false;
        }
        if (appliedFilters.paidStatus !== 'all') {
          const st = getDocumentPaidStatus(doc).paidStatus;
          if (st !== appliedFilters.paidStatus) return false;
        }
        const docDay = doc.createdAt.slice(0, 10);
        if (appliedFilters.dateFrom && docDay < appliedFilters.dateFrom) return false;
        if (appliedFilters.dateTo && docDay > appliedFilters.dateTo) return false;
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [documents, appliedFilters]);

  // Effective selected document (auto-selects first filtered doc so bottom preview is populated immediately)
  const selectedDoc = useMemo(() => {
    if (selectedDocId) {
      const exact = filteredDocs.find((d) => d.id === selectedDocId);
      if (exact) return exact;
    }
    return filteredDocs[0] ?? null;
  }, [filteredDocs, selectedDocId]);

  const handleApplyFilters = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setAppliedFilters(filters);
  };

  const handleClearFilters = () => {
    setFilters(EMPTY_FILTERS);
    setAppliedFilters(EMPTY_FILTERS);
  };

  // Sync live filter changes immediately for dropdowns while also keeping explicit Search button working
  const updateFilter = <K extends keyof FilterState>(key: K, value: FilterState[K]) => {
    setFilters((prev) => {
      const next = { ...prev, [key]: value };
      setAppliedFilters(next);
      return next;
    });
  };

  const createDraftDocument = (
    type: DocumentType,
    presetSupplierId?: string
  ): AroniumDocument => {
    const now = new Date();
    const due = new Date(now.getTime() + 14 * 86400000);
    const presetEntity = presetSupplierId
      ? entities.find((e) => e.id === presetSupplierId) ?? null
      : null;
    const draftNum = formatDraftDocumentNumber(type, now);
    return {
      id: `doc-${type}-${Date.now().toString(36)}`,
      type,
      documentNumber: draftNum,
      receiptNumber: draftNum,
      externalDocument: '',
      status: 'draft',
      paidStatus: 'unpaid',
      createdAt: now.toISOString(),
      dueDate: due.toISOString().slice(0, 10),
      stockDate: now.toISOString(),
      branchId: activeBranch.id,
      branchName: activeBranch.name,
      registerId: activeRegister.id,
      registerName: activeRegister.name,
      cashierId: activeCashier?.id ?? 'staff-owner',
      cashierName: activeCashier?.name ?? 'Store Owner',
      entityId: presetEntity?.id ?? null,
      entityName: presetEntity?.name ?? null,
      customerId: null,
      customerName: null,
      priceTier: type === '100' || type === '120' ? 'wholesale' : 'retail',
      taxExempt: false,
      items: [],
      mrpTotal: 0,
      subtotal: 0,
      itemDiscountsTotal: 0,
      promoDiscountsTotal: 0,
      cartDiscount: null,
      discountTiming: 'after_tax',
      cartDiscountAmount: 0,
      totalSavings: 0,
      taxTotal: 0,
      grandTotal: 0,
      totalCost: 0,
      grossProfit: 0,
      payments: [],
      totalPaid: 0,
      changeDue: 0,
    };
  };

  const openNewDocumentTab = (type: DocumentType, presetSupplierId?: string) => {
    const draft = createDraftDocument(type, presetSupplierId);
    const tabId = `tab-${draft.id}`;
    setEditorTabs((prev) => [
      ...prev,
      {
        tabId,
        doc: draft,
        isNew: true,
        initialSubTab: 'items',
        mountNonce: 1,
        dirty: true,
      },
    ]);
    setActiveTabId(tabId);
    setTypeModalOpen(false);
  };

  const openExistingDocumentTab = (
    doc: AroniumDocument,
    initialSubTab: 'items' | 'payments' = 'items'
  ) => {
    const latestDoc = documents.find((d) => d.id === doc.id) ?? doc;
    const existingTab = editorTabs.find((t) => t.doc.id === latestDoc.id);
    if (existingTab) {
      setEditorTabs((prev) =>
        prev.map((t) =>
          t.tabId === existingTab.tabId
            ? {
                ...t,
                doc: latestDoc,
                isNew: false,
                initialSubTab,
                mountNonce: t.mountNonce + 1,
              }
            : t
        )
      );
      setActiveTabId(existingTab.tabId);
      return;
    }

    const tabId = `tab-${latestDoc.id}`;
    setEditorTabs((prev) => [
      ...prev,
      {
        tabId,
        doc: latestDoc,
        isNew: false,
        initialSubTab,
        mountNonce: 1,
        dirty: false,
      },
    ]);
    setActiveTabId(tabId);
  };

  const closeEditorTab = (tabId: string) => {
    setEditorTabs((prev) => prev.filter((t) => t.tabId !== tabId));
    if (activeTabId === tabId) {
      setActiveTabId('view');
    }
  };

  const handleToggleCheck = (docId: string) => {
    setCheckedIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]
    );
  };

  const handleToggleCheckAll = () => {
    if (checkedIds.length === filteredDocs.length && filteredDocs.length > 0) {
      setCheckedIds([]);
    } else {
      setCheckedIds(filteredDocs.map((d) => d.id));
    }
  };

  const requestDeleteSelection = () => {
    const targets =
      checkedIds.length > 0
        ? documents.filter((d) => checkedIds.includes(d.id))
        : selectedDoc
          ? [selectedDoc]
          : [];
    if (targets.length === 0) {
      showToast('warning', 'Select a document to delete');
      return;
    }
    setDeleteConfirmDocs(targets);
  };

  const confirmDeleteDocs = async () => {
    if (!deleteConfirmDocs) return;
    const toDelete = deleteConfirmDocs;
    setDeleteConfirmDocs(null);
    for (const d of toDelete) {
      await deleteManagedDocument(d);
      setEditorTabs((prev) => prev.filter((t) => t.doc.id !== d.id));
    }
    setCheckedIds([]);
    if (selectedDocId && toDelete.some((d) => d.id === selectedDocId)) {
      setSelectedDocId(null);
    }
  };

  const handleOpenPrintForSelected = () => {
    if (!selectedDoc) {
      showToast('warning', 'Select a document first');
      return;
    }
    setPrintState({ mode: 'document', doc: selectedDoc });
  };

  const activeEditorTab = editorTabs.find((t) => t.tabId === activeTabId) ?? null;

  return (
    <div className="space-y-3">
      {/* Aronium Multi-Tab Workspace Strip */}
      <div
        className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto pb-0"
        role="tablist"
        aria-label="Documents workspace tabs"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTabId === 'view'}
          onClick={() => setActiveTabId('view')}
          className={`px-4 py-2.5 rounded-t-lg text-xs font-bold inline-flex items-center gap-2 border border-b-0 transition-colors shrink-0 cursor-pointer ${
            activeTabId === 'view'
              ? 'bg-[#2563EB] text-white border-[#2563EB]'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Search className="w-3.5 h-3.5" />
          <span>View Documents</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTabId === 'khata'}
          onClick={() => setActiveTabId('khata')}
          className={`px-4 py-2.5 rounded-t-lg text-xs font-bold inline-flex items-center gap-2 border border-b-0 transition-colors shrink-0 cursor-pointer ${
            activeTabId === 'khata'
              ? 'bg-[#2563EB] text-white border-[#2563EB]'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>Supplier Khata (AP)</span>
          {suppliersWithBalanceCount > 0 && (
            <span
              className={`px-1.5 py-0.2 rounded font-mono text-[10px] font-bold ${
                activeTabId === 'khata'
                  ? 'bg-white/20 text-white'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {suppliersWithBalanceCount}
            </span>
          )}
        </button>

        {/* Dynamic Open Document Editor Tabs */}
        {editorTabs.map((tab) => {
          const active = activeTabId === tab.tabId;
          return (
            <div
              key={tab.tabId}
              role="tab"
              aria-selected={active}
              className={`inline-flex items-center gap-1.5 pl-3.5 pr-2 py-2 rounded-t-lg text-xs font-mono font-bold border border-b-0 transition-colors shrink-0 ${
                active
                  ? 'bg-[#2563EB] text-white border-[#2563EB]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <button
                type="button"
                onClick={() => setActiveTabId(tab.tabId)}
                className="inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>
                  {tab.doc.documentNumber}
                  {tab.dirty ? '*' : ''}
                </span>
              </button>
              <button
                type="button"
                aria-label={`Close tab ${tab.doc.documentNumber}`}
                onClick={() => closeEditorTab(tab.tabId)}
                className={`w-5 h-5 rounded flex items-center justify-center cursor-pointer ${
                  active ? 'hover:bg-white/20 text-white' : 'hover:bg-slate-200 text-slate-500'
                }`}
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}
      </div>

      {/* TAB 1: VIEW DOCUMENTS (ARONIUM MASTER-DETAIL) */}
      {activeTabId === 'view' && (
        <div className="space-y-3">
          {/* Top Action Toolbar */}
          <div className="bg-white border border-slate-200 rounded-xl px-3 lg:px-4 py-2.5 shadow-xs flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 lg:gap-1.5">
              <button
                type="button"
                data-testid="docs-add-btn"
                onClick={() => setTypeModalOpen(true)}
                className="h-9 px-3.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add</span>
              </button>

              <button
                type="button"
                data-testid="docs-new-purchase-btn"
                onClick={() => openNewDocumentTab('100')}
                className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                title="Create a new 100 - Purchase (GRN) document & add stock"
              >
                <PackagePlus className="w-4 h-4" />
                <span>New Purchase / Add Stock</span>
              </button>

              <button
                type="button"
                disabled={!selectedDoc}
                onClick={() => selectedDoc && openExistingDocumentTab(selectedDoc, 'items')}
                className="h-9 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-800 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>Edit</span>
              </button>

              <button
                type="button"
                disabled={!selectedDoc && checkedIds.length === 0}
                onClick={requestDeleteSelection}
                className="h-9 px-3 rounded-lg bg-white hover:bg-red-50 border border-slate-200 text-xs font-semibold text-red-700 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete{checkedIds.length > 1 ? ` (${checkedIds.length})` : ''}</span>
              </button>

              <div className="h-5 w-px bg-slate-200 mx-1 hidden sm:block" />

              <button
                type="button"
                disabled={!selectedDoc}
                onClick={handleOpenPrintForSelected}
                className="h-9 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-slate-600" />
                <span>Print</span>
              </button>

              <button
                type="button"
                disabled={!selectedDoc}
                onClick={handleOpenPrintForSelected}
                className="h-9 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5 text-slate-600" />
                <span>Print Preview</span>
              </button>

              <button
                type="button"
                disabled={!selectedDoc}
                onClick={handleOpenPrintForSelected}
                className="h-9 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 disabled:opacity-40 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>Save as PDF</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setActiveTabId('khata')}
              className="h-9 px-3 rounded-lg bg-[#EFF6FF] hover:bg-blue-100 border border-[#2563EB]/30 text-xs font-bold text-[#2563EB] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Open Supplier Khata</span>
            </button>
          </div>

          {/* Filter Bar */}
          <form
            onSubmit={handleApplyFilters}
            className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 text-xs items-end">
              <div className="lg:col-span-3">
                <label htmlFor="flt-product" className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Product
                </label>
                <select
                  id="flt-product"
                  value={filters.productId}
                  onChange={(e) => updateFilter('productId', e.target.value)}
                  className="w-full h-8 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
                >
                  <option value="all">All products</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.sku} — {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-3">
                <label htmlFor="flt-entity" className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Supplier / Customer
                </label>
                <select
                  id="flt-entity"
                  value={filters.entityId}
                  onChange={(e) => updateFilter('entityId', e.target.value)}
                  className="w-full h-8 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
                >
                  <option value="all">All suppliers & customers</option>
                  {entities.map((ent) => (
                    <option key={ent.id} value={ent.id}>
                      {ent.isSupplier ? '[Supplier] ' : '[Customer] '}
                      {ent.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-2">
                <label htmlFor="flt-doctype" className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Document Type
                </label>
                <select
                  id="flt-doctype"
                  value={filters.documentType}
                  onChange={(e) =>
                    updateFilter('documentType', e.target.value as 'all' | DocumentType)
                  }
                  className="w-full h-8 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
                >
                  <option value="all">All document types</option>
                  {Object.values(DOCUMENT_TYPE_CATALOG).map((info) => (
                    <option key={info.type} value={info.type}>
                      {info.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-2">
                <label htmlFor="flt-paid" className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Paid Status
                </label>
                <select
                  id="flt-paid"
                  value={filters.paidStatus}
                  onChange={(e) =>
                    updateFilter('paidStatus', e.target.value as 'all' | PaidStatus)
                  }
                  className="w-full h-8 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
                >
                  <option value="all">All</option>
                  <option value="paid">Paid</option>
                  <option value="partial">Partially Paid</option>
                  <option value="unpaid">Unpaid</option>
                </select>
              </div>

              <div className="lg:col-span-2">
                <label htmlFor="flt-user" className="block text-[11px] font-semibold text-slate-600 mb-1">
                  User
                </label>
                <select
                  id="flt-user"
                  value={filters.userId}
                  onChange={(e) => updateFilter('userId', e.target.value)}
                  className="w-full h-8 px-2.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-900"
                >
                  <option value="all">All users</option>
                  {staff.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Row 2 of filters */}
              <div className="lg:col-span-2">
                <label htmlFor="flt-docnum" className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Document Number
                </label>
                <input
                  id="flt-docnum"
                  type="text"
                  value={filters.documentNumber}
                  onChange={(e) => updateFilter('documentNumber', e.target.value)}
                  placeholder="26-100-000001"
                  className="w-full h-8 px-2.5 rounded-lg bg-slate-50 border border-slate-200 font-mono text-slate-900"
                />
              </div>

              <div className="lg:col-span-2">
                <label htmlFor="flt-extdoc" className="block text-[11px] font-semibold text-slate-600 mb-1">
                  External Document
                </label>
                <input
                  id="flt-extdoc"
                  type="text"
                  value={filters.externalDocument}
                  onChange={(e) => updateFilter('externalDocument', e.target.value)}
                  placeholder="Supplier invoice #"
                  className="w-full h-8 px-2.5 rounded-lg bg-slate-50 border border-slate-200 font-mono text-slate-900"
                />
              </div>

              <div className="lg:col-span-3">
                <label htmlFor="flt-from" className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Period From
                </label>
                <input
                  id="flt-from"
                  type="date"
                  value={filters.dateFrom}
                  onChange={(e) => updateFilter('dateFrom', e.target.value)}
                  className="w-full h-8 px-2.5 rounded-lg bg-slate-50 border border-slate-200 font-mono text-slate-900"
                />
              </div>

              <div className="lg:col-span-3">
                <label htmlFor="flt-to" className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Period To
                </label>
                <input
                  id="flt-to"
                  type="date"
                  value={filters.dateTo}
                  onChange={(e) => updateFilter('dateTo', e.target.value)}
                  className="w-full h-8 px-2.5 rounded-lg bg-slate-50 border border-slate-200 font-mono text-slate-900"
                />
              </div>

              <div className="lg:col-span-2 flex items-center gap-1.5">
                <button
                  type="submit"
                  className="flex-1 h-8 px-3 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>Search</span>
                </button>
                <button
                  type="button"
                  onClick={handleClearFilters}
                  className="h-8 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <FilterX className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              </div>
            </div>
          </form>

          {/* Top Table: Documents List */}
          <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
            <div className="px-3.5 lg:px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-display font-bold text-slate-900">
                Documents ({filteredDocs.length})
              </span>
              <span className="text-[11px] text-slate-500">
                Click a row to inspect items below · Double-click to open editor
              </span>
            </div>

            <div className="hidden md:block w-full overflow-x-auto max-h-[300px] overflow-y-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[10px]">
                  <tr>
                    <th className="py-2 px-2.5 w-8 text-center">
                      <input
                        type="checkbox"
                        aria-label="Select all documents"
                        checked={
                          filteredDocs.length > 0 && checkedIds.length === filteredDocs.length
                        }
                        onChange={handleToggleCheckAll}
                        className="rounded border-slate-300 text-[#2563EB]"
                      />
                    </th>
                    <th className="py-2 px-2.5 text-left whitespace-nowrap">ID</th>
                    <th className="py-2 px-2.5 text-left whitespace-nowrap">Number</th>
                    <th className="py-2 px-2.5 text-left whitespace-nowrap">External Doc</th>
                    <th className="py-2 px-2.5 text-left whitespace-nowrap">Document Type</th>
                    <th className="py-2 px-2.5 text-left whitespace-nowrap">Paid Status</th>
                    <th className="py-2 px-2.5 text-left whitespace-nowrap">Supplier / Customer</th>
                    <th className="py-2 px-2.5 text-left whitespace-nowrap">Date</th>
                    <th className="py-2 px-2.5 text-left whitespace-nowrap">Due Date</th>
                    <th className="py-2 px-2.5 text-right whitespace-nowrap">Total</th>
                    <th className="py-2 px-2.5 text-right whitespace-nowrap">Paid Amount</th>
                    <th className="py-2 px-2.5 text-right whitespace-nowrap">Remaining Balance</th>
                    <th className="py-2 px-2.5 text-left whitespace-nowrap">User</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                  {filteredDocs.length === 0 ? (
                    <tr>
                      <td colSpan={13} className="py-10 text-center font-sans text-slate-400">
                        No documents match the current filters.
                      </td>
                    </tr>
                  ) : (
                    filteredDocs.map((doc, idx) => {
                      const pay = getDocumentPaidStatus(doc);
                      const active = selectedDoc?.id === doc.id;
                      const checked = checkedIds.includes(doc.id);
                      const typeInfo = DOCUMENT_TYPE_CATALOG[doc.type];
                      const badge =
                        pay.paidStatus === 'paid'
                          ? { label: 'Paid', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
                          : pay.paidStatus === 'partial'
                            ? { label: 'Partial', cls: 'bg-amber-50 text-amber-700 border-amber-200' }
                            : { label: 'Unpaid', cls: 'bg-red-50 text-red-700 border-red-200' };

                      return (
                        <tr
                          key={doc.id}
                          onClick={() => setSelectedDocId(doc.id)}
                          onDoubleClick={() => openExistingDocumentTab(doc, 'items')}
                          className={`cursor-pointer transition-colors ${
                            active ? 'bg-[#EFF6FF]' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td
                            className="py-2 px-2.5 text-center"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              aria-label={`Select document ${doc.documentNumber}`}
                              checked={checked}
                              onChange={() => handleToggleCheck(doc.id)}
                              className="rounded border-slate-300 text-[#2563EB]"
                            />
                          </td>
                          <td className="py-2 px-2.5 text-slate-500">{idx + 1}</td>
                          <td className="py-2 px-2.5 font-bold text-slate-900 whitespace-nowrap">
                            {doc.documentNumber}
                          </td>
                          <td className="py-2 px-2.5 text-slate-600 whitespace-nowrap">
                            {doc.externalDocument || '—'}
                          </td>
                          <td className="py-2 px-2.5 font-sans font-medium text-slate-800 whitespace-nowrap">
                            {typeInfo?.label ?? doc.type}
                          </td>
                          <td className="py-2 px-2.5 whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-0.5 rounded border font-sans text-[10px] font-bold uppercase ${badge.cls}`}
                            >
                              {badge.label}
                            </span>
                          </td>
                          <td className="py-2 px-2.5 font-sans font-medium text-slate-900 whitespace-nowrap">
                            {doc.entityName || doc.customerName || 'Walk-in'}
                          </td>
                          <td className="py-2 px-2.5 text-slate-600 whitespace-nowrap">
                            {doc.createdAt.slice(0, 10)}
                          </td>
                          <td className="py-2 px-2.5 text-slate-600 whitespace-nowrap">
                            {doc.dueDate || '—'}
                          </td>
                          <td className="py-2 px-2.5 text-right font-bold text-slate-900 whitespace-nowrap">
                            {fmtMoney(doc.grandTotal)}
                          </td>
                          <td className="py-2 px-2.5 text-right font-semibold text-emerald-700 whitespace-nowrap">
                            {fmtMoney(pay.totalPaid)}
                          </td>
                          <td
                            className={`py-2 px-2.5 text-right font-bold whitespace-nowrap ${
                              pay.remainingBalance > 0 ? 'text-amber-700' : 'text-slate-500'
                            }`}
                          >
                            {fmtMoney(pay.remainingBalance)}
                          </td>
                          <td className="py-2 px-2.5 font-sans text-slate-600 whitespace-nowrap">
                            {doc.cashierName}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile Documents Cards (< md) */}
            <div className="md:hidden divide-y divide-slate-100 max-h-[380px] overflow-y-auto">
              {filteredDocs.length === 0 ? (
                <div className="py-10 px-4 text-center text-xs text-slate-400">
                  No documents match the current filters.
                </div>
              ) : (
                filteredDocs.map((doc) => {
                  const pay = getDocumentPaidStatus(doc);
                  const active = selectedDoc?.id === doc.id;
                  const checked = checkedIds.includes(doc.id);
                  const typeInfo = DOCUMENT_TYPE_CATALOG[doc.type];
                  const badge =
                    pay.paidStatus === 'paid'
                      ? { label: 'Paid', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
                      : pay.paidStatus === 'partial'
                        ? { label: 'Partial', cls: 'bg-amber-50 text-amber-700 border-amber-200' }
                        : { label: 'Unpaid', cls: 'bg-red-50 text-red-700 border-red-200' };

                  return (
                    <div
                      key={doc.id}
                      onClick={() => setSelectedDocId(doc.id)}
                      className={`p-3.5 space-y-2.5 cursor-pointer transition-colors ${
                        active ? 'bg-[#EFF6FF]' : 'bg-white active:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            aria-label={`Select document ${doc.documentNumber}`}
                            checked={checked}
                            onClick={(e) => e.stopPropagation()}
                            onChange={() => handleToggleCheck(doc.id)}
                            className="mt-1 rounded border-slate-300 text-[#2563EB] shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="font-mono text-sm font-bold text-slate-900 truncate">
                              {doc.documentNumber}
                            </div>
                            <div className="text-[11px] font-medium text-slate-600 truncate">
                              {typeInfo?.label ?? doc.type} · {doc.createdAt.slice(0, 10)}
                            </div>
                            <div className="text-xs font-semibold text-slate-800 truncate mt-0.5">
                              {doc.entityName || doc.customerName || 'Walk-in'}
                            </div>
                          </div>
                        </div>
                        <span
                          className={`inline-block px-2 py-0.5 rounded border font-sans text-[10px] font-bold uppercase shrink-0 ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums">
                        <div className="px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-100">
                          <div className="font-sans text-[10px] uppercase text-slate-400 font-semibold">
                            Total
                          </div>
                          <div className="font-bold text-slate-900 truncate">
                            {fmtMoney(doc.grandTotal)}
                          </div>
                        </div>
                        <div className="px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-100">
                          <div className="font-sans text-[10px] uppercase text-slate-400 font-semibold">
                            Paid
                          </div>
                          <div className="font-semibold text-emerald-700 truncate">
                            {fmtMoney(pay.totalPaid)}
                          </div>
                        </div>
                        <div className="px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-100">
                          <div className="font-sans text-[10px] uppercase text-slate-400 font-semibold">
                            Remaining
                          </div>
                          <div
                            className={`font-bold truncate ${
                              pay.remainingBalance > 0 ? 'text-amber-700' : 'text-slate-500'
                            }`}
                          >
                            {fmtMoney(pay.remainingBalance)}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px]">
                        <span className="text-slate-500 truncate">
                          {doc.externalDocument ? `Ref: ${doc.externalDocument} · ` : ''}
                          By {doc.cashierName}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openExistingDocumentTab(doc, 'items');
                          }}
                          className="h-8 px-3 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 font-semibold text-slate-700 shrink-0 cursor-pointer"
                        >
                          Edit
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Bottom Table: Document Items Preview */}
          <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
            <div className="px-3.5 lg:px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-display font-bold text-slate-900">
                  Document Items ({selectedDoc?.items.length ?? 0})
                </span>
                {selectedDoc && (
                  <span className="font-mono text-[11px] text-[#2563EB] font-semibold">
                    {selectedDoc.documentNumber} ·{' '}
                    {selectedDoc.entityName || selectedDoc.customerName || 'Walk-in'}
                  </span>
                )}
              </div>
              {selectedDoc && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openExistingDocumentTab(selectedDoc, 'payments')}
                    className="h-7 px-2.5 rounded-md bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-[11px] font-bold text-emerald-700 cursor-pointer"
                  >
                    Record / View Payments
                  </button>
                  <button
                    type="button"
                    onClick={() => openExistingDocumentTab(selectedDoc, 'items')}
                    className="h-7 px-2.5 rounded-md bg-white hover:bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer"
                  >
                    Open in Editor
                  </button>
                </div>
              )}
            </div>

            <div className="hidden md:block w-full overflow-x-auto max-h-[240px] overflow-y-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[10px]">
                  <tr>
                    <th className="py-2 px-3 text-left whitespace-nowrap">Code</th>
                    <th className="py-2 px-3 text-left whitespace-nowrap">Name</th>
                    <th className="py-2 px-3 text-left whitespace-nowrap">Unit</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Quantity</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Price Before Tax</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Tax</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Price</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Discount</th>
                    <th className="py-2 px-3 text-right whitespace-nowrap">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-mono tabular-nums">
                  {!selectedDoc || selectedDoc.items.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center font-sans text-slate-400">
                        Select a document row above to inspect its line items.
                      </td>
                    </tr>
                  ) : (
                    selectedDoc.items.map((line) => (
                      <tr key={line.lineId} className="hover:bg-slate-50">
                        <td className="py-2 px-3 text-slate-600 whitespace-nowrap">{line.sku}</td>
                        <td className="py-2 px-3 font-sans font-semibold text-slate-900">
                          {line.name}
                          {line.expiryDate && (
                            <span className="ml-2 text-[10px] font-mono text-amber-700 whitespace-nowrap">
                              (Exp {line.expiryDate})
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-slate-600 whitespace-nowrap">{line.unit}</td>
                        <td className="py-2 px-3 text-right font-semibold text-slate-900 whitespace-nowrap">
                          {line.quantity}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-700 whitespace-nowrap">
                          {fmtMoney(line.priceBeforeTax ?? line.unitPrice)}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-600 whitespace-nowrap">{line.taxRate}%</td>
                        <td className="py-2 px-3 text-right text-slate-700 whitespace-nowrap">
                          {fmtMoney(line.unitPrice)}
                        </td>
                        <td className="py-2 px-3 text-right text-amber-700 whitespace-nowrap">
                          {line.discountAmount > 0 ? `-${fmtMoney(line.discountAmount)}` : '0.00'}
                        </td>
                        <td className="py-2 px-3 text-right font-bold text-[#1D4ED8] whitespace-nowrap">
                          {fmtMoney(line.lineTotal)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Mobile Document Items Cards (< md) */}
            <div className="md:hidden divide-y divide-slate-100 max-h-[300px] overflow-y-auto">
              {!selectedDoc || selectedDoc.items.length === 0 ? (
                <div className="py-8 px-4 text-center text-xs text-slate-400">
                  Select a document above to inspect its line items.
                </div>
              ) : (
                selectedDoc.items.map((line) => (
                  <div key={line.lineId} className="p-3.5 space-y-2 bg-white">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-sans text-xs font-bold text-slate-900">
                          {line.name}
                          {line.expiryDate && (
                            <span className="ml-1.5 text-[10px] font-mono text-amber-700 whitespace-nowrap">
                              (Exp {line.expiryDate})
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 mt-0.5 truncate">
                          {line.sku} · {line.unit}
                        </div>
                      </div>
                      <div className="text-right shrink-0 font-mono tabular-nums">
                        <div className="text-xs font-bold text-[#1D4ED8]">
                          {fmtMoney(line.lineTotal)}
                        </div>
                        <div className="text-[10px] text-slate-500">Qty {line.quantity}</div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums">
                      <div className="px-2 py-1 rounded bg-slate-50 border border-slate-100">
                        <div className="font-sans text-[10px] text-slate-400">Ex-Tax</div>
                        <div className="text-slate-700 truncate">
                          {fmtMoney(line.priceBeforeTax ?? line.unitPrice)}
                        </div>
                      </div>
                      <div className="px-2 py-1 rounded bg-slate-50 border border-slate-100">
                        <div className="font-sans text-[10px] text-slate-400">Tax</div>
                        <div className="text-slate-700 truncate">{line.taxRate}%</div>
                      </div>
                      <div className="px-2 py-1 rounded bg-slate-50 border border-slate-100">
                        <div className="font-sans text-[10px] text-slate-400">Discount</div>
                        <div className="text-amber-700 truncate">
                          {line.discountAmount > 0 ? `-${fmtMoney(line.discountAmount)}` : '0.00'}
                        </div>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: SUPPLIER KHATA (ACCOUNTS PAYABLE) */}
      {activeTabId === 'khata' && (
        <SupplierKhataView
          onOpenDocumentPayments={(doc) => openExistingDocumentTab(doc, 'payments')}
          onCreatePurchaseForSupplier={(supplierId) => openNewDocumentTab('100', supplierId)}
          onPrintKhata={(supplier, khata) =>
            setPrintState({ mode: 'khata', supplier, khata })
          }
        />
      )}

      {/* DYNAMIC DOCUMENT EDITOR TABS */}
      {activeEditorTab && (
        <DocumentEditorTab
          key={`${activeEditorTab.tabId}-${activeEditorTab.mountNonce}`}
          initialDoc={activeEditorTab.doc}
          isNew={activeEditorTab.isNew}
          initialSubTab={activeEditorTab.initialSubTab}
          onSaved={(saved) => {
            setEditorTabs((prev) =>
              prev.map((t) =>
                t.tabId === activeEditorTab.tabId
                  ? { ...t, doc: saved, isNew: false, dirty: false }
                  : t
              )
            );
            setSelectedDocId(saved.id);
          }}
          onDeleted={(docId) => {
            setEditorTabs((prev) => prev.filter((t) => t.doc.id !== docId));
            setActiveTabId('view');
          }}
          onPrintPreview={(doc) => setPrintState({ mode: 'document', doc })}
          onDirtyChange={(dirty) => {
            setEditorTabs((prev) =>
              prev.map((t) => (t.tabId === activeEditorTab.tabId ? { ...t, dirty } : t))
            );
          }}
        />
      )}

      {/* "+ Add" Modal: Select Document Type */}
      {typeModalOpen && (
        <SelectDocumentTypeModal
          onSelect={(type) => openNewDocumentTab(type)}
          onClose={() => setTypeModalOpen(false)}
        />
      )}

      {/* Delete Confirmation Modal (Safe Stock Reversal) */}
      {deleteConfirmDocs && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm delete documents"
        >
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-red-50 border-b border-red-100">
              <h3 className="font-display text-base font-bold text-red-900">
                Delete {deleteConfirmDocs.length} Document{deleteConfirmDocs.length > 1 ? 's' : ''}?
              </h3>
              <p className="text-xs text-red-700 mt-1">
                Deleting reverses all associated inventory stock adjustments and removes the bill(s) from Supplier Khata.
              </p>
            </div>
            <div className="p-5 space-y-2 text-xs font-mono text-slate-700">
              {deleteConfirmDocs.map((d) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between py-1.5 px-2.5 rounded bg-slate-50 border border-slate-200"
                >
                  <span className="font-bold text-slate-900">{d.documentNumber}</span>
                  <span>{fmtMoney(d.grandTotal)}</span>
                </div>
              ))}
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmDocs(null)}
                className="h-9 px-4 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteDocs}
                className="h-9 px-4 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
              >
                Delete & Reverse Stock
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Print / Save as PDF Preview Modal */}
      {printState && (
        <DocumentPrintModal
          mode={printState.mode}
          document={printState.mode === 'document' ? printState.doc : null}
          supplier={printState.mode === 'khata' ? printState.supplier : null}
          khata={printState.mode === 'khata' ? printState.khata : null}
          branch={activeBranch}
          settings={settings}
          onClose={() => setPrintState(null)}
        />
      )}
    </div>
  );
};
