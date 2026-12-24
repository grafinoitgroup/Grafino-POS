import type {
  AIActionCreditCosts,
  AIActionType,
  AIAdvisorResponse,
  AIAgentAction,
  AIAgentPaymentMethod,
  AIConfig,
  AIModelId,
  AIQuotaHistoryEntry,
  ExpenseCategory,
  ExpensePaymentMethod,
  Product,
} from '../types/pos';
import { generateInternalEan13, isValidEan13, roundMoney } from './posEngine';

export const AI_DISPLAY_NAME = 'Grafino AI 2.0';
export const AI_MAX_ROWS_PER_CHUNK = 50;
export const AI_CHUNK_DELAY_MS = 2000;

export const DEFAULT_AI_ACTION_CREDITS: Record<AIActionType, number> = {
  chat_advisor: 1,
  expense_scan: 2,
  catalog_audit: 2,
  reorder_insights: 2,
  bulk_import: 5,
};

function clampActionCreditCost(value: unknown, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.min(5, Math.max(1, Math.floor(num)));
}

export function getAICreditCost(
  config?: Partial<AIConfig> | null,
  action: AIActionType = 'bulk_import'
): number {
  const overrides = config?.actionCredits;
  if (overrides && typeof overrides[action] === 'number' && overrides[action]! > 0) {
    return clampActionCreditCost(overrides[action], DEFAULT_AI_ACTION_CREDITS[action]);
  }
  if (action === 'bulk_import') {
    return clampActionCreditCost(config?.creditsPerAction, DEFAULT_AI_ACTION_CREDITS.bulk_import);
  }
  return DEFAULT_AI_ACTION_CREDITS[action];
}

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

  const rawActionCredits =
    raw.actionCredits && typeof raw.actionCredits === 'object' ? raw.actionCredits : undefined;
  let actionCredits: AIActionCreditCosts | undefined;
  if (rawActionCredits) {
    const cleaned: AIActionCreditCosts = {};
    (Object.keys(DEFAULT_AI_ACTION_CREDITS) as AIActionType[]).forEach((key) => {
      if (typeof rawActionCredits[key] === 'number' && rawActionCredits[key]! > 0) {
        cleaned[key] = clampActionCreditCost(rawActionCredits[key], DEFAULT_AI_ACTION_CREDITS[key]);
      }
    });
    if (Object.keys(cleaned).length > 0) {
      actionCredits = cleaned;
    }
  }

  return {
    enabled: Boolean(raw.enabled),
    aiDisplayName: AI_DISPLAY_NAME,
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey.trim() : '',
    model,
    allowOwnerOverride: Boolean(raw.allowOwnerOverride),
    monthlyCredits,
    usedCredits,
    creditsPerAction,
    ...(actionCredits ? { actionCredits } : {}),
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

export function getAIQuotaStatus(
  config?: Partial<AIConfig> | null,
  action: AIActionType = 'bulk_import'
): AIQuotaStatus {
  const cfg = normalizeAIConfig(config);
  const requiredCredits = getAICreditCost(cfg, action);
  const remainingCredits = Math.max(0, cfg.monthlyCredits - cfg.usedCredits);
  const remainingPercent =
    cfg.monthlyCredits > 0 ? Math.min(100, Math.round((remainingCredits / cfg.monthlyCredits) * 100)) : 0;
  const usedPercent =
    cfg.monthlyCredits > 0 ? Math.min(100, Math.round((cfg.usedCredits / cfg.monthlyCredits) * 100)) : 100;
  const canRunAction = remainingCredits >= requiredCredits;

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
    creditsPerAction: requiredCredits,
    remainingPercent,
    usedPercent,
    canRunAction,
    tone,
  };
}

export function isAIConfiguredAndEnabled(config?: Partial<AIConfig> | null): boolean {
  if (!config || !config.enabled) return false;
  return typeof config.apiKey === 'string' && config.apiKey.trim().length > 0;
}

