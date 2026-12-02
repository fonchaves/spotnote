import { randomUUID } from 'node:crypto';
import { MemoryRateLimitStore } from './rate-limit.js';
import {
  type AuthorizeResult,
  type RateLimitResult,
  SPOTNOTE_SCHEMA_VERSION,
  type SpotnoteErrorBody,
  type SpotnoteErrorCode,
  type SpotnoteHandlerOptions,
  type SpotnoteSuccessBody,
  type SpotnoteWebhookPayload,
  UNTRUSTED_DATA_NOTICE,
  type ValidationIssue,
} from './types.js';
import { resolveValidationLimits, validateBatchPayload } from './validation.js';

const DEFAULT_RATE_LIMIT = 10;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
const DEFAULT_WEBHOOK_TIMEOUT_MS = 10_000;
const MAX_USER_ID_LENGTH = 256;

const BASE_RESPONSE_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
} as const;

function jsonResponse(
  status: number,
  body: SpotnoteErrorBody | SpotnoteSuccessBody,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...BASE_RESPONSE_HEADERS,
      ...extraHeaders,
    },
  });
}

function errorResponse(
  status: number,
  code: SpotnoteErrorCode,
  message: string,
  options?: {
    retryAfterSeconds?: number;
    details?: ValidationIssue[];
    headers?: Record<string, string>;
  },
): Response {
  const error: SpotnoteErrorBody['error'] = { code, message };
  if (options?.retryAfterSeconds !== undefined) {
    error.retryAfterSeconds = options.retryAfterSeconds;
  }
  if (options?.details !== undefined) {
    error.details = options.details;
  }
  return jsonResponse(status, { error }, options?.headers);
}

function rateLimitHeaders(result: RateLimitResult): Record<string, string> {
  const headers: Record<string, string> = {
    'x-ratelimit-limit': String(result.limit),
    'x-ratelimit-remaining': String(Math.max(0, result.remaining)),
    'x-ratelimit-reset': String(Math.ceil(result.resetAt / 1_000)),
  };
  if (result.retryAfterSeconds !== undefined) {
    headers['retry-after'] = String(result.retryAfterSeconds);
  }
  return headers;
}

function isJsonContentType(contentType: string | null): boolean {
  if (!contentType) {
    return false;
  }
  const mediaType = contentType.split(';', 1)[0]?.trim().toLowerCase();
  return mediaType === 'application/json';
}

class PayloadTooLargeError extends Error {
  constructor() {
    super('Request body exceeded maximum allowed byte size.');
  }
}

async function readTextWithByteLimit(request: Request, maxBytes: number): Promise<string> {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const parsedLength = Number(contentLengthHeader.trim());
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      throw new PayloadTooLargeError();
    }
  }

  if (!request.body) {
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      throw new PayloadTooLargeError();
    }
    return text;
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value) {
        continue;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new PayloadTooLargeError();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder('utf-8', { fatal: false }).decode(combined);
}

function validateWebhookUrl(webhookUrl: string): string {
  const trimmed = webhookUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Spotnote webhookUrl must be a valid URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Spotnote webhookUrl must use http or https protocol.');
  }
  return parsed.toString();
}

function validateAppConfig(app: SpotnoteHandlerOptions['app']): {
  name: string;
  repo: string;
  build?: string;
} {
  const name = app.name.trim();
  const repo = app.repo.trim();
  if (!name) {
    throw new Error('Spotnote app.name must be a non-empty string.');
  }
  if (!repo) {
    throw new Error('Spotnote app.repo must be a non-empty string.');
  }
  const build = app.build?.trim();
  return build ? { name, repo, build } : { name, repo };
}

function isAbortOrTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  return error.name === 'TimeoutError' || error.name === 'AbortError';
}

/**
 * Create a Web Fetch API request handler (`(request: Request) => Promise<Response>`)
 * that authorizes the signed-in user via the host app, enforces per-user rate limits,
 * validates the batch payload strictly, and forwards the enriched batch to the
 * configured Orca webhook URL.
 */
