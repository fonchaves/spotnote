/*!
 * Spotnote - https://github.com/fonchaves/spotnote
 * Copyright (c) 2026 Leandro F. Chaves
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { captureElementContext, sanitizePageUrl } from './capture.js';
import { formatErrorMessage, resolveLabels } from './locales.js';
import { buildStableSelector } from './selector.js';
import {
  clearFailedBatch,
  clearScopedFailedBatches,
  DEFAULT_STORAGE_KEY,
  loadFailedBatch,
  saveFailedBatch,
  scopeStorageKey,
} from './storage.js';
import { WIDGET_STYLES } from './styles.js';
import {
  SPOTNOTE_SCHEMA_VERSION,
  type SpotnoteBatchRequest,
  type SpotnoteContextProvider,
  type SpotnoteErrorCode,
  type SpotnoteHeadersProvider,
  type SpotnoteLabels,
  type SpotnoteLocale,
  type SpotnoteNote,
  type SpotnoteTheme,
  type SpotnoteWidgetPosition,
} from './types.js';

const BaseHTMLElement: typeof HTMLElement =
  typeof HTMLElement !== 'undefined' ? HTMLElement : (class {} as unknown as typeof HTMLElement);

const VALID_POSITIONS = new Set<SpotnoteWidgetPosition>([
  'bottom-right',
  'bottom-left',
  'top-right',
  'top-left',
]);

const VALID_THEMES = new Set<SpotnoteTheme>(['light', 'dark', 'auto']);

type StyleSheetConstructor = new () => CSSStyleSheet;

const sharedStyleSheets = new WeakMap<StyleSheetConstructor, CSSStyleSheet>();

function getSharedWidgetStyleSheet(win: Window | null): CSSStyleSheet | null {
  const winWithSheet = win as (Window & { CSSStyleSheet?: StyleSheetConstructor }) | null;
  const StyleSheetCtor =
    winWithSheet?.CSSStyleSheet ??
    (typeof CSSStyleSheet !== 'undefined' ? (CSSStyleSheet as StyleSheetConstructor) : undefined);
  if (typeof StyleSheetCtor !== 'function') {
    return null;
  }

  const existing = sharedStyleSheets.get(StyleSheetCtor);
  if (existing) {
    return existing;
  }

  try {
    const sheet = new StyleSheetCtor();
    if (typeof sheet.replaceSync !== 'function') {
      return null;
    }
    sheet.replaceSync(WIDGET_STYLES);
    sharedStyleSheets.set(StyleSheetCtor, sheet);
    return sheet;
  } catch {
    return null;
  }
}

function generateNoteId(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID();
  }
  return `sn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

export function normalizeBasePath(basePath: string): string {
  const trimmed = basePath.trim();
  if (!trimmed || trimmed === '/') {
    return '/api/spotnote';
  }
  return trimmed.replace(/\/+$/, '');
}

type HistoryPatchState = {
  listeners: Set<() => void>;
  origPushState?: History['pushState'];
  origReplaceState?: History['replaceState'];
  wrappedPushState?: History['pushState'];
  wrappedReplaceState?: History['replaceState'];
};

const historyPatches = new WeakMap<History, HistoryPatchState>();

function notifyHistoryListeners(state: HistoryPatchState): void {
  for (const listener of [...state.listeners]) {
    if (state.listeners.has(listener)) {
      listener();
    }
  }
}

function attachHistoryListener(history: History, listener: () => void): void {
  let state = historyPatches.get(history);
  if (!state) {
    state = { listeners: new Set() };
    historyPatches.set(history, state);
  }

  if (!state.wrappedPushState && typeof history.pushState === 'function') {
    const origPushState = history.pushState;
    state.origPushState = origPushState;
    const currentState = state;
    state.wrappedPushState = (...args: Parameters<History['pushState']>) => {
      Reflect.apply(origPushState, history, args);
      notifyHistoryListeners(currentState);
    };
    history.pushState = state.wrappedPushState;
  }

  if (!state.wrappedReplaceState && typeof history.replaceState === 'function') {
    const origReplaceState = history.replaceState;
    state.origReplaceState = origReplaceState;
    const currentState = state;
    state.wrappedReplaceState = (...args: Parameters<History['replaceState']>) => {
      Reflect.apply(origReplaceState, history, args);
      notifyHistoryListeners(currentState);
    };
    history.replaceState = state.wrappedReplaceState;
  }

  state.listeners.add(listener);
}

function detachHistoryListener(history: History, listener: () => void): void {
  const state = historyPatches.get(history);
  if (!state) {
    return;
  }

  state.listeners.delete(listener);
  if (state.listeners.size > 0) {
    return;
  }

  if (state.origPushState && history.pushState === state.wrappedPushState) {
    history.pushState = state.origPushState;
  }
  if (state.origReplaceState && history.replaceState === state.wrappedReplaceState) {
    history.replaceState = state.origReplaceState;
  }

  state.origPushState = undefined;
  state.origReplaceState = undefined;
  state.wrappedPushState = undefined;
  state.wrappedReplaceState = undefined;
  historyPatches.delete(history);
}

export class SpotnoteWidget extends BaseHTMLElement {
  static get observedAttributes(): string[] {
    return [
      'endpoint',
      'base-path',
      'build',
      'locale',
      'storage-key',
      'position',
      'theme',
      'disabled',
      'allowed-query-params',
      'nonce',
    ];
  }

  private _labelsOverride?: Partial<SpotnoteLabels>;
  private _allowedQueryParamsOverride?: string[];
  private _getContext?: SpotnoteContextProvider;
  private _headers?: SpotnoteHeadersProvider;
  private _credentials: RequestCredentials = 'same-origin';
  private _fetchImpl?: typeof fetch;
  private _storage?: Storage | null;
  private _statusGateState: 'direct' | 'pending' | 'enabled' | 'disabled' = 'direct';
  private _statusAbort: AbortController | null = null;
  private _userSubject?: string;
  private _layoutListenersAttached = false;

  private _notes: SpotnoteNote[] = [];
  private _anchors = new Map<string, Element>();
  private _inspecting = false;
  private _panelOpen = false;
  private _sending = false;
  private _hasPersistedFailure = false;
  private _errorCode?: SpotnoteErrorCode;
  private _errorMessage?: string;
  private _editingNoteId: string | null = null;
  private _editingDraft = '';
  private _composerTarget: Element | null = null;
  private _composerSelector = '';
  private _flashTimer: ReturnType<typeof setTimeout> | null = null;
  private _pinRafId: number | null = null;
  private _routeRafId: number | null = null;
  private _rendered = false;
  private _upgrading = false;
  private _hasConnected = false;

  // Shadow DOM references
  private _styleEl: HTMLStyleElement | null = null;
  private _rootEl!: HTMLDivElement;
  private _highlightEl!: HTMLDivElement;
  private _highlightLabelEl!: HTMLDivElement;
  private _pinsEl!: HTMLDivElement;
  private _bannerEl!: HTMLDivElement;
  private _bannerTextEl!: HTMLSpanElement;
  private _bannerCancelBtn!: HTMLButtonElement;
  private _dockEl!: HTMLDivElement;
  private _inspectBtn!: HTMLButtonElement;
  private _panelToggleBtn!: HTMLButtonElement;
  private _panelToggleBadge!: HTMLSpanElement;
  private _panelEl!: HTMLElement;
  private _panelTitleTextEl!: HTMLSpanElement;
  private _panelCountBadge!: HTMLSpanElement;
  private _panelCloseBtn!: HTMLButtonElement;
  private _errorBoxEl!: HTMLDivElement;
  private _errorTextEl!: HTMLDivElement;
  private _retryBtn!: HTMLButtonElement;
  private _listEl!: HTMLDivElement;
  private _sendBtn!: HTMLButtonElement;
  private _composerEl!: HTMLFormElement;
  private _composerTitleEl!: HTMLHeadingElement;
  private _composerSelectorEl!: HTMLDivElement;
  private _composerInputEl!: HTMLTextAreaElement;
  private _composerCancelBtn!: HTMLButtonElement;
  private _composerSaveBtn!: HTMLButtonElement;

  get endpoint(): string {
    const explicit = this.getAttribute('endpoint')?.trim();
    if (explicit) {
      return explicit;
    }
    const base = this.basePath;
    return base ? `${normalizeBasePath(base)}/notes` : '';
  }

  set endpoint(value: string) {
    if (value) {
      this.setAttribute('endpoint', value);
    } else {
      this.removeAttribute('endpoint');
    }
  }

  get basePath(): string {
    return this.getAttribute('base-path')?.trim() ?? '';
  }

  set basePath(value: string) {
    if (value) {
      this.setAttribute('base-path', value);
    } else {
      this.removeAttribute('base-path');
    }
  }

  get build(): string {
    return this.getAttribute('build')?.trim() ?? '';
  }

  set build(value: string) {
    if (value) {
      this.setAttribute('build', value);
    } else {
      this.removeAttribute('build');
    }
  }

  get locale(): SpotnoteLocale {
    const attr = this.getAttribute('locale');
    if (attr === 'en' || attr === 'es') {
      return attr;
    }
    return 'pt-BR';
  }

  set locale(value: SpotnoteLocale) {
    this.setAttribute('locale', value);
  }

  get storageKey(): string {
    return this.getAttribute('storage-key')?.trim() || DEFAULT_STORAGE_KEY;
  }

  set storageKey(value: string) {
    if (value) {
      this.setAttribute('storage-key', value);
    } else {
      this.removeAttribute('storage-key');
    }
  }

  get position(): SpotnoteWidgetPosition {
    const attr = this.getAttribute('position') as SpotnoteWidgetPosition | null;
    return attr && VALID_POSITIONS.has(attr) ? attr : 'bottom-right';
  }

  set position(value: SpotnoteWidgetPosition) {
    this.setAttribute('position', value);
  }

  get theme(): SpotnoteTheme {
    const attr = this.getAttribute('theme') as SpotnoteTheme | null;
    return attr && VALID_THEMES.has(attr) ? attr : 'auto';
  }

  set theme(value: SpotnoteTheme) {
    if (VALID_THEMES.has(value)) {
      this.setAttribute('theme', value);
    } else {
      this.removeAttribute('theme');
    }
  }

  get disabled(): boolean {
    return this.hasAttribute('disabled');
  }

  set disabled(value: boolean) {
    if (value) {
      this.setAttribute('disabled', '');
    } else {
      this.removeAttribute('disabled');
    }
  }

  override get nonce(): string {
    const idlNonce = typeof super.nonce === 'string' ? super.nonce.trim() : '';
    if (idlNonce) {
      return idlNonce;
    }
    return this.getAttribute('nonce')?.trim() ?? '';
  }

  override set nonce(value: string) {
    if ('nonce' in BaseHTMLElement.prototype) {
      super.nonce = value;
    }
    if (value) {
      this.setAttribute('nonce', value);
    } else {
      this.removeAttribute('nonce');
    }
  }

  get labels(): Partial<SpotnoteLabels> | undefined {
    return this._labelsOverride;
  }

  set labels(value: Partial<SpotnoteLabels> | undefined) {
    this._labelsOverride = value;
    this.renderAll();
  }

  get allowedQueryParams(): readonly string[] {
    if (this._allowedQueryParamsOverride !== undefined) {
      return this._allowedQueryParamsOverride;
    }
    const attr = this.getAttribute('allowed-query-params');
    if (!attr) {
      return [];
    }
    return attr
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
  }

  set allowedQueryParams(value: Iterable<string> | undefined) {
    if (value === undefined) {
      this._allowedQueryParamsOverride = undefined;
    } else {
      this._allowedQueryParamsOverride = Array.from(value, (item) => item.trim()).filter(
        (item) => item.length > 0,
      );
    }
    this.renderPins();
  }

  get getContext(): SpotnoteContextProvider | undefined {
    return this._getContext;
  }

  set getContext(value: SpotnoteContextProvider | undefined) {
    this._getContext = value;
  }

  get headers(): SpotnoteHeadersProvider | undefined {
    return this._headers;
  }

  set headers(value: SpotnoteHeadersProvider | undefined) {
    this._headers = value;
  }

  get credentials(): RequestCredentials {
    return this._credentials;
  }

  set credentials(value: RequestCredentials) {
    this._credentials = value;
  }

  get fetchImpl(): typeof fetch | undefined {
    return this._fetchImpl;
  }

  set fetchImpl(value: typeof fetch | undefined) {
    this._fetchImpl = value;
  }

  get storage(): Storage | null | undefined {
    return this._storage;
  }

  set storage(value: Storage | null | undefined) {
    this._storage = value;
  }

  get notes(): readonly SpotnoteNote[] {
    return this._notes;
  }

  get isInspecting(): boolean {
    return this._inspecting;
  }

  private upgradeProperty(prop: keyof SpotnoteWidget): void {
    if (Object.hasOwn(this, prop)) {
      const record = this as unknown as Record<string, unknown>;
      const value = record[prop];
      delete record[prop];
      record[prop] = value;
    }
  }

  connectedCallback(): void {
    this._upgrading = true;
    try {
      this.upgradeProperty('storage');
      this.upgradeProperty('getContext');
      this.upgradeProperty('headers');
      this.upgradeProperty('credentials');
      this.upgradeProperty('fetchImpl');
      this.upgradeProperty('allowedQueryParams');
      this.upgradeProperty('labels');
      this.upgradeProperty('endpoint');
      this.upgradeProperty('basePath');
      this.upgradeProperty('build');
      this.upgradeProperty('locale');
      this.upgradeProperty('storageKey');
      this.upgradeProperty('position');
      this.upgradeProperty('theme');
      this.upgradeProperty('disabled');
      this.upgradeProperty('nonce');
    } finally {
      this._upgrading = false;
    }
    this._hasConnected = true;

    if (this.shouldCheckServerStatus()) {
      this._statusGateState = 'pending';
      void this.checkServerStatus();
      return;
    }
    this._statusGateState = 'direct';
    this.mountActiveWidget();
  }

  disconnectedCallback(): void {
    this._hasConnected = false;
    this.abortStatusCheck();
    this.exitInspectMode();
    this.detachLayoutListeners();
    if (this._flashTimer !== null) {
      clearTimeout(this._flashTimer);
      this._flashTimer = null;
    }
    if (this._pinRafId !== null) {
      this.getWindow()?.cancelAnimationFrame?.(this._pinRafId);
      this._pinRafId = null;
    }
    if (this._routeRafId !== null) {
      this.getWindow()?.cancelAnimationFrame?.(this._routeRafId);
      this._routeRafId = null;
    }
  }

  attributeChangedCallback(name: string): void {
    if (this._upgrading || !this._hasConnected) {
      return;
    }
    if (name === 'base-path' || name === 'endpoint') {
      if (this.isConnected) {
        if (this.shouldCheckServerStatus()) {
          this._statusGateState = 'pending';
          if (this._rendered) {
            this.renderAll();
          }
          void this.checkServerStatus();
          return;
        }
        this.abortStatusCheck();
        this._statusGateState = 'direct';
        this.mountActiveWidget();
        return;
      }
    }
    if (name === 'disabled') {
      if (this.disabled) {
        this.abortStatusCheck();
        this.exitInspectMode();
        this.closeComposer();
      } else if (
        this.isConnected &&
        this.shouldCheckServerStatus() &&
        this._statusGateState !== 'enabled'
      ) {
        this._statusGateState = 'pending';
        void this.checkServerStatus();
        return;
      }
    }
    if (name === 'nonce') {
      if (this._styleEl) {
        this.applyStyleNonce(this._styleEl);
      }
      return;
    }
    if (!this._rendered) {
      return;
    }
    if (name === 'storage-key') {
      this.restoreFailedBatch();
    }
    this.renderAll();
  }

  private shouldCheckServerStatus(): boolean {
    return Boolean(this.basePath) && !this.getAttribute('endpoint')?.trim();
  }

  private mountActiveWidget(): void {
    this.ensureShadowDom();
    this.restoreFailedBatch();
    this.attachLayoutListeners();
    this.renderAll();
  }

  private abortStatusCheck(): void {
    if (this._statusAbort) {
      this._statusAbort.abort();
      this._statusAbort = null;
    }
  }

  private async checkServerStatus(): Promise<void> {
    this.abortStatusCheck();
    const base = this.basePath;
    if (!base || this.disabled) {
      this._statusGateState = 'disabled';
      return;
    }

    const controller = new AbortController();
    this._statusAbort = controller;

    try {
      const extraHeaders =
        typeof this._headers === 'function' ? await this._headers() : (this._headers ?? {});
      if (controller.signal.aborted || !this.isConnected) {
        return;
      }
      const headers = new Headers(extraHeaders);
      headers.set('accept', 'application/json');

      const fetchFn = this._fetchImpl ?? globalThis.fetch;
      const response = await fetchFn(`${normalizeBasePath(base)}/status`, {
        method: 'GET',
        headers,
        credentials: this._credentials,
        signal: controller.signal,
      });

      if (controller.signal.aborted || !this.isConnected) {
        return;
      }

      if (response.ok) {
        const data = (await response.json()) as { enabled?: unknown; subject?: unknown };
        if (controller.signal.aborted || !this.isConnected) {
          return;
        }
        if (data?.enabled === true) {
          this._userSubject =
            typeof data.subject === 'string' && data.subject.trim()
              ? data.subject.trim()
              : undefined;
          this._statusGateState = 'enabled';
          this.mountActiveWidget();
          return;
        }
        // User is signed out or disabled: clear stored failed batches so they cannot leak across users.
        clearScopedFailedBatches(this.storageKey, this.getStorage());
      } else if (response.status === 401 || response.status === 403) {
        clearScopedFailedBatches(this.storageKey, this.getStorage());
      }

      this._userSubject = undefined;
      this._statusGateState = 'disabled';
      this.exitInspectMode();
      this.detachLayoutListeners();
      if (this._rendered) {
        this.renderAll();
      }
    } catch {
      if (controller.signal.aborted || !this.isConnected) {
        return;
      }
      this._statusGateState = 'disabled';
      this.exitInspectMode();
      this.detachLayoutListeners();
      if (this._rendered) {
        this.renderAll();
      }
    } finally {
      if (this._statusAbort === controller) {
        this._statusAbort = null;
      }
    }
  }

  enterInspectMode(): void {
    if (
      this.disabled ||
      this._inspecting ||
      this._statusGateState === 'pending' ||
      this._statusGateState === 'disabled'
    ) {
      return;
    }
    this.closeComposer();
    this._inspecting = true;
    const win = this.getWindow();
    if (win) {
      win.addEventListener('pointermove', this.handlePointerMove, true);
      win.addEventListener('pointerdown', this.handlePointerDown, true);
      win.addEventListener('mousedown', this.handleMouseDown, true);
      win.addEventListener('touchstart', this.handleTouchStart, { capture: true, passive: true });
      win.addEventListener('click', this.handleInspectClick, true);
      win.addEventListener('keydown', this.handleKeyDown, true);
    }
    this.renderAll();
  }

  exitInspectMode(): void {
    if (!this._inspecting) {
      return;
    }
    this._inspecting = false;
    const win = this.getWindow();
    if (win) {
      win.removeEventListener('pointermove', this.handlePointerMove, true);
      win.removeEventListener('pointerdown', this.handlePointerDown, true);
      win.removeEventListener('mousedown', this.handleMouseDown, true);
      win.removeEventListener('touchstart', this.handleTouchStart, true);
      win.removeEventListener('click', this.handleInspectClick, true);
      if (!this._composerTarget) {
        win.removeEventListener('keydown', this.handleKeyDown, true);
      }
    }
    this.hideHighlight();
    this.renderAll();
  }

  openPanel(): void {
    this._panelOpen = true;
    this.renderAll();
  }

  closePanel(): void {
    this._panelOpen = false;
    this.clearEditingState();
    this.renderAll();
  }

  private clearEditingState(): void {
    this._editingNoteId = null;
    this._editingDraft = '';
  }

  addNoteForElement(element: Element, text: string): SpotnoteNote {
    const trimmed = text.trim();
    if (!trimmed) {
      throw new Error('Spotnote text must not be empty.');
    }
    const win = this.getWindow() ?? window;
    const context = captureElementContext(element, win, {
      allowedQueryParams: this.allowedQueryParams,
      getContext: this._getContext,
    });
    const note: SpotnoteNote = {
      id: generateNoteId(),
      text: trimmed,
      capturedAt: new Date().toISOString(),
      context,
    };
    this._notes = [...this._notes, note];
    this._anchors.set(note.id, element);
    this._panelOpen = true;
    this.syncPersistedFailureIfActive();
    this.renderAll();
    return note;
  }

  updateNote(id: string, text: string): boolean {
    if (this._sending) {
      return false;
    }
    const trimmed = text.trim();
    if (!trimmed) {
      return false;
    }
    let updated = false;
    this._notes = this._notes.map((note) => {
      if (note.id === id) {
        updated = true;
        return { ...note, text: trimmed };
      }
      return note;
    });
    if (updated) {
      this.clearEditingState();
      this.syncPersistedFailureIfActive();
      this.renderAll();
    }
    return updated;
  }

  removeNote(id: string): boolean {
    if (this._sending) {
      return false;
    }
    const before = this._notes.length;
    this._notes = this._notes.filter((note) => note.id !== id);
    if (this._notes.length === before) {
      return false;
    }
    this._anchors.delete(id);
    if (this._editingNoteId === id) {
      this.clearEditingState();
    }
    if (this._notes.length === 0) {
      this._errorCode = undefined;
      this._errorMessage = undefined;
      if (this._hasPersistedFailure) {
        this._hasPersistedFailure = false;
        clearFailedBatch(this.getEffectiveStorageKey(), this.getStorage());
      }
    } else {
      this.syncPersistedFailureIfActive();
    }
    this.renderAll();
    return true;
  }

  async sendBatch(): Promise<boolean> {
    if (this._sending || this._notes.length === 0) {
      return false;
    }

    const labels = this.getResolvedLabels();
    const endpoint = this.endpoint;
    if (!endpoint) {
      this.recordFailure('MISSING_ENDPOINT', formatErrorMessage(labels, 'MISSING_ENDPOINT'), 0);
      return false;
    }

    this._sending = true;
    this.renderAll();

    const notesSnapshot = [...this._notes];
    const sentIds = new Set(notesSnapshot.map((note) => note.id));
    const payload: SpotnoteBatchRequest = {
      schemaVersion: SPOTNOTE_SCHEMA_VERSION,
      notes: notesSnapshot,
    };
    if (this.build) {
      payload.build = this.build;
    }

    try {
      const extraHeaders =
        typeof this._headers === 'function' ? await this._headers() : (this._headers ?? {});
      const headers = new Headers(extraHeaders);
      headers.set('content-type', 'application/json');
      headers.set('accept', 'application/json');

      const fetchFn = this._fetchImpl ?? globalThis.fetch;
      const response = await fetchFn(endpoint, {
        method: 'POST',
        headers,
        credentials: this._credentials,
        body: JSON.stringify(payload),
      });

      if (response.ok) {
        let batchId: string | undefined;
        try {
          const data = (await response.json()) as { batchId?: string };
          if (typeof data?.batchId === 'string') {
            batchId = data.batchId;
          }
        } catch {
          // Response body is optional on 2xx.
        }
        const sentCount = notesSnapshot.length;
        this._notes = this._notes.filter((note) => !sentIds.has(note.id));
        for (const id of sentIds) {
          this._anchors.delete(id);
        }
        this.clearEditingState();
        this._errorCode = undefined;
        this._errorMessage = undefined;
        this._hasPersistedFailure = false;
        if (this._notes.length === 0) {
          this._panelOpen = false;
        }
        clearFailedBatch(this.getEffectiveStorageKey(), this.getStorage());
        this.dispatchEvent(
          new CustomEvent('spotnote:sent', {
            bubbles: true,
            composed: true,
            detail: { batchId, noteCount: sentCount },
          }),
        );
        return true;
      }

      let code: SpotnoteErrorCode = 'UNKNOWN_ERROR';
      let retryAfterSeconds: number | undefined;
      try {
        const body = (await response.json()) as {
          error?: { code?: SpotnoteErrorCode; retryAfterSeconds?: number };
        };
        if (typeof body?.error?.code === 'string') {
          code = body.error.code;
        }
        if (typeof body?.error?.retryAfterSeconds === 'number') {
          retryAfterSeconds = body.error.retryAfterSeconds;
        }
      } catch {
        // Non-JSON error response; fall back to HTTP status mapping.
        if (response.status === 401) {
          code = 'UNAUTHORIZED';
        } else if (response.status === 403) {
          code = 'FORBIDDEN';
        } else if (response.status === 413) {
          code = 'PAYLOAD_TOO_LARGE';
        } else if (response.status === 429) {
          code = 'RATE_LIMITED';
        } else if (response.status === 504) {
          code = 'UPSTREAM_TIMEOUT';
        } else if (response.status >= 500) {
          code = 'UPSTREAM_ERROR';
        }
      }

      const message = formatErrorMessage(labels, code, retryAfterSeconds);
      this.recordFailure(code, message, response.status);
      return false;
    } catch {
      const message = formatErrorMessage(labels, 'NETWORK_ERROR');
      this.recordFailure('NETWORK_ERROR', message, 0);
      return false;
    } finally {
      this._sending = false;
      this.renderAll();
    }
  }

  private recordFailure(code: SpotnoteErrorCode, message: string, status: number): void {
    this._errorCode = code;
    this._errorMessage = message;
    this._hasPersistedFailure = true;
    this._panelOpen = true;
    saveFailedBatch(
      this.getEffectiveStorageKey(),
      {
        schemaVersion: SPOTNOTE_SCHEMA_VERSION,
        ...(this.build ? { build: this.build } : {}),
        notes: this._notes,
        errorCode: code,
        errorMessage: message,
        failedAt: new Date().toISOString(),
      },
      this.getStorage(),
    );
    this.dispatchEvent(
      new CustomEvent('spotnote:error', {
        bubbles: true,
        composed: true,
        detail: { code, status, message },
      }),
    );
  }

  private syncPersistedFailureIfActive(): void {
    if (!this._hasPersistedFailure || this._notes.length === 0) {
      return;
    }
    saveFailedBatch(
      this.getEffectiveStorageKey(),
      {
        schemaVersion: SPOTNOTE_SCHEMA_VERSION,
        ...(this.build ? { build: this.build } : {}),
        notes: this._notes,
        errorCode: this._errorCode,
        errorMessage: this._errorMessage,
        failedAt: new Date().toISOString(),
      },
      this.getStorage(),
    );
  }

  private restoreFailedBatch(): void {
    const persisted = loadFailedBatch(this.getEffectiveStorageKey(), this.getStorage());
    if (!persisted || persisted.notes.length === 0) {
      return;
    }
    this._notes = persisted.notes;
    this._hasPersistedFailure = true;
    this._errorCode = persisted.errorCode ?? 'UNKNOWN_ERROR';
    this._errorMessage =
      persisted.errorMessage ?? formatErrorMessage(this.getResolvedLabels(), this._errorCode);
    this._panelOpen = true;
  }

  private getEffectiveStorageKey(): string {
    return scopeStorageKey(this.storageKey, this._userSubject);
  }

  private getWindow(): Window | null {
    return this.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null);
  }

  private getStorage(): Storage | null {
    if (this._storage !== undefined) {
      return this._storage;
    }
    try {
      return this.getWindow()?.localStorage ?? globalThis.localStorage ?? null;
    } catch {
      return null;
    }
  }

  private getResolvedLabels(): SpotnoteLabels {
    return resolveLabels(this.locale, this._labelsOverride);
  }

  private applyStyleNonce(styleEl: HTMLStyleElement): void {
    const value = this.nonce;
    if (value) {
      styleEl.nonce = value;
      styleEl.setAttribute('nonce', value);
    } else {
      styleEl.nonce = '';
      styleEl.removeAttribute('nonce');
    }
  }

  private applyShadowStyles(shadow: ShadowRoot, doc: Document): HTMLStyleElement | null {
    if ('adoptedStyleSheets' in shadow) {
      const sheet = getSharedWidgetStyleSheet(this.getWindow());
      if (sheet) {
        try {
          shadow.adoptedStyleSheets = [sheet];
          return null;
        } catch {
          // Fall back to <style> below if adoptedStyleSheets assignment fails.
        }
      }
    }

    const styleEl = doc.createElement('style');
    this.applyStyleNonce(styleEl);
    styleEl.textContent = WIDGET_STYLES;
    return styleEl;
  }

  private ensureShadowDom(): void {
    if (this._rendered) {
      return;
    }
    const shadow = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
    const doc = this.ownerDocument;

    this._styleEl = this.applyShadowStyles(shadow, doc);

    this._rootEl = doc.createElement('div');
    this._rootEl.className = 'sn-root';

    // Highlight box
    this._highlightEl = doc.createElement('div');
    this._highlightEl.className = 'sn-highlight';
    this._highlightLabelEl = doc.createElement('div');
    this._highlightLabelEl.className = 'sn-highlight-label';
    this._highlightEl.appendChild(this._highlightLabelEl);

    // Pins layer
    this._pinsEl = doc.createElement('div');
    this._pinsEl.className = 'sn-pins';

    // Inspect banner
    this._bannerEl = doc.createElement('div');
    this._bannerEl.className = 'sn-banner';
    this._bannerEl.setAttribute('role', 'status');
    this._bannerTextEl = doc.createElement('span');
    this._bannerCancelBtn = doc.createElement('button');
    this._bannerCancelBtn.type = 'button';
    this._bannerCancelBtn.className = 'sn-btn sn-btn-sm';
    this._bannerCancelBtn.addEventListener('click', () => this.exitInspectMode());
    this._bannerEl.append(this._bannerTextEl, this._bannerCancelBtn);

    // Floating dock
    this._dockEl = doc.createElement('div');
    this._dockEl.className = 'sn-dock';

    this._inspectBtn = doc.createElement('button');
    this._inspectBtn.type = 'button';
    this._inspectBtn.className = 'sn-btn sn-btn-dark';
    this._inspectBtn.setAttribute('data-spotnote-action', 'inspect');
    this._inspectBtn.addEventListener('click', () => {
      if (this._inspecting) {
        this.exitInspectMode();
      } else {
        this.enterInspectMode();
      }
    });

    this._panelToggleBtn = doc.createElement('button');
    this._panelToggleBtn.type = 'button';
    this._panelToggleBtn.className = 'sn-btn';
    this._panelToggleBtn.setAttribute('data-spotnote-action', 'toggle-panel');
    this._panelToggleBadge = doc.createElement('span');
    this._panelToggleBadge.className = 'sn-badge';
    this._panelToggleBtn.appendChild(this._panelToggleBadge);
    this._panelToggleBtn.addEventListener('click', () => {
      if (this._panelOpen) {
        this.closePanel();
      } else {
        this.openPanel();
      }
    });

    this._dockEl.append(this._panelToggleBtn, this._inspectBtn);

    // Notes panel
    this._panelEl = doc.createElement('section');
    this._panelEl.className = 'sn-panel';
    this._panelEl.setAttribute('role', 'dialog');

    const panelHeader = doc.createElement('div');
    panelHeader.className = 'sn-panel-header';
    const panelTitle = doc.createElement('h2');
    panelTitle.className = 'sn-panel-title';
    this._panelTitleTextEl = doc.createElement('span');
    this._panelCountBadge = doc.createElement('span');
    this._panelCountBadge.className = 'sn-badge';
    panelTitle.append(this._panelTitleTextEl, this._panelCountBadge);

    this._panelCloseBtn = doc.createElement('button');
    this._panelCloseBtn.type = 'button';
    this._panelCloseBtn.className = 'sn-btn sn-btn-sm';
    this._panelCloseBtn.addEventListener('click', () => this.closePanel());
    panelHeader.append(panelTitle, this._panelCloseBtn);

    this._errorBoxEl = doc.createElement('div');
    this._errorBoxEl.className = 'sn-error-box';
    this._errorBoxEl.setAttribute('role', 'alert');
    this._errorTextEl = doc.createElement('div');
    this._retryBtn = doc.createElement('button');
    this._retryBtn.type = 'button';
    this._retryBtn.className = 'sn-btn sn-btn-sm sn-btn-danger';
    this._retryBtn.setAttribute('data-spotnote-action', 'retry');
    this._retryBtn.addEventListener('click', () => {
      void this.sendBatch();
    });
    this._errorBoxEl.append(this._errorTextEl, this._retryBtn);

    this._listEl = doc.createElement('div');
    this._listEl.className = 'sn-list';

    const panelFooter = doc.createElement('div');
    panelFooter.className = 'sn-panel-footer';
    this._sendBtn = doc.createElement('button');
    this._sendBtn.type = 'button';
    this._sendBtn.className = 'sn-btn sn-btn-primary';
    this._sendBtn.setAttribute('data-spotnote-action', 'send');
    this._sendBtn.addEventListener('click', () => {
      void this.sendBatch();
    });
    panelFooter.appendChild(this._sendBtn);

    this._panelEl.append(panelHeader, this._errorBoxEl, this._listEl, panelFooter);

    // Note composer popover
    this._composerEl = doc.createElement('form');
    this._composerEl.className = 'sn-composer';
    this._composerEl.addEventListener('submit', (event) => {
      event.preventDefault();
      this.commitComposer();
    });

    const composerHeader = doc.createElement('div');
    composerHeader.className = 'sn-composer-header';
    this._composerTitleEl = doc.createElement('h3');
    this._composerTitleEl.className = 'sn-composer-title';
    composerHeader.appendChild(this._composerTitleEl);

    this._composerSelectorEl = doc.createElement('div');
    this._composerSelectorEl.className = 'sn-note-selector';

    this._composerInputEl = doc.createElement('textarea');
    this._composerInputEl.className = 'sn-textarea';
    this._composerInputEl.addEventListener('input', () => {
      this._composerSaveBtn.disabled = this._composerInputEl.value.trim().length === 0;
    });
    this._composerInputEl.addEventListener('keydown', (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault();
        this.commitComposer();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        this.closeComposer();
      }
    });

    const composerActions = doc.createElement('div');
    composerActions.className = 'sn-composer-actions';
    this._composerCancelBtn = doc.createElement('button');
    this._composerCancelBtn.type = 'button';
    this._composerCancelBtn.className = 'sn-btn sn-btn-sm';
    this._composerCancelBtn.addEventListener('click', () => this.closeComposer());

    this._composerSaveBtn = doc.createElement('button');
    this._composerSaveBtn.type = 'submit';
    this._composerSaveBtn.className = 'sn-btn sn-btn-sm sn-btn-primary';
    this._composerSaveBtn.setAttribute('data-spotnote-action', 'save-note');
    composerActions.append(this._composerCancelBtn, this._composerSaveBtn);

    this._composerEl.append(
      composerHeader,
      this._composerSelectorEl,
      this._composerInputEl,
      composerActions,
    );

    this._rootEl.append(
      this._highlightEl,
      this._pinsEl,
      this._bannerEl,
      this._panelEl,
      this._composerEl,
      this._dockEl,
    );

    if (this._styleEl) {
      shadow.append(this._styleEl, this._rootEl);
    } else {
      shadow.append(this._rootEl);
    }
    this._rendered = true;
  }

  private attachLayoutListeners(): void {
    if (this._layoutListenersAttached) {
      return;
    }
    const win = this.getWindow();
    if (!win) {
      return;
    }
    this._layoutListenersAttached = true;
    win.addEventListener('scroll', this.schedulePinReposition, true);
    win.addEventListener('resize', this.schedulePinReposition);
    win.addEventListener('popstate', this.handleRouteChange);
    win.addEventListener('hashchange', this.handleRouteChange);
    if (win.history) {
      attachHistoryListener(win.history, this.handleRouteChange);
    }
  }

  private detachLayoutListeners(): void {
    if (!this._layoutListenersAttached) {
      return;
    }
    const win = this.getWindow();
    if (!win) {
      this._layoutListenersAttached = false;
      return;
    }
    this._layoutListenersAttached = false;
    win.removeEventListener('scroll', this.schedulePinReposition, true);
    win.removeEventListener('resize', this.schedulePinReposition);
    win.removeEventListener('popstate', this.handleRouteChange);
    win.removeEventListener('hashchange', this.handleRouteChange);
    if (win.history) {
      detachHistoryListener(win.history, this.handleRouteChange);
    }
  }

  private isEventInsideWidget(event: Event): boolean {
    if (typeof event.composedPath === 'function') {
      return event.composedPath().includes(this);
    }
    const target = event.target;
    return target instanceof Node && (target === this || this.contains(target));
  }

  private resolveTargetElement(event: Event): Element | null {
    if (this.isEventInsideWidget(event)) {
      return null;
    }
    const target = event.target;
    if (!(target instanceof Element)) {
      return null;
    }
    if (target.tagName.toUpperCase() === 'HTML') {
      return null;
    }
    return target;
  }

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (!this._inspecting || event.pointerType === 'touch') {
      return;
    }
    const target = this.resolveTargetElement(event);
    if (!target) {
      this.hideHighlight();
      return;
    }
    this.showHighlight(target);
  };

  private readonly handleTouchStart = (event: TouchEvent): void => {
    if (!this._inspecting) {
      return;
    }
    const target = this.resolveTargetElement(event);
    if (target) {
      this.showHighlight(target);
    }
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (!this._inspecting || event.pointerType === 'touch') {
      return;
    }
    if (this.isEventInsideWidget(event)) {
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  private readonly handleMouseDown = (event: MouseEvent): void => {
    if (!this._inspecting || this.isEventInsideWidget(event)) {
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  private readonly handleInspectClick = (event: MouseEvent): void => {
    if (!this._inspecting || this.isEventInsideWidget(event)) {
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();

    const target = this.resolveTargetElement(event);
    if (!target) {
      return;
    }
    this.exitInspectMode();
    this.openComposer(target);
  };

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') {
      return;
    }
    if (this._inspecting) {
      event.preventDefault();
      this.exitInspectMode();
    } else if (this._composerTarget) {
      event.preventDefault();
      this.closeComposer();
    }
  };

  private readonly handleRouteChange = (): void => {
    if (!this.isConnected) {
      return;
    }
    this.renderAll();
    const win = this.getWindow();
    if (win && typeof win.requestAnimationFrame === 'function') {
      if (this._routeRafId !== null) {
        win.cancelAnimationFrame?.(this._routeRafId);
      }
      this._routeRafId = win.requestAnimationFrame(() => {
        this._routeRafId = null;
        if (this.isConnected) {
          this.renderAll();
        }
      });
    }
  };

  private readonly schedulePinReposition = (): void => {
    if (this._inspecting) {
      this.hideHighlight();
    }
    const win = this.getWindow();
    if (!win || this._notes.length === 0) {
      return;
    }
    if (typeof win.requestAnimationFrame === 'function') {
      if (this._pinRafId !== null) {
        return;
      }
      this._pinRafId = win.requestAnimationFrame(() => {
        this._pinRafId = null;
        this.renderPins();
        if (this._composerTarget) {
          this.positionComposer(this._composerTarget);
        }
      });
    } else {
      this.renderPins();
    }
  };

  private showHighlight(element: Element): void {
    if (!this._rendered) {
      return;
    }
    const rect = element.getBoundingClientRect();
    this._highlightEl.style.display = 'block';
    this._highlightEl.style.top = `${rect.top}px`;
    this._highlightEl.style.left = `${rect.left}px`;
    this._highlightEl.style.width = `${Math.max(0, rect.width)}px`;
    this._highlightEl.style.height = `${Math.max(0, rect.height)}px`;
    this._highlightLabelEl.textContent = buildStableSelector(element, this.ownerDocument);
  }

  private hideHighlight(): void {
    if (!this._rendered) {
      return;
    }
    this._highlightEl.style.display = 'none';
  }

  private flashElement(element: Element): void {
    if (typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    this.showHighlight(element);
    if (this._flashTimer !== null) {
      clearTimeout(this._flashTimer);
    }
    this._flashTimer = setTimeout(() => {
      this._flashTimer = null;
      if (!this._inspecting && !this._composerTarget) {
        this.hideHighlight();
      }
    }, 1_500);
  }

  private openComposer(target: Element): void {
    this._composerTarget = target;
    this._composerSelector = buildStableSelector(target, this.ownerDocument);
    this._composerInputEl.value = '';
    this._composerSaveBtn.disabled = true;
    this.showHighlight(target);
    this.positionComposer(target);
    this.getWindow()?.addEventListener('keydown', this.handleKeyDown, true);
    this.renderAll();
    this._composerInputEl.focus();
  }

  private positionComposer(target: Element): void {
    const win = this.getWindow();
    const vw = win?.innerWidth || 1024;
    const vh = win?.innerHeight || 768;
    const rect = target.getBoundingClientRect();
    const width = Math.min(340, vw - 24);
    const estimatedHeight = 220;

    const left = clamp(rect.left, 12, vw - width - 12);
    const preferBelow = rect.bottom + 12 + estimatedHeight <= vh;
    const top = preferBelow
      ? clamp(rect.bottom + 12, 12, vh - estimatedHeight - 12)
      : clamp(rect.top - estimatedHeight - 12, 12, vh - estimatedHeight - 12);

    this._composerEl.style.left = `${left}px`;
    this._composerEl.style.top = `${top}px`;
  }

  private closeComposer(): void {
    if (!this._composerTarget) {
      return;
    }
    this._composerTarget = null;
    this._composerSelector = '';
    this._composerInputEl.value = '';
    if (!this._inspecting) {
      this.getWindow()?.removeEventListener('keydown', this.handleKeyDown, true);
    }
    this.hideHighlight();
    this.renderAll();
  }

  private commitComposer(): void {
    if (!this._composerTarget) {
      return;
    }
    const text = this._composerInputEl.value.trim();
    if (!text) {
      return;
    }
    const target = this._composerTarget;
    this._composerTarget = null;
    this._composerSelector = '';
    this._composerInputEl.value = '';
    if (!this._inspecting) {
      this.getWindow()?.removeEventListener('keydown', this.handleKeyDown, true);
    }
    this.hideHighlight();
    this.addNoteForElement(target, text);
  }

  private resolveAnchorElement(note: SpotnoteNote): Element | null {
    const win = this.getWindow();
    const currentRoute = sanitizePageUrl(win?.location?.href ?? 'http://localhost/', {
      allowedQueryParams: this.allowedQueryParams,
    }).route;
    if (note.context.route !== currentRoute) {
      return null;
    }
    const cached = this._anchors.get(note.id);
    if (cached?.isConnected) {
      return cached;
    }
    try {
      const found = this.ownerDocument.querySelector(note.context.selector);
      if (found && !this.contains(found) && found !== this) {
        this._anchors.set(note.id, found);
        return found;
      }
    } catch {
      // Ignore invalid selector fallback.
    }
    return null;
  }

  private renderPins(): void {
    if (!this._rendered) {
      return;
    }
    const doc = this.ownerDocument;
    const win = this.getWindow();
    const vw = win?.innerWidth || 1024;
    const vh = win?.innerHeight || 768;

    this._pinsEl.replaceChildren();

    this._notes.forEach((note, index) => {
      const anchor = this.resolveAnchorElement(note);
      if (!anchor) {
        return;
      }
      const rect = anchor.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        return;
      }
      if (rect.bottom < 0 || rect.top > vh || rect.right < 0 || rect.left > vw) {
        return;
      }

      const pin = doc.createElement('button');
      pin.type = 'button';
      pin.className = 'sn-pin';
      pin.textContent = String(index + 1);
      pin.setAttribute('data-spotnote-pin', note.id);
      pin.setAttribute('aria-label', `#${index + 1}: ${note.text}`);
      pin.style.left = `${clamp(rect.right, 16, vw - 16)}px`;
      pin.style.top = `${clamp(rect.top, 16, vh - 16)}px`;
      pin.addEventListener('click', () => {
        this._panelOpen = true;
        this.renderAll();
        this.flashElement(anchor);
      });
      this._pinsEl.appendChild(pin);
    });
  }

  private renderNoteList(labels: SpotnoteLabels): void {
    const doc = this.ownerDocument;
    this._listEl.replaceChildren();

    if (this._notes.length === 0) {
      const empty = doc.createElement('p');
      empty.className = 'sn-empty';
      empty.textContent = labels.emptyState;
      this._listEl.appendChild(empty);
      return;
    }

    this._notes.forEach((note, index) => {
      const card = doc.createElement('article');
      card.className = 'sn-note-card';
      card.setAttribute('data-note-id', note.id);

      const meta = doc.createElement('div');
      meta.className = 'sn-note-meta';
      const num = doc.createElement('span');
      num.className = 'sn-note-index';
      num.textContent = String(index + 1);
      const selector = doc.createElement('span');
      selector.className = 'sn-note-selector';
      selector.textContent = note.context.selector;
      selector.title = note.context.selector;
      meta.append(num, selector);
      card.appendChild(meta);

      if (this._editingNoteId === note.id) {
        const editInput = doc.createElement('textarea');
        editInput.className = 'sn-textarea';
        editInput.value = this._editingDraft;
        editInput.disabled = this._sending;

        const actions = doc.createElement('div');
        actions.className = 'sn-note-actions';

        const saveBtn = doc.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'sn-btn sn-btn-sm sn-btn-primary';
        saveBtn.textContent = labels.saveButton;
        saveBtn.disabled = this._sending || this._editingDraft.trim().length === 0;
        saveBtn.addEventListener('click', () => {
          this.updateNote(note.id, editInput.value);
        });

        const cancelBtn = doc.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'sn-btn sn-btn-sm';
        cancelBtn.textContent = labels.cancelButton;
        cancelBtn.disabled = this._sending;
        cancelBtn.addEventListener('click', () => {
          if (this._sending) {
            return;
          }
          this.clearEditingState();
          this.renderAll();
        });

        editInput.addEventListener('input', () => {
          this._editingDraft = editInput.value;
          saveBtn.disabled = this._sending || editInput.value.trim().length === 0;
        });
        editInput.addEventListener('keydown', (event) => {
          if (this._sending) {
            return;
          }
          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
            event.preventDefault();
            this.updateNote(note.id, editInput.value);
          } else if (event.key === 'Escape') {
            event.preventDefault();
            this.clearEditingState();
            this.renderAll();
          }
        });

        actions.append(saveBtn, cancelBtn);
        card.append(editInput, actions);
      } else {
        const textEl = doc.createElement('p');
        textEl.className = 'sn-note-text';
        textEl.textContent = note.text;

        const actions = doc.createElement('div');
        actions.className = 'sn-note-actions';

        const anchor = this.resolveAnchorElement(note);
        if (anchor) {
          const locateBtn = doc.createElement('button');
          locateBtn.type = 'button';
          locateBtn.className = 'sn-btn sn-btn-sm';
          locateBtn.textContent = labels.locateButton;
          locateBtn.addEventListener('click', () => this.flashElement(anchor));
          actions.appendChild(locateBtn);
        }

        const editBtn = doc.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'sn-btn sn-btn-sm';
        editBtn.setAttribute('data-spotnote-action', 'edit-note');
        editBtn.textContent = labels.editButton;
        editBtn.disabled = this._sending;
        editBtn.addEventListener('click', () => {
          if (this._sending) {
            return;
          }
          this._editingNoteId = note.id;
          this._editingDraft = note.text;
          this.renderAll();
        });

        const removeBtn = doc.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'sn-btn sn-btn-sm sn-btn-danger';
        removeBtn.setAttribute('data-spotnote-action', 'remove-note');
        removeBtn.textContent = labels.removeButton;
        removeBtn.disabled = this._sending;
        removeBtn.addEventListener('click', () => {
          this.removeNote(note.id);
        });

        actions.append(editBtn, removeBtn);
        card.append(textEl, actions);
      }

      this._listEl.appendChild(card);
    });
  }

  private renderAll(): void {
    if (!this._rendered) {
      return;
    }

    const labels = this.getResolvedLabels();
    const pos = this.position;

    const isHidden =
      this.disabled || this._statusGateState === 'pending' || this._statusGateState === 'disabled';
    this._rootEl.style.display = isHidden ? 'none' : '';
    this._dockEl.setAttribute('data-position', pos);
    this._panelEl.setAttribute('data-position', pos);

    // Inspect button & banner
    this._inspectBtn.textContent = this._inspecting
      ? labels.inspectActiveButton
      : labels.inspectButton;
    this._inspectBtn.setAttribute('data-active', String(this._inspecting));
    this._inspectBtn.disabled = this.disabled || this._sending;

    this._bannerEl.setAttribute('data-open', String(this._inspecting));
    this._bannerTextEl.textContent = labels.inspectBanner;
    this._bannerCancelBtn.textContent = labels.cancelButton;

    // Notes list toggle button
    const count = this._notes.length;
    this._panelToggleBtn.style.display = count > 0 || this._panelOpen ? 'inline-flex' : 'none';
    this._panelToggleBtn.setAttribute('aria-label', labels.openListAriaLabel);
    this._panelToggleBadge.textContent = String(count);
    this._panelToggleBadge.setAttribute('data-error', String(Boolean(this._errorMessage)));

    // Panel
    this._panelEl.setAttribute('data-open', String(this._panelOpen));
    this._panelTitleTextEl.textContent = labels.panelTitle;
    this._panelCountBadge.textContent = String(count);
    this._panelCountBadge.setAttribute('data-error', String(Boolean(this._errorMessage)));
    this._panelCloseBtn.textContent = labels.closeButton;

    // Error box
    const hasError = Boolean(this._errorMessage);
    this._errorBoxEl.setAttribute('data-open', String(hasError));
    this._errorTextEl.textContent = this._errorMessage ?? '';
    this._retryBtn.textContent = this._sending ? labels.sendingButton : labels.retryButton;
    this._retryBtn.disabled = this._sending || count === 0;

    // Send button
    this._sendBtn.textContent = this._sending ? labels.sendingButton : labels.sendButton;
    this._sendBtn.disabled = this._sending || count === 0;

    // Composer
    const composerOpen = this._composerTarget !== null;
    this._composerEl.setAttribute('data-open', String(composerOpen));
    this._composerTitleEl.textContent = labels.composerTitle;
    this._composerSelectorEl.textContent = this._composerSelector;
    this._composerInputEl.placeholder = labels.composerPlaceholder;
    this._composerCancelBtn.textContent = labels.cancelButton;
    this._composerSaveBtn.textContent = labels.saveButton;
    this._composerSaveBtn.disabled = this._composerInputEl.value.trim().length === 0;

    this.renderNoteList(labels);
    this.renderPins();
  }
}

const baseRegisteredInRegistry = new WeakSet<CustomElementRegistry>();

export function registerSpotnoteWidget(
  tagName = 'spotnote-widget',
): CustomElementConstructor | undefined {
  if (typeof globalThis.customElements === 'undefined') {
    return undefined;
  }
  const registry = globalThis.customElements as CustomElementRegistry & {
    getName?: (ctor: CustomElementConstructor) => string | null;
  };
  const existing = registry.get(tagName);
  if (existing) {
    return existing;
  }

  const baseAlreadyUsed =
    baseRegisteredInRegistry.has(registry) ||
    (typeof registry.getName === 'function' && registry.getName(SpotnoteWidget) !== null);

  const ctor: CustomElementConstructor = baseAlreadyUsed
    ? class extends SpotnoteWidget {}
    : SpotnoteWidget;

  registry.define(tagName, ctor);
  if (ctor === SpotnoteWidget) {
    baseRegisteredInRegistry.add(registry);
  }
  return ctor;
}
