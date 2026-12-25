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
  type ViewportInfo,
} from '../shared/types.js';

import type { SpotnoteErrorCode, SpotnoteNote, SpotnoteSchemaVersion } from '../shared/types.js';

export type SpotnoteLocale = 'pt-BR' | 'en' | 'es';

export type SpotnoteWidgetPosition = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';

export type SpotnoteTheme = 'light' | 'dark' | 'auto';

export interface SpotnoteLabels {
  inspectButton: string;
  inspectActiveButton: string;
  inspectBanner: string;
  panelTitle: string;
  openListAriaLabel: string;
  emptyState: string;
  composerTitle: string;
  composerPlaceholder: string;
  saveButton: string;
  cancelButton: string;
  editButton: string;
  removeButton: string;
  locateButton: string;
  sendButton: string;
  sendingButton: string;
  retryButton: string;
  closeButton: string;
  errorDefault: string;
  errorMessages: Partial<Record<SpotnoteErrorCode, string>>;
}

export type SpotnoteHeadersProvider =
  | Record<string, string>
  | (() => Record<string, string> | Promise<Record<string, string>>);

export interface PersistedFailedBatch {
  schemaVersion: SpotnoteSchemaVersion;
  build?: string;
  notes: SpotnoteNote[];
  errorCode?: SpotnoteErrorCode;
  errorMessage?: string;
  failedAt: string;
}
