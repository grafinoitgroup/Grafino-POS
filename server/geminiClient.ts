import { GoogleGenAI, type GenerateContentConfig, type Part } from '@google/genai';

const ALLOWED_MODELS = new Set([
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
]);

const LEGACY_MODEL_ALIAS_MAP: Record<string, string> = {
  'gemini-2.5-flash-lite': 'gemini-3.5-flash-lite',
  'gemini-2.5-flash': 'gemini-3.8-flash',
};

const MODEL_FALLBACK_CHAINS: Record<string, string[]> = {
  'gemini-3.8-flash': ['gemini-3.5-flash-lite'],
};

const PLACEHOLDER_KEY_PATTERN = /^(MY_GEMINI_API_KEY|YOUR_.*KEY|REPLACE_.*|CHANGE_ME)$/i;

const ALLOWED_INLINE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const MAX_PARTS = 16;
const MAX_TEXT_CHARS = 500_000;
const MAX_INLINE_DATA_CHARS = 22_000_000; // ~16 MB decoded

let defaultClient: GoogleGenAI | null = null;
let cachedEnvKey = '';

function getEnvGeminiApiKey(): string {
  const candidates = [process.env.GEMINI_API_KEY, process.env.GOOGLE_API_KEY];
  for (const raw of candidates) {
    const trimmed = typeof raw === 'string' ? raw.trim() : '';
    if (trimmed && !PLACEHOLDER_KEY_PATTERN.test(trimmed)) {
      return trimmed;
    }
  }
  return '';
}

export function hasServerGeminiApiKey(): boolean {
  return Boolean(getEnvGeminiApiKey());
}

export function getGeminiClient(overrideApiKey?: string): GoogleGenAI {
  const cleanOverride = typeof overrideApiKey === 'string' ? overrideApiKey.trim() : '';
  const isUsableOverride =
    Boolean(cleanOverride) &&
    !cleanOverride.includes('...') &&
    !PLACEHOLDER_KEY_PATTERN.test(cleanOverride);

  if (isUsableOverride) {
    return new GoogleGenAI({
      apiKey: cleanOverride,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }

  const envKey = getEnvGeminiApiKey();
  if (!envKey) {
    const err = new Error('Server GEMINI_API_KEY is not configured.');
    (err as Error & { status?: number }).status = 503;
    throw err;
  }

  if (!defaultClient || cachedEnvKey !== envKey) {
    cachedEnvKey = envKey;
    defaultClient = new GoogleGenAI({
      apiKey: envKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }

  return defaultClient;
}

export interface GeneratePayload {
  model: string;
  parts: Part[];
  responseSchema?: Record<string, unknown>;
  maxOutputTokens?: number;
  apiKey?: string;
}

export function validateGenerateRequestBody(
  raw: unknown
): { ok: true; data: GeneratePayload } | { ok: false; status: number; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, status: 400, error: 'Request body must be a JSON object.' };
  }

  const body = raw as Record<string, unknown>;
  const rawModel = typeof body.model === 'string' && body.model.trim()
    ? body.model.trim()
    : 'gemini-3.5-flash-lite';

  if (!ALLOWED_MODELS.has(rawModel)) {
    return { ok: false, status: 400, error: `Unsupported model requested: ${rawModel}.` };
  }

  const model = LEGACY_MODEL_ALIAS_MAP[rawModel] ?? rawModel;

  if (!Array.isArray(body.parts) || body.parts.length === 0 || body.parts.length > MAX_PARTS) {
    return {
      ok: false,
      status: 400,
      error: `Request must include between 1 and ${MAX_PARTS} content parts.`,
    };
  }

  const sanitizedParts: Part[] = [];
  for (const item of body.parts) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, status: 400, error: 'Each content part must be an object.' };
    }
    const record = item as Record<string, unknown>;
    if (typeof record.text === 'string') {
      if (record.text.length > MAX_TEXT_CHARS) {
        return { ok: false, status: 413, error: 'Text input exceeds maximum allowed length.' };
      }
      sanitizedParts.push({ text: record.text });
      continue;
    }

    if (record.inlineData && typeof record.inlineData === 'object' && !Array.isArray(record.inlineData)) {
      const inline = record.inlineData as Record<string, unknown>;
      const mimeType = typeof inline.mimeType === 'string' ? inline.mimeType.trim().toLowerCase() : '';
      const data = typeof inline.data === 'string' ? inline.data.trim() : '';
      if (!ALLOWED_INLINE_MIME_TYPES.has(mimeType)) {
        return {
          ok: false,
          status: 400,
          error: `Unsupported attachment MIME type: ${mimeType || 'unknown'}.`,
        };
      }
      if (!data || data.length > MAX_INLINE_DATA_CHARS) {
        return {
          ok: false,
          status: 413,
          error: 'Attachment data is missing or exceeds maximum allowed size.',
        };
      }
      sanitizedParts.push({
        inlineData: {
          mimeType,
          data,
        },
      });
      continue;
    }

    return {
      ok: false,
      status: 400,
      error: 'Unsupported content part format. Only text and allowed inlineData are accepted.',
    };
  }

  let responseSchema: Record<string, unknown> | undefined;
  if (body.responseSchema !== undefined) {
    if (
      !body.responseSchema ||
      typeof body.responseSchema !== 'object' ||
      Array.isArray(body.responseSchema)
    ) {
      return { ok: false, status: 400, error: 'responseSchema must be a plain JSON object.' };
    }
    responseSchema = body.responseSchema as Record<string, unknown>;
  }

  let maxOutputTokens: number | undefined;
  if (body.maxOutputTokens !== undefined) {
    const parsed = Number(body.maxOutputTokens);
    if (!Number.isFinite(parsed) || parsed < 1) {
      return { ok: false, status: 400, error: 'maxOutputTokens must be a positive number.' };
    }
    maxOutputTokens = Math.min(8192, Math.floor(parsed));
  }

  const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : undefined;

  return {
    ok: true,
    data: {
      model,
      parts: sanitizedParts,
      responseSchema,
      maxOutputTokens,
      apiKey: apiKey || undefined,
    },
  };
}

