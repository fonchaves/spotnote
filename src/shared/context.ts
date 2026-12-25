/*!
 * Spotnote - https://github.com/fonchaves/spotnote
 * Copyright (c) 2026 Leandro F. Chaves
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { containsSensitivePattern, redactSensitivePatterns } from './redact.js';
import type { ColorSchemePreference, SpotnoteHostContext, SpotnoteJsonValue } from './types.js';

/**
 * Standard ARIA/HTML and headless UI library (Radix UI, Base UI, Headless UI, etc.)
 * state attributes allowed in `context.state`.
 */
export const ALLOWED_STATE_ATTRIBUTES = new Set([
  // Standard ARIA & HTML state attributes
  'aria-expanded',
  'aria-pressed',
  'aria-selected',
  'aria-current',
  'aria-disabled',
  'open',
  'disabled',
  // Headless UI library state attributes (Radix UI, Base UI, etc.)
  'data-state',
  'data-open',
  'data-closed',
  'data-expanded',
  'data-collapsed',
  'data-pressed',
  'data-selected',
  'data-active',
  'data-current',
  'data-disabled',
  'data-orientation',
  'data-side',
  'data-align',
  'data-popup-open',
  'data-panel-open',
]);

/** Subset of state attributes allowed on form controls so form values/selections never leak. */
export const FORM_ALLOWED_STATE_ATTRIBUTES = new Set(['disabled', 'aria-disabled']);

/** Boolean presence state attributes whose empty string value means "true". */
export const BOOLEAN_STATE_ATTRIBUTES = new Set([
  'open',
  'disabled',
  'data-open',
  'data-closed',
  'data-expanded',
  'data-collapsed',
  'data-pressed',
  'data-selected',
  'data-active',
  'data-current',
  'data-disabled',
  'data-popup-open',
  'data-panel-open',
]);

export const COLOR_SCHEMES = new Set<ColorSchemePreference>(['light', 'dark', 'no-preference']);

export const HTML_DATA_ATTRIBUTE_PATTERN = /^data-[a-z0-9._-]+$/;

const FORBIDDEN_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const DEFAULT_HOST_CONTEXT_LIMITS = {
  maxBytes: 2_048,
  maxDepth: 4,
  maxKeys: 50,
  maxKeyLength: 64,
  maxStringLength: 256,
  maxArrayLength: 32,
} as const;

