import { signInAnonymously } from 'firebase/auth';
import { getClientAuth, masterAuth } from '../lib/firebase';
import type { AIConfig, AIModelId, AIQuotaHistoryEntry, Product } from '../types/pos';
import { generateInternalEan13, isValidEan13, roundMoney } from './posEngine';

export const AI_DISPLAY_NAME = 'Grafino AI 2.0';
export const AI_MAX_ROWS_PER_CHUNK = 50;
export const AI_CHUNK_DELAY_MS = 2000;

export const AI_MODEL_OPTIONS: Array<{ value: AIModelId; label: string; description: string }> = [
  {
    value: 'gemini-3.5-flash-lite',
    label: 'gemini-3.5-flash-lite (Default - Fast Free Tier)',
    description: 'High daily free quota, fastest response for bills and CSV tables',
  },
  {
    value: 'gemini-3.8-flash',
    label: 'gemini-3.8-flash (Enhanced Accuracy)',
    description: 'Higher extraction accuracy for handwritten or dense multi-column invoices',
  },
];

export function getCurrentQuotaMonth(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function createDefaultAIConfig(now: Date = new Date()): AIConfig {
  return {
    enabled: false,
    aiDisplayName: AI_DISPLAY_NAME,
    apiKey: '',
    model: 'gemini-3.5-flash-lite',
    allowOwnerOverride: false,
    monthlyCredits: 100,
    usedCredits: 0,
    creditsPerAction: 5,
    quotaResetMonth: getCurrentQuotaMonth(now),
    quotaHistory: [],
  };
}

export function normalizeAIConfig(raw?: Partial<AIConfig> | null): AIConfig {
  const base = createDefaultAIConfig();
  if (!raw) return base;
  const rawModel = raw.model as string | undefined;
  const model: AIModelId =
    rawModel === 'gemini-2.5-flash' || rawModel === 'gemini-3.8-flash'
      ? 'gemini-3.8-flash'
      : 'gemini-3.5-flash-lite';
  const monthlyCredits = Math.max(0, Math.floor(Number(raw.monthlyCredits ?? base.monthlyCredits)));
  const usedCredits = Math.max(0, Math.floor(Number(raw.usedCredits ?? 0)));
  const creditsPerAction = Math.max(
    1,
    Math.floor(Number(raw.creditsPerAction ?? base.creditsPerAction))
  );
  const quotaResetMonth =
    typeof raw.quotaResetMonth === 'string' && /^\d{4}-\d{2}$/.test(raw.quotaResetMonth)
      ? raw.quotaResetMonth
      : base.quotaResetMonth;
  const quotaHistory: AIQuotaHistoryEntry[] = Array.isArray(raw.quotaHistory)
    ? raw.quotaHistory.filter((h): h is AIQuotaHistoryEntry => Boolean(h && typeof h === 'object'))
    : [];

  return {
    enabled: Boolean(raw.enabled),
    aiDisplayName: AI_DISPLAY_NAME,
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey.trim() : '',
    model,
    allowOwnerOverride: Boolean(raw.allowOwnerOverride),
    monthlyCredits,
    usedCredits,
    creditsPerAction,
    quotaResetMonth,
    quotaHistory,
  };
}

export function maskApiKey(apiKey?: string | null): string {
  const clean = (apiKey ?? '').trim();
  if (!clean) return 'Not configured';
  if (clean.length <= 8) return `${clean.slice(0, 2)}...${clean.slice(-2)}`;
  return `${clean.slice(0, 4)}...${clean.slice(-4)}`;
}

export interface AIQuotaStatus {
  monthlyCredits: number;
  usedCredits: number;
  remainingCredits: number;
  creditsPerAction: number;
  remainingPercent: number;
  usedPercent: number;
  canRunAction: boolean;
  tone: 'healthy' | 'low' | 'exhausted';
}

export function getAIQuotaStatus(config?: Partial<AIConfig> | null): AIQuotaStatus {
  const cfg = normalizeAIConfig(config);
  const remainingCredits = Math.max(0, cfg.monthlyCredits - cfg.usedCredits);
  const remainingPercent =
    cfg.monthlyCredits > 0 ? Math.min(100, Math.round((remainingCredits / cfg.monthlyCredits) * 100)) : 0;
  const usedPercent =
    cfg.monthlyCredits > 0 ? Math.min(100, Math.round((cfg.usedCredits / cfg.monthlyCredits) * 100)) : 100;
  const canRunAction = remainingCredits >= cfg.creditsPerAction;

  let tone: AIQuotaStatus['tone'] = 'healthy';
  if (remainingCredits <= 0 || !canRunAction) {
    tone = 'exhausted';
  } else if (remainingPercent < 20) {
    tone = 'low';
  }

  return {
    monthlyCredits: cfg.monthlyCredits,
    usedCredits: cfg.usedCredits,
    remainingCredits,
    creditsPerAction: cfg.creditsPerAction,
    remainingPercent,
    usedPercent,
    canRunAction,
    tone,
  };
}

let cachedServerKeyConfigured = false;
let serverStatusPromise: Promise<boolean> | null = null;

export async function checkServerGeminiStatus(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (!serverStatusPromise) {
    serverStatusPromise = fetch('/api/gemini/status', { method: 'GET' })
      .then(async (res) => {
        if (!res.ok) return false;
        const data = (await res.json()) as { serverKeyConfigured?: boolean };
        cachedServerKeyConfigured = Boolean(data?.serverKeyConfigured);
        return cachedServerKeyConfigured;
      })
      .catch(() => false);
  }
  return serverStatusPromise;
}

if (typeof window !== 'undefined') {
  void checkServerGeminiStatus();
}

export function isServerGeminiKeyConfigured(): boolean {
  return cachedServerKeyConfigured;
}

export function isAIConfiguredAndEnabled(config?: Partial<AIConfig> | null): boolean {
  if (!config || !config.enabled) return false;
  const hasShopKey = typeof config.apiKey === 'string' && config.apiKey.trim().length > 0;
  return hasShopKey || cachedServerKeyConfigured;
}

// ============================================================================
// STRICT EXTRACTION TYPES & JSON RESPONSE SCHEMAS
// ============================================================================
export type AIBulkImportMode = 'products' | 'entities' | 'purchaseItems';
export type AIBulkInputType = 'file' | 'csv' | 'text';

export interface AIExtractedProductRow {
  name: string;
  sku: string;
  barcode: string;
  category: string;
  costPrice: number;
  salePrice: number;
  stock: number;
  unit: Product['unit'];
  expiryDate: string;
}

export interface AIExtractedEntityRow {
  name: string;
  phone: string;
  type: 'customer' | 'supplier';
  openingBalance: number;
}

export interface AIExtractedPurchaseItemRow {
  productName: string;
  quantity: number;
  unitCost: number;
  totalCost: number;
}

const PRODUCT_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          sku: { type: 'STRING' },
          barcode: { type: 'STRING' },
          category: { type: 'STRING' },
          costPrice: { type: 'NUMBER' },
          salePrice: { type: 'NUMBER' },
          stock: { type: 'NUMBER' },
          unit: { type: 'STRING', enum: ['pcs', 'kg', 'L', 'pack'] },
          expiryDate: { type: 'STRING' },
        },
        required: ['name', 'salePrice'],
      },
    },
  },
  required: ['items'],
};

