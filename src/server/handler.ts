/*!
 * Spotnote - https://github.com/fonchaves/spotnote
 * Copyright (c) 2026 Leandro F. Chaves
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { createHmac, randomUUID } from 'node:crypto';
import { redactHostContext } from '../shared/context.js';
import { containsSensitivePattern, redactSensitivePatterns } from '../shared/redact.js';
import { handleAdminAction, renderAdminPage, renderAdminStylesheetResponse } from './admin.js';
import {
  CSRF_COOKIE_NAME,
  CSRF_FORM_FIELD,
  parseCookie,
  verifyCsrfToken,
  verifySameOrigin,
} from './csrf.js';
import { MemoryRateLimitStore } from './rate-limit.js';
import { computeWebhookId, decodeWebhookSecret, signWebhook } from './signing.js';
import { normalizeEmail, SpotnoteStore } from './store.js';
import {
  type NoteContext,
  type RateLimitResult,
  type RemoveSpotnoteUserResult,
  SPOTNOTE_SCHEMA_VERSION,
  type SpotnoteErrorBody,
  type SpotnoteErrorCode,
  type SpotnoteErrorContext,
  type SpotnoteNote,
  type SpotnoteRemoveUserInput,
  type SpotnoteServer,
  type SpotnoteServerOptions,
  type SpotnoteStatusResponse,
  type SpotnoteSuccessBody,
  type SpotnoteUser,
  type SpotnoteWebhookPayload,
  UNTRUSTED_DATA_NOTICE,
  type ValidationIssue,
  type ValidationLimits,
} from './types.js';
import { resolveValidationLimits, validateBatchPayload } from './validation.js';

const DEFAULT_RATE_LIMIT = 10;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
const DEFAULT_WEBHOOK_TIMEOUT_MS = 10_000;
const MAX_USER_ID_LENGTH = 256;
const MAX_ADMIN_BODY_BYTES = 8 * 1024;

const BASE_JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
} as const;

/**
 * Default error logger: prints only stage and a sanitized error message with
 * URLs stripped, never logging error causes, webhook URLs, or note payloads.
 */
function defaultOnError(error: unknown, context: SpotnoteErrorContext): void {
  const rawMessage = error instanceof Error ? error.message : 'Unexpected error';
  const safeMessage = rawMessage
    .replace(/https?:\/\/\S+/gi, '[URL]')
    .replace(/[\r\n]+/g, ' ')
    .trim()
    .slice(0, 200);
  console.error(`[spotnote] ${context.stage}: ${safeMessage || 'Unexpected error'}`);
}

