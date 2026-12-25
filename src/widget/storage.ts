/*!
 * Spotnote - https://github.com/fonchaves/spotnote
 * Copyright (c) 2026 Leandro F. Chaves
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { type PersistedFailedBatch, SPOTNOTE_SCHEMA_VERSION, type SpotnoteNote } from './types.js';

export const DEFAULT_STORAGE_KEY = 'spotnote:failed-batch';

export function scopeStorageKey(baseKey: string, subject?: string | null): string {
  const cleanBase = baseKey.trim() || DEFAULT_STORAGE_KEY;
  const cleanSubject = subject?.trim();
  return cleanSubject ? `${cleanBase}:${cleanSubject}` : cleanBase;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidStoredNote(value: unknown): value is SpotnoteNote {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.id === 'string' &&
    typeof value.text === 'string' &&
    typeof value.capturedAt === 'string' &&
    isRecord(value.context) &&
    typeof value.context.tag === 'string' &&
    typeof value.context.url === 'string' &&
    typeof value.context.route === 'string' &&
    typeof value.context.selector === 'string' &&
    typeof value.context.domPath === 'string'
  );
}

export function loadFailedBatch(
  storageKey: string,
  storage?: Storage | null,
): PersistedFailedBatch | null {
  try {
    const store = storage ?? globalThis.localStorage;
    if (!store) {
      return null;
    }
    const raw = store.getItem(storageKey);
    if (!raw) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) {
      return null;
    }
    if (parsed.schemaVersion !== SPOTNOTE_SCHEMA_VERSION || !Array.isArray(parsed.notes)) {
      return null;
    }
    const notes = parsed.notes.filter(isValidStoredNote);
    if (notes.length === 0) {
      return null;
    }
    const result: PersistedFailedBatch = {
      schemaVersion: SPOTNOTE_SCHEMA_VERSION,
      notes,
      failedAt: typeof parsed.failedAt === 'string' ? parsed.failedAt : new Date().toISOString(),
    };
    if (typeof parsed.build === 'string' && parsed.build.length > 0) {
      result.build = parsed.build;
    }
    if (typeof parsed.errorCode === 'string') {
      result.errorCode = parsed.errorCode as PersistedFailedBatch['errorCode'];
    }
    if (typeof parsed.errorMessage === 'string') {
      result.errorMessage = parsed.errorMessage;
    }
    return result;
  } catch {
    return null;
  }
}

export function saveFailedBatch(
  storageKey: string,
  batch: PersistedFailedBatch,
  storage?: Storage | null,
): boolean {
  try {
    const store = storage ?? globalThis.localStorage;
    if (!store) {
      return false;
    }
    store.setItem(storageKey, JSON.stringify(batch));
    return true;
  } catch {
    return false;
  }
}

export function clearFailedBatch(storageKey: string, storage?: Storage | null): void {
  try {
    const store = storage ?? globalThis.localStorage;
    store?.removeItem(storageKey);
  } catch {
    // Ignore storage access failures (e.g. private browsing restrictions).
  }
}

/**
 * Remove the base storage key and any user-scoped `<baseKey>:*` entries
 * (for example, when `/status` reports `enabled: false` after sign-out).
 */
export function clearScopedFailedBatches(baseKey: string, storage?: Storage | null): void {
  try {
    const store = storage ?? globalThis.localStorage;
    if (!store) {
      return;
    }
    const cleanBase = baseKey.trim() || DEFAULT_STORAGE_KEY;
    const prefix = `${cleanBase}:`;
    const keysToRemove: string[] = [cleanBase];
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key?.startsWith(prefix)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      store.removeItem(key);
    }
  } catch {
    // Ignore storage access failures (e.g. private browsing restrictions).
  }
}