const ENTITY_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          phone: { type: 'STRING' },
          type: { type: 'STRING', enum: ['customer', 'supplier'] },
          openingBalance: { type: 'NUMBER' },
        },
        required: ['name', 'type'],
      },
    },
  },
  required: ['items'],
};

const PURCHASE_ITEMS_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          productName: { type: 'STRING' },
          quantity: { type: 'NUMBER' },
          unitCost: { type: 'NUMBER' },
          totalCost: { type: 'NUMBER' },
        },
        required: ['productName', 'quantity', 'unitCost', 'totalCost'],
      },
    },
  },
  required: ['items'],
};

function getSchemaForMode(mode: AIBulkImportMode): Record<string, unknown> {
  switch (mode) {
    case 'products':
      return PRODUCT_RESPONSE_SCHEMA;
    case 'entities':
      return ENTITY_RESPONSE_SCHEMA;
    case 'purchaseItems':
      return PURCHASE_ITEMS_RESPONSE_SCHEMA;
  }
}

function buildInstructionPrompt(
  mode: AIBulkImportMode,
  existingCategories: string[] = []
): string {
  if (mode === 'products') {
    const catHint =
      existingCategories.length > 0
        ? `Prefer matching one of these existing store categories when relevant: ${existingCategories.join(', ')}.`
        : 'Assign a clear retail category name (e.g. Groceries, Beverages, Dairy, Snacks, Personal Care).';
    return [
      'Extract all retail/supermarket products from the provided supplier bill, price list, CSV, or text.',
      'Return valid JSON matching the exact schema under {"items": [...]}.',
      'Rules:',
      '- Extract ONLY the distinct products actually listed in the source. NEVER invent, repeat, or duplicate rows, and skip grand totals, subtotals, tax lines, invoice headers, and footers.',
      '- Prices are numeric values in PKR (strip "Rs.", "PKR", commas).',
      '- If only one price is shown on a wholesale bill, set costPrice to that price and estimate salePrice at ~15% markup; if only a retail price is shown, set salePrice to it and estimate costPrice at ~80% of salePrice.',
      '- unit must be one of "pcs", "kg", "L", "pack".',
      '- expiryDate must be "YYYY-MM-DD" if present, otherwise "".',
      '- barcode should be digits only if present, otherwise "".',
      '- sku should be a short alphanumeric code if present, otherwise "".',
      '- stock should be a non-negative number (default 0 if not mentioned).',
      `- ${catHint}`,
    ].join('\n');
  }

  if (mode === 'entities') {
    return [
      'Extract all customers and/or suppliers (parties, khata contacts, wholesale accounts) from the provided document, CSV, or text.',
      'Return valid JSON matching the exact schema under {"items": [...]}.',
      'Rules:',
      '- type must be "customer" or "supplier" (default "customer" if unclear).',
      '- phone should be clean digits/formatted phone string ("" if missing).',
      '- openingBalance is a non-negative PKR number representing current receivable/khata balance (0 if missing).',
    ].join('\n');
  }

  return [
    'Extract every purchased line item from this supplier purchase bill, invoice, CSV, or text.',
    'Return valid JSON matching the exact schema under {"items": [...]}.',
    'Rules:',
    '- productName: clean item description.',
    '- quantity: positive numeric quantity (default 1 if omitted).',
    '- unitCost: numeric purchase cost per unit in PKR.',
    '- totalCost: numeric line total (quantity * unitCost). Compute whichever of unitCost or totalCost is missing.',
  ].join('\n');
}

