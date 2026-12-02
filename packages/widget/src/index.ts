import { registerSpotnoteWidget, SpotnoteWidget } from './spotnote-widget.js';

registerSpotnoteWidget();

export {
  captureBoundingBox,
  captureElementContext,
  captureViewport,
  type SanitizePageUrlOptions,
  sanitizePageUrl,
} from './capture.js';
export { EN_LABELS, formatErrorMessage, PT_BR_LABELS, resolveLabels } from './locales.js';
export {
  createSanitizedClone,
  DEFAULT_MAX_ELEMENT_TEXT_LENGTH,
  DEFAULT_MAX_HTML_EXCERPT_LENGTH,
  extractMaskedElementText,
  extractMaskedHtmlExcerpt,
  isContentEditableElement,
  isFormFieldElement,
  isInsideMaskedSubtree,
  MASK_ATTRIBUTE,
  REDACTED_PLACEHOLDER,
  sanitizeUrlAttributeValue,
} from './masking.js';
export {
  buildDomPath,
  buildStableSelector,
  escapeCssAttrValue,
  escapeCssIdent,
} from './selector.js';
export {
  clearFailedBatch,
  DEFAULT_STORAGE_KEY,
  loadFailedBatch,
  saveFailedBatch,
} from './storage.js';
export {
  type BoundingBox,
  type NoteContext,
  type PersistedFailedBatch,
  SPOTNOTE_SCHEMA_VERSION,
  type SpotnoteBatchRequest,
  type SpotnoteErrorCode,
  type SpotnoteHeadersProvider,
  type SpotnoteLabels,
  type SpotnoteLocale,
  type SpotnoteNote,
  type SpotnoteWidgetPosition,
  type ViewportInfo,
} from './types.js';
export { registerSpotnoteWidget, SpotnoteWidget };