function jsonResponse(
  status: number,
  body: SpotnoteErrorBody | SpotnoteSuccessBody | SpotnoteStatusResponse,
  extraHeaders?: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...BASE_JSON_HEADERS,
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

function isMediaType(contentType: string | null, expected: string): boolean {
  if (!contentType) {
    return false;
  }
  const mediaType = contentType.split(';', 1)[0]?.trim().toLowerCase();
  return mediaType === expected;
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

function isAbortOrTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  return error.name === 'TimeoutError' || error.name === 'AbortError';
}

function normalizeBasePath(basePath?: string): string {
  const trimmed = basePath?.trim();
  if (!trimmed || trimmed === '/') {
    return '/api/spotnote';
  }
  return trimmed.replace(/\/+$/, '');
}

const KNOWN_TRAILING_SUBPATHS: readonly string[][] = [
  ['admin', 'styles.css'],
  ['status'],
  ['notes'],
  ['admin'],
];

function resolveSubpathSegments(
  request: Request,
  basePath: string,
  hasExplicitBasePath: boolean,
  subpathOverride?: string[],
): string[] {
  if (subpathOverride !== undefined) {
    return subpathOverride.map((segment) => segment.trim()).filter(Boolean);
  }

  let pathname: string;
  try {
    pathname = new URL(request.url).pathname;
  } catch {
    return [];
  }

  const cleanPathname = pathname.replace(/\/+$/, '');
  const cleanBase = basePath.replace(/\/+$/, '');

  if (cleanBase && (cleanPathname === cleanBase || cleanPathname.startsWith(`${cleanBase}/`))) {
    const relative = cleanPathname.slice(cleanBase.length);
    return relative
      .replace(/^\/+/, '')
      .split('/')
      .map((segment) => segment.trim())
      .filter(Boolean);
  }

  const allSegments = cleanPathname
    .replace(/^\/+/, '')
    .split('/')
    .map((segment) => segment.trim())
    .filter(Boolean);

  // When basePath was not explicitly configured, derive the Spotnote subpath from
  // known trailing route segments so custom mount prefixes (e.g. /api/feedback/[...path])
  // still work out of the box.
  if (!hasExplicitBasePath) {
    for (const candidate of KNOWN_TRAILING_SUBPATHS) {
      if (allSegments.length < candidate.length) {
        continue;
      }
      const tail = allSegments.slice(-candidate.length);
      const matches = candidate.every((seg, idx) => tail[idx]?.toLowerCase() === seg);
      if (matches) {
        return tail;
      }
    }
  }

  return allSegments;
}

function resolveAdminPath(request: Request, basePath: string): string {
  try {
    const pathname = new URL(request.url).pathname.replace(/\/+$/, '');
    if (pathname.startsWith('/') && !pathname.startsWith('//') && /\/admin$/i.test(pathname)) {
      return `${pathname.slice(0, -6)}/admin`;
    }
  } catch {
    // Fall back to basePath.
  }
  return `${basePath}/admin`;
}

function normalizeAllowedQueryParams(allowed?: readonly string[]): Set<string> | null {
  if (!allowed || allowed.length === 0) {
    return null;
  }
  const set = new Set<string>();
  for (const name of allowed) {
    const trimmed = name.trim();
    if (trimmed.length > 0) {
      set.add(trimmed);
    }
  }
  return set.size > 0 ? set : null;
}

function trimPathToBudget(pathname: string, maxLength: number): string {
  if (pathname.length <= maxLength) {
    return pathname;
  }
  if (maxLength <= 1) {
    return '/';
  }
  const segments = pathname.split('/');
  let built = '';
  for (let i = 1; i < segments.length; i += 1) {
    const candidate = `${built}/${segments[i] ?? ''}`;
    if (candidate.length > maxLength) {
      break;
    }
    built = candidate;
  }
  if (built.length > 0) {
    return built;
  }
  // Single oversized path segment: slice without splitting a trailing percent-escape (% or %X).
  let cut = pathname.slice(0, maxLength);
  cut = cut.replace(/%[0-9a-fA-F]?$/, '');
  return cut.startsWith('/') ? cut : '/';
}

function filterSearchParams(
  searchParams: URLSearchParams,
  allowlist: Set<string> | null,
  maxQueryChars: number,
): { query: string; strippedAny: boolean } {
  let strippedAny = false;
  if (!allowlist) {
    for (const _ of searchParams.entries()) {
      strippedAny = true;
      break;
    }
    return { query: '', strippedAny };
  }
  const filtered = new URLSearchParams();
  let lastAccepted = '';
  for (const [key, value] of searchParams.entries()) {
    if (!allowlist.has(key)) {
      strippedAny = true;
      continue;
    }
    const candidate = new URLSearchParams(filtered);
    candidate.append(key, redactSensitivePatterns(value));
    const serialized = candidate.toString();
    // Enforce cap at whole query-parameter boundaries so percent-encodings and values are never split.
    if (serialized.length + 1 <= maxQueryChars) {
      filtered.append(key, redactSensitivePatterns(value));
      lastAccepted = serialized;
    }
  }
  return { query: lastAccepted ? `?${lastAccepted}` : '', strippedAny };
}

function sanitizeServerUrl(
  rawUrl: string,
  allowlist: Set<string> | null,
  maxLength: number,
): { value: string; strippedQuery: boolean } {
  const parsed = new URL(rawUrl);
  const rawPathname = parsed.pathname.startsWith('/') ? parsed.pathname : `/${parsed.pathname}`;
  const maxPathLength = Math.max(1, maxLength - parsed.origin.length);
  const pathname = trimPathToBudget(redactSensitivePatterns(rawPathname), maxPathLength);
  const base = `${parsed.origin}${pathname}`;
  const remainingForQuery = Math.max(0, maxLength - base.length);
  const { query, strippedAny } = filterSearchParams(
    parsed.searchParams,
    allowlist,
    remainingForQuery,
  );
  return { value: `${base}${query}`, strippedQuery: strippedAny };
}

function sanitizeServerRoute(
  rawRoute: string,
  allowlist: Set<string> | null,
  maxLength: number,
): { value: string; strippedQuery: boolean } {
  const parsed = new URL(rawRoute, 'https://spotnote.invalid');
  const rawPathname = parsed.pathname.startsWith('/') ? parsed.pathname : `/${parsed.pathname}`;
  const pathname = trimPathToBudget(redactSensitivePatterns(rawPathname), maxLength);
  const remainingForQuery = Math.max(0, maxLength - pathname.length);
  const { query, strippedAny } = filterSearchParams(
    parsed.searchParams,
    allowlist,
    remainingForQuery,
  );
  return { value: `${pathname}${query}`, strippedQuery: strippedAny };
}

function redactBounded(value: string, maxLength: number): string {
  const redacted = redactSensitivePatterns(value);
  if (redacted.length <= maxLength) {
    return redacted;
  }
  if (maxLength <= 1) {
    return redacted.slice(0, Math.max(0, maxLength));
  }
  return `${redacted.slice(0, maxLength - 1)}…`;
}

function sanitizeNoteContextForWebhook(
  context: NoteContext,
  allowlist: Set<string> | null,
  limits: ValidationLimits,
): { context: NoteContext; strippedQuery: boolean } {
  const sanitizedUrl = sanitizeServerUrl(context.url, allowlist, limits.maxUrlLength);
  const sanitizedRoute = sanitizeServerRoute(context.route, allowlist, limits.maxRouteLength);
  const sanitized: NoteContext = {
    ...context,
    url: sanitizedUrl.value,
    route: sanitizedRoute.value,
    selector: redactBounded(context.selector, limits.maxSelectorLength),
    domPath: redactBounded(context.domPath, limits.maxDomPathLength),
    elementText: redactBounded(context.elementText, limits.maxElementTextLength),
    htmlExcerpt: redactBounded(context.htmlExcerpt, limits.maxHtmlExcerptLength),
  };
  if (sanitized.ariaLabel !== undefined) {
    sanitized.ariaLabel = redactBounded(sanitized.ariaLabel, limits.maxAriaLabelLength);
  }
  if (sanitized.testId !== undefined) {
    sanitized.testId = redactBounded(sanitized.testId, limits.maxTestIdLength);
  }
  if (sanitized.anchor !== undefined) {
    sanitized.anchor = {
      ...sanitized.anchor,
      value: redactBounded(sanitized.anchor.value, limits.maxAnchorValueLength),
      ...(sanitized.anchor.selector !== undefined
        ? { selector: redactBounded(sanitized.anchor.selector, limits.maxSelectorLength) }
        : {}),
    };
  }
  if (sanitized.environment !== undefined) {
    const env = { ...sanitized.environment };
    if (env.lang !== undefined) {
      env.lang = redactBounded(env.lang, limits.maxLangLength);
    }
    if (env.htmlClass !== undefined) {
      env.htmlClass = redactBounded(env.htmlClass, limits.maxHtmlClassLength);
    }
    if (env.htmlData !== undefined) {
      const safeData: Record<string, string> = {};
      for (const [k, v] of Object.entries(env.htmlData)) {
        if (!containsSensitivePattern(k)) {
          safeData[k] = redactBounded(v, limits.maxHtmlDataValueLength);
        }
      }
      if (Object.keys(safeData).length > 0) {
        env.htmlData = safeData;
      } else {
        delete env.htmlData;
      }
    }
    if (Object.keys(env).length > 0) {
      sanitized.environment = env;
    } else {
      delete sanitized.environment;
    }
  }
  if (sanitized.state !== undefined) {
    sanitized.state = sanitized.state.map((entry) => {
      const safeAttrs: Record<string, string> = {};
      for (const [k, v] of Object.entries(entry.attributes)) {
        safeAttrs[k] = redactBounded(v, limits.maxStateValueLength);
      }
      return {
        ...entry,
        ...(entry.role !== undefined
          ? { role: redactBounded(entry.role, limits.maxRoleLength) }
          : {}),
        attributes: safeAttrs,
      };
    });
  }
  if (sanitized.hostContext !== undefined) {
    const safeHostContext = redactHostContext(sanitized.hostContext, {
      maxStringLength: limits.maxHostContextStringLength,
      maxBytes: limits.maxHostContextBytes,
    });
    if (safeHostContext !== undefined) {
      sanitized.hostContext = safeHostContext;
    } else {
      delete sanitized.hostContext;
    }
  }
  return {
    context: sanitized,
    strippedQuery: sanitizedUrl.strippedQuery || sanitizedRoute.strippedQuery,
  };
}

function sanitizeNotesForWebhook(
  notes: readonly SpotnoteNote[],
  allowlist: Set<string> | null,
  limits: ValidationLimits,
): { notes: SpotnoteNote[]; strippedQuery: boolean } {
  let strippedQuery = false;
  const sanitizedNotes = notes.map((note) => {
    const result = sanitizeNoteContextForWebhook(note.context, allowlist, limits);
    if (result.strippedQuery) {
      strippedQuery = true;
    }
    return {
      ...note,
      context: result.context,
    };
  });
  return { notes: sanitizedNotes, strippedQuery };
}

function computeUserSubject(secret: string, project: string, userId: string): string {
  return createHmac('sha256', secret)
    .update(`subject\0${project}\0${userId}`)
    .digest('hex')
    .slice(0, 16);
}

type AuthenticatedUserResult =
  | { status: 'authenticated'; user: SpotnoteUser }
  | { status: 'unauthenticated' }
  | { status: 'invalid'; error: Error };

async function resolveAuthenticatedUser(
  request: Request,
  options: SpotnoteServerOptions,
): Promise<AuthenticatedUserResult> {
  let rawUser: SpotnoteUser | null;
  try {
    rawUser = await options.getUser(request);
  } catch (error) {
    return {
      status: 'invalid',
      error: error instanceof Error ? error : new Error('getUser() threw an error.'),
    };
  }

  if (rawUser === null || rawUser === undefined) {
    return { status: 'unauthenticated' };
  }

  const id = typeof rawUser.id === 'string' ? rawUser.id.trim() : '';
  const email = typeof rawUser.email === 'string' ? normalizeEmail(rawUser.email) : null;

  if (!id || id.length > MAX_USER_ID_LENGTH) {
    return { status: 'invalid', error: new Error('getUser() returned an invalid user id.') };
  }
  if (!email) {
    return { status: 'invalid', error: new Error('getUser() returned an invalid user email.') };
  }

  return {
    status: 'authenticated',
    user: {
      id,
      email,
      isAdmin: rawUser.isAdmin === true,
    },
  };
}

/**
 * Create a self-contained Spotnote Fetch server with `/status`, `/notes`, and `/admin`
 * routes backed by a dedicated `node:sqlite` store.
 */
export function createSpotnoteServer(options: SpotnoteServerOptions): SpotnoteServer {
  if (typeof options.getUser !== 'function') {
    throw new Error('Spotnote getUser must be a function.');
  }

  if (options.project !== undefined && !options.project.trim()) {
    throw new Error('Spotnote project must be a non-empty string.');
  }

  // Validate explicit webhookUrl eagerly; env-based SPOTNOTE_WEBHOOK_URL is resolved lazily
  // so builds (e.g. `next build`) succeed before runtime env vars are injected.
  const explicitWebhookUrl =
    options.webhookUrl !== undefined ? validateWebhookUrl(options.webhookUrl) : undefined;
  // Same split for the signing secret. A blank value means "not set".
  const explicitSigningKey = options.webhookSecret?.trim()
    ? decodeWebhookSecret(options.webhookSecret)
    : undefined;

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

  const hasExplicitBasePath = Boolean(options.basePath?.trim());
  const basePath = normalizeBasePath(options.basePath);
  const allowedQueryParams = normalizeAllowedQueryParams(options.allowedQueryParams);
  const rateLimitStore = options.rateLimit?.store ?? new MemoryRateLimitStore();
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const now = options.now ?? (() => Date.now());
  const generateBatchId = options.generateBatchId ?? (() => randomUUID());
  const onError = options.onError ?? defaultOnError;
  const onWarn = options.onWarn ?? ((message: string) => console.warn(message));

  let storeInstance: SpotnoteStore | null = null;
  let warnedAboutStrippedQuery = false;

  function getStore(): SpotnoteStore {
    if (!storeInstance) {
      const dbPath = options.dbPath ?? process.env.SPOTNOTE_DB_PATH;
      storeInstance = new SpotnoteStore({
        dbPath,
        onWarn: options.onWarn,
        now,
      });
    }
    return storeInstance;
  }

  function resolveProjectName(): string | null {
    const project = (options.project ?? process.env.SPOTNOTE_PROJECT ?? '').trim();
    return project || null;
  }

  function resolveRepoName(): string | undefined {
    const repo = (options.repo ?? process.env.SPOTNOTE_APP_REPO ?? '').trim();
    return repo || undefined;
  }

  function resolveDefaultBuild(): string | undefined {
    const build = (
      options.build ??
      process.env.SPOTNOTE_APP_BUILD ??
      process.env.NEXT_PUBLIC_APP_BUILD ??
      ''
    ).trim();
    return build || undefined;
  }

  function resolveRuntimeWebhookUrl(): string | null {
    if (explicitWebhookUrl) {
      return explicitWebhookUrl;
    }
    const envUrl = process.env.SPOTNOTE_WEBHOOK_URL?.trim();
    if (!envUrl) {
      return null;
    }
    return validateWebhookUrl(envUrl);
  }

  function resolveRuntimeSigningKey(): Buffer | null {
    if (explicitSigningKey) {
      return explicitSigningKey;
    }
    const envSecret = process.env.SPOTNOTE_WEBHOOK_SECRET?.trim();
    return envSecret ? decodeWebhookSecret(envSecret) : null;
  }

  async function resolveWebhookHeaders(): Promise<Record<string, string>> {
    if (options.webhookHeaders !== undefined) {
      return typeof options.webhookHeaders === 'function'
        ? await options.webhookHeaders()
        : options.webhookHeaders;
    }
    const envToken = process.env.SPOTNOTE_WEBHOOK_TOKEN?.trim();
    return envToken ? { Authorization: `Bearer ${envToken}` } : {};
  }

  async function handleStatus(request: Request, project: string): Promise<Response> {
    if (request.method.toUpperCase() !== 'GET') {
      return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Only GET requests are supported.', {
        headers: { allow: 'GET' },
      });
    }

    const auth = await resolveAuthenticatedUser(request, options);
    if (auth.status === 'invalid') {
      onError(auth.error, { stage: 'auth' });
      return errorResponse(500, 'INTERNAL_ERROR', 'Authentication check failed.');
    }
    if (auth.status === 'unauthenticated') {
      return jsonResponse(200, { enabled: false }, { vary: 'Cookie, Authorization' });
    }

    let enabled: boolean;
    let subject: string | undefined;
    try {
      const store = getStore();
      enabled = store.isUserEnabled(project, auth.user.email);
      if (enabled) {
        subject = computeUserSubject(store.getCsrfSecret(), project, auth.user.id);
      }
    } catch (error) {
      onError(error, { stage: 'store' });
      return errorResponse(503, 'SERVICE_UNAVAILABLE', 'Spotnote store is unavailable.');
    }

    const body: SpotnoteStatusResponse =
      enabled && subject ? { enabled: true, subject } : { enabled };
    return jsonResponse(200, body, { vary: 'Cookie, Authorization' });
  }

  async function handleNotes(request: Request, project: string): Promise<Response> {
    if (request.method.toUpperCase() !== 'POST') {
      return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Only POST requests are supported.', {
        headers: { allow: 'POST' },
      });
    }

    if (!verifySameOrigin(request, { requireOriginOrReferer: false })) {
      return errorResponse(403, 'FORBIDDEN', 'Cross-origin note submissions are not allowed.');
    }

    const auth = await resolveAuthenticatedUser(request, options);
    if (auth.status === 'invalid') {
      onError(auth.error, { stage: 'auth' });
      return errorResponse(500, 'INTERNAL_ERROR', 'Authentication check failed.');
    }
    if (auth.status === 'unauthenticated') {
      return errorResponse(401, 'UNAUTHORIZED', 'Authentication is required to submit notes.');
    }

    let enabled: boolean;
    try {
      enabled = getStore().isUserEnabled(project, auth.user.email);
    } catch (error) {
      onError(error, { stage: 'store' });
      return errorResponse(503, 'SERVICE_UNAVAILABLE', 'Spotnote store is unavailable.');
    }

    if (!enabled) {
      return errorResponse(403, 'FORBIDDEN', 'You do not have permission to submit notes.');
    }

    let rateLimitResult: RateLimitResult;
    try {
      rateLimitResult = await rateLimitStore.consume(`${project}:${auth.user.id}`, {
        limit: rateLimitCount,
        windowMs: rateLimitWindowMs,
        now: now(),
      });
    } catch (error) {
      onError(error, { stage: 'rate_limit' });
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

    if (!isMediaType(request.headers.get('content-type'), 'application/json')) {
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
      onError(error, { stage: 'internal' });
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
      return errorResponse(400, validation.code, 'Note batch payload failed validation.', {
        details: validation.issues,
        headers: rlHeaders,
      });
    }

    let webhookUrl: string | null;
    let signingKey: Buffer | null;
    try {
      webhookUrl = resolveRuntimeWebhookUrl();
      signingKey = resolveRuntimeSigningKey();
    } catch (error) {
      onError(error, { stage: 'config' });
      return errorResponse(
        503,
        'SERVICE_UNAVAILABLE',
        'Spotnote webhook is not configured correctly.',
        { headers: rlHeaders },
      );
    }

    if (!webhookUrl) {
      onError(new Error('SPOTNOTE_WEBHOOK_URL is not configured.'), { stage: 'config' });
      return errorResponse(503, 'SERVICE_UNAVAILABLE', 'Spotnote webhook is not configured.', {
        headers: rlHeaders,
      });
    }

    const batchId = generateBatchId();
    const submittedAt = new Date(now()).toISOString();
    const effectiveBuild = validation.data.build ?? resolveDefaultBuild();
    const repo = resolveRepoName();

    const appPayload: SpotnoteWebhookPayload['app'] = { name: project };
    if (repo) {
      appPayload.repo = repo;
    }
    if (effectiveBuild) {
      appPayload.build = effectiveBuild;
    }

    // Defense-in-depth: strip non-allowlisted query/fragment and redact PII server-side
    // so LGPD guarantees hold even if a non-widget client submits directly to /notes.
    const sanitizedResult = sanitizeNotesForWebhook(
      validation.data.notes,
      allowedQueryParams,
      limits,
    );
    const sanitizedNotes = sanitizedResult.notes;
    if (sanitizedResult.strippedQuery && !warnedAboutStrippedQuery) {
      warnedAboutStrippedQuery = true;
      onWarn(
        '[spotnote] Stripped non-allowlisted query parameters from submitted note url/route. If you allowlisted query params on <Spotnote /> or <spotnote-widget>, pass the same allowedQueryParams to createSpotnote() / createSpotnoteServer().',
      );
    }

    const webhookPayload: SpotnoteWebhookPayload = {
      schemaVersion: SPOTNOTE_SCHEMA_VERSION,
      batchId,
      submittedAt,
      untrustedDataNotice: UNTRUSTED_DATA_NOTICE,
      app: appPayload,
      reporter: {
        userId: auth.user.id,
      },
      notes: sanitizedNotes,
    };

    try {
      const extraWebhookHeaders = await resolveWebhookHeaders();
      const headers = new Headers(extraWebhookHeaders);
      headers.set('content-type', 'application/json; charset=utf-8');
      headers.set('accept', 'application/json');
      headers.set('x-spotnote-batch-id', batchId);
      headers.set('x-spotnote-schema-version', String(SPOTNOTE_SCHEMA_VERSION));

      // Serialize once: the signature must cover exactly the bytes sent.
      const body = JSON.stringify(webhookPayload);
      if (signingKey) {
        const webhookId = computeWebhookId(project, auth.user.id, sanitizedNotes);
        const signed = signWebhook(signingKey, webhookId, Math.floor(now() / 1_000), body);
        // set() is case-insensitive, so webhookHeaders cannot override these.
        for (const [name, value] of Object.entries(signed)) {
          headers.set(name, value);
        }
      }

      const upstreamResponse = await fetchImpl(webhookUrl, {
        method: 'POST',
        headers,
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(webhookTimeoutMs),
      });

      if (!upstreamResponse.ok) {
        onError(new Error(`Spotnote webhook responded with HTTP ${upstreamResponse.status}.`), {
          stage: 'webhook',
        });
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
          noteCount: sanitizedNotes.length,
        },
        rlHeaders,
      );
    } catch (error) {
      onError(error, { stage: 'webhook' });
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
  }

  async function requireAdminUser(
    request: Request,
  ): Promise<{ ok: true; user: SpotnoteUser } | { ok: false; response: Response }> {
    const auth = await resolveAuthenticatedUser(request, options);
    if (auth.status === 'invalid') {
      onError(auth.error, { stage: 'auth' });
      return {
        ok: false,
        response: errorResponse(500, 'INTERNAL_ERROR', 'Authentication check failed.'),
      };
    }
    if (auth.status === 'unauthenticated') {
      return {
        ok: false,
        response: errorResponse(401, 'UNAUTHORIZED', 'Authentication is required.'),
      };
    }
    if (auth.user.isAdmin !== true) {
      return {
        ok: false,
        response: errorResponse(403, 'FORBIDDEN', 'Admin access is required.'),
      };
    }
    return { ok: true, user: auth.user };
  }

  async function handleAdmin(
    request: Request,
    project: string,
    segments: string[],
  ): Promise<Response> {
    const method = request.method.toUpperCase();

    if (segments.length === 2 && segments[1] === 'styles.css') {
      if (method !== 'GET') {
        return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Only GET requests are supported.', {
          headers: { allow: 'GET' },
        });
      }
      const adminAuth = await requireAdminUser(request);
      if (!adminAuth.ok) {
        return adminAuth.response;
      }
      return renderAdminStylesheetResponse();
    }

    if (segments.length !== 1) {
      return errorResponse(404, 'NOT_FOUND', 'Spotnote route not found.');
    }

    if (method !== 'GET' && method !== 'POST') {
      return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Only GET and POST requests are supported.', {
        headers: { allow: 'GET, POST' },
      });
    }

    const adminAuth = await requireAdminUser(request);
    if (!adminAuth.ok) {
      return adminAuth.response;
    }

    let store: SpotnoteStore;
    try {
      store = getStore();
    } catch (error) {
      onError(error, { stage: 'store' });
      return errorResponse(503, 'SERVICE_UNAVAILABLE', 'Spotnote store is unavailable.');
    }

    const adminPath = resolveAdminPath(request, basePath);
    const currentNow = now();

    if (method === 'GET') {
      let noticeKey: string | null = null;
      try {
        noticeKey = new URL(request.url).searchParams.get('notice');
      } catch {
        noticeKey = null;
      }
      return renderAdminPage({
        request,
        project,
        user: adminAuth.user,
        store,
        adminPath,
        nowMs: currentNow,
        noticeKey,
      });
    }

    // POST /admin: strict same-origin + signed double-submit CSRF protection
    if (!verifySameOrigin(request, { requireOriginOrReferer: true })) {
      onError(new Error('Admin POST failed same-origin check.'), { stage: 'csrf' });
      return errorResponse(403, 'CSRF_INVALID', 'Cross-origin admin requests are not allowed.');
    }

    if (!isMediaType(request.headers.get('content-type'), 'application/x-www-form-urlencoded')) {
      return errorResponse(
        415,
        'UNSUPPORTED_MEDIA_TYPE',
        'Content-Type must be application/x-www-form-urlencoded.',
      );
    }

    let rawBody: string;
    try {
      rawBody = await readTextWithByteLimit(request, MAX_ADMIN_BODY_BYTES);
    } catch (error) {
      if (error instanceof PayloadTooLargeError) {
        return errorResponse(413, 'PAYLOAD_TOO_LARGE', 'Admin form payload is too large.');
      }
      onError(error, { stage: 'internal' });
      return errorResponse(400, 'VALIDATION_ERROR', 'Could not read admin form body.');
    }

    const formData = new URLSearchParams(rawBody);
    const cookieToken = parseCookie(request.headers.get('cookie'), CSRF_COOKIE_NAME);
    const formToken = formData.get(CSRF_FORM_FIELD);

    if (
      !verifyCsrfToken(
        store.getCsrfSecret(),
        project,
        adminAuth.user.id,
        cookieToken,
        formToken,
        currentNow,
      )
    ) {
      onError(new Error('Admin POST failed CSRF token verification.'), { stage: 'csrf' });
      return errorResponse(403, 'CSRF_INVALID', 'Invalid or expired CSRF token.');
    }

    try {
      return handleAdminAction({
        formData,
        project,
        user: adminAuth.user,
        store,
        adminPath,
        nowMs: currentNow,
      });
    } catch (error) {
      onError(error, { stage: 'store' });
      return errorResponse(503, 'SERVICE_UNAVAILABLE', 'Could not update Spotnote store.');
    }
  }

  async function handler(request: Request, subpathOverride?: string[]): Promise<Response> {
    const project = resolveProjectName();
    if (!project) {
      onError(new Error('Spotnote project name is not configured.'), { stage: 'config' });
      return errorResponse(500, 'INTERNAL_ERROR', 'Spotnote project is not configured.');
    }

    const segments = resolveSubpathSegments(
      request,
      basePath,
      hasExplicitBasePath,
      subpathOverride,
    );
    const first = segments[0]?.toLowerCase();

    if (first === 'status' && segments.length === 1) {
      return handleStatus(request, project);
    }
    if (first === 'notes' && segments.length === 1) {
      return handleNotes(request, project);
    }
    if (first === 'admin') {
      return handleAdmin(request, project, segments);
    }

    return errorResponse(404, 'NOT_FOUND', 'Spotnote route not found.');
  }

  function routeHandler(request: Request): Promise<Response> {
    return handler(request);
  }

  async function removeUser(input: SpotnoteRemoveUserInput): Promise<RemoveSpotnoteUserResult> {
    const project = resolveProjectName();
    if (!project) {
      throw new Error('Spotnote project name is required to remove a user.');
    }

    let deletedEnabledUsers = 0;
    let scrubbedAuditReferences = 0;
    const rawEmail = input.email?.trim() ?? '';
    if (rawEmail) {
      const storeResult = getStore().removeUserData(project, rawEmail);
      deletedEnabledUsers = storeResult.deletedEnabledUsers;
      scrubbedAuditReferences = storeResult.scrubbedAuditReferences;
    }

    let clearedRateLimit = false;
    const trimmedUserId = input.userId?.trim() ?? '';
    if (trimmedUserId && typeof rateLimitStore.delete === 'function') {
      const deleted = await rateLimitStore.delete(`${project}:${trimmedUserId}`);
      clearedRateLimit = deleted === undefined ? true : Boolean(deleted);
    }

    return {
      removed: deletedEnabledUsers > 0 || scrubbedAuditReferences > 0 || clearedRateLimit,
      deletedEnabledUsers,
      scrubbedAuditReferences,
      clearedRateLimit,
    };
  }

  function close(): void {
    if (storeInstance) {
      storeInstance.close();
      storeInstance = null;
    }
  }

  return {
    handler,
    GET: routeHandler,
    POST: routeHandler,
    removeUser,
    close,
  };
}