function extractUpstreamStatus(err: unknown): number {
  if (!err || typeof err !== 'object') return 500;
  const e = err as { status?: unknown; code?: unknown; statusCode?: unknown; message?: unknown };
  const candidate = Number(e.status ?? e.statusCode ?? e.code);
  if (Number.isInteger(candidate) && candidate >= 400 && candidate <= 599) {
    return candidate;
  }
  const msg = typeof e.message === 'string' ? e.message : '';
  if (/403|PERMISSION_DENIED/i.test(msg)) return 403;
  if (/401|UNAUTHENTICATED|API_KEY_INVALID/i.test(msg)) return 401;
  if (/429|RESOURCE_EXHAUSTED/i.test(msg)) return 429;
  if (/404|NOT_FOUND/i.test(msg)) return 404;
  if (/400|INVALID_ARGUMENT/i.test(msg)) return 400;
  return 500;
}

function buildConfigForModel(
  model: string,
  responseSchema?: Record<string, unknown>,
  maxOutputTokens?: number
): GenerateContentConfig {
  const isGemini4 = model.startsWith('gemini-4-');
  const config: GenerateContentConfig = {};

  // Do not pass temperature to Gemini 4 series models
  if (!isGemini4) {
    config.temperature = 0.1;
  }

  if (responseSchema) {
    config.responseMimeType = 'application/json';
    config.responseSchema = responseSchema as GenerateContentConfig['responseSchema'];
  }

  if (maxOutputTokens) {
    config.maxOutputTokens = maxOutputTokens;
  }

  return config;
}

function sanitizeErrorMessage(message: string): string {
  return message.replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[redacted]');
}

export async function generateWithServerGemini(
  payload: GeneratePayload
): Promise<{ ok: true; text: string } | { ok: false; status: number; error: string }> {
  let ai: GoogleGenAI;
  try {
    ai = getGeminiClient(payload.apiKey);
  } catch (err) {
    const status = extractUpstreamStatus(err);
    return {
      ok: false,
      status: status === 500 ? 503 : status,
      error: sanitizeErrorMessage(
        err instanceof Error ? err.message : 'Server AI client could not be initialized.'
      ),
    };
  }

  const runModel = async (targetModel: string) => {
    const config = buildConfigForModel(
      targetModel,
      payload.responseSchema,
      payload.maxOutputTokens
    );
    return ai.models.generateContent({
      model: targetModel,
      contents: { parts: payload.parts },
      config,
    });
  };

  const candidateModels = [payload.model, ...(MODEL_FALLBACK_CHAINS[payload.model] ?? [])];
  let lastStatus = 500;
  let lastMessage = 'AI generation request failed.';

  for (let i = 0; i < candidateModels.length; i += 1) {
    const candidate = candidateModels[i];
    try {
      const response = await runModel(candidate);
      const text = (response.text ?? '').trim();
      if (!text) {
        return { ok: false, status: 500, error: 'Empty response returned from AI model.' };
      }
      return { ok: true, text };
    } catch (err) {
      lastStatus = extractUpstreamStatus(err);
      lastMessage = err instanceof Error ? err.message : 'AI generation request failed.';
      // Only fall back to the next equivalent model when this model alias is unavailable (404)
      if (lastStatus !== 404 || i === candidateModels.length - 1) {
        return { ok: false, status: lastStatus, error: sanitizeErrorMessage(lastMessage) };
      }
    }
  }

  return { ok: false, status: lastStatus, error: sanitizeErrorMessage(lastMessage) };
}
