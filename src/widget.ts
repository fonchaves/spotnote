/*!
 * Spotnote - https://github.com/fonchaves/spotnote
 * Copyright (c) 2026 Leandro F. Chaves
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import {
  normalizeBasePath,
  registerSpotnoteWidget,
  SpotnoteWidget,
} from './widget/spotnote-widget.js';

registerSpotnoteWidget();

export {
  ALLOWED_STATE_ATTRIBUTES,
  DEFAULT_HOST_CONTEXT_LIMITS,
  type HostContextLimits,
  sanitizeHostContext,
} from './shared/context.js';
export {
  type CaptureElementContextOptions,
  captureBoundingBox,
  captureDocumentEnvironment,
  captureElementContext,
  captureElementState,
  captureHostContext,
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
  type ColorSchemePreference,
  type DocumentEnvironment,
  type ElementStateEntry,
  type NoteAnchor,
  type NoteAnchorKind,
  type NoteContext,
  type PersistedFailedBatch,
  SPOTNOTE_SCHEMA_VERSION,
  type SpotnoteBatchRequest,
  type SpotnoteContextProvider,
  type SpotnoteErrorCode,
  type SpotnoteHeadersProvider,
  type SpotnoteHostContext,
  type SpotnoteJsonPrimitive,
  type SpotnoteJsonValue,
  type SpotnoteLabels,
  type SpotnoteLocale,
  type SpotnoteNote,
  type SpotnoteSchemaVersion,
  type SpotnoteStatusResponse,
  type SpotnoteTheme,
  type SpotnoteWidgetPosition,
  type ViewportInfo,
} from './widget/types.js';
export { normalizeBasePath, registerSpotnoteWidget, SpotnoteWidget };