const SERVER_GEMINI_GENERATE_ENDPOINT = '/api/gemini/generate';

function mapHttpErrorToFriendlyMessage(status: number, rawMessage?: string): string {
  if (status === 401 || status === 403) {
    return `${AI_DISPLAY_NAME} API key is invalid or unauthorized (HTTP ${status}). Please check your key in Settings or contact your POS Administrator.`;
  }
  if (status === 429) {
    return `${AI_DISPLAY_NAME} free-tier rate limit reached (HTTP 429). Please wait 30 seconds and try again with fewer rows.`;
  }
  if (status === 400) {
    return `${AI_DISPLAY_NAME} could not read the uploaded file or input format. Please try a clearer image, PDF, or plain CSV/text.`;
  }
  if (status === 503) {
    return `${AI_DISPLAY_NAME} service is not configured yet on the server. Please check your API key configuration or contact your POS Administrator.`;
  }
  if (status >= 500) {
    return `${AI_DISPLAY_NAME} service is temporarily busy (HTTP ${status}). No credits were deducted. Please try again shortly.`;
  }
  return rawMessage
    ? `${AI_DISPLAY_NAME} request failed (HTTP ${status}): ${rawMessage}`
    : `${AI_DISPLAY_NAME} request failed (HTTP ${status}). No credits were deducted.`;
}

function parseJsonResponseText(rawText: string): unknown {
  const trimmed = rawText.trim();
  const stripped = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(stripped);
}

async function getActiveFirebaseIdToken(): Promise<string | null> {
  try {
    let user = masterAuth?.currentUser ?? getClientAuth()?.currentUser ?? null;
    if (!user && masterAuth) {
      try {
        const cred = await signInAnonymously(masterAuth);
        user = cred.user;
      } catch {
        // Anonymous auth may be disabled; check clientAuth as fallback
      }
    }
    if (!user) {
      const cAuth = getClientAuth();
      if (cAuth?.currentUser) {
        user = cAuth.currentUser;
      } else if (cAuth) {
        try {
          const cred = await signInAnonymously(cAuth);
          user = cred.user;
        } catch {
          // ignore if unavailable
        }
      }
    }
    if (!user) return null;
    const token = await user.getIdToken();
    return token && token.trim() ? token.trim() : null;
  } catch {
    return null;
  }
}

