import {
  generateWithServerGemini,
  hasServerGeminiApiKey,
  validateGenerateRequestBody,
} from '../../server/geminiClient.ts';

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 20;

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const rateLimitStore = new Map<string, RateLimitEntry>();

function jsonResponse(
  body: unknown,
  status: number,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function hasValidBearerToken(authHeader: string | null): boolean {
  if (!authHeader) return false;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return Boolean(match && match[1].trim().length > 0);
}

function getClientIp(req: Request): string {
  const netlifyIp = req.headers.get('x-nf-client-connection-ip');
  if (netlifyIp && netlifyIp.trim()) return netlifyIp.trim();

  const forwardedFor = req.headers.get('x-forwarded-for');
  if (forwardedFor) {
    const firstIp = forwardedFor.split(',')[0]?.trim();
    if (firstIp) return firstIp;
  }

  const clientIp = req.headers.get('client-ip');
  if (clientIp && clientIp.trim()) return clientIp.trim();

  return 'unknown';
}

function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();

  if (rateLimitStore.size > 500) {
    for (const [key, entry] of rateLimitStore.entries()) {
      if (entry.resetAt <= now) {
        rateLimitStore.delete(key);
      }
    }
  }

  const existing = rateLimitStore.get(ip);
  if (!existing || existing.resetAt <= now) {
    rateLimitStore.set(ip, {
      count: 1,
      resetAt: now + RATE_LIMIT_WINDOW_MS,
    });
    return { allowed: true, retryAfterSec: 0 };
  }

  if (existing.count >= RATE_LIMIT_MAX_REQUESTS) {
    const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    return { allowed: false, retryAfterSec };
  }

  existing.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

export default async function handler(req: Request): Promise<Response> {
  let pathname = '';
  try {
    pathname = new URL(req.url).pathname.replace(/\/+$/, '');
  } catch {
    return jsonResponse({ error: 'Invalid request URL.' }, 400);
  }

  if (pathname.endsWith('/status')) {
    if (req.method !== 'GET') {
      return jsonResponse({ error: 'Method not allowed.' }, 405, { Allow: 'GET' });
    }

    return jsonResponse(
      {
        ok: true,
        serverKeyConfigured: hasServerGeminiApiKey(),
      },
      200
    );
  }

  if (pathname.endsWith('/generate')) {
    if (req.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed.' }, 405, { Allow: 'POST' });
    }

    if (!hasValidBearerToken(req.headers.get('authorization'))) {
      return jsonResponse(
        { error: 'Authorization Bearer token is required.' },
        401
      );
    }

    const clientIp = getClientIp(req);
    const limit = checkRateLimit(clientIp);
    if (!limit.allowed) {
      return jsonResponse(
        { error: 'Too many requests. Please wait a minute and try again.' },
        429,
        { 'Retry-After': String(limit.retryAfterSec) }
      );
    }

    let parsedBody: unknown;
    try {
      parsedBody = await req.json();
    } catch {
      return jsonResponse({ error: 'Invalid JSON request payload.' }, 400);
    }

    const validated = validateGenerateRequestBody(parsedBody);
    if (validated.ok === false) {
      return jsonResponse({ error: validated.error }, validated.status);
    }

    const result = await generateWithServerGemini(validated.data);
    if (result.ok === false) {
      return jsonResponse({ error: result.error }, result.status);
    }

    return jsonResponse({ text: result.text }, 200);
  }

  return jsonResponse({ error: 'Not found.' }, 404);
}
