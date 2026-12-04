import {
  normalizeBasePath,
  registerSpotnoteWidget,
  SpotnoteWidget,
} from './widget/spotnote-widget.js';

registerSpotnoteWidget();

export {
  captureBoundingBox,
  captureElementContext,
  captureViewport,
  type SanitizePageUrlOptions,
  sanitizePageUrl,
} from './widget/capture.js';
export {
  EN_LABELS,
  ES_LABELS,
  formatErrorMessage,
  PT_BR_LABELS,
  resolveLabels,
} from './widget/locales.js';
export {
  containsSensitivePattern,
  createSanitizedClone,
  DEFAULT_MAX_ELEMENT_TEXT_LENGTH,
  DEFAULT_MAX_HTML_EXCERPT_LENGTH,
  DEFAULT_MAX_HTML_TEXT_BUDGET,
  DEFAULT_MAX_STATIC_LABEL_LENGTH,
  extractMaskedElementText,
  extractMaskedHtmlExcerpt,
  isContentEditableElement,
  isFormFieldElement,
  isInsideMaskedSubtree,
  MASK_ATTRIBUTE,
  REDACTED_PLACEHOLDER,
  redactSensitivePatterns,
  sanitizeStaticLabel,
  sanitizeUrlAttributeValue,
} from './widget/masking.js';
export {
  buildDomPath,
  buildStableSelector,
  escapeCssAttrValue,
  escapeCssIdent,
  findStableAnchor,
  TEST_ID_ATTRIBUTES,
} from './widget/selector.js';
export {
  clearFailedBatch,
  clearScopedFailedBatches,
  DEFAULT_STORAGE_KEY,
  loadFailedBatch,
  saveFailedBatch,
  scopeStorageKey,
} from './widget/storage.js';
export {
  type BoundingBox,
  type NoteAnchor,
  type NoteAnchorKind,
  type NoteContext,
  type PersistedFailedBatch,
  SPOTNOTE_SCHEMA_VERSION,
  type SpotnoteBatchRequest,
  type SpotnoteErrorCode,
  type SpotnoteHeadersProvider,
  type SpotnoteLabels,
  type SpotnoteLocale,
  type SpotnoteNote,
  type SpotnoteSchemaVersion,
  type SpotnoteStatusResponse,
  type SpotnoteTheme,
  type SpotnoteWidgetPosition,
  SUPPORTED_SCHEMA_VERSIONS,
  type ViewportInfo,
} from './widget/types.js';
export { normalizeBasePath, registerSpotnoteWidget, SpotnoteWidget };