async function callAIContentEndpoint(params: {
  apiKey: string;
  model: AIModelId;
  parts: Array<Record<string, unknown>>;
  responseSchema?: Record<string, unknown>;
  maxOutputTokens?: number;
}): Promise<{ ok: true; text: string } | { ok: false; status: number; error: string }> {
  const cleanKey = (params.apiKey ?? '').trim();

  const body: Record<string, unknown> = {
    model: params.model,
    parts: params.parts,
    ...(params.responseSchema ? { responseSchema: params.responseSchema } : {}),
    ...(params.maxOutputTokens ? { maxOutputTokens: params.maxOutputTokens } : {}),
    ...(cleanKey ? { apiKey: cleanKey } : {}),
  };

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const idToken = await getActiveFirebaseIdToken();
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }

  let response: Response;
  try {
    response = await fetch(SERVER_GEMINI_GENERATE_ENDPOINT, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
  } catch {
    return {
      ok: false,
      status: 0,
      error: `Unable to reach ${AI_DISPLAY_NAME}. Check your internet connection and try again. No credits were deducted.`,
    };
  }

  if (!response.ok) {
    let detail = '';
    try {
      const errJson = (await response.json()) as { error?: string | { message?: string } };
      detail =
        typeof errJson?.error === 'string'
          ? errJson.error
          : (errJson?.error?.message ?? '');
    } catch {
      // ignore non-json error body
    }
    return {
      ok: false,
      status: response.status,
      error: mapHttpErrorToFriendlyMessage(response.status, detail),
    };
  }

  try {
    const json = (await response.json()) as { text?: string };
    const text = typeof json?.text === 'string' ? json.text.trim() : '';
    if (!text) {
      return {
        ok: false,
        status: 500,
        error: `${AI_DISPLAY_NAME} returned an empty response. No credits were deducted.`,
      };
    }
    return { ok: true, text };
  } catch {
    return {
      ok: false,
      status: 500,
      error: `${AI_DISPLAY_NAME} returned unreadable output. No credits were deducted.`,
    };
  }
}

/**
 * Tiny connection ping for Settings / Terminal Setup (NEVER deducts credits).
 */
export async function testGrafinoAIConnection(
  apiKey: string,
  model: AIModelId
): Promise<{ ok: boolean; message: string; latencyMs?: number }> {
  const started = Date.now();
  const res = await callAIContentEndpoint({
    apiKey,
    model,
    parts: [{ text: 'Reply with OK' }],
    maxOutputTokens: 8,
  });
  const latencyMs = Date.now() - started;

  if (!res.ok) {
    return { ok: false, message: res.error, latencyMs };
  }

  return {
    ok: true,
    message: `${AI_DISPLAY_NAME} connection verified (${latencyMs} ms). No credits were deducted.`,
    latencyMs,
  };
}

/**
 * Splits tabular/line-based text (CSV or pasted lists) into chunks of at most `maxRows` rows,
 * preserving the header row for CSV input.
 */
