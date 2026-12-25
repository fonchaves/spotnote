'use client';

/*!
 * Spotnote - https://github.com/fonchaves/spotnote
 * Copyright (c) 2026 Leandro F. Chaves
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { createElement, type ReactElement, useEffect, useRef, useState } from 'react';
import type { SpotnoteWidget } from './widget/spotnote-widget.js';
import {
  clearScopedFailedBatches,
  DEFAULT_STORAGE_KEY,
  scopeStorageKey,
} from './widget/storage.js';
import type {
  SpotnoteContextProvider,
  SpotnoteHeadersProvider,
  SpotnoteLabels,
  SpotnoteLocale,
  SpotnoteTheme,
  SpotnoteWidgetPosition,
} from './widget/types.js';

export interface SpotnoteProps {
  /** Base path where the Spotnote route handler is mounted. Defaults to `'/api/spotnote'`. */
  basePath?: string;
  /** Optional host app build identifier included in submitted batches. */
  build?: string;
  /** Built-in UI copy locale (`'pt-BR'`, `'en'`, or `'es'`). Defaults to `'pt-BR'`. */
  locale?: SpotnoteLocale;
  /** Floating dock and panel corner. Defaults to `'bottom-right'`. */
  position?: SpotnoteWidgetPosition;
  /** Color theme (`'light'`, `'dark'`, or `'auto'`). Defaults to `'auto'`. */
  theme?: SpotnoteTheme;
  /** `localStorage` key prefix used to retain a batch after a failed send. */
  storageKey?: string;
  /**
   * Query parameter names explicitly allowlisted in captured URLs/routes.
   * Pass the same names to `createSpotnote({ allowedQueryParams })` (or `createSpotnoteServer`)
   * so the server preserves them during defense-in-depth sanitization.
   */
  allowedQueryParams?: readonly string[];
  /** Partial UI copy override. */
  labels?: Partial<SpotnoteLabels>;
  /**
   * Optional callback returning an opaque plain JSON object (e.g. plan, role, feature flags)
   * attached to each captured note's `context.hostContext` after size, depth, and PII checks.
   */
  getContext?: SpotnoteContextProvider;
  /** Extra request headers (or async factory) sent to `/status` and `/notes`. */
  headers?: SpotnoteHeadersProvider;
  /** Fetch credentials mode. Defaults to `'same-origin'`. */
  credentials?: RequestCredentials;
  /** Disables the status check and hides the widget when true. */
  disabled?: boolean;
  /** Optional CSP nonce applied only to the `<style>` fallback when `adoptedStyleSheets` is unavailable. */
  nonce?: string;
  /** Optional custom fetch implementation (primarily for testing). */
  fetchImpl?: typeof fetch;
}

function normalizeBasePath(basePath?: string): string {
  const trimmed = basePath?.trim();
  if (!trimmed || trimmed === '/') {
    return '/api/spotnote';
  }
  return trimmed.replace(/\/+$/, '');
}

/**
 * Mounts `<spotnote-widget>` only when `GET <basePath>/status` reports
 * `{ enabled: true }` for the signed-in user. Non-enabled and anonymous users
 * render nothing and do not load the widget module.
 */
export function Spotnote({
  basePath = '/api/spotnote',
  build,
  locale = 'pt-BR',
  position = 'bottom-right',
  theme = 'auto',
  storageKey,
  allowedQueryParams,
  labels,
  getContext,
  headers,
  credentials = 'same-origin',
  disabled = false,
  nonce,
  fetchImpl,
}: SpotnoteProps): ReactElement | null {
  const [status, setStatus] = useState<{ enabled: boolean; subject?: string }>({ enabled: false });
  const widgetRef = useRef<SpotnoteWidget | null>(null);
  const headersRef = useRef<SpotnoteHeadersProvider | undefined>(headers);
  const fetchRef = useRef<typeof fetch | undefined>(fetchImpl);
  headersRef.current = headers;
  fetchRef.current = fetchImpl;

  const normalizedBasePath = normalizeBasePath(basePath);
  const baseStorageKey = storageKey?.trim() || DEFAULT_STORAGE_KEY;

  useEffect(() => {
    if (disabled) {
      setStatus({ enabled: false });
      return;
    }

    let active = true;
    const controller = new AbortController();

    async function checkStatusAndLoad() {
      try {
        const provider = headersRef.current;
        const extraHeaders = typeof provider === 'function' ? await provider() : (provider ?? {});
        if (!active || controller.signal.aborted) {
          return;
        }
        const reqHeaders = new Headers(extraHeaders);
        reqHeaders.set('accept', 'application/json');

        const fetchFn = fetchRef.current ?? globalThis.fetch;
        const response = await fetchFn(`${normalizedBasePath}/status`, {
          method: 'GET',
          headers: reqHeaders,
          credentials,
          signal: controller.signal,
        });

        if (!active || controller.signal.aborted) {
          return;
        }

        if (!response.ok) {
          if (response.status === 401 || response.status === 403) {
            clearScopedFailedBatches(baseStorageKey);
          }
          setStatus({ enabled: false });
          return;
        }

        const data = (await response.json()) as { enabled?: unknown; subject?: unknown };
        if (!active || controller.signal.aborted) {
          return;
        }
        if (data?.enabled !== true) {
          clearScopedFailedBatches(baseStorageKey);
          setStatus({ enabled: false });
          return;
        }

        const subject =
          typeof data.subject === 'string' && data.subject.trim() ? data.subject.trim() : undefined;

        const widgetMod = await import('./widget.js');
        if (!active || controller.signal.aborted) {
          return;
        }
        widgetMod.registerSpotnoteWidget();
        setStatus({ enabled: true, subject });
      } catch {
        if (active && !controller.signal.aborted) {
          setStatus({ enabled: false });
        }
      }
    }

    void checkStatusAndLoad();

    return () => {
      active = false;
      controller.abort();
    };
  }, [normalizedBasePath, baseStorageKey, credentials, disabled]);

  useEffect(() => {
    const el = widgetRef.current;
    if (!status.enabled || !el) {
      return;
    }
    el.labels = labels;
    el.getContext = getContext;
    el.headers = headers;
    el.credentials = credentials;
    el.allowedQueryParams = allowedQueryParams;
    el.fetchImpl = fetchImpl;
  }, [status.enabled, labels, getContext, headers, credentials, allowedQueryParams, fetchImpl]);

  if (!status.enabled || disabled) {
    return null;
  }

  const effectiveStorageKey = scopeStorageKey(baseStorageKey, status.subject);
  const elementProps: Record<string, unknown> = {
    ref: widgetRef,
    endpoint: `${normalizedBasePath}/notes`,
    locale,
    position,
    theme,
    'storage-key': effectiveStorageKey,
  };
  if (build) {
    elementProps.build = build;
  }
  if (allowedQueryParams && allowedQueryParams.length > 0) {
    elementProps['allowed-query-params'] = allowedQueryParams.join(',');
  }
  const trimmedNonce = nonce?.trim();
  if (trimmedNonce) {
    elementProps.nonce = trimmedNonce;
  }

  return createElement('spotnote-widget', elementProps);
}