export interface HostContextLimits {
  maxBytes: number;
  maxDepth: number;
  maxKeys: number;
  maxKeyLength: number;
  maxStringLength: number;
  maxArrayLength: number;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function truncateToLength(text: string, maxLength: number): string {
  if (text.length <= maxLength) {
    return text;
  }
  if (maxLength <= 1) {
    return text.slice(0, Math.max(0, maxLength));
  }
  return `${text.slice(0, maxLength - 1)}…`;
}

export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

/**
 * Validate and sanitize a host-provided `getContext()` return value on the client:
 * - Must be a plain JSON object (no functions, symbols, Dates, Maps, Promises, non-finite numbers, or cycles).
 * - Enforces depth, key count, key length, array length, string length, and UTF-8 JSON byte caps.
 * - Redacts PII patterns in all string values BEFORE truncation and drops PII-bearing keys.
 * - Returns `undefined` if empty or invalid so note capture never fails.
 */
export function sanitizeHostContext(
  raw: unknown,
  limits: HostContextLimits = DEFAULT_HOST_CONTEXT_LIMITS,
): SpotnoteHostContext | undefined {
  if (!isPlainRecord(raw)) {
    return undefined;
  }

  let totalKeys = 0;
  const activeAncestors = new WeakSet<object>();

  const sanitizeValue = (value: unknown, depth: number): SpotnoteJsonValue | undefined => {
    if (value === null || typeof value === 'boolean') {
      return value;
    }
    if (typeof value === 'number') {
      return Number.isFinite(value) ? value : undefined;
    }
    if (typeof value === 'string') {
      const redacted = redactSensitivePatterns(value);
      return truncateToLength(redacted, limits.maxStringLength);
    }
    if (Array.isArray(value)) {
      if (depth >= limits.maxDepth || value.length > limits.maxArrayLength) {
        return undefined;
      }
      if (activeAncestors.has(value)) {
        return undefined;
      }
      activeAncestors.add(value);
      try {
        const out: SpotnoteJsonValue[] = [];
        for (const item of value) {
          const sanitizedItem = sanitizeValue(item, depth + 1);
          if (sanitizedItem === undefined) {
            return undefined;
          }
          out.push(sanitizedItem);
        }
        return out;
      } finally {
        activeAncestors.delete(value);
      }
    }
    if (isPlainRecord(value)) {
      if (depth >= limits.maxDepth) {
        return undefined;
      }
      if (activeAncestors.has(value)) {
        return undefined;
      }
      activeAncestors.add(value);
      try {
        const out: Record<string, SpotnoteJsonValue> = {};
        for (const key of Object.keys(value)) {
          if (
            FORBIDDEN_JSON_KEYS.has(key) ||
            key.length === 0 ||
            key.length > limits.maxKeyLength
          ) {
            return undefined;
          }
          const propVal = value[key];
          if (propVal === undefined) {
            continue;
          }
          totalKeys += 1;
          if (totalKeys > limits.maxKeys) {
            return undefined;
          }
          if (containsSensitivePattern(key)) {
            continue;
          }
          const sanitizedVal = sanitizeValue(propVal, depth + 1);
          if (sanitizedVal === undefined) {
            return undefined;
          }
          out[key] = sanitizedVal;
        }
        return out;
      } finally {
        activeAncestors.delete(value);
      }
    }
    return undefined;
  };

  // Root object counts as depth 1 (so nested objects/arrays start at depth 2).
  activeAncestors.add(raw);
  const root: SpotnoteHostContext = {};
  try {
    for (const key of Object.keys(raw)) {
      if (FORBIDDEN_JSON_KEYS.has(key) || key.length === 0 || key.length > limits.maxKeyLength) {
        return undefined;
      }
      const propVal = raw[key];
      if (propVal === undefined) {
        continue;
      }
      totalKeys += 1;
      if (totalKeys > limits.maxKeys) {
        return undefined;
      }
      if (containsSensitivePattern(key)) {
        continue;
      }
      const sanitizedVal = sanitizeValue(propVal, 1);
      if (sanitizedVal === undefined) {
        return undefined;
      }
      root[key] = sanitizedVal;
    }
  } finally {
    activeAncestors.delete(raw);
  }

  if (Object.keys(root).length === 0) {
    return undefined;
  }

  try {
    const serialized = JSON.stringify(root);
    if (utf8ByteLength(serialized) > limits.maxBytes) {
      return undefined;
    }
  } catch {
    return undefined;
  }

  return root;
}

/**
 * Defense-in-depth PII redaction for validated `hostContext` before forwarding to webhook.
 * Redacts all string values, reapplies string length and total byte limits after redaction
 * (since `[REDACTED]` can be longer than short matches like `a@b.co`), and drops PII-bearing keys.
 */
export function redactHostContext(
  context: SpotnoteHostContext,
  limits: Pick<HostContextLimits, 'maxStringLength' | 'maxBytes'> = DEFAULT_HOST_CONTEXT_LIMITS,
): SpotnoteHostContext | undefined {
  const redactValue = (value: SpotnoteJsonValue): SpotnoteJsonValue => {
    if (typeof value === 'string') {
      return truncateToLength(redactSensitivePatterns(value), limits.maxStringLength);
    }
    if (Array.isArray(value)) {
      return value.map((item) => redactValue(item));
    }
    if (value !== null && typeof value === 'object') {
      const out: Record<string, SpotnoteJsonValue> = {};
      for (const [k, v] of Object.entries(value)) {
        if (FORBIDDEN_JSON_KEYS.has(k) || containsSensitivePattern(k)) {
          continue;
        }
        out[k] = redactValue(v);
      }
      return out;
    }
    return value;
  };

  const out: SpotnoteHostContext = {};
  for (const [k, v] of Object.entries(context)) {
    if (FORBIDDEN_JSON_KEYS.has(k) || containsSensitivePattern(k)) {
      continue;
    }
    const candidate = redactValue(v);
    out[k] = candidate;
    if (utf8ByteLength(JSON.stringify(out)) > limits.maxBytes) {
      delete out[k];
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