export function createSpotnoteHandler(
  options: SpotnoteHandlerOptions,
): (request: Request) => Promise<Response> {
  const appConfig = validateAppConfig(options.app);
  const webhookUrl = validateWebhookUrl(options.webhookUrl);
  const limits = resolveValidationLimits(options.limits);
  const rateLimitCount = options.rateLimit?.limit ?? DEFAULT_RATE_LIMIT;
  const rateLimitWindowMs = options.rateLimit?.windowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS;

  if (!Number.isInteger(rateLimitCount) || rateLimitCount <= 0) {
    throw new Error('Spotnote rateLimit.limit must be a positive integer.');
  }
  if (!Number.isInteger(rateLimitWindowMs) || rateLimitWindowMs <= 0) {
    throw new Error('Spotnote rateLimit.windowMs must be a positive integer.');
  }

  const webhookTimeoutMs = options.webhookTimeoutMs ?? DEFAULT_WEBHOOK_TIMEOUT_MS;
  if (!Number.isInteger(webhookTimeoutMs) || webhookTimeoutMs <= 0) {
    throw new Error('Spotnote webhookTimeoutMs must be a positive integer.');
  }

  const rateLimitStore = options.rateLimit?.store ?? new MemoryRateLimitStore();
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const now = options.now ?? (() => Date.now());
  const generateBatchId = options.generateBatchId ?? (() => randomUUID());

  return async function handleSpotnoteRequest(request: Request): Promise<Response> {
    if (request.method.toUpperCase() !== 'POST') {
      return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Only POST requests are supported.', {
        headers: { allow: 'POST' },
      });
    }

    let auth: AuthorizeResult;
    try {
      auth = await options.authorize(request);
    } catch (error) {
      options.onError?.(error, { stage: 'authorize' });
      return errorResponse(500, 'INTERNAL_ERROR', 'Authorization check failed.');
    }

    if (!auth.allowed) {
      const status = auth.status === 401 ? 401 : 403;
      const code = status === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN';
      const message =
        status === 401
          ? 'Authentication is required to submit notes.'
          : 'You do not have permission to submit notes.';
      return errorResponse(status, code, message);
    }

    const userId = typeof auth.userId === 'string' ? auth.userId.trim() : '';
    if (!userId || userId.length > MAX_USER_ID_LENGTH) {
      options.onError?.(new Error('authorize() returned an invalid userId.'), {
        stage: 'authorize',
      });
      return errorResponse(500, 'INTERNAL_ERROR', 'Authorization configuration is invalid.');
    }

    let rateLimitResult: RateLimitResult;
    try {
      rateLimitResult = await rateLimitStore.consume(userId, {
        limit: rateLimitCount,
        windowMs: rateLimitWindowMs,
        now: now(),
      });
    } catch (error) {
      options.onError?.(error, { stage: 'rate_limit' });
      return errorResponse(503, 'SERVICE_UNAVAILABLE', 'Rate limiting is temporarily unavailable.');
    }

    const rlHeaders = rateLimitHeaders(rateLimitResult);

    if (!rateLimitResult.allowed) {
      const retryAfterSeconds =
        rateLimitResult.retryAfterSeconds ??
        Math.max(1, Math.ceil((rateLimitResult.resetAt - now()) / 1_000));
      return errorResponse(
        429,
        'RATE_LIMITED',
        'Too many note submissions. Please wait before trying again.',
        {
          retryAfterSeconds,
          headers: {
            ...rlHeaders,
            'retry-after': String(retryAfterSeconds),
          },
        },
      );
    }

    if (!isJsonContentType(request.headers.get('content-type'))) {
      return errorResponse(
        415,
        'UNSUPPORTED_MEDIA_TYPE',
        'Content-Type must be application/json.',
        { headers: rlHeaders },
      );
    }

    let rawBody: string;
    try {
      rawBody = await readTextWithByteLimit(request, limits.maxBodyBytes);
    } catch (error) {
      if (error instanceof PayloadTooLargeError) {
        return errorResponse(
          413,
          'PAYLOAD_TOO_LARGE',
          `Request body exceeds the ${limits.maxBodyBytes}-byte limit.`,
          { headers: rlHeaders },
        );
      }
      options.onError?.(error, { stage: 'internal' });
      return errorResponse(400, 'INVALID_JSON', 'Could not read request body.', {
        headers: rlHeaders,
      });
    }

    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(rawBody);
    } catch {
      return errorResponse(400, 'INVALID_JSON', 'Request body must be valid JSON.', {
        headers: rlHeaders,
      });
    }

    const validation = validateBatchPayload(parsedBody, limits);
    if (!validation.ok) {
      return errorResponse(400, 'VALIDATION_ERROR', 'Note batch payload failed validation.', {
        details: validation.issues,
        headers: rlHeaders,
      });
    }

    const batchId = generateBatchId();
    const submittedAt = new Date(now()).toISOString();
    const effectiveBuild = validation.data.build ?? appConfig.build;

    const webhookPayload: SpotnoteWebhookPayload = {
      schemaVersion: SPOTNOTE_SCHEMA_VERSION,
      batchId,
      submittedAt,
      untrustedDataNotice: UNTRUSTED_DATA_NOTICE,
      app: effectiveBuild
        ? { name: appConfig.name, repo: appConfig.repo, build: effectiveBuild }
        : { name: appConfig.name, repo: appConfig.repo },
      reporter: {
        userId,
      },
      notes: validation.data.notes,
    };

    try {
      const extraWebhookHeaders =
        typeof options.webhookHeaders === 'function'
          ? await options.webhookHeaders()
          : (options.webhookHeaders ?? {});

      const headers = new Headers(extraWebhookHeaders);
      headers.set('content-type', 'application/json; charset=utf-8');
      headers.set('accept', 'application/json');
      headers.set('x-spotnote-batch-id', batchId);
      headers.set('x-spotnote-schema-version', String(SPOTNOTE_SCHEMA_VERSION));

      const upstreamResponse = await fetchImpl(webhookUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(webhookPayload),
        signal: AbortSignal.timeout(webhookTimeoutMs),
      });

      if (!upstreamResponse.ok) {
        options.onError?.(
          new Error(`Spotnote webhook responded with HTTP ${upstreamResponse.status}.`),
          { stage: 'webhook' },
        );
        return errorResponse(
          502,
          'UPSTREAM_ERROR',
          'Could not deliver notes to the upstream webhook. Please try again.',
          { headers: rlHeaders },
        );
      }

      return jsonResponse(
        202,
        {
          ok: true,
          batchId,
          noteCount: validation.data.notes.length,
        },
        rlHeaders,
      );
    } catch (error) {
      options.onError?.(error, { stage: 'webhook' });
      if (isAbortOrTimeoutError(error)) {
        return errorResponse(
          504,
          'UPSTREAM_TIMEOUT',
          'Timed out waiting for the upstream webhook. Please try again.',
          { headers: rlHeaders },
        );
      }
      return errorResponse(
        502,
        'UPSTREAM_ERROR',
        'Could not deliver notes to the upstream webhook. Please try again.',
        { headers: rlHeaders },
      );
    }
  };
}
