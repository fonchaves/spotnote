export const SPOTNOTE_SCHEMA_VERSION = 1 as const;

export type SpotnoteLocale = 'pt-BR' | 'en';

export type SpotnoteWidgetPosition = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';

export type SpotnoteErrorCode =
  | 'METHOD_NOT_ALLOWED'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'RATE_LIMITED'
  | 'PAYLOAD_TOO_LARGE'
  | 'INVALID_JSON'
  | 'VALIDATION_ERROR'
  | 'UPSTREAM_TIMEOUT'
  | 'UPSTREAM_ERROR'
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL_ERROR'
  | 'NETWORK_ERROR'
  | 'MISSING_ENDPOINT'
  | 'UNKNOWN_ERROR';

export interface BoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ViewportInfo {
  width: number;
  height: number;
  scrollX?: number;
  scrollY?: number;
  devicePixelRatio?: number;
}

export interface NoteContext {
  url: string;
  route: string;
  selector: string;
  domPath: string;
  elementText: string;
  htmlExcerpt: string;
  boundingBox: BoundingBox;
  viewport: ViewportInfo;
}

export interface SpotnoteNote {
  id: string;
  text: string;
  capturedAt: string;
  context: NoteContext;
}

export interface SpotnoteBatchRequest {
  schemaVersion: typeof SPOTNOTE_SCHEMA_VERSION;
  build?: string;
  notes: SpotnoteNote[];
}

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
  schemaVersion: typeof SPOTNOTE_SCHEMA_VERSION;
  build?: string;
  notes: SpotnoteNote[];
  errorCode?: SpotnoteErrorCode;
  errorMessage?: string;
  failedAt: string;
}
