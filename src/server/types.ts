/*!
 * Spotnote - https://github.com/fonchaves/spotnote
 * Copyright (c) 2026 Leandro F. Chaves
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

export {
  type BoundingBox,
  type ColorSchemePreference,
  type DocumentEnvironment,
  type ElementStateEntry,
  type NoteAnchor,
  type NoteAnchorKind,
  type NoteContext,
  SPOTNOTE_SCHEMA_VERSION,
  type SpotnoteBatchRequest,
  type SpotnoteContextProvider,
  type SpotnoteErrorCode,
  type SpotnoteHostContext,
  type SpotnoteJsonPrimitive,
  type SpotnoteJsonValue,
  type SpotnoteNote,
  type SpotnoteSchemaVersion,
  type SpotnoteStatusResponse,
  UNTRUSTED_DATA_NOTICE,
  type ViewportInfo,
} from '../shared/types.js';

import type {
  SPOTNOTE_SCHEMA_VERSION,
  SpotnoteErrorCode,
  SpotnoteNote,
  UNTRUSTED_DATA_NOTICE,
} from '../shared/types.js';

export interface SpotnoteUser {
  /** Host application's internal user ID (forwarded in webhook payload; never email). */
  id: string;
  /**
   * Verified email address used for admin enable/disable lookup in Spotnote's SQLite store.
   * Return only a verified email; return `null` from `getUser` if the user's email is unverified.
   */
  email: string;
  /** Whether the user can access `/admin` to enable/disable Spotnote users for this project. */
  isAdmin?: boolean;
}

/**
 * Host app session lookup returning the signed-in user or `null`.
 * IMPORTANT: Because Spotnote enables users by email, return only a **verified**
 * email address; return `null` if the user's email has not been verified.
 */
export type GetUserFn = (request: Request) => SpotnoteUser | null | Promise<SpotnoteUser | null>;

export interface EnabledUserRecord {
  project: string;
  email: string;
  enabled: boolean;
  updatedAt: string;
  updatedBy: string;
}

export interface SpotnoteWebhookPayload {
  schemaVersion: typeof SPOTNOTE_SCHEMA_VERSION;
  batchId: string;
  submittedAt: string;
  untrustedDataNotice: typeof UNTRUSTED_DATA_NOTICE;
  app: {
    name: string;
    repo?: string;
    build?: string;
  };
  reporter: {
    userId: string;
  };
  notes: SpotnoteNote[];
}

export interface ValidationIssue {
  path: string;
  message: string;
}

export interface SpotnoteErrorBody {
  error: {
    code: SpotnoteErrorCode;
    message: string;
    retryAfterSeconds?: number;
    details?: ValidationIssue[];
  };
}

export interface SpotnoteSuccessBody {
  ok: true;
  batchId: string;
  noteCount: number;
}

export interface RateLimitConsumeOptions {
  limit: number;
  windowMs: number;
  now: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds?: number;
}

export interface RateLimitStore {
  consume(
    key: string,
    options: RateLimitConsumeOptions,
  ): RateLimitResult | Promise<RateLimitResult>;
  delete?(key: string): boolean | Promise<boolean> | Promise<void> | undefined;
}

export interface ValidationLimits {
  maxBodyBytes: number;
  maxNotesPerBatch: number;
  maxNoteTextLength: number;
  maxTagLength: number;
  maxRoleLength: number;
  maxAriaLabelLength: number;
  maxTestIdLength: number;
  maxElementTextLength: number;
  maxHtmlExcerptLength: number;
  maxSelectorLength: number;
  maxDomPathLength: number;
  maxUrlLength: number;
  maxRouteLength: number;
  maxBuildLength: number;
  maxIdLength: number;
  maxAnchorValueLength: number;
  maxAnchorDistance: number;
  maxLangLength: number;
  maxHtmlClassLength: number;
  maxHtmlDataEntries: number;
  maxHtmlDataKeyLength: number;
  maxHtmlDataValueLength: number;
  maxStateEntries: number;
  maxStateAttrsPerEntry: number;
  maxStateValueLength: number;
  maxHostContextBytes: number;
  maxHostContextDepth: number;
  maxHostContextKeys: number;
  maxHostContextKeyLength: number;
  maxHostContextStringLength: number;
  maxHostContextArrayLength: number;
}

export interface SpotnoteRateLimitConfig {
  limit?: number;
  windowMs?: number;
  store?: RateLimitStore;
}

export interface SpotnoteErrorContext {
  stage: 'auth' | 'store' | 'rate_limit' | 'csrf' | 'webhook' | 'config' | 'internal';
}

