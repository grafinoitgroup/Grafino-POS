import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import type { Entity, Product } from '../../types/pos';
import {
  AI_DISPLAY_NAME,
  extractBulkImportWithAI,
  getAIQuotaStatus,
  readFileAsBase64,
  type AIBulkImportMode,
  type AIBulkInputType,
  type AIExtractedEntityRow,
  type AIExtractedProductRow,
  type AIExtractedPurchaseItemRow,
} from '../../utils/aiImportEngine';
import { formatMoney, generateInternalEan13, roundMoney } from '../../utils/posEngine';

// ============================================================================
// AI QUOTA EXCEEDED MODAL
// ============================================================================
interface AIQuotaExceededModalProps {
  monthlyCredits: number;
  usedCredits: number;
  remainingCredits: number;
  onClose: () => void;
}

export const AIQuotaExceededModal: React.FC<AIQuotaExceededModalProps> = ({
  monthlyCredits,
  usedCredits,
  remainingCredits,
  onClose,
}) => {
  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`${AI_DISPLAY_NAME} Quota Reached`}
    >
      <div className="w-full h-[100dvh] rounded-none md:h-auto md:max-w-md md:rounded-xl bg-white border-0 md:border md:border-slate-200 shadow-2xl overflow-hidden flex flex-col">
        <div className="safe-top sticky top-0 z-10 shrink-0 px-5 py-4 border-b border-slate-200 bg-red-50/70 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-red-100 border border-red-200 text-red-700 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4 h-4" />
          </div>
          <h3 className="font-display font-bold text-sm text-slate-900">
            {AI_DISPLAY_NAME} Quota Reached
          </h3>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4 text-xs">
          <p className="text-slate-700 leading-relaxed">
            You have used all your monthly {AI_DISPLAY_NAME} credits ({remainingCredits} remaining).
            Increase your quota to continue using AI bulk imports.
          </p>

          <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 font-semibold leading-relaxed">
            Please contact your POS Administrator to increase your monthly AI quota.
          </div>

          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2">
            <div className="flex items-center justify-between font-semibold text-slate-800 tabular-nums">
              <span>Monthly Credit Usage</span>
              <span className="text-red-700">
                {usedCredits} / {monthlyCredits} Credits Used
              </span>
            </div>
            <progress
              value={Math.min(usedCredits, Math.max(1, monthlyCredits))}
              max={Math.max(1, monthlyCredits)}
              aria-label={`${AI_DISPLAY_NAME} monthly credits used`}
              className="w-full h-2 rounded-full overflow-hidden appearance-none [&::-webkit-progress-bar]:bg-slate-200 [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-value]:bg-red-500 [&::-webkit-progress-value]:rounded-full [&::-moz-progress-bar]:bg-red-500"
            />
          </div>
        </div>

        <div className="sticky bottom-0 z-10 shrink-0 px-5 pt-3 pb-safe md:py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="w-full md:w-auto h-11 md:h-9 px-5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// AI BULK IMPORT MODAL (3-STEP: INPUT -> REVIEW & EDIT -> COMMIT)
// ============================================================================
interface StagedProductRow extends AIExtractedProductRow {
  rowId: string;
  selected: boolean;
}

interface StagedEntityRow extends AIExtractedEntityRow {
  rowId: string;
  selected: boolean;
}

interface StagedPurchaseRow extends AIExtractedPurchaseItemRow {
  rowId: string;
  selected: boolean;
}

export interface AIBulkImportModalProps {
  mode: AIBulkImportMode;
  onClose: () => void;
  onCommitPurchaseItems?: (items: AIExtractedPurchaseItemRow[]) => void;
}

const MODE_LABELS: Record<AIBulkImportMode, { title: string; subtitle: string; commitLabel: string }> = {
  products: {
    title: `${AI_DISPLAY_NAME} Bulk Product Import`,
    subtitle: 'Extract items, prices, stock, and EAN-13 barcodes from supplier bills, CSV, or text',
    commitLabel: 'Import Selected Products',
  },
  entities: {
    title: `${AI_DISPLAY_NAME} Bulk Entity Import`,
    subtitle: 'Extract customers, suppliers, phone numbers, and opening Khata balances',
    commitLabel: 'Import Selected Entities',
  },
  purchaseItems: {
    title: `${AI_DISPLAY_NAME} Purchase Bill Scanner`,
    subtitle: 'Extract line items, quantities, and unit costs directly into this purchase document',
    commitLabel: 'Add Selected Items to Document',
  },
};

