export { createSpotnoteHandler } from './handler.js';
export { MemoryRateLimitStore, type MemoryRateLimitStoreOptions } from './rate-limit.js';
export {
  type AuthorizeFn,
  type AuthorizeResult,
  type BoundingBox,
  type NoteContext,
  type RateLimitConsumeOptions,
  type RateLimitResult,
  type RateLimitStore,
  SPOTNOTE_SCHEMA_VERSION,
  type SpotnoteAppConfig,
  type SpotnoteBatchRequest,
  type SpotnoteErrorBody,
  type SpotnoteErrorCode,
  type SpotnoteErrorContext,
  type SpotnoteHandlerOptions,
  type SpotnoteNote,
  type SpotnoteRateLimitConfig,
  type SpotnoteSuccessBody,
  type SpotnoteWebhookPayload,
  UNTRUSTED_DATA_NOTICE,
  type ValidationIssue,
  type ValidationLimits,
  type ViewportInfo,
} from './types.js';
export {
  DEFAULT_VALIDATION_LIMITS,
  resolveValidationLimits,
  type ValidationResult,
  validateBatchPayload,
} from './validation.js';