export interface SpotnoteServerOptions {
  /** Project identifier (e.g. `'my-app'` or `'other-app'`). Defaults to `process.env.SPOTNOTE_PROJECT`. */
  project?: string;
  /** Optional GitHub repository in `owner/name` form. Defaults to `process.env.SPOTNOTE_APP_REPO`. */
  repo?: string;
  /** Optional build identifier. Defaults to `process.env.SPOTNOTE_APP_BUILD ?? process.env.NEXT_PUBLIC_APP_BUILD`. */
  build?: string;
  /** Host app session lookup returning `{ id, email, isAdmin }` (verified email only) or `null`. */
  getUser: GetUserFn;
  /** Server-only webhook URL. Defaults to `process.env.SPOTNOTE_WEBHOOK_URL`. */
  webhookUrl?: string;
  /**
   * Server-only Standard Webhooks signing secret (`whsec_<base64>`, 24 to 64 key bytes).
   * Defaults to `process.env.SPOTNOTE_WEBHOOK_SECRET`; requests are unsigned when blank or unset.
   */
  webhookSecret?: string;
  /** Optional extra headers for webhook requests (defaults to Bearer `$SPOTNOTE_WEBHOOK_TOKEN` if set). */
  webhookHeaders?:
    | Record<string, string>
    | (() => Record<string, string> | Promise<Record<string, string>>);
  /** Timeout in ms for forwarding a batch to the webhook. Defaults to 10,000 ms. */
  webhookTimeoutMs?: number;
  /** SQLite file path. Defaults to `process.env.SPOTNOTE_DB_PATH`; warns and uses `:memory:` if unset. */
  dbPath?: string;
  /**
   * Base route prefix where this handler is mounted. Defaults to `'/api/spotnote'`.
   * If you mount the route outside `/api/spotnote`, pass the same `basePath` to both
   * `createSpotnote({ basePath })` / `createSpotnoteServer({ basePath })` and `<Spotnote basePath="..." />`.
   */
  basePath?: string;
  /**
   * Query parameter names explicitly allowed to survive server-side URL/route sanitization.
   * Must also be set here whenever `<Spotnote allowedQueryParams={[...]} />` or
   * `<spotnote-widget allowed-query-params="...">` allowlists query parameters on the client,
   * otherwise the server strips them before forwarding to the webhook.
   */
  allowedQueryParams?: readonly string[];
  rateLimit?: SpotnoteRateLimitConfig;
  limits?: Partial<ValidationLimits>;
  fetch?: typeof fetch;
  now?: () => number;
  generateBatchId?: () => string;
  /** Error logger. Defaults to logging `[spotnote] <stage>: <sanitized message>` without URLs or note text. */
  onError?: (error: unknown, context: SpotnoteErrorContext) => void;
  onWarn?: (message: string) => void;
}

export interface SpotnoteRemoveUserInput {
  /** User email address to erase from Spotnote's SQLite store for this project. */
  email?: string;
  /** Optional host user ID whose rate-limit state should also be cleared. */
  userId?: string;
}

export interface RemoveSpotnoteUserOptions extends SpotnoteRemoveUserInput {
  /** Project identifier. Defaults to `process.env.SPOTNOTE_PROJECT`. */
  project?: string;
  /** SQLite file path. Defaults to `process.env.SPOTNOTE_DB_PATH`. */
  dbPath?: string;
  onWarn?: (message: string) => void;
}

export interface RemoveSpotnoteUserResult {
  /** True if any stored record or rate-limit entry for this user was deleted or scrubbed. */
  removed: boolean;
  /** Number of rows deleted from `spotnote_enabled_users`. */
  deletedEnabledUsers: number;
  /** Number of rows in `spotnote_enabled_users` whose `updated_by` reference was scrubbed. */
  scrubbedAuditReferences: number;
  /** Whether a rate-limit bucket for `userId` was cleared on this server instance. */
  clearedRateLimit: boolean;
}

export interface SpotnoteNextRoute {
  GET: (request: Request) => Promise<Response>;
  POST: (request: Request) => Promise<Response>;
  /**
   * Optional helper to erase all data Spotnote stores for a user in this project
   * (enabled-user row, `updated_by` audit references, and in-memory/pluggable rate-limit state).
   */
  removeUser: (input: SpotnoteRemoveUserInput) => Promise<RemoveSpotnoteUserResult>;
  close: () => void;
}

export interface SpotnoteServer extends SpotnoteNextRoute {
  handler: (request: Request, subpathOverride?: string[]) => Promise<Response>;
}