export const AIBulkImportModal: React.FC<AIBulkImportModalProps> = ({
  mode,
  onClose,
  onCommitPurchaseItems,
}) => {
  const {
    aiConfig,
    products,
    categories,
    entities,
    deductActiveShopAICredits,
    bulkImportProducts,
    bulkImportEntities,
  } = usePOS();

  const quota = useMemo(() => getAIQuotaStatus(aiConfig), [aiConfig]);
  const [showQuotaModal, setShowQuotaModal] = useState<boolean>(() => !quota.canRunAction);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [inputTab, setInputTab] = useState<AIBulkInputType>('file');

  // Step 1 Input State
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [csvFileName, setCsvFileName] = useState<string>('');
  const [csvText, setCsvText] = useState<string>('');
  const [rawText, setRawText] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);

  const [extracting, setExtracting] = useState<boolean>(false);
  const [progressMsg, setProgressMsg] = useState<string>('');
  const [extractError, setExtractError] = useState<string | null>(null);

  // Step 2 Staged Rows
  const [stagedProducts, setStagedProducts] = useState<StagedProductRow[]>([]);
  const [stagedEntities, setStagedEntities] = useState<StagedEntityRow[]>([]);
  const [stagedPurchases, setStagedPurchases] = useState<StagedPurchaseRow[]>([]);

  // Step 3 Commit State
  const [committing, setCommitting] = useState<boolean>(false);
  const [committedCount, setCommittedCount] = useState<number>(0);

  const existingSkuSet = useMemo(
    () => new Set(products.map((p) => p.sku.trim().toLowerCase())),
    [products]
  );
  const existingBarcodeSet = useMemo(
    () =>
      new Set(
        products.flatMap((p) => p.barcodes.map((b) => b.code.trim().toLowerCase()))
      ),
    [products]
  );
  const existingEntityNameSet = useMemo(
    () => new Set(entities.map((e) => e.name.trim().toLowerCase())),
    [entities]
  );

  // Duplicate SKU/barcode detection across both existing catalog and staged batch
  const stagedDuplicateFlags = useMemo(() => {
    const skuCounts = new Map<string, number>();
    const bcCounts = new Map<string, number>();
    for (const row of stagedProducts) {
      const s = row.sku.trim().toLowerCase();
      const b = row.barcode.trim().toLowerCase();
      if (s) skuCounts.set(s, (skuCounts.get(s) ?? 0) + 1);
      if (b) bcCounts.set(b, (bcCounts.get(b) ?? 0) + 1);
    }
    return { skuCounts, bcCounts };
  }, [stagedProducts]);

  if (showQuotaModal) {
    return (
      <AIQuotaExceededModal
        monthlyCredits={quota.monthlyCredits}
        usedCredits={quota.usedCredits}
        remainingCredits={quota.remainingCredits}
        onClose={onClose}
      />
    );
  }

  const handleUploadBillFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setExtractError(null);
    if (!file) return;
    const allowed = [
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/pdf',
    ];
    if (!allowed.includes(file.type)) {
      setExtractError('Please upload a JPG, PNG, WEBP image or a PDF document.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setExtractError('File size must be under 15 MB.');
      return;
    }
    setSelectedFile(file);
  };

  const handleUploadCsvFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setExtractError(null);
    if (!file) return;
    try {
      const content = await file.text();
      setCsvFileName(file.name);
      setCsvText(content);
    } catch {
      setExtractError('Could not read the uploaded CSV file.');
    }
  };

  const handleRunExtraction = async () => {
    setExtractError(null);

    // Pre-call quota enforcement: NEVER call API when remainingCredits < creditsPerAction
    const liveQuota = getAIQuotaStatus(aiConfig);
    if (!liveQuota.canRunAction) {
      setShowQuotaModal(true);
      return;
    }

    let fileBase64: string | undefined;
    let fileMimeType: string | undefined;
    let textContent: string | undefined;

    if (inputTab === 'file') {
      if (!selectedFile) {
        setExtractError('Please select a supplier bill image or PDF file first.');
        return;
      }
      try {
        fileBase64 = await readFileAsBase64(selectedFile);
        fileMimeType = selectedFile.type;
      } catch {
        setExtractError('Could not read the selected file.');
        return;
      }
    } else if (inputTab === 'csv') {
      if (!csvText.trim()) {
        setExtractError('Please upload a CSV file or paste CSV rows first.');
        return;
      }
      textContent = csvText;
    } else {
      if (!rawText.trim()) {
        setExtractError('Please paste a price list, bill text, or contact list first.');
        return;
      }
      textContent = rawText;
    }

    setExtracting(true);
    setProgressMsg(`Starting ${AI_DISPLAY_NAME} extraction...`);

    try {
      const existingCategories = categories.map((c) => c.name);
      const existingBarcodes = products.flatMap((p) => p.barcodes.map((b) => b.code));

      if (mode === 'products') {
        const res = await extractBulkImportWithAI({
          mode: 'products',
          inputType: inputTab,
          textContent,
          fileBase64,
          fileMimeType,
          apiKey: aiConfig.apiKey,
          model: aiConfig.model,
          existingCategories,
          existingBarcodes,
          onProgress: (p) => setProgressMsg(p.status),
        });
        if (!res.ok) {
          setExtractError(res.error);
          return;
        }
        // Deduct credits ONLY after HTTP 200 success
        await deductActiveShopAICredits();
        setStagedProducts(
          res.rows.map((r, i) => ({ ...r, rowId: `ai-prod-${Date.now()}-${i}`, selected: true }))
        );
        setStep(2);
      } else if (mode === 'entities') {
        const res = await extractBulkImportWithAI({
          mode: 'entities',
          inputType: inputTab,
          textContent,
          fileBase64,
          fileMimeType,
          apiKey: aiConfig.apiKey,
          model: aiConfig.model,
          onProgress: (p) => setProgressMsg(p.status),
        });
        if (!res.ok) {
          setExtractError(res.error);
          return;
        }
        await deductActiveShopAICredits();
        setStagedEntities(
          res.rows.map((r, i) => ({ ...r, rowId: `ai-ent-${Date.now()}-${i}`, selected: true }))
        );
        setStep(2);
      } else {
        const res = await extractBulkImportWithAI({
          mode: 'purchaseItems',
          inputType: inputTab,
          textContent,
          fileBase64,
          fileMimeType,
          apiKey: aiConfig.apiKey,
          model: aiConfig.model,
          onProgress: (p) => setProgressMsg(p.status),
        });
        if (!res.ok) {
          setExtractError(res.error);
          return;
        }
        await deductActiveShopAICredits();
        setStagedPurchases(
          res.rows.map((r, i) => ({ ...r, rowId: `ai-pur-${Date.now()}-${i}`, selected: true }))
        );
        setStep(2);
      }
    } finally {
      setExtracting(false);
      setProgressMsg('');
    }
  };

  const selectedCount =
    mode === 'products'
      ? stagedProducts.filter((r) => r.selected).length
      : mode === 'entities'
        ? stagedEntities.filter((r) => r.selected).length
        : stagedPurchases.filter((r) => r.selected).length;

  const handleCommit = async () => {
    if (selectedCount === 0) return;
    setCommitting(true);
    setExtractError(null);
    try {
      if (mode === 'products') {
        const defaultCategoryId = categories[0]?.id ?? 'cat-groceries';
        const checked = stagedProducts.filter((r) => r.selected);
        const existingBySku = new Map<string, Product>();
        const existingByBarcode = new Map<string, Product>();
        for (const p of products) {
          if (p.sku.trim()) existingBySku.set(p.sku.trim().toLowerCase(), p);
          for (const b of p.barcodes) {
            if (b.code.trim()) existingByBarcode.set(b.code.trim(), p);
          }
        }
        const batchById = new Map<string, Product>();
        checked.forEach((row, idx) => {
          const matchedCat =
            categories.find(
              (c) => c.name.trim().toLowerCase() === row.category.trim().toLowerCase()
            )?.id ?? defaultCategoryId;
          const sale = roundMoney(Math.max(0, Number(row.salePrice) || 0));
          const cost = roundMoney(Math.max(0, Number(row.costPrice) || 0));
          const mrp = roundMoney(sale > 0 ? sale * 1.05 : 0);
          const wholesale = roundMoney(sale > 0 ? sale * 0.9 : 0);
          const vip = roundMoney(sale > 0 ? sale * 0.95 : 0);
          const cleanBc = row.barcode.trim() || generateInternalEan13();
          const cleanSku = row.sku.trim() || `AI-${Date.now().toString().slice(-4)}-${idx + 1}`;
          const cleanName = row.name.trim().slice(0, 195) || `Imported Product ${idx + 1}`;
          const stockVal = Math.max(0, Number(row.stock) || 0);
          const existingMatch =
            existingBySku.get(cleanSku.toLowerCase()) ?? existingByBarcode.get(cleanBc);
          const targetId =
            existingMatch?.id ??
            `prod-ai-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`;

          batchById.set(targetId, {
            id: targetId,
            sku: cleanSku,
            name: cleanName,
            categoryId: matchedCat,
            mrp,
            retailPrice: sale,
            wholesalePrice: wholesale,
            vipPrice: vip,
            costPrice: cost,
            taxRate: existingMatch?.taxRate ?? 0,
            stock: stockVal,
            stockQty: stockVal,
            minStock: existingMatch?.minStock ?? 5,
            unit: row.unit,
            isWeighed: row.unit === 'kg',
            trackExpiry: Boolean(row.expiryDate),
            ...(row.expiryDate ? { expiryDate: row.expiryDate } : {}),
            color: existingMatch?.color ?? '#2563EB',
            barcodes: [{ code: cleanBc, packMultiplier: 1, label: 'Single' }],
            active: true,
          });
        });
        const count = await bulkImportProducts(Array.from(batchById.values()));
        setCommittedCount(count);
        setStep(3);
      } else if (mode === 'entities') {
        const checked = stagedEntities.filter((r) => r.selected);
        const batchEntities: Entity[] = checked.map((row, idx) => {
          const isSup = row.type === 'supplier';
          const bal = roundMoney(Math.max(0, Number(row.openingBalance) || 0));
          return {
            id: `ent-ai-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
            name: row.name.trim().slice(0, 195) || `Imported Party ${idx + 1}`,
            code: `${isSup ? 'SUP' : 'CUS'}-${Math.floor(1000 + Math.random() * 8999)}`,
            phone: row.phone.trim(),
            email: '',
            isCustomer: !isSup,
            isSupplier: isSup,
            defaultTier: isSup ? 'wholesale' : 'retail',
            creditLimit: Math.max(5000, bal * 2),
            creditBalance: bal,
            loyaltyPoints: 0,
            creditHistory:
              bal > 0
                ? [
                    {
                      id: `cl-ai-${Date.now()}-${idx}`,
                      date: new Date().toISOString(),
                      type: 'charge',
                      amount: bal,
                      reference: 'OPENING-BALANCE',
                      note: `Imported via ${AI_DISPLAY_NAME}`,
                    },
                  ]
                : [],
          };
        });
        const count = await bulkImportEntities(batchEntities);
        setCommittedCount(count);
        setStep(3);
      } else {
        const checked: AIExtractedPurchaseItemRow[] = stagedPurchases
          .filter((r) => r.selected)
          .map(({ productName, quantity, unitCost, totalCost }) => ({
            productName,
            quantity,
            unitCost,
            totalCost,
          }));
        onCommitPurchaseItems?.(checked);
        setCommittedCount(checked.length);
        setStep(3);
      }
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Unable to save imported records.';
      setExtractError(
        /permission-denied|Missing or insufficient permissions/i.test(rawMsg)
          ? 'Could not save imported records: your Client Firebase Firestore rules denied the write. Publish firestore.client.rules and enable Anonymous Auth on your shop project.'
          : `Could not save imported records: ${rawMsg}`
      );
    } finally {
      setCommitting(false);
    }
  };

  const badgeToneClasses =
    quota.tone === 'exhausted'
      ? 'bg-red-50 border-red-200 text-red-700'
      : quota.tone === 'low'
        ? 'bg-amber-50 border-amber-200 text-amber-800'
        : 'bg-emerald-50 border-emerald-200 text-emerald-800';

  const progressToneClasses =
    quota.tone === 'exhausted'
      ? '[&::-webkit-progress-value]:bg-red-500 [&::-moz-progress-bar]:bg-red-500'
      : quota.tone === 'low'
        ? '[&::-webkit-progress-value]:bg-amber-500 [&::-moz-progress-bar]:bg-amber-500'
        : '[&::-webkit-progress-value]:bg-emerald-500 [&::-moz-progress-bar]:bg-emerald-500';

  const meta = MODE_LABELS[mode];

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={meta.title}
    >
      <div className="w-full h-[100dvh] rounded-none md:h-auto md:max-w-5xl md:max-h-[92vh] md:rounded-xl bg-white border-0 md:border md:border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Header with Live Quota Badge & Progress Bar */}
        <div className="safe-top sticky top-0 z-10 px-4 md:px-5 py-3 md:py-4 border-b border-slate-200 bg-slate-50 space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-start justify-between gap-2 md:gap-3">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-9 h-9 rounded-lg bg-[#2563EB] text-white flex items-center justify-center shrink-0">
                <Cpu className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="font-display font-bold text-sm text-slate-900 truncate">{meta.title}</h3>
                <p className="text-xs text-slate-500 line-clamp-1 md:line-clamp-none">{meta.subtitle}</p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div
                className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold tabular-nums ${badgeToneClasses}`}
              >
                <span className="hidden sm:inline">
                  {AI_DISPLAY_NAME} | {quota.remainingCredits} / {quota.monthlyCredits} Credits Left (
                  {quota.creditsPerAction} credits per use)
                </span>
                <span className="sm:hidden">
                  {quota.remainingCredits}/{quota.monthlyCredits} Credits
                </span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="w-8 h-8 rounded-lg hover:bg-slate-200/70 flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <progress
              value={quota.remainingCredits}
              max={Math.max(1, quota.monthlyCredits)}
              aria-label={`${AI_DISPLAY_NAME} credit balance`}
              className={`flex-1 h-1.5 rounded-full overflow-hidden appearance-none [&::-webkit-progress-bar]:bg-slate-200 [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-value]:rounded-full ${progressToneClasses}`}
            />
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 shrink-0">
              <span className={step === 1 ? 'text-[#2563EB] font-bold' : ''}>1. Input</span>
              <span>-&gt;</span>
              <span className={step === 2 ? 'text-[#2563EB] font-bold' : ''}>2. Review & Edit</span>
              <span>-&gt;</span>
              <span className={step === 3 ? 'text-emerald-700 font-bold' : ''}>3. Commit</span>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 md:p-5">
          {/* STEP 1: INPUT */}
          {step === 1 && (
            <div className="space-y-4">
              {/* 3 Input Tabs */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(
                  [
                    { id: 'file', label: 'Upload Bill / Image / PDF', icon: ImageIcon },
                    { id: 'csv', label: 'Upload CSV', icon: FileSpreadsheet },
                    { id: 'text', label: 'Paste Text', icon: FileText },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = inputTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setInputTab(tab.id);
                        setExtractError(null);
                      }}
                      className={`h-11 px-3 rounded-lg border text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#EFF6FF] border-[#2563EB] text-[#1D4ED8]'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Tab 1: Upload Bill / Image / PDF */}
              {inputTab === 'file' && (
                <div className="rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-8 text-center space-y-3">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    onChange={handleUploadBillFile}
                    className="hidden"
                  />
                  <div className="w-12 h-12 mx-auto rounded-xl bg-white border border-slate-200 text-[#2563EB] flex items-center justify-center">
                    <Upload className="w-6 h-6" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      {selectedFile ? selectedFile.name : 'Upload Supplier Bill, Price List, or PDF'}
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      Supports JPG, PNG, WEBP images and PDF invoices (max 15 MB)
                    </p>
                  </div>
                  <div className="flex items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="h-9 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold cursor-pointer"
                    >
                      {selectedFile ? 'Choose Another File' : 'Select Image / PDF'}
                    </button>
                    {selectedFile && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedFile(null);
                          if (fileInputRef.current) fileInputRef.current.value = '';
                        }}
                        className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold cursor-pointer"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Tab 2: Upload CSV */}
              {inputTab === 'csv' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <div className="text-xs text-slate-700">
                      <span className="font-semibold">Any CSV / Excel layout supported.</span>{' '}
                      Large files auto-split into 50-row batches with a 2-second pace.
                    </div>
                    <input
                      ref={csvInputRef}
                      type="file"
                      accept=".csv,.tsv,.txt,text/csv,text/plain"
                      onChange={(e) => void handleUploadCsvFile(e)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => csvInputRef.current?.click()}
                      className="h-8 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#2563EB]" />
                      <span>{csvFileName ? `Loaded: ${csvFileName}` : 'Choose CSV File'}</span>
                    </button>
                  </div>
                  <textarea
                    rows={8}
                    value={csvText}
                    onChange={(e) => setCsvText(e.target.value)}
                    placeholder="Or paste raw CSV / tab-separated spreadsheet rows here..."
                    className="w-full p-3 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
              )}

              {/* Tab 3: Paste Text */}
              {inputTab === 'text' && (
                <div className="space-y-2">
                  <label htmlFor="ai-paste-text" className="block text-xs font-semibold text-slate-700">
                    Paste Wholesale WhatsApp List, Supplier Text, or Ledger Notes
                  </label>
                  <textarea
                    id="ai-paste-text"
                    rows={9}
                    value={rawText}
                    onChange={(e) => setRawText(e.target.value)}
                    placeholder={
                      mode === 'products'
                        ? 'Example:\nTapal Danedar 900g - Wholesale Rs. 1,420 / Retail Rs. 1,580 (Qty 24 pcs)\nOlpers Milk 1L Carton 12 pcs - Cost 3,180 / Sale 3,480'
                        : mode === 'entities'
                          ? 'Example:\nBilal Traders - 0300-1234567 - Supplier - Opening 45000\nUsman Store - 0321-9876543 - Customer - Khata 12500'
                          : 'Example:\n12 x Dalda Cooking Oil 5L @ Rs. 2,550 = 30,600\n24 x Nestle Milk Pak 1L @ Rs. 285 = 6,840'
                    }
                    className="w-full p-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-[#2563EB]"
                  />
                </div>
              )}

              {extractError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{extractError}</span>
                </div>
              )}

              {extracting && (
                <div className="p-3.5 rounded-lg bg-[#EFF6FF] border border-blue-200 text-xs text-[#1D4ED8] font-semibold flex items-center gap-2.5">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>{progressMsg || `Processing with ${AI_DISPLAY_NAME}...`}</span>
                </div>
              )}
            </div>
          )}

          {/* STEP 2: REVIEW & EDIT */}
          {step === 2 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                <div className="text-slate-700">
                  Review and edit extracted rows before saving.{' '}
                  <strong className="text-slate-900">{selectedCount} row(s) selected</strong> for
                  commit.
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setExtractError(null);
                    setStep(1);
                  }}
                  className="text-[#2563EB] hover:underline font-semibold cursor-pointer"
                >
                  Back to Input
                </button>
              </div>

              {extractError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{extractError}</span>
                </div>
              )}

              {/* Products Staging Table */}
              {mode === 'products' && (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-xs border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500">
                      <tr>
                        <th className="py-2 px-2 text-center w-8">
                          <input
                            type="checkbox"
                            aria-label="Select all rows"
                            checked={
                              stagedProducts.length > 0 && stagedProducts.every((r) => r.selected)
                            }
                            onChange={(e) =>
                              setStagedProducts((prev) =>
                                prev.map((r) => ({ ...r, selected: e.target.checked }))
                              )
                            }
                          />
                        </th>
                        <th className="py-2 px-2 text-left">Product Name</th>
                        <th className="py-2 px-2 text-left">SKU</th>
                        <th className="py-2 px-2 text-left">EAN-13 Barcode</th>
                        <th className="py-2 px-2 text-left">Category</th>
                        <th className="py-2 px-2 text-right">Cost (PKR)</th>
                        <th className="py-2 px-2 text-right">Sale (PKR)</th>
                        <th className="py-2 px-2 text-right">Stock</th>
                        <th className="py-2 px-2 text-left">Unit</th>
                        <th className="py-2 px-2 text-left">Expiry</th>
                        <th className="py-2 px-2 text-center">Del</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {stagedProducts.map((row) => {
                        const skuLower = row.sku.trim().toLowerCase();
                        const bcLower = row.barcode.trim().toLowerCase();
                        const dupSku =
                          Boolean(skuLower) &&
                          (existingSkuSet.has(skuLower) ||
                            (stagedDuplicateFlags.skuCounts.get(skuLower) ?? 0) > 1);
                        const dupBc =
                          Boolean(bcLower) &&
                          (existingBarcodeSet.has(bcLower) ||
                            (stagedDuplicateFlags.bcCounts.get(bcLower) ?? 0) > 1);

                        return (
                          <tr
                            key={row.rowId}
                            className={row.selected ? 'bg-white' : 'bg-slate-50/70 opacity-60'}
                          >
                            <td className="py-2 px-2 text-center">
                              <input
                                type="checkbox"
                                checked={row.selected}
                                onChange={(e) =>
                                  setStagedProducts((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId
                                        ? { ...r, selected: e.target.checked }
                                        : r
                                    )
                                  )
                                }
                              />
                            </td>
                            <td className="py-1.5 px-2 min-w-[170px]">
                              <input
                                type="text"
                                value={row.name}
                                onChange={(e) =>
                                  setStagedProducts((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId ? { ...r, name: e.target.value } : r
                                    )
                                  )
                                }
                                className="w-full h-8 px-2 rounded border border-slate-200 bg-white text-slate-900 font-medium"
                              />
                            </td>
                            <td className="py-1.5 px-2 min-w-[115px]">
                              <input
                                type="text"
                                value={row.sku}
                                onChange={(e) =>
                                  setStagedProducts((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId ? { ...r, sku: e.target.value } : r
                                    )
                                  )
                                }
                                className={`w-full h-8 px-2 rounded border font-mono text-[11px] ${
                                  dupSku
                                    ? 'border-amber-400 bg-amber-50 text-amber-900'
                                    : 'border-slate-200 bg-white text-slate-800'
                                }`}
                              />
                              {dupSku && (
                                <div className="text-[10px] font-semibold text-amber-700 mt-0.5">
                                  Duplicate SKU
                                </div>
                              )}
                            </td>
                            <td className="py-1.5 px-2 min-w-[135px]">
                              <input
                                type="text"
                                value={row.barcode}
                                onChange={(e) =>
                                  setStagedProducts((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId ? { ...r, barcode: e.target.value } : r
                                    )
                                  )
                                }
                                className={`w-full h-8 px-2 rounded border font-mono text-[11px] ${
                                  dupBc
                                    ? 'border-amber-400 bg-amber-50 text-amber-900'
                                    : 'border-slate-200 bg-white text-slate-800'
                                }`}
                              />
                              {dupBc && (
                                <div className="text-[10px] font-semibold text-amber-700 mt-0.5">
                                  Duplicate barcode
                                </div>
                              )}
                            </td>
                            <td className="py-1.5 px-2 min-w-[115px]">
                              <input
                                type="text"
                                value={row.category}
                                onChange={(e) =>
                                  setStagedProducts((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId ? { ...r, category: e.target.value } : r
                                    )
                                  )
                                }
                                className="w-full h-8 px-2 rounded border border-slate-200 bg-white text-slate-800"
                              />
                            </td>
                            <td className="py-1.5 px-2 w-24">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={row.costPrice}
                                onChange={(e) =>
                                  setStagedProducts((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId
                                        ? {
                                            ...r,
                                            costPrice: Math.max(
                                              0,
                                              Number.parseFloat(e.target.value) || 0
                                            ),
                                          }
                                        : r
                                    )
                                  )
                                }
                                className="w-full h-8 px-2 rounded border border-slate-200 bg-white text-right font-mono tabular-nums"
                              />
                            </td>
                            <td className="py-1.5 px-2 w-24">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={row.salePrice}
                                onChange={(e) =>
                                  setStagedProducts((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId
                                        ? {
                                            ...r,
                                            salePrice: Math.max(
                                              0,
                                              Number.parseFloat(e.target.value) || 0
                                            ),
                                          }
                                        : r
                                    )
                                  )
                                }
                                className="w-full h-8 px-2 rounded border border-slate-200 bg-white text-right font-mono font-bold text-[#1D4ED8] tabular-nums"
                              />
                            </td>
                            <td className="py-1.5 px-2 w-20">
                              <input
                                type="number"
                                step="0.1"
                                min="0"
                                value={row.stock}
                                onChange={(e) =>
                                  setStagedProducts((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId
                                        ? {
                                            ...r,
                                            stock: Math.max(
                                              0,
                                              Number.parseFloat(e.target.value) || 0
                                            ),
                                          }
                                        : r
                                    )
                                  )
                                }
                                className="w-full h-8 px-2 rounded border border-slate-200 bg-white text-right font-mono tabular-nums"
                              />
                            </td>
                            <td className="py-1.5 px-2 w-20">
                              <select
                                value={row.unit}
                                onChange={(e) =>
                                  setStagedProducts((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId
                                        ? { ...r, unit: e.target.value as Product['unit'] }
                                        : r
                                    )
                                  )
                                }
                                className="w-full h-8 px-1.5 rounded border border-slate-200 bg-white"
                              >
                                <option value="pcs">pcs</option>
                                <option value="kg">kg</option>
                                <option value="L">L</option>
                                <option value="pack">pack</option>
                              </select>
                            </td>
                            <td className="py-1.5 px-2 w-28">
                              <input
                                type="date"
                                value={row.expiryDate}
                                onChange={(e) =>
                                  setStagedProducts((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId
                                        ? { ...r, expiryDate: e.target.value }
                                        : r
                                    )
                                  )
                                }
                                className="w-full h-8 px-1.5 rounded border border-slate-200 bg-white font-mono text-[11px]"
                              />
                            </td>
                            <td className="py-1.5 px-2 text-center">
                              <button
                                type="button"
                                aria-label="Remove row"
                                onClick={() =>
                                  setStagedProducts((prev) =>
                                    prev.filter((r) => r.rowId !== row.rowId)
                                  )
                                }
                                className="p-1.5 rounded hover:bg-red-50 text-red-600 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Entities Staging Table */}
              {mode === 'entities' && (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-xs border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500">
                      <tr>
                        <th className="py-2 px-2 text-center w-8">
                          <input
                            type="checkbox"
                            aria-label="Select all entities"
                            checked={
                              stagedEntities.length > 0 && stagedEntities.every((r) => r.selected)
                            }
                            onChange={(e) =>
                              setStagedEntities((prev) =>
                                prev.map((r) => ({ ...r, selected: e.target.checked }))
                              )
                            }
                          />
                        </th>
                        <th className="py-2 px-3 text-left">Name</th>
                        <th className="py-2 px-3 text-left">Phone</th>
                        <th className="py-2 px-3 text-left">Type</th>
                        <th className="py-2 px-3 text-right">Opening Balance (PKR)</th>
                        <th className="py-2 px-2 text-center">Del</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {stagedEntities.map((row) => {
                        const dupName = existingEntityNameSet.has(row.name.trim().toLowerCase());
                        return (
                          <tr
                            key={row.rowId}
                            className={row.selected ? 'bg-white' : 'bg-slate-50/70 opacity-60'}
                          >
                            <td className="py-2 px-2 text-center">
                              <input
                                type="checkbox"
                                checked={row.selected}
                                onChange={(e) =>
                                  setStagedEntities((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId
                                        ? { ...r, selected: e.target.checked }
                                        : r
                                    )
                                  )
                                }
                              />
                            </td>
                            <td className="py-1.5 px-3">
                              <input
                                type="text"
                                value={row.name}
                                onChange={(e) =>
                                  setStagedEntities((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId ? { ...r, name: e.target.value } : r
                                    )
                                  )
                                }
                                className={`w-full h-8 px-2 rounded border ${
                                  dupName
                                    ? 'border-amber-400 bg-amber-50'
                                    : 'border-slate-200 bg-white'
                                }`}
                              />
                              {dupName && (
                                <div className="text-[10px] font-semibold text-amber-700 mt-0.5">
                                  Existing party name
                                </div>
                              )}
                            </td>
                            <td className="py-1.5 px-3">
                              <input
                                type="text"
                                value={row.phone}
                                onChange={(e) =>
                                  setStagedEntities((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId ? { ...r, phone: e.target.value } : r
                                    )
                                  )
                                }
                                className="w-full h-8 px-2 rounded border border-slate-200 bg-white font-mono"
                              />
                            </td>
                            <td className="py-1.5 px-3">
                              <select
                                value={row.type}
                                onChange={(e) =>
                                  setStagedEntities((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId
                                        ? {
                                            ...r,
                                            type: e.target.value as 'customer' | 'supplier',
                                          }
                                        : r
                                    )
                                  )
                                }
                                className="w-full h-8 px-2 rounded border border-slate-200 bg-white font-semibold"
                              >
                                <option value="customer">Customer</option>
                                <option value="supplier">Supplier</option>
                              </select>
                            </td>
                            <td className="py-1.5 px-3 w-40">
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={row.openingBalance}
                                onChange={(e) =>
                                  setStagedEntities((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId
                                        ? {
                                            ...r,
                                            openingBalance: Math.max(
                                              0,
                                              Number.parseFloat(e.target.value) || 0
                                            ),
                                          }
                                        : r
                                    )
                                  )
                                }
                                className="w-full h-8 px-2 rounded border border-slate-200 bg-white text-right font-mono tabular-nums"
                              />
                            </td>
                            <td className="py-1.5 px-2 text-center">
                              <button
                                type="button"
                                aria-label="Remove row"
                                onClick={() =>
                                  setStagedEntities((prev) =>
                                    prev.filter((r) => r.rowId !== row.rowId)
                                  )
                                }
                                className="p-1.5 rounded hover:bg-red-50 text-red-600 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Purchase Items Staging Table */}
              {mode === 'purchaseItems' && (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-xs border-collapse">
                    <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase text-slate-500">
                      <tr>
                        <th className="py-2 px-2 text-center w-8">
                          <input
                            type="checkbox"
                            aria-label="Select all purchase lines"
                            checked={
                              stagedPurchases.length > 0 && stagedPurchases.every((r) => r.selected)
                            }
                            onChange={(e) =>
                              setStagedPurchases((prev) =>
                                prev.map((r) => ({ ...r, selected: e.target.checked }))
                              )
                            }
                          />
                        </th>
                        <th className="py-2 px-3 text-left">Product Name</th>
                        <th className="py-2 px-3 text-right">Quantity</th>
                        <th className="py-2 px-3 text-right">Unit Cost (PKR)</th>
                        <th className="py-2 px-3 text-right">Total Cost (PKR)</th>
                        <th className="py-2 px-2 text-center">Del</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {stagedPurchases.map((row) => (
                        <tr
                          key={row.rowId}
                          className={row.selected ? 'bg-white' : 'bg-slate-50/70 opacity-60'}
                        >
                          <td className="py-2 px-2 text-center">
                            <input
                              type="checkbox"
                              checked={row.selected}
                              onChange={(e) =>
                                setStagedPurchases((prev) =>
                                  prev.map((r) =>
                                    r.rowId === row.rowId ? { ...r, selected: e.target.checked } : r
                                  )
                                )
                              }
                            />
                          </td>
                          <td className="py-1.5 px-3">
                            <input
                              type="text"
                              value={row.productName}
                              onChange={(e) =>
                                setStagedPurchases((prev) =>
                                  prev.map((r) =>
                                    r.rowId === row.rowId
                                      ? { ...r, productName: e.target.value }
                                      : r
                                  )
                                )
                              }
                              className="w-full h-8 px-2 rounded border border-slate-200 bg-white font-medium"
                            />
                          </td>
                          <td className="py-1.5 px-3 w-28">
                            <input
                              type="number"
                              min="0.01"
                              step="0.01"
                              value={row.quantity}
                              onChange={(e) => {
                                const q = Math.max(0.01, Number.parseFloat(e.target.value) || 0);
                                setStagedPurchases((prev) =>
                                  prev.map((r) =>
                                    r.rowId === row.rowId
                                      ? { ...r, quantity: q, totalCost: roundMoney(q * r.unitCost) }
                                      : r
                                  )
                                );
                              }}
                              className="w-full h-8 px-2 rounded border border-slate-200 bg-white text-right font-mono tabular-nums"
                            />
                          </td>
                          <td className="py-1.5 px-3 w-36">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={row.unitCost}
                              onChange={(e) => {
                                const c = Math.max(0, Number.parseFloat(e.target.value) || 0);
                                setStagedPurchases((prev) =>
                                  prev.map((r) =>
                                    r.rowId === row.rowId
                                      ? { ...r, unitCost: c, totalCost: roundMoney(r.quantity * c) }
                                      : r
                                  )
                                );
                              }}
                              className="w-full h-8 px-2 rounded border border-slate-200 bg-white text-right font-mono tabular-nums"
                            />
                          </td>
                          <td className="py-1.5 px-3 w-36 text-right font-mono font-bold text-[#1D4ED8] tabular-nums">
                            {formatMoney(row.totalCost)}
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            <button
                              type="button"
                              aria-label="Remove row"
                              onClick={() =>
                                setStagedPurchases((prev) =>
                                  prev.filter((r) => r.rowId !== row.rowId)
                                )
                              }
                              className="p-1.5 rounded hover:bg-red-50 text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* PKR Summary Footer for Step 2 */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 px-1">
                <span>
                  {mode === 'products'
                    ? 'Missing barcodes were automatically assigned valid EAN-13 codes.'
                    : mode === 'entities'
                      ? 'Opening balances will be recorded in each entity Khata ledger.'
                      : 'Confirmed items will be appended to the active document editor.'}
                </span>
                <span className="font-mono font-bold text-slate-900 tabular-nums">
                  {mode === 'products' &&
                    `Estimated Retail Value: ${formatMoney(
                      stagedProducts
                        .filter((r) => r.selected)
                        .reduce((sum, r) => sum + r.salePrice * Math.max(1, r.stock), 0)
                    )}`}
                  {mode === 'entities' &&
                    `Total Opening Balance: ${formatMoney(
                      stagedEntities
                        .filter((r) => r.selected)
                        .reduce((sum, r) => sum + r.openingBalance, 0)
                    )}`}
                  {mode === 'purchaseItems' &&
                    `Extracted Bill Total: ${formatMoney(
                      stagedPurchases
                        .filter((r) => r.selected)
                        .reduce((sum, r) => sum + r.totalCost, 0)
                    )}`}
                </span>
              </div>
            </div>
          )}

          {/* STEP 3: COMMIT COMPLETE */}
          {step === 3 && (
            <div className="py-10 text-center space-y-3">
              <div className="w-12 h-12 mx-auto rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h4 className="font-display text-base font-bold text-slate-900">
                {AI_DISPLAY_NAME} Import Complete
              </h4>
              <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
                Successfully committed <strong>{committedCount}</strong> record(s). Remaining
                monthly balance:{' '}
                <strong className="tabular-nums">
                  {quota.remainingCredits} / {quota.monthlyCredits} Credits
                </strong>
                .
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="sticky bottom-0 z-10 px-4 md:px-5 pt-3 pb-safe md:py-3.5 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
          <div className="text-[11px] text-slate-500">
            {step === 1
              ? `Uses ${quota.creditsPerAction} credits only upon successful extraction.`
              : step === 2
                ? 'Records are written to your shop database only when you confirm.'
                : 'All selected rows have been synced.'}
          </div>

          <div className="flex items-center justify-end gap-2">
            {step !== 3 && (
              <button
                type="button"
                onClick={onClose}
                className="h-11 md:h-9 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
            )}

            {step === 1 && (
              <button
                type="button"
                disabled={extracting}
                onClick={() => void handleRunExtraction()}
                className="flex-1 sm:flex-none justify-center h-11 md:h-9 px-5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {extracting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Extracting...</span>
                  </>
                ) : (
                  <>
                    <Cpu className="w-3.5 h-3.5" />
                    <span>Extract with {AI_DISPLAY_NAME}</span>
                  </>
                )}
              </button>
            )}

            {step === 2 && (
              <button
                type="button"
                disabled={committing || selectedCount === 0}
                onClick={() => void handleCommit()}
                className="flex-1 sm:flex-none justify-center h-11 md:h-9 px-5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {committing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>
                      {meta.commitLabel} ({selectedCount})
                    </span>
                  </>
                )}
              </button>
            )}

            {step === 3 && (
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto h-11 md:h-9 px-5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold cursor-pointer"
              >
                Done
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
