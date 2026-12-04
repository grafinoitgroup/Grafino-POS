import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Package,
  Paperclip,
  Percent,
  RotateCcw,
  Send,
  Settings,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { usePOS } from '../../../context/POSContext';
import type { Product } from '../../../types/pos';
import {
  AI_DISPLAY_NAME,
  analyzeProductImportChat,
  checkServerGeminiStatus,
  getAIQuotaStatus,
  isAIConfiguredAndEnabled,
  isServerGeminiKeyConfigured,
  readFileAsBase64,
  type AIExtractedProductRow,
} from '../../../utils/aiImportEngine';
import {
  canManageStoreStaff,
  formatMoney,
  generateInternalEan13,
  roundMoney,
} from '../../../utils/posEngine';
import { AIQuotaExceededModal } from '../../modals/AIBulkImportModal';

interface StagedChatProductRow extends AIExtractedProductRow {
  rowId: string;
  selected: boolean;
}

interface PendingAttachment {
  file: File;
  kind: 'image' | 'pdf' | 'csv' | 'text';
  previewUrl?: string;
}

interface ChatAttachmentDisplay {
  name: string;
  sizeLabel: string;
  kind: 'image' | 'pdf' | 'csv' | 'text';
  previewUrl?: string;
}

interface ChatMessage {
  id: string;
  role: 'assistant' | 'user';
  text: string;
  timestamp: string;
  attachment?: ChatAttachmentDisplay;
  extractedCount?: number;
  committedCount?: number;
  isError?: boolean;
}

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB

const QUICK_PROMPTS: Array<{ label: string; prompt: string }> = [
  {
    label: 'Bill photo + 15% markup',
    prompt: 'Extract all items from this supplier bill and set sale prices with a 15% retail markup.',
  },
  {
    label: 'Paste wholesale list',
    prompt: 'Tapal Danedar 900g - cost 1450 sale 1620 qty 24\nOlpers Milk 1L - cost 275 sale 310 qty 48\nSurf Excel 1kg - cost 540 sale 620 qty 18',
  },
  {
    label: 'Categorize as Beverages',
    prompt: 'Extract these items under the Beverages category with default stock of 12 pcs if quantity is not listed.',
  },
];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatClock(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function createWelcomeMessage(): ChatMessage {
  return {
    id: 'msg-welcome',
    role: 'assistant',
    text: `Welcome to ${AI_DISPLAY_NAME} Bulk Import. Upload a supplier bill photo (JPG/PNG/WEBP), PDF invoice, or CSV/text price list, or paste item details directly here. I will extract your products, assign valid EAN-13 barcodes where missing, and stage them on the right for your final review before adding them to Products.`,
    timestamp: new Date().toISOString(),
  };
}

function classifyUploadedFile(file: File): PendingAttachment['kind'] | null {
  const mime = file.type.toLowerCase();
  const lowerName = file.name.toLowerCase();
  if (mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp') return 'image';
  if (mime === 'application/pdf' || lowerName.endsWith('.pdf')) return 'pdf';
  if (mime === 'text/csv' || lowerName.endsWith('.csv') || lowerName.endsWith('.tsv')) return 'csv';
  if (mime === 'text/plain' || lowerName.endsWith('.txt')) return 'text';
  return null;
}

export const AIBulkImportModule: React.FC = () => {
  const {
    aiConfig,
    products,
    categories,
    activeCashier,
    deductActiveShopAICredits,
    bulkImportProducts,
    setActiveManagementModule,
    showToast,
  } = usePOS();

  const [messages, setMessages] = useState<ChatMessage[]>(() => [createWelcomeMessage()]);
  const [inputText, setInputText] = useState('');
  const [pendingAttachment, setPendingAttachment] = useState<PendingAttachment | null>(null);
  const [stagedRows, setStagedRows] = useState<StagedChatProductRow[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [committing, setCommitting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [showQuotaModal, setShowQuotaModal] = useState(false);
  const [batchMarkupPct, setBatchMarkupPct] = useState('15');
  const [lastCommittedCount, setLastCommittedCount] = useState<number | null>(null);

  const [commitError, setCommitError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const stagingSectionRef = useRef<HTMLElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const createdObjectUrlsRef = useRef<string[]>([]);

  const [serverKeyReady, setServerKeyReady] = useState<boolean>(() =>
    isServerGeminiKeyConfigured()
  );

  useEffect(() => {
    let mounted = true;
    void checkServerGeminiStatus().then((configured) => {
      if (mounted) setServerKeyReady(configured);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const quota = useMemo(() => getAIQuotaStatus(aiConfig), [aiConfig]);
  const aiReady = useMemo(
    () => Boolean(aiConfig.enabled && (isAIConfiguredAndEnabled(aiConfig) || serverKeyReady)),
    [aiConfig, serverKeyReady]
  );
  const canOpenSettings = canManageStoreStaff(activeCashier);

  const existingSkuSet = useMemo(
    () => new Set(products.map((p) => p.sku.trim().toLowerCase())),
    [products]
  );
  const existingBarcodeSet = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => p.barcodes.forEach((b) => set.add(b.code.trim())));
    return set;
  }, [products]);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [messages, analyzing]);

  useEffect(() => {
    const urls = createdObjectUrlsRef.current;
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const selectedRows = useMemo(() => stagedRows.filter((r) => r.selected), [stagedRows]);
  const allSelected = stagedRows.length > 0 && selectedRows.length === stagedRows.length;

  const stagedTotals = useMemo(() => {
    let totalCost = 0;
    let totalRetail = 0;
    let totalUnits = 0;
    let duplicateCount = 0;
    for (const row of selectedRows) {
      const qty = Math.max(0, Number(row.stock) || 0);
      const effectiveQty = qty > 0 ? qty : 1;
      totalCost += (Number(row.costPrice) || 0) * effectiveQty;
      totalRetail += (Number(row.salePrice) || 0) * effectiveQty;
      totalUnits += qty;
      if (
        existingSkuSet.has(row.sku.trim().toLowerCase()) ||
        existingBarcodeSet.has(row.barcode.trim())
      ) {
        duplicateCount += 1;
      }
    }
    return {
      totalCost: roundMoney(totalCost),
      totalRetail: roundMoney(totalRetail),
      totalUnits,
      duplicateCount,
    };
  }, [selectedRows, existingSkuSet, existingBarcodeSet]);

  const attachFile = (file: File) => {
    const kind = classifyUploadedFile(file);
    if (!kind) {
      showToast(
        'warning',
        'Unsupported file type. Upload JPG, PNG, WEBP, PDF, CSV, TSV, or TXT.'
      );
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      showToast('warning', 'File exceeds the 15 MB limit. Please upload a smaller file.');
      return;
    }
    let previewUrl: string | undefined;
    if (kind === 'image') {
      previewUrl = URL.createObjectURL(file);
      createdObjectUrlsRef.current.push(previewUrl);
    }
    setPendingAttachment({ file, kind, previewUrl });
    textareaRef.current?.focus();
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) attachFile(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) attachFile(file);
  };

  const handleClearChat = () => {
    setMessages([createWelcomeMessage()]);
    setPendingAttachment(null);
    setInputText('');
    setLastCommittedCount(null);
  };

  const handleSend = async () => {
    if (analyzing) return;
    const trimmed = inputText.trim();
    const attachment = pendingAttachment;

    if (!trimmed && !attachment) {
      showToast('warning', 'Enter product details or upload a media file first.');
      return;
    }

    if (!aiReady) {
      showToast(
        'warning',
        `${AI_DISPLAY_NAME} is not active for this shop. Check Settings or contact your POS Administrator.`
      );
      return;
    }

    const latestQuota = getAIQuotaStatus(aiConfig);
    if (!latestQuota.canRunAction) {
      setShowQuotaModal(true);
      return;
    }

    const userMsg: ChatMessage = {
      id: `msg-u-${Date.now()}`,
      role: 'user',
      text:
        trimmed ||
        (attachment
          ? `Analyze uploaded ${attachment.kind.toUpperCase()} file: ${attachment.file.name}`
          : ''),
      timestamp: new Date().toISOString(),
      attachment: attachment
        ? {
            name: attachment.file.name,
            sizeLabel: formatFileSize(attachment.file.size),
            kind: attachment.kind,
            previewUrl: attachment.previewUrl,
          }
        : undefined,
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputText('');
    setPendingAttachment(null);
    setLastCommittedCount(null);
    setAnalyzing(true);
    setProgressMsg(`Starting ${AI_DISPLAY_NAME} analysis...`);

    try {
      let fileBase64: string | undefined;
      let fileMimeType: string | undefined;
      let csvOrTextContent: string | undefined;
      let isCsv = false;

      if (attachment) {
        if (attachment.kind === 'image' || attachment.kind === 'pdf') {
          fileBase64 = await readFileAsBase64(attachment.file);
          fileMimeType =
            attachment.file.type ||
            (attachment.kind === 'pdf' ? 'application/pdf' : 'image/jpeg');
        } else {
          csvOrTextContent = await attachment.file.text();
          isCsv = attachment.kind === 'csv';
        }
      }

      const existingBarcodes = [
        ...Array.from(existingBarcodeSet),
        ...stagedRows.map((r) => r.barcode.trim()).filter(Boolean),
      ];

      const result = await analyzeProductImportChat({
        userMessage: trimmed,
        fileBase64,
        fileMimeType,
        csvOrTextContent,
        isCsv,
        apiKey: aiConfig.apiKey,
        model: aiConfig.model,
        existingCategories: categories.map((c) => c.name),
        existingBarcodes,
        onProgress: (info) => setProgressMsg(info.status),
      });

      if (!result.ok) {
        setMessages((prev) => [
          ...prev,
          {
            id: `msg-err-${Date.now()}`,
            role: 'assistant',
            text: result.error,
            timestamp: new Date().toISOString(),
            isError: true,
          },
        ]);
        return;
      }

      // Deduct credits ONLY after HTTP 200 success AND extracted rows > 0
      if (result.rows.length > 0) {
        await deductActiveShopAICredits();
        const now = Date.now();
        setCommitError(null);
        setStagedRows((prev) => {
          // Deduplicate against previously staged rows by normalized name so re-uploads never stack duplicates
          const byKey = new Map<string, StagedChatProductRow>();
          for (const existing of prev) {
            const key = existing.name.trim().toLowerCase();
            byKey.set(key, existing);
          }
          result.rows.forEach((row, idx) => {
            const key = row.name.trim().toLowerCase();
            const existing = byKey.get(key);
            byKey.set(key, {
              ...row,
              rowId: existing?.rowId ?? `chat-prod-${now}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
              selected: true,
            });
          });
          return Array.from(byKey.values());
        });
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `msg-a-${Date.now()}`,
          role: 'assistant',
          text:
            result.rows.length > 0
              ? result.assistantMessage
              : `${result.assistantMessage} No credits were deducted.`,
          timestamp: new Date().toISOString(),
          extractedCount: result.rows.length,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-err-${Date.now()}`,
          role: 'assistant',
          text: `${AI_DISPLAY_NAME} encountered an unexpected error reading your upload. No credits were deducted.`,
          timestamp: new Date().toISOString(),
          isError: true,
        },
      ]);
    } finally {
      setAnalyzing(false);
      setProgressMsg('');
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const updateRow = <K extends keyof StagedChatProductRow>(
    rowId: string,
    field: K,
    value: StagedChatProductRow[K]
  ) => {
    setStagedRows((prev) =>
      prev.map((row) => (row.rowId === rowId ? { ...row, [field]: value } : row))
    );
  };

  const removeRow = (rowId: string) => {
    setStagedRows((prev) => prev.filter((row) => row.rowId !== rowId));
  };

  const toggleAllRows = (checked: boolean) => {
    setStagedRows((prev) => prev.map((row) => ({ ...row, selected: checked })));
  };

  const handleApplyBatchMarkup = () => {
    const pct = Number(batchMarkupPct);
    if (!Number.isFinite(pct) || pct < 0 || pct > 500) {
      showToast('warning', 'Enter a valid markup percentage between 0 and 500.');
      return;
    }
    if (selectedRows.length === 0) {
      showToast('warning', 'Select at least one staged product to apply markup.');
      return;
    }
    setStagedRows((prev) =>
      prev.map((row) => {
        if (!row.selected || row.costPrice <= 0) return row;
        return {
          ...row,
          salePrice: roundMoney(row.costPrice * (1 + pct / 100)),
        };
      })
    );
    showToast('success', `Applied ${pct}% markup to ${selectedRows.length} selected products.`);
  };

  const handleCommitSelected = async () => {
    if (selectedRows.length === 0 || committing) return;
    setCommitting(true);
    setCommitError(null);
    try {
      const defaultCategoryId = categories[0]?.id ?? 'cat-groceries';
      const existingBySku = new Map<string, Product>();
      const existingByBarcode = new Map<string, Product>();
      for (const p of products) {
        if (p.sku.trim()) existingBySku.set(p.sku.trim().toLowerCase(), p);
        for (const b of p.barcodes) {
          if (b.code.trim()) existingByBarcode.set(b.code.trim(), p);
        }
      }

      const batchById = new Map<string, Product>();
      selectedRows.forEach((row, idx) => {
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

        // Reuse existing catalog product ID when SKU or barcode already exists to prevent catalog duplicates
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

      const batchProducts = Array.from(batchById.values());
      const count = await bulkImportProducts(batchProducts);
      const selectedIds = new Set(selectedRows.map((r) => r.rowId));
      setStagedRows((prev) => prev.filter((r) => !selectedIds.has(r.rowId)));
      setLastCommittedCount(count);
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-commit-${Date.now()}`,
          role: 'assistant',
          text: `Saved ${count} product${count === 1 ? '' : 's'} to your Products catalog. Open Products to view them or continue uploading more supplier bills.`,
          timestamp: new Date().toISOString(),
          committedCount: count,
        },
      ]);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Unable to save products to database.';
      const friendly = /permission-denied|Missing or insufficient permissions/i.test(rawMsg)
        ? 'Could not save products: your Client Firebase Firestore rules denied the write. Ensure Anonymous Auth is enabled and firestore.client.rules is published on your shop Firebase project.'
        : `Could not save products: ${rawMsg}`;
      setCommitError(friendly);
      showToast('error', friendly);
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-commit-err-${Date.now()}`,
          role: 'assistant',
          text: friendly,
          timestamp: new Date().toISOString(),
          isError: true,
        },
      ]);
    } finally {
      setCommitting(false);
    }
  };

  const quotaToneText =
    quota.tone === 'exhausted'
      ? 'text-red-700'
      : quota.tone === 'low'
        ? 'text-amber-700'
        : 'text-emerald-700';

  const progressToneClasses =
    quota.tone === 'exhausted'
      ? '[&::-webkit-progress-value]:bg-red-500 [&::-moz-progress-bar]:bg-red-500'
      : quota.tone === 'low'
        ? '[&::-webkit-progress-value]:bg-amber-500 [&::-moz-progress-bar]:bg-amber-500'
        : '[&::-webkit-progress-value]:bg-emerald-500 [&::-moz-progress-bar]:bg-emerald-500';

  return (
    <div className="space-y-4">
      {/* Top Module Header & Live Quota Strip */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-lg bg-[#2563EB] text-white flex items-center justify-center shrink-0">
            <Bot className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display font-bold text-base text-slate-900 truncate">
              {AI_DISPLAY_NAME} Bulk Import Assistant
            </h2>
            <p className="text-xs text-slate-500 truncate">
              Upload supplier bill photos, PDFs, or CSV price lists in chat, review extracted items, and add products in one batch.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-[210px] space-y-1">
            <div className="flex items-center justify-between gap-3 text-xs tabular-nums">
              <span className={`font-bold ${quotaToneText}`}>
                {quota.remainingCredits} / {quota.monthlyCredits} Credits Left
              </span>
              <span className="text-slate-500">{quota.creditsPerAction} / import</span>
            </div>
            <progress
              value={quota.remainingCredits}
              max={Math.max(1, quota.monthlyCredits)}
              aria-label={`${AI_DISPLAY_NAME} monthly credit balance`}
              className={`w-full h-1.5 rounded-full overflow-hidden appearance-none [&::-webkit-progress-bar]:bg-slate-200 [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-value]:rounded-full ${progressToneClasses}`}
            />
          </div>

          <div className="h-7 w-px bg-slate-200 hidden sm:block" />

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClearChat}
              disabled={analyzing}
              className="h-9 px-3 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              New Chat
            </button>
            <button
              type="button"
              onClick={() => setActiveManagementModule('products')}
              className="h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Package className="w-3.5 h-3.5" />
              Products ({products.length})
            </button>
          </div>
        </div>
      </div>

      {/* Setup Notice when AI is Disabled or Unconfigured */}
      {!aiReady && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-amber-950">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold">{AI_DISPLAY_NAME} is currently inactive for this shop.</span>{' '}
              Ask your POS Administrator to enable {AI_DISPLAY_NAME} and configure an API key
              {aiConfig.allowOwnerOverride ? ', or add your shop API key in Settings.' : '.'}
            </div>
          </div>
          {canOpenSettings && (
            <button
              type="button"
              onClick={() => setActiveManagementModule('settings')}
              className="h-8 px-3 rounded-lg bg-white hover:bg-amber-100 border border-amber-300 text-xs font-bold text-amber-900 flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Settings className="w-3.5 h-3.5" />
              Open Settings
            </button>
          )}
        </div>
      )}

      {/* Main Split Workspace: Left Chatbot + Media Upload | Right Editable Product Staging */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:h-[calc(100vh-11.5rem)] lg:min-h-[540px]">
        {/* LEFT PANE: Interactive Chatbot & Media Upload */}
        <section
          aria-label={`${AI_DISPLAY_NAME} chat workspace`}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`lg:col-span-5 bg-white border rounded-xl flex flex-col overflow-hidden min-h-[460px] lg:min-h-0 transition-colors ${
            isDragging ? 'border-[#2563EB] bg-[#EFF6FF]/40' : 'border-slate-200'
          }`}
        >
          {/* Chat Pane Sub-header */}
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-2 shrink-0">
            <div className="text-xs font-bold text-slate-900">{AI_DISPLAY_NAME} Chat</div>
            <div className="text-[11px] text-slate-500">
              JPG · PNG · WEBP · PDF · CSV · Text
            </div>
          </div>

          {/* Chat Thread */}
          <div ref={chatScrollRef} className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[92%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                      isUser
                        ? 'bg-[#2563EB] text-white'
                        : msg.isError
                          ? 'bg-red-50 border border-red-200 text-red-900'
                          : 'bg-slate-50 border border-slate-200 text-slate-800'
                    }`}
                  >
                    {!isUser && (
                      <div className="flex items-center justify-between gap-3 mb-1 text-[11px] font-bold">
                        <span className={msg.isError ? 'text-red-700' : 'text-[#2563EB]'}>
                          {AI_DISPLAY_NAME}
                        </span>
                        <span className="text-slate-400 font-normal tabular-nums">
                          {formatClock(msg.timestamp)}
                        </span>
                      </div>
                    )}

                    {/* Attached Media Preview inside User Bubble */}
                    {msg.attachment && (
                      <div
                        className={`mb-2 rounded-lg p-2 flex items-center gap-2.5 ${
                          isUser
                            ? 'bg-white/15 border border-white/25'
                            : 'bg-white border border-slate-200'
                        }`}
                      >
                        {msg.attachment.kind === 'image' && msg.attachment.previewUrl ? (
                          <img
                            src={msg.attachment.previewUrl}
                            alt={msg.attachment.name}
                            className="w-12 h-12 rounded-md object-cover shrink-0 border border-white/25"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-md bg-white/20 flex items-center justify-center shrink-0">
                            {msg.attachment.kind === 'csv' ? (
                              <FileSpreadsheet className="w-5 h-5" />
                            ) : (
                              <FileText className="w-5 h-5" />
                            )}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="font-semibold truncate">{msg.attachment.name}</div>
                          <div className="text-[11px] opacity-80 uppercase tabular-nums">
                            {msg.attachment.kind} · {msg.attachment.sizeLabel}
                          </div>
                        </div>
                      </div>
                    )}

                    <p className="whitespace-pre-wrap break-words">{msg.text}</p>

                    {typeof msg.extractedCount === 'number' && msg.extractedCount > 0 && (
                      <div className="mt-2 pt-2 border-t border-slate-200 flex items-center justify-between gap-2 text-[11px] font-semibold text-emerald-700 tabular-nums">
                        <span className="flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          {msg.extractedCount} product{msg.extractedCount === 1 ? '' : 's'} staged
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            stagingSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                          }
                          className="text-[#2563EB] hover:underline font-bold flex items-center gap-0.5 cursor-pointer"
                        >
                          Review Table
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                    )}

                    {typeof msg.committedCount === 'number' && msg.committedCount > 0 && (
                      <div className="mt-2 pt-2 border-t border-slate-200 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-emerald-700 flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          Saved to catalog
                        </span>
                        <button
                          type="button"
                          onClick={() => setActiveManagementModule('products')}
                          className="text-[11px] font-bold text-[#2563EB] hover:underline flex items-center gap-1 cursor-pointer"
                        >
                          Open Products
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                    )}

                    {isUser && (
                      <div className="mt-1 text-right text-[10px] text-blue-100 tabular-nums">
                        {formatClock(msg.timestamp)}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {analyzing && (
              <div className="flex items-start">
                <div className="rounded-xl px-3.5 py-2.5 bg-[#EFF6FF] border border-blue-200 text-xs text-[#1D4ED8] flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span className="font-semibold">
                    {progressMsg || `Analyzing with ${AI_DISPLAY_NAME}...`}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Quick Starters (shown before first user turn) */}
          {messages.length <= 1 && !inputText && !pendingAttachment && (
            <div className="px-4 pb-2 flex flex-wrap gap-1.5">
              {QUICK_PROMPTS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => {
                    setInputText(item.prompt);
                    textareaRef.current?.focus();
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer transition-colors"
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}

          {/* Composer & Media Upload Footer */}
          <div className="p-3 border-t border-slate-200 bg-slate-50/70 space-y-2.5 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf,.csv,.tsv,.txt,text/csv,text/plain"
              onChange={handleFileInputChange}
              className="hidden"
            />

            {/* Pending Attachment Preview */}
            {pendingAttachment && (
              <div className="p-2 rounded-lg bg-white border border-slate-200 flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  {pendingAttachment.kind === 'image' && pendingAttachment.previewUrl ? (
                    <img
                      src={pendingAttachment.previewUrl}
                      alt={pendingAttachment.file.name}
                      className="w-10 h-10 rounded-md object-cover border border-slate-200 shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-md bg-blue-50 border border-blue-200 text-[#2563EB] flex items-center justify-center shrink-0">
                      {pendingAttachment.kind === 'csv' ? (
                        <FileSpreadsheet className="w-4 h-4" />
                      ) : (
                        <FileText className="w-4 h-4" />
                      )}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {pendingAttachment.file.name}
                    </div>
                    <div className="text-[11px] text-slate-500 uppercase tabular-nums">
                      {pendingAttachment.kind} · {formatFileSize(pendingAttachment.file.size)}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingAttachment(null)}
                  aria-label="Remove attached file"
                  className="w-7 h-7 rounded-md hover:bg-slate-100 text-slate-500 flex items-center justify-center cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="bg-white border border-slate-300 focus-within:border-[#2563EB] rounded-lg overflow-hidden transition-colors">
              <textarea
                ref={textareaRef}
                rows={3}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={handleKeyDown}
                disabled={analyzing}
                placeholder="Paste a wholesale product list, or upload a supplier bill photo / PDF / CSV and add instructions (e.g. add 15% markup)..."
                className="w-full px-3 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 resize-none focus:outline-none bg-transparent"
              />
              <div className="px-2.5 py-2 border-t border-slate-100 bg-slate-50/60 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={analyzing}
                    className="h-8 px-2.5 rounded-md bg-white hover:bg-slate-100 border border-slate-300 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Paperclip className="w-3.5 h-3.5 text-[#2563EB]" />
                    Upload Media
                  </button>
                  <span className="hidden sm:inline text-[11px] text-slate-400">
                    or drop file here
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => void handleSend()}
                  disabled={analyzing || (!inputText.trim() && !pendingAttachment)}
                  className="h-8 px-3.5 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {analyzing ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Analyzing...
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      Analyze
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* RIGHT PANE: Live Editable Staged Products Table & Batch Commit */}
        <section
          ref={stagingSectionRef}
          aria-label="Staged products review table"
          className="lg:col-span-7 bg-white border border-slate-200 rounded-xl flex flex-col overflow-hidden min-h-[460px] lg:min-h-0"
        >
          {commitError && (
            <div className="px-4 py-2.5 bg-red-50 border-b border-red-200 text-xs text-red-800 flex items-start justify-between gap-2 shrink-0">
              <span className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{commitError}</span>
              </span>
              <button
                type="button"
                onClick={() => setCommitError(null)}
                aria-label="Dismiss save error"
                className="text-red-600 hover:text-red-800 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {/* Staging Header */}
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-bold text-slate-900">
                Staged Products ({stagedRows.length})
              </span>
              {stagedRows.length > 0 && (
                <span className="text-slate-500 tabular-nums">
                  · {selectedRows.length} selected
                </span>
              )}
              {stagedTotals.duplicateCount > 0 && (
                <span className="text-amber-700 font-semibold flex items-center gap-1 tabular-nums">
                  · <AlertCircle className="w-3.5 h-3.5" /> {stagedTotals.duplicateCount} duplicate SKU/barcode
                </span>
              )}
            </div>

            {stagedRows.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center bg-white border border-slate-300 rounded-lg overflow-hidden h-8">
                  <span className="px-2 text-[11px] font-semibold text-slate-500 flex items-center gap-1 border-r border-slate-200 bg-slate-50 h-full">
                    <Percent className="w-3 h-3" />
                    Markup
                  </span>
                  <input
                    type="number"
                    min="0"
                    max="500"
                    step="1"
                    value={batchMarkupPct}
                    onChange={(e) => setBatchMarkupPct(e.target.value)}
                    aria-label="Batch markup percentage"
                    className="w-14 h-full px-2 text-xs text-right tabular-nums focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleApplyBatchMarkup}
                    className="h-full px-2.5 bg-slate-100 hover:bg-slate-200 text-[11px] font-bold text-slate-800 border-l border-slate-200 cursor-pointer"
                  >
                    Apply
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setStagedRows([])}
                  disabled={committing}
                  className="h-8 px-2.5 rounded-lg bg-white hover:bg-red-50 border border-slate-300 hover:border-red-200 text-xs font-semibold text-slate-600 hover:text-red-700 cursor-pointer"
                >
                  Clear All
                </button>
              </div>
            )}
          </div>

          {/* Staging Body */}
          {stagedRows.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              {lastCommittedCount !== null ? (
                <div className="max-w-sm space-y-3">
                  <div className="w-12 h-12 mx-auto rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <h3 className="font-display font-bold text-sm text-slate-900">
                    {lastCommittedCount} Product{lastCommittedCount === 1 ? '' : 's'} Added to Catalog
                  </h3>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Your imported items are now live across POS Register, Stock &amp; Expiry, and Barcode Labels. Upload another bill on the left or inspect your catalog.
                  </p>
                  <div className="flex items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="h-9 px-3.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Upload Another Bill
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveManagementModule('products')}
                      className="h-9 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      Open Products
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="max-w-md space-y-4">
                  <div className="w-12 h-12 mx-auto rounded-xl bg-slate-100 border border-slate-200 text-slate-500 flex items-center justify-center">
                    <ImageIcon className="w-6 h-6" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="font-display font-bold text-sm text-slate-900">
                      Extracted Products Appear Here
                    </h3>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      Upload a supplier bill photo, PDF, or CSV in the chat on the left. Every extracted product can be reviewed and edited here before saving to your store database.
                    </p>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-left pt-1">
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="text-[11px] font-bold text-slate-900">1. Upload or Paste</div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Bill image, PDF, CSV, or text
                      </p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="text-[11px] font-bold text-slate-900">2. Review &amp; Edit</div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Check PKR prices, stock &amp; EAN-13
                      </p>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="text-[11px] font-bold text-slate-900">3. Batch Save</div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Add all selected items at once
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-9 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Upload Supplier Bill or CSV
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="flex-1 overflow-auto">
                <datalist id="grafino-ai-chat-categories">
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.name} />
                  ))}
                </datalist>
                <table className="w-full text-left border-collapse text-xs min-w-[820px]">
                  <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase">
                    <tr>
                      <th className="py-2.5 px-2.5 w-9 text-center">
                        <input
                          type="checkbox"
                          checked={allSelected}
                          onChange={(e) => toggleAllRows(e.target.checked)}
                          aria-label="Select all staged products"
                          className="rounded border-slate-300 accent-[#2563EB] cursor-pointer"
                        />
                      </th>
                      <th className="py-2.5 px-2">Product Name</th>
                      <th className="py-2.5 px-2 w-28">SKU</th>
                      <th className="py-2.5 px-2 w-36">EAN-13 Barcode</th>
                      <th className="py-2.5 px-2 w-28">Category</th>
                      <th className="py-2.5 px-2 w-24 text-right">Cost</th>
                      <th className="py-2.5 px-2 w-24 text-right">Sale</th>
                      <th className="py-2.5 px-2 w-20 text-right">Stock</th>
                      <th className="py-2.5 px-2 w-20">Unit</th>
                      <th className="py-2.5 px-2 w-32">Expiry</th>
                      <th className="py-2.5 px-2 w-9" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {stagedRows.map((row) => {
                      const dupSku = existingSkuSet.has(row.sku.trim().toLowerCase());
                      const dupBc = existingBarcodeSet.has(row.barcode.trim());
                      return (
                        <tr
                          key={row.rowId}
                          className={`hover:bg-slate-50/80 ${row.selected ? '' : 'opacity-55'}`}
                        >
                          <td className="py-1.5 px-2.5 text-center">
                            <input
                              type="checkbox"
                              checked={row.selected}
                              onChange={(e) => updateRow(row.rowId, 'selected', e.target.checked)}
                              aria-label={`Select ${row.name}`}
                              className="rounded border-slate-300 accent-[#2563EB] cursor-pointer"
                            />
                          </td>
                          <td className="py-1.5 px-2">
                            <input
                              type="text"
                              value={row.name}
                              onChange={(e) => updateRow(row.rowId, 'name', e.target.value)}
                              className="w-full h-8 px-2 rounded border border-slate-200 focus:border-[#2563EB] focus:outline-none text-xs font-medium text-slate-900 bg-white"
                            />
                          </td>
                          <td className="py-1.5 px-2">
                            <input
                              type="text"
                              value={row.sku}
                              onChange={(e) => updateRow(row.rowId, 'sku', e.target.value)}
                              className={`w-full h-8 px-2 rounded border focus:outline-none text-xs font-mono bg-white ${
                                dupSku
                                  ? 'border-amber-400 bg-amber-50/40'
                                  : 'border-slate-200 focus:border-[#2563EB]'
                              }`}
                            />
                            {dupSku && (
                              <div className="text-[10px] text-amber-700 font-semibold mt-0.5">
                                Exists in catalog
                              </div>
                            )}
                          </td>
                          <td className="py-1.5 px-2">
                            <input
                              type="text"
                              value={row.barcode}
                              onChange={(e) => updateRow(row.rowId, 'barcode', e.target.value)}
                              className={`w-full h-8 px-2 rounded border focus:outline-none text-xs font-mono tabular-nums bg-white ${
                                dupBc
                                  ? 'border-amber-400 bg-amber-50/40'
                                  : 'border-slate-200 focus:border-[#2563EB]'
                              }`}
                            />
                            {dupBc && (
                              <div className="text-[10px] text-amber-700 font-semibold mt-0.5">
                                Duplicate barcode
                              </div>
                            )}
                          </td>
                          <td className="py-1.5 px-2">
                            <input
                              type="text"
                              list="grafino-ai-chat-categories"
                              value={row.category}
                              onChange={(e) => updateRow(row.rowId, 'category', e.target.value)}
                              className="w-full h-8 px-2 rounded border border-slate-200 focus:border-[#2563EB] focus:outline-none text-xs bg-white"
                            />
                          </td>
                          <td className="py-1.5 px-2">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={row.costPrice}
                              onChange={(e) =>
                                updateRow(row.rowId, 'costPrice', Math.max(0, Number(e.target.value) || 0))
                              }
                              className="w-full h-8 px-2 rounded border border-slate-200 focus:border-[#2563EB] focus:outline-none text-xs text-right tabular-nums bg-white"
                            />
                          </td>
                          <td className="py-1.5 px-2">
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={row.salePrice}
                              onChange={(e) =>
                                updateRow(row.rowId, 'salePrice', Math.max(0, Number(e.target.value) || 0))
                              }
                              className="w-full h-8 px-2 rounded border border-slate-200 focus:border-[#2563EB] focus:outline-none text-xs text-right font-semibold tabular-nums bg-white"
                            />
                          </td>
                          <td className="py-1.5 px-2">
                            <input
                              type="number"
                              min="0"
                              step="1"
                              value={row.stock}
                              onChange={(e) =>
                                updateRow(row.rowId, 'stock', Math.max(0, Number(e.target.value) || 0))
                              }
                              className="w-full h-8 px-2 rounded border border-slate-200 focus:border-[#2563EB] focus:outline-none text-xs text-right tabular-nums bg-white"
                            />
                          </td>
                          <td className="py-1.5 px-2">
                            <select
                              value={row.unit}
                              onChange={(e) =>
                                updateRow(row.rowId, 'unit', e.target.value as Product['unit'])
                              }
                              className="w-full h-8 px-1.5 rounded border border-slate-200 focus:border-[#2563EB] focus:outline-none text-xs bg-white"
                            >
                              <option value="pcs">pcs</option>
                              <option value="kg">kg</option>
                              <option value="L">L</option>
                              <option value="pack">pack</option>
                            </select>
                          </td>
                          <td className="py-1.5 px-2">
                            <input
                              type="date"
                              value={row.expiryDate}
                              onChange={(e) => updateRow(row.rowId, 'expiryDate', e.target.value)}
                              className="w-full h-8 px-1.5 rounded border border-slate-200 focus:border-[#2563EB] focus:outline-none text-xs tabular-nums bg-white"
                            />
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            <button
                              type="button"
                              onClick={() => removeRow(row.rowId)}
                              aria-label={`Remove ${row.name}`}
                              className="w-7 h-7 rounded hover:bg-red-50 text-slate-400 hover:text-red-600 inline-flex items-center justify-center cursor-pointer"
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

              {/* Sticky Commit Footer */}
              <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="text-xs text-slate-600 tabular-nums">
                  <span className="font-bold text-slate-900">{selectedRows.length} selected</span>
                  {' · '}
                  Est. Cost: <span className="font-semibold text-slate-800">{formatMoney(stagedTotals.totalCost)}</span>
                  {' · '}
                  Est. Retail: <span className="font-semibold text-slate-900">{formatMoney(stagedTotals.totalRetail)}</span>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCommitSelected()}
                  disabled={committing || selectedRows.length === 0}
                  className="h-9 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {committing ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Saving Products...
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Add Selected Products ({selectedRows.length})
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Quota Exceeded Modal */}
      {showQuotaModal && (
        <AIQuotaExceededModal
          monthlyCredits={quota.monthlyCredits}
          usedCredits={quota.usedCredits}
          remainingCredits={quota.remainingCredits}
          onClose={() => setShowQuotaModal(false)}
        />
      )}
    </div>
  );
};