export function resolveMediaMimeType(file: File): string | null {
  const mime = (file.type || '').trim().toLowerCase();
  const name = (file.name || '').trim().toLowerCase();
  if (mime === 'image/jpeg' || mime === 'image/jpg' || name.endsWith('.jpg') || name.endsWith('.jpeg')) {
    return 'image/jpeg';
  }
  if (mime === 'image/png' || name.endsWith('.png')) {
    return 'image/png';
  }
  if (mime === 'image/webp' || name.endsWith('.webp')) {
    return 'image/webp';
  }
  if (mime === 'application/pdf' || mime === 'application/x-pdf' || name.endsWith('.pdf')) {
    return 'application/pdf';
  }
  return null;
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
        ? `ALWAYS assign the closest matching store category from this exact list: ${existingCategories.join(', ')}. Only invent a new category name if none of those fit.`
        : 'Assign a clear retail category name (e.g. Groceries, Beverages, Dairy, Snacks, Household, Personal Care).';
    return [
      'Extract all retail/supermarket products from the provided supplier bill, price list, CSV, or text.',
      'Return valid JSON matching the exact schema under {"items": [...]}.',
      'Rules:',
      '- Extract ONLY the distinct products actually listed in the source. NEVER invent, repeat, or duplicate rows, and skip grand totals, subtotals, tax lines, invoice headers, and footers.',
      '- AUTO-CLEAN messy wholesale product names into clear, customer-friendly retail Title Case names with standardized units (e.g. "DLD OIL 1L" -> "Dalda Cooking Oil 1L", "TPL DND 900G" -> "Tapal Danedar Tea 900g", "SRF EXCL 1KG" -> "Surf Excel 1kg", "OLP MILK 1LTR" -> "Olpers Milk 1L", "LFTB SOAP 120G" -> "Lifebuoy Soap 120g"). Expand obvious brand/product abbreviations while preserving exact weights, volumes, flavors, and pack sizes.',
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
    return `${AI_DISPLAY_NAME} is busy right now. Please wait 5 seconds and try again (no credits were deducted).`;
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

const MISSING_API_KEY_MESSAGE =
  'Grafino AI 2.0 API key is missing. Please add your key in SuperAdmin or Settings.';

const RETRY_BACKOFF_MS = [1500, 3000] as const;

function getAlternateFlashModel(model: string): AIModelId {
  return model === 'gemini-3.5-flash-lite' ? 'gemini-3.8-flash' : 'gemini-3.5-flash-lite';
}

/**
 * Shared Gemini REST caller with automatic exponential backoff retries on HTTP 503/429
 * and 1 alternate Flash model fallback attempt when the primary model remains overloaded (503/429).
 */
async function fetchGeminiWithRetry(
  model: AIModelId | string,
  apiKey: string,
  payload: Record<string, unknown>
): Promise<{ response: Response } | { networkError: true }> {
  const cleanKey = apiKey.trim();
  const primaryModel = (model ?? 'gemini-3.5-flash-lite').trim() || 'gemini-3.5-flash-lite';
  const bodyJson = JSON.stringify(payload);

  const postToModel = (targetModel: string): Promise<Response> =>
    fetch(`https://generativelanguage.googleapis.com/v1beta/models/${targetModel}:generateContent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cleanKey,
      },
      body: bodyJson,
    });

  let lastResponse: Response | null = null;

  for (let attempt = 0; attempt <= RETRY_BACKOFF_MS.length; attempt += 1) {
    let response: Response;
    try {
      response = await postToModel(primaryModel);
    } catch {
      if (attempt < RETRY_BACKOFF_MS.length) {
        await sleep(RETRY_BACKOFF_MS[attempt]);
        continue;
      }
      return { networkError: true };
    }

    lastResponse = response;

    if (response.status !== 503 && response.status !== 429) {
      return { response };
    }

    if (attempt < RETRY_BACKOFF_MS.length) {
      await sleep(RETRY_BACKOFF_MS[attempt]);
    }
  }

  // If primary model is still returning 503 or 429 after retries, try 1 fallback attempt on the alternate Flash model
  if (lastResponse && (lastResponse.status === 503 || lastResponse.status === 429)) {
    const fallbackModel = getAlternateFlashModel(primaryModel);
    try {
      const fallbackResponse = await postToModel(fallbackModel);
      return { response: fallbackResponse };
    } catch {
      // Keep the primary 503/429 response so caller shows the clear busy/rate-limit message
      return { response: lastResponse };
    }
  }

  return lastResponse ? { response: lastResponse } : { networkError: true };
}

async function callAIContentEndpoint(params: {
  apiKey?: string;
  model: AIModelId;
  parts: Array<Record<string, unknown>>;
  responseSchema?: Record<string, unknown>;
  maxOutputTokens?: number;
}): Promise<{ ok: true; text: string } | { ok: false; status: number; error: string }> {
  const cleanKey = (params.apiKey ?? '').trim();
  if (!cleanKey) {
    return {
      ok: false,
      status: 401,
      error: MISSING_API_KEY_MESSAGE,
    };
  }

  const generationConfig: Record<string, unknown> = {
    temperature: 0.1,
  };
  if (params.responseSchema) {
    generationConfig.responseMimeType = 'application/json';
    generationConfig.responseSchema = params.responseSchema;
  }
  if (params.maxOutputTokens) {
    generationConfig.maxOutputTokens = params.maxOutputTokens;
  }

  const body = {
    contents: [{ parts: params.parts }],
    generationConfig,
  };

  const resolvedModel = (params.model ?? 'gemini-3.5-flash-lite').trim() || 'gemini-3.5-flash-lite';
  const fetchResult = await fetchGeminiWithRetry(resolvedModel, cleanKey, body);
  if ('networkError' in fetchResult) {
    return {
      ok: false,
      status: 0,
      error: `Unable to reach ${AI_DISPLAY_NAME}. Check your internet connection and try again. No credits were deducted.`,
    };
  }
  const response = fetchResult.response;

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
    const sanitizedDetail = detail.replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[redacted]');
    const effectiveStatus =
      response.status === 400 && /API_KEY_INVALID|API key not valid/i.test(sanitizedDetail)
        ? 403
        : response.status;
    return {
      ok: false,
      status: effectiveStatus,
      error: mapHttpErrorToFriendlyMessage(effectiveStatus, sanitizedDetail),
    };
  }

  try {
    const json = (await response.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{ text?: string }>;
        };
      }>;
    };
    const text = (json?.candidates?.[0]?.content?.parts ?? [])
      .map((part) => (typeof part?.text === 'string' ? part.text : ''))
      .join('')
      .trim();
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
    if (rows.length === 0) {
      return {
        ok: false,
        error: `${AI_DISPLAY_NAME} did not find any valid product rows in the provided input. No credits were deducted.`,
      };
    }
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
      const rawBase64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
      resolve(rawBase64.replace(/\s+/g, ''));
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

// ============================================================================
// AI EXPENSE BILL SCANNER (Image / PDF -> Pre-filled Expense Form)
// ============================================================================
const VALID_EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'employee_salary',
  'shop_rent',
  'godam_rent',
  'utilities',
  'maintenance',
  'transport',
  'misc',
  'other',
];

const VALID_EXPENSE_PAYMENT_METHODS: ExpensePaymentMethod[] = [
  'cash',
  'bank_transfer',
  'easypaisa_jazzcash',
  'cheque',
];

const EXPENSE_BILL_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    category: { type: 'STRING', enum: VALID_EXPENSE_CATEGORIES },
    title: { type: 'STRING' },
    amount: { type: 'NUMBER' },
    date: { type: 'STRING' },
    paymentMethod: { type: 'STRING', enum: VALID_EXPENSE_PAYMENT_METHODS },
    referenceNo: { type: 'STRING' },
    notes: { type: 'STRING' },
  },
  required: ['category', 'title', 'amount'],
};

export interface AIExtractedExpense {
  category: ExpenseCategory;
  title: string;
  amount: number;
  date: string;
  paymentMethod: ExpensePaymentMethod;
  referenceNo: string;
  notes: string;
}

export type ExtractExpenseFromImageResult =
  | { ok: true; expense: AIExtractedExpense; creditsRequired: number }
  | { ok: false; error: string; status?: number };

export async function extractExpenseFromImage(
  base64: string,
  mimeType: string,
  aiConfig: Partial<AIConfig>
): Promise<ExtractExpenseFromImageResult> {
  const cfg = normalizeAIConfig(aiConfig);
  const creditsRequired = getAICreditCost(cfg, 'expense_scan');
  const quota = getAIQuotaStatus(cfg, 'expense_scan');

  if (!cfg.enabled) {
    return {
      ok: false,
      status: 401,
      error: `${AI_DISPLAY_NAME} is not enabled for this shop. Please contact your POS Administrator.`,
    };
  }
  if (!cfg.apiKey.trim()) {
    return {
      ok: false,
      status: 401,
      error: MISSING_API_KEY_MESSAGE,
    };
  }

  if (quota.remainingCredits < creditsRequired) {
    return {
      ok: false,
      status: 402,
      error: `Insufficient ${AI_DISPLAY_NAME} credits. Scanning an expense bill requires ${creditsRequired} credits (${quota.remainingCredits} remaining).`,
    };
  }

  const cleanBase64 = (base64 ?? '').trim();
  const cleanMime = (mimeType ?? '').trim();
  if (!cleanBase64 || !cleanMime) {
    return {
      ok: false,
      status: 400,
      error: 'Please upload a valid expense bill image (JPG/PNG/WEBP) or PDF file.',
    };
  }

  const prompt = [
    'Read this retail shop expense bill, utility bill, rent receipt, salary slip, transport voucher, or maintenance invoice.',
    'Extract the single total expense entry as JSON matching the exact schema.',
    'Rules:',
    `- category must be one of: ${VALID_EXPENSE_CATEGORIES.join(', ')}. Map electricity/gas/water/internet bills (e.g., LESCO, K-Electric, SNGPL, PTCL) to "utilities", shop rent to "shop_rent", warehouse/godown rent to "godam_rent", salaries/wages to "employee_salary", repairs/electrician/plumber to "maintenance", delivery/loading/fuel/rickshaw to "transport", tea/food/office supplies to "misc", otherwise "other".`,
    '- title: concise, clear description (e.g., "Electricity Bill - LESCO (Dec 2026)", "Main Shop Rent", "Generator Fuel & Repair").',
    '- amount: final payable total in PKR as a positive number (strip "Rs.", "PKR", commas). If both before-due-date and after-due-date totals appear, prefer the payable/due amount shown prominently.',
    '- date: bill or payment date in "YYYY-MM-DD" format if readable, otherwise "".',
    `- paymentMethod: one of ${VALID_EXPENSE_PAYMENT_METHODS.join(', ')} (infer from slip if mentioned, otherwise "cash").`,
    '- referenceNo: bill number, consumer/reference number, or receipt/slip number if visible, otherwise "".',
    '- notes: concise extra details (vendor name, meter reading, billing month, or address) if visible, otherwise "".',
  ].join('\n');

  const res = await callAIContentEndpoint({
    apiKey: cfg.apiKey,
    model: cfg.model,
    responseSchema: EXPENSE_BILL_RESPONSE_SCHEMA,
    parts: [
      { text: prompt },
      {
        inlineData: {
          mimeType: cleanMime,
          data: cleanBase64,
        },
      },
    ],
  });

  if (!res.ok) {
    return { ok: false, error: res.error, status: res.status };
  }

  try {
    const parsed = parseJsonResponseText(res.text) as Record<string, unknown>;
    const rawCat = String(parsed?.category ?? '').trim() as ExpenseCategory;
    const category: ExpenseCategory = VALID_EXPENSE_CATEGORIES.includes(rawCat) ? rawCat : 'other';
    const rawPm = String(parsed?.paymentMethod ?? '').trim() as ExpensePaymentMethod;
    const paymentMethod: ExpensePaymentMethod = VALID_EXPENSE_PAYMENT_METHODS.includes(rawPm)
      ? rawPm
      : 'cash';
    const title = String(parsed?.title ?? '').trim().replace(/\s+/g, ' ').slice(0, 140);
    const amount = roundMoney(Math.max(0, Number(parsed?.amount) || 0));
    const rawDate = String(parsed?.date ?? '').trim();
    const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : '';
    const referenceNo = String(parsed?.referenceNo ?? '').trim().slice(0, 80);
    const notes = String(parsed?.notes ?? '').trim().slice(0, 400);

    if (!title || amount <= 0) {
      return {
        ok: false,
        error: `${AI_DISPLAY_NAME} could not detect a valid expense title and amount on this bill. No credits were deducted.`,
      };
    }

    return {
      ok: true,
      creditsRequired,
      expense: {
        category,
        title,
        amount,
        date,
        paymentMethod,
        referenceNo,
        notes,
      },
    };
  } catch {
    return {
      ok: false,
      error: `${AI_DISPLAY_NAME} could not parse structured expense details from this bill. No credits were deducted.`,
    };
  }
}

// ============================================================================
// GRAFINO AI 2.0 BUSINESS ADVISOR (CHAT, REORDER/DEAD STOCK, CATALOG HEALTH)
// ============================================================================
function scrubAIBrandLeaks(text: string): string {
  return text
    .replace(/\bgoogle\s+gemini\b/gi, AI_DISPLAY_NAME)
    .replace(/\bgemini\b/gi, AI_DISPLAY_NAME)
    .replace(/\blarge language model\b/gi, 'assistant')
    .replace(/\bLLM\b/g, AI_DISPLAY_NAME);
}

const ADVISOR_AGENT_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    reply: { type: 'STRING' },
    actionType: {
      type: 'STRING',
      enum: [
        'NONE',
        'ADD_EXPENSE',
        'UPDATE_PRODUCT_PRICE',
        'CREATE_DISCOUNT_PROMO',
        'SEND_UDHAR_WHATSAPP',
        'RECEIVE_UDHAR_PAYMENT',
        'SEND_SUPPLIER_WHATSAPP_ORDER',
        'ADJUST_PRODUCT_STOCK',
        'CREATE_COMBO_PRODUCT',
      ],
    },
    addExpense: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING' },
        category: { type: 'STRING', enum: VALID_EXPENSE_CATEGORIES },
        amount: { type: 'NUMBER' },
        paymentMethod: { type: 'STRING', enum: ['cash', 'bank', 'mobile'] },
        date: { type: 'STRING' },
        notes: { type: 'STRING' },
      },
    },
    updateProductPrice: {
      type: 'OBJECT',
      properties: {
        productId: { type: 'STRING' },
        productName: { type: 'STRING' },
        newSalePrice: { type: 'NUMBER' },
        reason: { type: 'STRING' },
      },
    },
    createDiscountPromo: {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING' },
        discountPercent: { type: 'NUMBER' },
        productIds: {
          type: 'ARRAY',
          items: { type: 'STRING' },
        },
        reason: { type: 'STRING' },
      },
    },
    sendUdharWhatsapp: {
      type: 'OBJECT',
      properties: {
        customerId: { type: 'STRING' },
        customerName: { type: 'STRING' },
        phone: { type: 'STRING' },
        balance: { type: 'NUMBER' },
        message: { type: 'STRING' },
      },
    },
    receiveUdharPayment: {
      type: 'OBJECT',
      properties: {
        customerId: { type: 'STRING' },
        customerName: { type: 'STRING' },
        amount: { type: 'NUMBER' },
        paymentMethod: { type: 'STRING', enum: ['cash', 'bank', 'mobile'] },
        notes: { type: 'STRING' },
      },
    },
    sendSupplierWhatsappOrder: {
      type: 'OBJECT',
      properties: {
        supplierId: { type: 'STRING' },
        supplierName: { type: 'STRING' },
        phone: { type: 'STRING' },
        items: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              productName: { type: 'STRING' },
              qty: { type: 'NUMBER' },
            },
          },
        },
        message: { type: 'STRING' },
      },
    },
    adjustProductStock: {
      type: 'OBJECT',
      properties: {
        productId: { type: 'STRING' },
        productName: { type: 'STRING' },
        delta: { type: 'NUMBER' },
        reason: { type: 'STRING' },
      },
    },
    createComboProduct: {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING' },
        salePrice: { type: 'NUMBER' },
        items: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              productId: { type: 'STRING' },
              productName: { type: 'STRING' },
              qty: { type: 'NUMBER' },
            },
          },
        },
      },
    },
  },
  required: ['reply', 'actionType'],
};

function parseFlexibleNumber(value: unknown): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === 'string') {
    const cleaned = value
      .replace(/(?:rs\.?|pkr|%)/gi, '')
      .replace(/,/g, '')
      .trim();
    if (!cleaned) return 0;
    const direct = Number(cleaned);
    if (Number.isFinite(direct)) return direct;
    const match = cleaned.match(/-?\d+(?:\.\d+)?/);
    if (match) {
      const extracted = Number(match[0]);
      if (Number.isFinite(extracted)) return extracted;
    }
  }
  return 0;
}

function parseDiscountValue(value: unknown): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : NaN;
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/,/g, '').trim();
    if (!cleaned) return NaN;
    const withoutPercent = cleaned.replace(/%|percent\b/gi, '').trim();
    const direct = parseFloat(withoutPercent);
    if (Number.isFinite(direct)) return direct;
    const match = cleaned.match(/\d+(?:\.\d+)?/);
    if (match) {
      const extracted = parseFloat(match[0]);
      if (Number.isFinite(extracted)) return extracted;
    }
  }
  return NaN;
}

function extractFirstPercentFromText(text: string): number {
  if (!text) return NaN;
  const regex = /(\d+(?:\.\d+)?)\s*(?:%|percent\b)/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const num = parseFloat(match[1]);
    if (Number.isFinite(num) && num >= 1 && num <= 90) {
      return num;
    }
  }
  return NaN;
}

function sanitizeAgentAction(
  parsed: Record<string, unknown>,
  shopSummaryObj: Record<string, unknown> | null,
  userPrompt = '',
  aiReply = ''
): { action: AIAgentAction | null; rejectedNote?: string } {
  // Accept either flat schema ({ actionType, addExpense, ... }) or direct { proposedAction }
  const direct =
    parsed.proposedAction && typeof parsed.proposedAction === 'object'
      ? (parsed.proposedAction as Record<string, unknown>)
      : null;

  const actionType = String(direct?.type ?? parsed.actionType ?? 'NONE')
    .trim()
    .toUpperCase();

  if (!actionType || actionType === 'NONE' || actionType === 'NULL') {
    return { action: null };
  }

  const productList = Array.isArray(shopSummaryObj?.products)
    ? (shopSummaryObj!.products as Array<Record<string, unknown>>)
    : [];
  const productById = new Map(
    productList
      .filter((p) => typeof p?.id === 'string' && p.id.trim().length > 0)
      .map((p) => [String(p.id).trim(), p])
  );

  const customerList = Array.isArray(shopSummaryObj?.customersWithUdhar)
    ? (shopSummaryObj!.customersWithUdhar as Array<Record<string, unknown>>)
    : [];
  const customerById = new Map(
    customerList
      .filter((c) => typeof c?.id === 'string' && c.id.trim().length > 0)
      .map((c) => [String(c.id).trim(), c])
  );

  const supplierList = Array.isArray(shopSummaryObj?.suppliers)
    ? (shopSummaryObj!.suppliers as Array<Record<string, unknown>>)
    : [];
  const supplierById = new Map(
    supplierList
      .filter((s) => typeof s?.id === 'string' && s.id.trim().length > 0)
      .map((s) => [String(s.id).trim(), s])
  );

  if (actionType === 'ADD_EXPENSE') {
    const raw = (direct?.payload ?? parsed.addExpense) as Record<string, unknown> | undefined;
    if (!raw || typeof raw !== 'object') return { action: null };
    const title = String(raw.title ?? raw.name ?? raw.description ?? '').trim().slice(0, 140);
    const amount = roundMoney(Math.max(0, parseFlexibleNumber(raw.amount)));
    if (!title || amount <= 0) {
      return {
        action: null,
        rejectedNote: 'Expense title and a positive PKR amount are required.',
      };
    }
    const rawCat = String(raw.category ?? 'other').trim().toLowerCase() as ExpenseCategory;
    const category = VALID_EXPENSE_CATEGORIES.includes(rawCat) ? rawCat : 'other';
    const rawPm = String(raw.paymentMethod ?? 'cash').trim().toLowerCase();
    const paymentMethod: AIAgentPaymentMethod =
      rawPm === 'bank' || rawPm === 'bank_transfer'
        ? 'bank'
        : rawPm === 'mobile' || rawPm === 'easypaisa_jazzcash'
        ? 'mobile'
        : 'cash';
    const rawDate = String(raw.date ?? '').trim();
    const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : undefined;
    const notes = String(raw.notes ?? '').trim().slice(0, 300) || undefined;
    return {
      action: {
        type: 'ADD_EXPENSE',
        payload: { title, category, amount, paymentMethod, date, notes },
      },
    };
  }

  if (actionType === 'UPDATE_PRODUCT_PRICE') {
    const raw = (direct?.payload ?? parsed.updateProductPrice) as Record<string, unknown> | undefined;
    if (!raw || typeof raw !== 'object') return { action: null };
    const productId = String(raw.productId ?? '').trim();
    const newSalePrice = roundMoney(
      Math.max(0, parseFlexibleNumber(raw.newSalePrice ?? raw.salePrice ?? raw.price))
    );
    const matched = productById.get(productId);
    if (!matched || newSalePrice <= 0) {
      return {
        action: null,
        rejectedNote: !matched
          ? 'Could not match that product in your store catalog.'
          : 'New sale price must be greater than 0.',
      };
    }
    const productName = String(matched.name ?? raw.productName ?? productId).trim();
    const reason = scrubAIBrandLeaks(String(raw.reason ?? '').trim().slice(0, 200)) || undefined;
    return {
      action: {
        type: 'UPDATE_PRODUCT_PRICE',
        payload: { productId, productName, newSalePrice, reason },
      },
    };
  }

  if (actionType === 'CREATE_DISCOUNT_PROMO') {
    const maybeRaw = (direct?.payload ?? parsed.createDiscountPromo) as unknown;
    const raw: Record<string, unknown> =
      maybeRaw && typeof maybeRaw === 'object' ? (maybeRaw as Record<string, unknown>) : {};
    const rawDiscount =
      raw.discountPercent ??
      raw.discount ??
      raw.percentage ??
      raw.percent ??
      raw.rate ??
      raw.value;
    let parsedDiscount = parseDiscountValue(rawDiscount);
    if (!Number.isFinite(parsedDiscount) || parsedDiscount < 1 || parsedDiscount > 90) {
      parsedDiscount = extractFirstPercentFromText(userPrompt);
    }
    if (!Number.isFinite(parsedDiscount) || parsedDiscount < 1 || parsedDiscount > 90) {
      parsedDiscount = extractFirstPercentFromText(aiReply);
    }
    const discountPercent = Number.isFinite(parsedDiscount) ? roundMoney(parsedDiscount) : NaN;
    if (!Number.isFinite(discountPercent) || discountPercent < 1 || discountPercent > 90) {
      return {
        action: null,
        rejectedNote: 'A valid discount percentage between 1% and 90% is required.',
      };
    }
    const rawIds = Array.isArray(raw.productIds)
      ? raw.productIds.map((id) => String(id ?? '').trim()).filter(Boolean)
      : [];
    const validProductIds = rawIds.filter((id) => productById.has(id));
    const providedName = String(raw.name ?? raw.title ?? raw.promoName ?? '').trim();
    const defaultName = `${discountPercent}% Auto Discount Promo`;
    const name = (providedName || defaultName).slice(0, 100);
    const reason = scrubAIBrandLeaks(String(raw.reason ?? '').trim().slice(0, 200)) || undefined;
    return {
      action: {
        type: 'CREATE_DISCOUNT_PROMO',
        payload: {
          name,
          discountPercent,
          ...(validProductIds.length > 0 ? { productIds: validProductIds } : {}),
          reason,
        },
      },
    };
  }

  if (actionType === 'SEND_UDHAR_WHATSAPP') {
    const raw = (direct?.payload ?? parsed.sendUdharWhatsapp) as Record<string, unknown> | undefined;
    if (!raw || typeof raw !== 'object') return { action: null };
    const customerId = String(raw.customerId ?? '').trim();
    const matched = customerById.get(customerId);
    if (!matched) {
      return {
        action: null,
        rejectedNote: 'Could not find a matching customer with an Udhar balance.',
      };
    }
    const customerName = String(matched.name ?? raw.customerName ?? 'Customer').trim();
    const phone = String(matched.phone ?? raw.phone ?? '').trim();
    const balance = roundMoney(Math.max(0, parseFlexibleNumber(matched.balance ?? raw.balance)));
    const message = scrubAIBrandLeaks(
      String(raw.message ?? '').trim().slice(0, 800) ||
        `Assalam-o-Alaikum ${customerName}, aap ka pending Udhar balance Rs. ${balance.toLocaleString()} hai. Meherbani kar ke jald ada kar dein. Shukriya!`
    );
    return {
      action: {
        type: 'SEND_UDHAR_WHATSAPP',
        payload: { customerId, customerName, phone, balance, message },
      },
    };
  }

  if (actionType === 'RECEIVE_UDHAR_PAYMENT') {
    const raw = (direct?.payload ?? parsed.receiveUdharPayment) as
      | Record<string, unknown>
      | undefined;
    if (!raw || typeof raw !== 'object') return { action: null };
    const customerId = String(raw.customerId ?? '').trim();
    const matched = customerById.get(customerId);
    if (!matched) {
      return {
        action: null,
        rejectedNote: 'Could not find a matching customer with an Udhar balance.',
      };
    }
    const amount = roundMoney(Math.max(0, parseFlexibleNumber(raw.amount)));
    if (amount <= 0) {
      return {
        action: null,
        rejectedNote: 'A positive PKR payment amount is required.',
      };
    }
    const customerName = String(matched.name ?? raw.customerName ?? 'Customer').trim();
    const rawPm = String(raw.paymentMethod ?? 'cash').trim().toLowerCase();
    const paymentMethod: AIAgentPaymentMethod =
      rawPm === 'bank' || rawPm === 'bank_transfer' || rawPm === 'card'
        ? 'bank'
        : rawPm === 'mobile' || rawPm === 'easypaisa_jazzcash' || rawPm === 'easypaisa' || rawPm === 'jazzcash'
        ? 'mobile'
        : 'cash';
    const notes = String(raw.notes ?? '').trim().slice(0, 300) || undefined;
    return {
      action: {
        type: 'RECEIVE_UDHAR_PAYMENT',
        payload: { customerId, customerName, amount, paymentMethod, notes },
      },
    };
  }

  if (actionType === 'SEND_SUPPLIER_WHATSAPP_ORDER') {
    const raw = (direct?.payload ?? parsed.sendSupplierWhatsappOrder) as
      | Record<string, unknown>
      | undefined;
    if (!raw || typeof raw !== 'object') return { action: null };
    const supplierId = String(raw.supplierId ?? '').trim();
    const matched = supplierById.get(supplierId);
    if (!matched) {
      return {
        action: null,
        rejectedNote: 'Could not find a matching supplier in your store list.',
      };
    }
    const supplierName = String(matched.name ?? raw.supplierName ?? 'Supplier').trim();
    const phone = String(matched.phone ?? raw.phone ?? '').trim();
    const rawItems = Array.isArray(raw.items) ? raw.items : [];
    const items: Array<{ productName: string; qty: number }> = [];
    for (const item of rawItems) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const productName = String(obj.productName ?? obj.name ?? '').trim().slice(0, 120);
      const qty = roundMoney(Math.max(0, parseFlexibleNumber(obj.qty ?? obj.quantity)));
      if (productName && qty > 0) {
        items.push({ productName, qty });
      }
    }
    const defaultItemLines =
      items.length > 0
        ? items.map((i) => `- ${i.productName}: ${i.qty}`).join('\n')
        : '- Please share availability and rates for low-stock items.';
    const message = scrubAIBrandLeaks(
      String(raw.message ?? '').trim().slice(0, 1000) ||
        `Assalam-o-Alaikum ${supplierName}, baraye meherbani darj zail maal bhijwa dein:\n${defaultItemLines}\nShukriya!`
    );
    return {
      action: {
        type: 'SEND_SUPPLIER_WHATSAPP_ORDER',
        payload: { supplierId, supplierName, phone, items, message },
      },
    };
  }

  if (actionType === 'ADJUST_PRODUCT_STOCK') {
    const raw = (direct?.payload ?? parsed.adjustProductStock) as
      | Record<string, unknown>
      | undefined;
    if (!raw || typeof raw !== 'object') return { action: null };
    const productId = String(raw.productId ?? '').trim();
    const matched = productById.get(productId);
    if (!matched) {
      return {
        action: null,
        rejectedNote: 'Could not match that product in your store catalog.',
      };
    }
    const delta = parseFlexibleNumber(raw.delta ?? raw.quantity ?? raw.qty);
    if (!Number.isFinite(delta) || delta === 0) {
      return {
        action: null,
        rejectedNote: 'A non-zero stock adjustment quantity (e.g. -3 or +5) is required.',
      };
    }
    const productName = String(matched.name ?? raw.productName ?? productId).trim();
    const reason =
      scrubAIBrandLeaks(String(raw.reason ?? '').trim().slice(0, 200)) ||
      (delta < 0 ? 'Damaged / expired / lost stock' : 'Stock-in adjustment');
    return {
      action: {
        type: 'ADJUST_PRODUCT_STOCK',
        payload: { productId, productName, delta, reason },
      },
    };
  }

  if (actionType === 'CREATE_COMBO_PRODUCT') {
    const raw = (direct?.payload ?? parsed.createComboProduct) as
      | Record<string, unknown>
      | undefined;
    if (!raw || typeof raw !== 'object') return { action: null };
    const name = String(raw.name ?? raw.title ?? '').trim().slice(0, 120);
    const salePrice = roundMoney(
      Math.max(0, parseFlexibleNumber(raw.salePrice ?? raw.price))
    );
    const rawItems = Array.isArray(raw.items) ? raw.items : [];
    const items: Array<{ productId: string; productName: string; qty: number }> = [];
    for (const item of rawItems) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const productId = String(obj.productId ?? '').trim();
      const matched = productById.get(productId);
      const qty = Math.max(0, parseFlexibleNumber(obj.qty ?? obj.quantity ?? 1));
      if (matched && qty > 0) {
        items.push({
          productId,
          productName: String(matched.name ?? obj.productName ?? productId).trim(),
          qty,
        });
      }
    }
    if (!name || salePrice <= 0 || items.length === 0) {
      return {
        action: null,
        rejectedNote:
          'Combo name, positive sale price, and at least 1 valid product from your catalog are required.',
      };
    }
    return {
      action: {
        type: 'CREATE_COMBO_PRODUCT',
        payload: { name, salePrice, items },
      },
    };
  }

  return { action: null };
}

export type AskGrafinoAdvisorResult =
  | {
      ok: true;
      answer: string;
      proposedAction: AIAgentAction | null;
      creditsRequired: number;
    }
  | { ok: false; error: string; status?: number };

export async function askGrafinoBusinessAdvisor(
  question: string,
  shopSummaryJson: Record<string, unknown> | string,
  aiConfig: Partial<AIConfig>
): Promise<AskGrafinoAdvisorResult> {
  const cfg = normalizeAIConfig(aiConfig);
  const baseCost = getAICreditCost(cfg, 'chat_advisor');
  const quota = getAIQuotaStatus(cfg, 'chat_advisor');

  if (!cfg.enabled) {
    return {
      ok: false,
      status: 401,
      error: `${AI_DISPLAY_NAME} is not enabled for this shop. Please contact your POS Administrator.`,
    };
  }
  if (!cfg.apiKey.trim()) {
    return {
      ok: false,
      status: 401,
      error: MISSING_API_KEY_MESSAGE,
    };
  }

  if (quota.remainingCredits < baseCost) {
    return {
      ok: false,
      status: 402,
      error: `Insufficient ${AI_DISPLAY_NAME} credits. Business Advisor Chat requires ${baseCost} credit (${quota.remainingCredits} remaining).`,
    };
  }

  const cleanQuestion = question.trim();
  if (!cleanQuestion) {
    return {
      ok: false,
      status: 400,
      error: 'Please type a question before sending.',
    };
  }

  let summaryObj: Record<string, unknown> | null = null;
  let summaryStr = '';
  if (typeof shopSummaryJson === 'string') {
    summaryStr = shopSummaryJson;
    try {
      const maybeObj = JSON.parse(shopSummaryJson);
      if (maybeObj && typeof maybeObj === 'object') {
        summaryObj = maybeObj as Record<string, unknown>;
      }
    } catch {
      summaryObj = null;
    }
  } else {
    summaryObj = shopSummaryJson;
    summaryStr = JSON.stringify(shopSummaryJson);
  }

  const prompt = [
    `You are ${AI_DISPLAY_NAME}, a safe retail POS Business Advisor & Action Agent for Pakistani shopkeepers.`,
    'Return ONLY valid JSON matching the exact schema.',
    'Language & Style:',
    '- Match the user\'s language! Reply in clear Roman Urdu if asked in Roman Urdu, Urdu script if asked in Urdu, or English if asked in English.',
    '- Keep "reply" concise, practical, and accurate using exact PKR numbers from the JSON.',
    '- NEVER mention Google, Gemini, AI model names, or LLM. Refer to yourself only as Grafino AI 2.0.',
    '',
    'Action Rules:',
    '- If the user is ONLY asking a question (profit, sales, top items, udhar summary, stock check), set actionType to "NONE".',
    '- If the user asks you to PERFORM a POS task, set actionType and fill the matching object:',
    '  1) ADD_EXPENSE -> fill "addExpense": { title, category (employee_salary|shop_rent|godam_rent|utilities|maintenance|transport|misc|other), amount, paymentMethod (cash|bank|mobile), date (YYYY-MM-DD or ""), notes }.',
    '  2) UPDATE_PRODUCT_PRICE -> fill "updateProductPrice": { productId, productName, newSalePrice, reason }. MUST use exact "id" from JSON "products" array.',
    '  3) CREATE_DISCOUNT_PROMO -> fill "createDiscountPromo": { name, discountPercent (1-90), productIds (array of exact "id" from JSON "products" or deadStockSample; omit/empty for store-wide), reason }.',
    '  4) SEND_UDHAR_WHATSAPP -> fill "sendUdharWhatsapp": { customerId, customerName, phone, balance, message }. MUST use exact "id" from JSON "customersWithUdhar" array. Write a polite reminder message in Roman Urdu.',
    '  5) RECEIVE_UDHAR_PAYMENT -> fill "receiveUdharPayment": { customerId, customerName, amount, paymentMethod (cash|bank|mobile), notes }. MUST use exact "id" from JSON "customersWithUdhar" array. Example: "Ahmed ne 5000 udhar wapis de diya cash".',
    '  6) SEND_SUPPLIER_WHATSAPP_ORDER -> fill "sendSupplierWhatsappOrder": { supplierId, supplierName, phone, items: [{ productName, qty }], message }. MUST use exact "id" from JSON "suppliers" array, and pull low-stock items from JSON "lowStockProducts" when relevant. Write a polite Roman Urdu purchase order message. Example: "Low stock maal ka order Al-Noor Distributors ko bhej do".',
    '  7) ADJUST_PRODUCT_STOCK -> fill "adjustProductStock": { productId, productName, delta, reason }. MUST use exact "id" from JSON "products" array. Use negative delta for damaged/expired/lost stock (e.g., "Dalda 1L ke 3 packets phat gaye stock se minus kar do" -> delta: -3) and positive delta for stock-in.',
    '  8) CREATE_COMBO_PRODUCT -> fill "createComboProduct": { name, salePrice, items: [{ productId, productName, qty }] }. MUST use exact "id" from JSON "products" array for every component item. Example: "Tapal 900g aur Cheeni 1kg ka 1850 wala Ramadan Combo bana do".',
    '- NEVER invent fake product, customer, or supplier IDs. If the requested product, customer, or supplier is not found in the JSON, explain clearly in "reply" and set actionType to "NONE".',
    '- In "reply" when proposing an action, NEVER mention a "confirmation card" or clicking "Confirm & Execute". Briefly summarize the proposed action and ask the user to reply "Yes" (or "Haan") to confirm or "No" to cancel.',
    '',
    'LIVE SHOP SUMMARY JSON:',
    summaryStr.slice(0, 26000),
    '',
    `SHOPKEEPER MESSAGE: ${cleanQuestion}`,
  ].join('\n');

  const res = await callAIContentEndpoint({
    apiKey: cfg.apiKey,
    model: cfg.model,
    responseSchema: ADVISOR_AGENT_RESPONSE_SCHEMA,
    parts: [{ text: prompt }],
    maxOutputTokens: 1024,
  });

  if (!res.ok) {
    return { ok: false, error: res.error, status: res.status };
  }

  try {
    const parsed = parseJsonResponseText(res.text) as Record<string, unknown>;
    const rawReply = scrubAIBrandLeaks(String(parsed?.reply ?? '').trim());
    const { action, rejectedNote } = sanitizeAgentAction(
      parsed,
      summaryObj,
      cleanQuestion,
      rawReply
    );
    const advisorResponse: AIAdvisorResponse = {
      reply:
        rawReply ||
        (action
          ? 'Please type "Yes" to confirm this action or "No" to cancel.'
          : 'I could not prepare a response for that request. Please try rephrasing.'),
      proposedAction: action,
    };

    const answer = rejectedNote
      ? `${advisorResponse.reply}\n(${rejectedNote})`
      : advisorResponse.reply;

    const actionCost = action ? 2 : baseCost;
    const creditsRequired = Math.min(quota.remainingCredits, Math.max(1, actionCost));

    return {
      ok: true,
      answer,
      proposedAction: action,
      creditsRequired,
    };
  } catch {
    return {
      ok: false,
      error: `${AI_DISPLAY_NAME} returned an unreadable response. No credits were deducted.`,
    };
  }
}

// --- Smart Reorder & Dead-Stock Detector ---
export interface AIReorderAlert {
  productId: string;
  sku: string;
  name: string;
  currentStock: number;
  unit: string;
  suggestedOrderQty: number;
  urgency: 'high' | 'medium' | 'low';
  reason: string;
}

export interface AIDeadStockAlert {
  productId: string;
  sku: string;
  name: string;
  currentStock: number;
  unit: string;
  daysIdle: number;
  stockValue: number;
  clearanceTip: string;
}

export type RunAIReorderResult =
  | {
      ok: true;
      reorderAlerts: AIReorderAlert[];
      deadStockAlerts: AIDeadStockAlert[];
      summary: string;
      creditsRequired: number;
    }
  | { ok: false; error: string; status?: number };

const REORDER_DEAD_STOCK_SCHEMA = {
  type: 'OBJECT',
  properties: {
    summary: { type: 'STRING' },
    reorderAlerts: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          productId: { type: 'STRING' },
          sku: { type: 'STRING' },
          name: { type: 'STRING' },
          currentStock: { type: 'NUMBER' },
          unit: { type: 'STRING' },
          suggestedOrderQty: { type: 'NUMBER' },
          urgency: { type: 'STRING', enum: ['high', 'medium', 'low'] },
          reason: { type: 'STRING' },
        },
        required: ['name', 'currentStock', 'suggestedOrderQty', 'urgency', 'reason'],
      },
    },
    deadStockAlerts: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          productId: { type: 'STRING' },
          sku: { type: 'STRING' },
          name: { type: 'STRING' },
          currentStock: { type: 'NUMBER' },
          unit: { type: 'STRING' },
          daysIdle: { type: 'NUMBER' },
          stockValue: { type: 'NUMBER' },
          clearanceTip: { type: 'STRING' },
        },
        required: ['name', 'currentStock', 'daysIdle', 'clearanceTip'],
      },
    },
  },
  required: ['summary', 'reorderAlerts', 'deadStockAlerts'],
};

export async function runAIReorderAndDeadStock(
  inventorySummary: Array<Record<string, unknown>> | Record<string, unknown>,
  aiConfig: Partial<AIConfig>
): Promise<RunAIReorderResult> {
  const cfg = normalizeAIConfig(aiConfig);
  const creditsRequired = getAICreditCost(cfg, 'reorder_insights');
  const quota = getAIQuotaStatus(cfg, 'reorder_insights');

  if (!cfg.enabled) {
    return {
      ok: false,
      status: 401,
      error: `${AI_DISPLAY_NAME} is not enabled for this shop. Please contact your POS Administrator.`,
    };
  }
  if (!cfg.apiKey.trim()) {
    return {
      ok: false,
      status: 401,
      error: MISSING_API_KEY_MESSAGE,
    };
  }

  if (quota.remainingCredits < creditsRequired) {
    return {
      ok: false,
      status: 402,
      error: `Insufficient ${AI_DISPLAY_NAME} credits. Reorder & Dead-Stock Analysis requires ${creditsRequired} credits (${quota.remainingCredits} remaining).`,
    };
  }

  const prompt = [
    `You are ${AI_DISPLAY_NAME}, an inventory advisor for a retail supermarket/shop.`,
    'Analyze the inventory JSON below and return JSON matching the schema with two actionable lists:',
    '1. reorderAlerts: Fast-moving items that are out of stock or running low (currentStock <= minStock or low relative to soldLast30Days). Suggest realistic positive reorder quantity and short practical reason.',
    '2. deadStockAlerts: Items with currentStock > 0 and 0 sales in the last 45-60+ days (or marked idle). Provide a practical discount/bundle/clearance tip to recover cash.',
    'Rules:',
    '- Use ONLY products from the JSON. Never invent SKUs or fake products.',
    '- Keep reasons and clearance tips concise (1 short sentence).',
    '- NEVER mention Google, Gemini, or LLM.',
    '- If one list has no matching items, return an empty array for it.',
    '',
    'INVENTORY DATA:',
    JSON.stringify(inventorySummary).slice(0, 18000),
  ].join('\n');

  const res = await callAIContentEndpoint({
    apiKey: cfg.apiKey,
    model: cfg.model,
    responseSchema: REORDER_DEAD_STOCK_SCHEMA,
    parts: [{ text: prompt }],
  });

  if (!res.ok) {
    return { ok: false, error: res.error, status: res.status };
  }

  try {
    const parsed = parseJsonResponseText(res.text) as {
      summary?: string;
      reorderAlerts?: Array<Record<string, unknown>>;
      deadStockAlerts?: Array<Record<string, unknown>>;
    };
    const reorderAlerts: AIReorderAlert[] = Array.isArray(parsed?.reorderAlerts)
      ? parsed.reorderAlerts
          .map((item) => {
            const rawUrg = String(item?.urgency ?? 'medium').trim().toLowerCase();
            const urgency: AIReorderAlert['urgency'] =
              rawUrg === 'high' || rawUrg === 'low' ? rawUrg : 'medium';
            return {
              productId: String(item?.productId ?? '').trim(),
              sku: String(item?.sku ?? '').trim(),
              name: String(item?.name ?? '').trim(),
              currentStock: Math.max(0, Number(item?.currentStock) || 0),
              unit: String(item?.unit ?? 'pcs').trim() || 'pcs',
              suggestedOrderQty: Math.max(1, Math.round(Number(item?.suggestedOrderQty) || 1)),
              urgency,
              reason: scrubAIBrandLeaks(String(item?.reason ?? '').trim()),
            };
          })
          .filter((item) => item.name.length > 0)
      : [];

    const deadStockAlerts: AIDeadStockAlert[] = Array.isArray(parsed?.deadStockAlerts)
      ? parsed.deadStockAlerts
          .map((item) => ({
            productId: String(item?.productId ?? '').trim(),
            sku: String(item?.sku ?? '').trim(),
            name: String(item?.name ?? '').trim(),
            currentStock: Math.max(0, Number(item?.currentStock) || 0),
            unit: String(item?.unit ?? 'pcs').trim() || 'pcs',
            daysIdle: Math.max(0, Math.round(Number(item?.daysIdle) || 0)),
            stockValue: roundMoney(Math.max(0, Number(item?.stockValue) || 0)),
            clearanceTip: scrubAIBrandLeaks(String(item?.clearanceTip ?? '').trim()),
          }))
          .filter((item) => item.name.length > 0)
      : [];

    const summary = scrubAIBrandLeaks(
      String(parsed?.summary ?? '').trim() ||
        `Found ${reorderAlerts.length} reorder alert(s) and ${deadStockAlerts.length} dead-stock item(s).`
    );

    return {
      ok: true,
      reorderAlerts,
      deadStockAlerts,
      summary,
      creditsRequired,
    };
  } catch {
    return {
      ok: false,
      error: `${AI_DISPLAY_NAME} could not parse reorder insights. No credits were deducted.`,
    };
  }
}

// --- AI Catalog Health Check ---
export interface AILossMakingItem {
  productId: string;
  sku: string;
  name: string;
  costPrice: number;
  salePrice: number;
  issue: string;
  suggestion: string;
}

export interface AIDuplicateGroup {
  primaryName: string;
  duplicateNames: string[];
  reason: string;
  suggestion: string;
}

export interface AIMissingDataItem {
  productId: string;
  sku: string;
  name: string;
  missingFields: string[];
  suggestion: string;
}

export type RunAICatalogHealthResult =
  | {
      ok: true;
      lossMakingItems: AILossMakingItem[];
      duplicateGroups: AIDuplicateGroup[];
      missingDataItems: AIMissingDataItem[];
      summary: string;
      creditsRequired: number;
    }
  | { ok: false; error: string; status?: number };

const CATALOG_HEALTH_SCHEMA = {
  type: 'OBJECT',
  properties: {
    summary: { type: 'STRING' },
    lossMakingItems: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          productId: { type: 'STRING' },
          sku: { type: 'STRING' },
          name: { type: 'STRING' },
          costPrice: { type: 'NUMBER' },
          salePrice: { type: 'NUMBER' },
          issue: { type: 'STRING' },
          suggestion: { type: 'STRING' },
        },
        required: ['name', 'costPrice', 'salePrice', 'issue', 'suggestion'],
      },
    },
    duplicateGroups: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          primaryName: { type: 'STRING' },
          duplicateNames: {
            type: 'ARRAY',
            items: { type: 'STRING' },
          },
          reason: { type: 'STRING' },
          suggestion: { type: 'STRING' },
        },
        required: ['primaryName', 'duplicateNames', 'reason', 'suggestion'],
      },
    },
    missingDataItems: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          productId: { type: 'STRING' },
          sku: { type: 'STRING' },
          name: { type: 'STRING' },
          missingFields: {
            type: 'ARRAY',
            items: { type: 'STRING' },
          },
          suggestion: { type: 'STRING' },
        },
        required: ['name', 'missingFields', 'suggestion'],
      },
    },
  },
  required: ['summary', 'lossMakingItems', 'duplicateGroups', 'missingDataItems'],
};

export async function runAICatalogHealthCheck(
  productsSummary: Array<Record<string, unknown>> | Record<string, unknown>,
  aiConfig: Partial<AIConfig>
): Promise<RunAICatalogHealthResult> {
  const cfg = normalizeAIConfig(aiConfig);
  const creditsRequired = getAICreditCost(cfg, 'catalog_audit');
  const quota = getAIQuotaStatus(cfg, 'catalog_audit');

  if (!cfg.enabled) {
    return {
      ok: false,
      status: 401,
      error: `${AI_DISPLAY_NAME} is not enabled for this shop. Please contact your POS Administrator.`,
    };
  }
  if (!cfg.apiKey.trim()) {
    return {
      ok: false,
      status: 401,
      error: MISSING_API_KEY_MESSAGE,
    };
  }

  if (quota.remainingCredits < creditsRequired) {
    return {
      ok: false,
      status: 402,
      error: `Insufficient ${AI_DISPLAY_NAME} credits. Catalog Health Check requires ${creditsRequired} credits (${quota.remainingCredits} remaining).`,
    };
  }

  const prompt = [
    `You are ${AI_DISPLAY_NAME}, a retail POS catalog auditor.`,
    'Inspect the product catalog JSON below and flag real issues across 3 categories:',
    '1. lossMakingItems: Products where salePrice <= costPrice (when costPrice > 0), or obviously inverted pricing (e.g., selling at a loss or zero margin).',
    '2. duplicateGroups: Likely duplicate products with slightly different spelling, spacing, or abbreviations (e.g., "Surf Excel 1kg" vs "Surf Excl 1 KG").',
    '3. missingDataItems: Products with missing/zero costPrice, missing/zero retailPrice, or missing/broken/generic category (e.g. blank, "unknown", or unmatched categoryId).',
    'Rules:',
    '- Use ONLY products from the JSON. Never invent products.',
    '- Keep issue/reason/suggestion concise and practical.',
    '- NEVER mention Google, Gemini, or LLM.',
    '- If a category has no issues, return an empty array for it.',
    '',
    'PRODUCT CATALOG:',
    JSON.stringify(productsSummary).slice(0, 20000),
  ].join('\n');

  const res = await callAIContentEndpoint({
    apiKey: cfg.apiKey,
    model: cfg.model,
    responseSchema: CATALOG_HEALTH_SCHEMA,
    parts: [{ text: prompt }],
  });

  if (!res.ok) {
    return { ok: false, error: res.error, status: res.status };
  }

  try {
    const parsed = parseJsonResponseText(res.text) as {
      summary?: string;
      lossMakingItems?: Array<Record<string, unknown>>;
      duplicateGroups?: Array<Record<string, unknown>>;
      missingDataItems?: Array<Record<string, unknown>>;
    };

    const lossMakingItems: AILossMakingItem[] = Array.isArray(parsed?.lossMakingItems)
      ? parsed.lossMakingItems
          .map((item) => ({
            productId: String(item?.productId ?? '').trim(),
            sku: String(item?.sku ?? '').trim(),
            name: String(item?.name ?? '').trim(),
            costPrice: roundMoney(Math.max(0, Number(item?.costPrice) || 0)),
            salePrice: roundMoney(Math.max(0, Number(item?.salePrice) || 0)),
            issue: scrubAIBrandLeaks(String(item?.issue ?? '').trim()),
            suggestion: scrubAIBrandLeaks(String(item?.suggestion ?? '').trim()),
          }))
          .filter((item) => item.name.length > 0)
      : [];

    const duplicateGroups: AIDuplicateGroup[] = Array.isArray(parsed?.duplicateGroups)
      ? parsed.duplicateGroups
          .map((item) => ({
            primaryName: String(item?.primaryName ?? '').trim(),
            duplicateNames: Array.isArray(item?.duplicateNames)
              ? item.duplicateNames.map((n) => String(n ?? '').trim()).filter(Boolean)
              : [],
            reason: scrubAIBrandLeaks(String(item?.reason ?? '').trim()),
            suggestion: scrubAIBrandLeaks(String(item?.suggestion ?? '').trim()),
          }))
          .filter((item) => item.primaryName.length > 0 && item.duplicateNames.length > 0)
      : [];

    const missingDataItems: AIMissingDataItem[] = Array.isArray(parsed?.missingDataItems)
      ? parsed.missingDataItems
          .map((item) => ({
            productId: String(item?.productId ?? '').trim(),
            sku: String(item?.sku ?? '').trim(),
            name: String(item?.name ?? '').trim(),
            missingFields: Array.isArray(item?.missingFields)
              ? item.missingFields.map((f) => String(f ?? '').trim()).filter(Boolean)
              : [],
            suggestion: scrubAIBrandLeaks(String(item?.suggestion ?? '').trim()),
          }))
          .filter((item) => item.name.length > 0 && item.missingFields.length > 0)
      : [];

    const totalIssues =
      lossMakingItems.length + duplicateGroups.length + missingDataItems.length;
    const summary = scrubAIBrandLeaks(
      String(parsed?.summary ?? '').trim() ||
        (totalIssues === 0
          ? 'Catalog looks healthy! No pricing, duplicate, or missing-data issues were detected.'
          : `Found ${lossMakingItems.length} pricing issue(s), ${duplicateGroups.length} duplicate group(s), and ${missingDataItems.length} missing-data item(s).`)
    );

    return {
      ok: true,
      lossMakingItems,
      duplicateGroups,
      missingDataItems,
      summary,
      creditsRequired,
    };
  } catch {
    return {
      ok: false,
      error: `${AI_DISPLAY_NAME} could not parse catalog audit results. No credits were deducted.`,
    };
  }
}
