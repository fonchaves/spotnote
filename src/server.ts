/*!
 * Spotnote - https://github.com/fonchaves/spotnote
 * Copyright (c) 2026 Leandro F. Chaves
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

export { ADMIN_CSP_HEADER, ADMIN_REFERRER_POLICY } from './server/admin.js';
export { CSRF_COOKIE_NAME, CSRF_FORM_FIELD, verifySameOrigin } from './server/csrf.js';
export { createSpotnoteServer } from './server/handler.js';
export { MemoryRateLimitStore, type MemoryRateLimitStoreOptions } from './server/rate-limit.js';
export {
  LATEST_SCHEMA_VERSION,
  normalizeEmail,
  removeUser,
  SpotnoteStore,
  type SpotnoteStoreOptions,
} from './server/store.js';
export {
  type BoundingBox,
  type ColorSchemePreference,
  type DocumentEnvironment,
  type ElementStateEntry,
  type EnabledUserRecord,
  type GetUserFn,
  type NoteAnchor,
  type NoteAnchorKind,
  type NoteContext,
  type RateLimitConsumeOptions,
  type RateLimitResult,
  type RateLimitStore,
  type RemoveSpotnoteUserOptions,
  type RemoveSpotnoteUserResult,
  SPOTNOTE_SCHEMA_VERSION,
  type SpotnoteBatchRequest,
  type SpotnoteContextProvider,
  type SpotnoteErrorBody,
  type SpotnoteErrorCode,
  type SpotnoteErrorContext,
  type SpotnoteHostContext,
  type SpotnoteJsonPrimitive,
  type SpotnoteJsonValue,
  type SpotnoteNextRoute,
  type SpotnoteNote,
  type SpotnoteRateLimitConfig,
  type SpotnoteRemoveUserInput,
  type SpotnoteSchemaVersion,
  type SpotnoteServer,
  type SpotnoteServerOptions,
  type SpotnoteStatusResponse,
  type SpotnoteSuccessBody,
  type SpotnoteUser,
  type SpotnoteWebhookPayload,
  UNTRUSTED_DATA_NOTICE,
  type ValidationIssue,
  type ValidationLimits,
  type ViewportInfo,
} from './server/types.js';
export {
  DEFAULT_VALIDATION_LIMITS,
  resolveValidationLimits,
  type ValidationResult,
  validateBatchPayload,
} from './server/validation.js';
