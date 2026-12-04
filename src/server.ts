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
  type SpotnoteErrorBody,
  type SpotnoteErrorCode,
  type SpotnoteErrorContext,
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
  SUPPORTED_SCHEMA_VERSIONS,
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