export function chunkTextRows(
  rawText: string,
  isCsv: boolean,
  maxRows: number = AI_MAX_ROWS_PER_CHUNK
): string[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  if (lines.length === 0) return [];
  if (lines.length <= maxRows) return [lines.join('\n')];

  const chunks: string[] = [];
  if (isCsv && lines.length > 1) {
    const header = lines[0];
    const dataLines = lines.slice(1);
    for (let i = 0; i < dataLines.length; i += maxRows) {
      chunks.push([header, ...dataLines.slice(i, i + maxRows)].join('\n'));
    }
  } else {
    for (let i = 0; i < lines.length; i += maxRows) {
      chunks.push(lines.slice(i, i + maxRows).join('\n'));
    }
  }
  return chunks;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function sanitizeProductRow(
  raw: Record<string, unknown>,
  index: number,
  usedBarcodes: Set<string>,
  defaultCategory: string
): AIExtractedProductRow {
  const name =
    String(raw.name ?? '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 195) || `Imported Item ${index + 1}`;
  const rawUnit = String(raw.unit ?? 'pcs').trim().toLowerCase();
  let unit: Product['unit'] = 'pcs';
  if (rawUnit === 'kg' || rawUnit === 'kilogram' || rawUnit === 'g') unit = 'kg';
  else if (rawUnit === 'l' || rawUnit === 'ltr' || rawUnit === 'liter' || rawUnit === 'litre')
    unit = 'L';
  else if (rawUnit === 'pack' || rawUnit === 'pkt' || rawUnit === 'box' || rawUnit === 'ctn')
    unit = 'pack';

  const parsedSale = roundMoney(Math.max(0, Number(raw.salePrice) || 0));
  const parsedCost = roundMoney(Math.max(0, Number(raw.costPrice) || 0));
  const salePrice = parsedSale > 0 ? parsedSale : parsedCost > 0 ? roundMoney(parsedCost * 1.15) : 0;
  const costPrice = parsedCost > 0 ? parsedCost : salePrice > 0 ? roundMoney(salePrice * 0.8) : 0;
  const stock = Math.max(0, Number(raw.stock) || 0);

  const rawSku = String(raw.sku ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-_]/g, '');
  const sku = rawSku || `AI-${String(index + 1).padStart(3, '0')}-${Math.floor(100 + Math.random() * 899)}`;

  const cleanedBarcode = String(raw.barcode ?? '').replace(/\D/g, '');
  let barcode = cleanedBarcode;
  if (!barcode || (barcode.length === 13 && !isValidEan13(barcode))) {
    // Auto-generate a valid unique internal EAN-13 barcode using existing POS helper
    let candidate = generateInternalEan13();
    let attempts = 0;
    while (usedBarcodes.has(candidate) && attempts < 20) {
      candidate = generateInternalEan13();
      attempts += 1;
    }
    barcode = candidate;
  }
  usedBarcodes.add(barcode);

  const rawExpiry = String(raw.expiryDate ?? '').trim();
  const expiryDate = /^\d{4}-\d{2}-\d{2}$/.test(rawExpiry) ? rawExpiry : '';
  const category = String(raw.category ?? '').trim() || defaultCategory;

  return {
    name,
    sku,
    barcode,
    category,
    costPrice,
    salePrice,
    stock,
    unit,
    expiryDate,
  };
}

const SUMMARY_LINE_PATTERN =
  /^(?:(?:sub|grand|net|bill|invoice|gross)\s*total|total(?:\s+amount|\s+qty|\s+items)?|discount|gst|vat|tax|balance|cash\s*received|change\s*due|previous\s*balance)$/i;

/**
 * Filters out accidental invoice summary/total lines and removes duplicate rows
 * extracted from overlapping chunks or repeated model output.
 */
function deduplicateExtractedProducts(rows: AIExtractedProductRow[]): AIExtractedProductRow[] {
  const seenKeys = new Set<string>();
  const unique: AIExtractedProductRow[] = [];

  for (const row of rows) {
    const cleanName = row.name.trim().replace(/\s+/g, ' ');
    if (!cleanName || SUMMARY_LINE_PATTERN.test(cleanName)) continue;

    const dedupKey = `${cleanName.toLowerCase()}|${row.costPrice.toFixed(2)}|${row.salePrice.toFixed(2)}|${row.unit}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);
    unique.push({ ...row, name: cleanName.slice(0, 195) });
  }

  return unique;
}

function sanitizeEntityRow(raw: Record<string, unknown>, index: number): AIExtractedEntityRow {
  const name = String(raw.name ?? '').trim() || `Party ${index + 1}`;
  const phone = String(raw.phone ?? '').trim();
  const typeRaw = String(raw.type ?? 'customer').trim().toLowerCase();
  const type: 'customer' | 'supplier' = typeRaw === 'supplier' ? 'supplier' : 'customer';
  const openingBalance = roundMoney(Math.max(0, Number(raw.openingBalance) || 0));
  return { name, phone, type, openingBalance };
}

function sanitizePurchaseItemRow(
  raw: Record<string, unknown>,
  index: number
): AIExtractedPurchaseItemRow {
  const productName = String(raw.productName ?? '').trim() || `Purchase Line ${index + 1}`;
  const quantity = Math.max(0.01, Number(raw.quantity) || 1);
  let unitCost = roundMoney(Math.max(0, Number(raw.unitCost) || 0));
  let totalCost = roundMoney(Math.max(0, Number(raw.totalCost) || 0));
  if (unitCost === 0 && totalCost > 0) {
    unitCost = roundMoney(totalCost / quantity);
  } else if (totalCost === 0 && unitCost > 0) {
    totalCost = roundMoney(unitCost * quantity);
  }
  return { productName, quantity, unitCost, totalCost };
}

export interface ExtractBulkImportParams {
  mode: AIBulkImportMode;
  inputType: AIBulkInputType;
  textContent?: string;
  fileBase64?: string;
  fileMimeType?: string;
  apiKey: string;
  model: AIModelId;
  existingCategories?: string[];
  existingBarcodes?: string[];
  onProgress?: (info: { currentChunk: number; totalChunks: number; status: string }) => void;
}

export type ExtractBulkImportResult<T> =
  | { ok: true; rows: T[]; chunksProcessed: number }
  | { ok: false; error: string; status?: number };

export async function extractBulkImportWithAI(
  params: ExtractBulkImportParams & { mode: 'products' }
): Promise<ExtractBulkImportResult<AIExtractedProductRow>>;
export async function extractBulkImportWithAI(
  params: ExtractBulkImportParams & { mode: 'entities' }
): Promise<ExtractBulkImportResult<AIExtractedEntityRow>>;
export async function extractBulkImportWithAI(
  params: ExtractBulkImportParams & { mode: 'purchaseItems' }
): Promise<ExtractBulkImportResult<AIExtractedPurchaseItemRow>>;
export async function extractBulkImportWithAI(
  params: ExtractBulkImportParams
): Promise<
  ExtractBulkImportResult<
    AIExtractedProductRow | AIExtractedEntityRow | AIExtractedPurchaseItemRow
  >
> {
  const instruction = buildInstructionPrompt(params.mode, params.existingCategories ?? []);
  const schema = getSchemaForMode(params.mode);
  const rawItems: Array<Record<string, unknown>> = [];
  let chunksProcessed = 0;

  if (params.inputType === 'file') {
    if (!params.fileBase64 || !params.fileMimeType) {
      return { ok: false, error: 'Please upload a valid image (JPG/PNG/WEBP) or PDF file.' };
    }
    params.onProgress?.({
      currentChunk: 1,
      totalChunks: 1,
      status: `Analyzing uploaded document with ${AI_DISPLAY_NAME}...`,
    });

    const res = await callAIContentEndpoint({
      apiKey: params.apiKey,
      model: params.model,
      responseSchema: schema,
      parts: [
        { text: instruction },
        {
          inlineData: {
            mimeType: params.fileMimeType,
            data: params.fileBase64,
          },
        },
      ],
    });
    if (!res.ok) {
      return { ok: false, error: res.error, status: res.status };
    }
    try {
      const parsed = parseJsonResponseText(res.text) as { items?: Array<Record<string, unknown>> };
      if (Array.isArray(parsed?.items)) {
        rawItems.push(...parsed.items);
      }
      chunksProcessed = 1;
    } catch {
      return {
        ok: false,
        error: `${AI_DISPLAY_NAME} could not parse structured rows from this document. No credits were deducted.`,
      };
    }
  } else {
    const text = (params.textContent ?? '').trim();
    if (!text) {
      return { ok: false, error: 'Please provide CSV data or paste text before running extraction.' };
    }
    const chunks = chunkTextRows(text, params.inputType === 'csv', AI_MAX_ROWS_PER_CHUNK);
    if (chunks.length === 0) {
      return { ok: false, error: 'No non-empty rows found in the provided input.' };
    }

    for (let i = 0; i < chunks.length; i += 1) {
      if (i > 0) {
        params.onProgress?.({
          currentChunk: i + 1,
          totalChunks: chunks.length,
          status: `Waiting 2 seconds before chunk ${i + 1} of ${chunks.length}...`,
        });
        await sleep(AI_CHUNK_DELAY_MS);
      }

      params.onProgress?.({
        currentChunk: i + 1,
        totalChunks: chunks.length,
        status: `Extracting batch ${i + 1} of ${chunks.length} with ${AI_DISPLAY_NAME}...`,
      });

      const res = await callAIContentEndpoint({
        apiKey: params.apiKey,
        model: params.model,
        responseSchema: schema,
        parts: [
          {
            text: `${instruction}\n\nINPUT DATA (Batch ${i + 1}/${chunks.length}):\n${chunks[i]}`,
          },
        ],
      });

      if (!res.ok) {
        return { ok: false, error: res.error, status: res.status };
      }

      try {
        const parsed = parseJsonResponseText(res.text) as { items?: Array<Record<string, unknown>> };
        if (Array.isArray(parsed?.items)) {
          rawItems.push(...parsed.items);
        }
        chunksProcessed += 1;
      } catch {
        return {
          ok: false,
          error: `${AI_DISPLAY_NAME} returned invalid structured data on batch ${i + 1}. No credits were deducted.`,
        };
      }
    }
  }

  if (rawItems.length === 0) {
    return {
      ok: false,
      error: `${AI_DISPLAY_NAME} did not find any rows in the provided input. No credits were deducted.`,
    };
  }

  if (params.mode === 'products') {
    const usedBarcodes = new Set<string>(params.existingBarcodes ?? []);
    const defaultCategory = params.existingCategories?.[0] ?? 'Groceries';
    const sanitized = rawItems.map((item, idx) =>
      sanitizeProductRow(item, idx, usedBarcodes, defaultCategory)
    );
    const rows = deduplicateExtractedProducts(sanitized);
    return { ok: true, rows, chunksProcessed };
  }

  if (params.mode === 'entities') {
    const rows = rawItems.map((item, idx) => sanitizeEntityRow(item, idx));
    return { ok: true, rows, chunksProcessed };
  }

  const rows = rawItems.map((item, idx) => sanitizePurchaseItemRow(item, idx));
  return { ok: true, rows, chunksProcessed };
}

/**
 * Helper to convert a File object into base64 string (without data URL prefix).
 */
export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read uploaded file'));
    reader.readAsDataURL(file);
  });
}

// ============================================================================
// INTERACTIVE CHATBOT BULK PRODUCT IMPORT ENGINE
// ============================================================================
const PRODUCT_CHAT_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    assistantMessage: { type: 'STRING' },
    items: PRODUCT_RESPONSE_SCHEMA.properties.items,
  },
  required: ['assistantMessage', 'items'],
};

export interface AnalyzeProductChatParams {
  userMessage: string;
  fileBase64?: string;
  fileMimeType?: string;
  csvOrTextContent?: string;
  isCsv?: boolean;
  apiKey: string;
  model: AIModelId;
  existingCategories?: string[];
  existingBarcodes?: string[];
  onProgress?: (info: { currentChunk: number; totalChunks: number; status: string }) => void;
}

export type AnalyzeProductChatResult =
  | {
      ok: true;
      assistantMessage: string;
      rows: AIExtractedProductRow[];
      chunksProcessed: number;
    }
  | { ok: false; error: string; status?: number };

export async function analyzeProductImportChat(
  params: AnalyzeProductChatParams
): Promise<AnalyzeProductChatResult> {
  const basePrompt = buildInstructionPrompt('products', params.existingCategories ?? []);
  const trimmedMsg = params.userMessage.trim();
  const hasMedia = Boolean(params.fileBase64 && params.fileMimeType);
  const hasTextFile = Boolean(params.csvOrTextContent && params.csvOrTextContent.trim().length > 0);

  if (!trimmedMsg && !hasMedia && !hasTextFile) {
    return {
      ok: false,
      error: 'Please enter a message, paste product details, or attach a file before sending.',
    };
  }

  const chatSystemPrompt = [
    `You are ${AI_DISPLAY_NAME}, a helpful retail POS bulk product import assistant.`,
    'Analyze the user message and any attached supplier bill photo, PDF invoice, CSV table, or pasted wholesale price list.',
    'Follow every specific instruction from the user (for example: markup percentages, target category, default stock quantity, or unit overrides).',
    'Never mention "Gemini", "Google", or "LLM" in your assistantMessage.',
    'Return valid JSON matching {"assistantMessage": "...", "items": [...]}.',
    '- assistantMessage: A concise 1-3 sentence plain-language summary of what you extracted (count of items, pricing assumptions, or helpful next steps if no products were found).',
    '- items: Array of extracted products following all extraction rules below (return [] if the user only asked a question or no products were found).',
    '',
    basePrompt,
  ].join('\n');

  const rawItems: Array<Record<string, unknown>> = [];
  let assistantMessage = '';
  let chunksProcessed = 0;

  if (hasMedia && params.fileBase64 && params.fileMimeType) {
    params.onProgress?.({
      currentChunk: 1,
      totalChunks: 1,
      status: `Analyzing uploaded media with ${AI_DISPLAY_NAME}...`,
    });

    const userContext = trimmedMsg
      ? `USER INSTRUCTIONS:\n${trimmedMsg}`
      : 'USER INSTRUCTIONS:\nExtract all products from this uploaded image or PDF invoice.';

    const res = await callAIContentEndpoint({
      apiKey: params.apiKey,
      model: params.model,
      responseSchema: PRODUCT_CHAT_RESPONSE_SCHEMA,
      parts: [
        { text: `${chatSystemPrompt}\n\n${userContext}` },
        {
          inlineData: {
            mimeType: params.fileMimeType,
            data: params.fileBase64,
          },
        },
      ],
    });

    if (!res.ok) {
      return { ok: false, error: res.error, status: res.status };
    }

    try {
      const parsed = parseJsonResponseText(res.text) as {
        assistantMessage?: string;
        items?: Array<Record<string, unknown>>;
      };
      assistantMessage = String(parsed?.assistantMessage ?? '').trim();
      if (Array.isArray(parsed?.items)) {
        rawItems.push(...parsed.items);
      }
      chunksProcessed = 1;
    } catch {
      return {
        ok: false,
        error: `${AI_DISPLAY_NAME} could not parse structured products from this media. No credits were deducted.`,
      };
    }
  } else {
    const dataSource = hasTextFile ? (params.csvOrTextContent ?? '').trim() : trimmedMsg;
    const chunks = chunkTextRows(dataSource, Boolean(params.isCsv), AI_MAX_ROWS_PER_CHUNK);

    if (chunks.length === 0) {
      return { ok: false, error: 'No readable content found to analyze.' };
    }

    for (let i = 0; i < chunks.length; i += 1) {
      if (i > 0) {
        params.onProgress?.({
          currentChunk: i + 1,
          totalChunks: chunks.length,
          status: `Waiting 2 seconds before batch ${i + 1} of ${chunks.length}...`,
        });
        await sleep(AI_CHUNK_DELAY_MS);
      }

      params.onProgress?.({
        currentChunk: i + 1,
        totalChunks: chunks.length,
        status: `Analyzing batch ${i + 1} of ${chunks.length} with ${AI_DISPLAY_NAME}...`,
      });

      const userInstructionHeader =
        hasTextFile && trimmedMsg ? `USER INSTRUCTIONS:\n${trimmedMsg}\n\n` : '';
      const res = await callAIContentEndpoint({
        apiKey: params.apiKey,
        model: params.model,
        responseSchema: PRODUCT_CHAT_RESPONSE_SCHEMA,
        parts: [
          {
            text: `${chatSystemPrompt}\n\n${userInstructionHeader}INPUT DATA (Batch ${i + 1}/${chunks.length}):\n${chunks[i]}`,
          },
        ],
      });

      if (!res.ok) {
        return { ok: false, error: res.error, status: res.status };
      }

      try {
        const parsed = parseJsonResponseText(res.text) as {
          assistantMessage?: string;
          items?: Array<Record<string, unknown>>;
        };
        if (!assistantMessage && typeof parsed?.assistantMessage === 'string') {
          assistantMessage = parsed.assistantMessage.trim();
        }
        if (Array.isArray(parsed?.items)) {
          rawItems.push(...parsed.items);
        }
        chunksProcessed += 1;
      } catch {
        return {
          ok: false,
          error: `${AI_DISPLAY_NAME} returned invalid structured data on batch ${i + 1}. No credits were deducted.`,
        };
      }
    }
  }

  const usedBarcodes = new Set<string>(params.existingBarcodes ?? []);
  const defaultCategory = params.existingCategories?.[0] ?? 'Groceries';
  const sanitized = rawItems.map((item, idx) =>
    sanitizeProductRow(item, idx, usedBarcodes, defaultCategory)
  );
  const rows = deduplicateExtractedProducts(sanitized);

  const exactCountSummary =
    rows.length > 0
      ? `Extracted ${rows.length} distinct product${rows.length === 1 ? '' : 's'} with valid EAN-13 barcodes assigned where missing. Review or edit them in the staging list, then click Add Selected Products.`
      : 'No products were detected in that message. Try attaching a clearer bill photo, PDF, CSV file, or pasting item names with prices.';

  const sanitizedSummary =
    chunksProcessed > 1 || rows.length === 0
      ? exactCountSummary
      : assistantMessage
        ? `${assistantMessage.replace(/gemini/gi, AI_DISPLAY_NAME)} (${rows.length} product${rows.length === 1 ? '' : 's'} staged)`
        : exactCountSummary;

  return {
    ok: true,
    assistantMessage: sanitizedSummary,
    rows,
    chunksProcessed,
  };
}
