/*!
 * Spotnote - https://github.com/fonchaves/spotnote
 * Copyright (c) 2026 Leandro F. Chaves
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import {
  ALLOWED_STATE_ATTRIBUTES,
  BOOLEAN_STATE_ATTRIBUTES,
  FORM_ALLOWED_STATE_ATTRIBUTES,
  HTML_DATA_ATTRIBUTE_PATTERN,
  sanitizeHostContext,
} from '../shared/context.js';
import {
  containsSensitivePattern,
  extractMaskedElementText,
  extractMaskedHtmlExcerpt,
  isFormFieldElement,
  isInsideMaskedSubtree,
  MASK_ATTRIBUTE,
  redactSensitivePatterns,
  sanitizeStaticLabel,
} from './masking.js';
import {
  buildDomPath,
  buildStableSelector,
  findStableAnchor,
  TEST_ID_ATTRIBUTES,
} from './selector.js';
import type {
  BoundingBox,
  ColorSchemePreference,
  DocumentEnvironment,
  ElementStateEntry,
  NoteContext,
  SpotnoteContextProvider,
  SpotnoteHostContext,
  ViewportInfo,
} from './types.js';

export interface SanitizePageUrlOptions {
  /**
   * Query parameter names explicitly allowlisted by the host app.
   * By default no query parameters are kept (only origin + pathname).
   */
  allowedQueryParams?: Iterable<string>;
}

export interface CaptureElementContextOptions extends SanitizePageUrlOptions {
  /**
   * Optional callback supplied by the host app returning opaque JSON context
   * (for example, plan, role, or feature flags).
   */
  getContext?: SpotnoteContextProvider;
}

const MAX_LANG_LENGTH = 32;
const MAX_HTML_CLASS_LENGTH = 256;
const MAX_HTML_DATA_ENTRIES = 16;
const MAX_HTML_DATA_KEY_LENGTH = 64;
const MAX_HTML_DATA_VALUE_LENGTH = 64;
const MAX_STATE_ENTRIES = 10;
const MAX_STATE_ATTRS_PER_ENTRY = 16;
const MAX_STATE_VALUE_LENGTH = 32;
const MAX_STATE_ANCESTOR_DISTANCE = 200;

function truncateValue(text: string, maxLength: number): string {
  if (text.length <= maxLength) {
    return text;
  }
  if (maxLength <= 1) {
    return text.slice(0, Math.max(0, maxLength));
  }
  return `${text.slice(0, maxLength - 1)}…`;
}

function sanitizeShortAttributeValue(rawValue: string, maxLength: number): string {
  const collapsed = rawValue.replace(/\s+/g, ' ').trim();
  if (!collapsed) {
    return '';
  }
  // Always redact PII before truncating so partial secrets can never survive.
  return truncateValue(redactSensitivePatterns(collapsed), maxLength);
}

function round2(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.round(value * 100) / 100;
}

function normalizeAllowedQueryParams(allowed?: Iterable<string>): Set<string> | null {
  if (!allowed) {
    return null;
  }
  const set = new Set<string>();
  for (const name of allowed) {
    const trimmed = name.trim();
    if (trimmed.length > 0) {
      set.add(trimmed);
    }
  }
  return set.size > 0 ? set : null;
}

/**
 * Sanitize a page URL before capture.
 * Always strips embedded credentials and the URL fragment, and drops all query
 * parameters by default unless their names are explicitly allowlisted.
 */
export function sanitizePageUrl(
  href: string,
  options?: SanitizePageUrlOptions,
): { url: string; route: string } {
  try {
    const parsed = new URL(href);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        url: 'http://localhost/',
        route: '/',
      };
    }

    const rawPathname = parsed.pathname.startsWith('/') ? parsed.pathname : `/${parsed.pathname}`;
    const pathname = redactSensitivePatterns(rawPathname);
    const allowlist = normalizeAllowedQueryParams(options?.allowedQueryParams);

    let querySuffix = '';
    if (allowlist) {
      const filtered = new URLSearchParams();
      for (const [key, value] of parsed.searchParams.entries()) {
        if (allowlist.has(key)) {
          filtered.append(key, value);
        }
      }
      const serialized = filtered.toString();
      if (serialized.length > 0) {
        querySuffix = `?${serialized}`;
      }
    }

    const route = `${pathname}${querySuffix}`;
    return {
      url: `${parsed.origin}${route}`,
      route,
    };
  } catch {
    return {
      url: 'http://localhost/',
      route: '/',
    };
  }
}

export function captureBoundingBox(element: Element): BoundingBox {
  const rect = element.getBoundingClientRect();
  return {
    x: round2(rect.x),
    y: round2(rect.y),
    width: Math.max(0, round2(rect.width)),
    height: Math.max(0, round2(rect.height)),
  };
}

export function captureViewport(win: Window, doc: Document): ViewportInfo {
  const width = Math.max(1, Math.round(win.innerWidth || doc.documentElement?.clientWidth || 1));
  const height = Math.max(1, Math.round(win.innerHeight || doc.documentElement?.clientHeight || 1));
  const scrollX = Math.round(win.scrollX || 0);
  const scrollY = Math.round(win.scrollY || 0);
  const dpr =
    typeof win.devicePixelRatio === 'number' &&
    Number.isFinite(win.devicePixelRatio) &&
    win.devicePixelRatio > 0
      ? round2(win.devicePixelRatio)
      : 1;

  return {
    width,
    height,
    scrollX,
    scrollY,
    devicePixelRatio: dpr,
  };
}

function captureStructuralFields(element: Element): {
  tag: string;
  role?: string;
  ariaLabel?: string;
  testId?: string;
} {
  const tag = element.tagName.toLowerCase();
  const fields: {
    tag: string;
    role?: string;
    ariaLabel?: string;
    testId?: string;
  } = { tag };

  if (isInsideMaskedSubtree(element)) {
    return fields;
  }

  const role = element.getAttribute('role')?.trim();
  if (role && role.length <= 64 && !containsSensitivePattern(role)) {
    fields.role = role;
  }

  if (!isFormFieldElement(element)) {
    const rawAriaLabel = element.getAttribute('aria-label');
    if (rawAriaLabel) {
      const sanitized = sanitizeStaticLabel(rawAriaLabel);
      if (sanitized) {
        fields.ariaLabel = sanitized;
      }
    }
  }

  for (const attr of TEST_ID_ATTRIBUTES) {
    const val = element.getAttribute(attr)?.trim();
    if (val && val.length <= 128 && !containsSensitivePattern(val)) {
      fields.testId = val;
      break;
    }
  }

  return fields;
}

function detectColorScheme(win: Window): ColorSchemePreference | undefined {
  if (typeof win.matchMedia !== 'function') {
    return undefined;
  }
  try {
    if (win.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
    if (win.matchMedia('(prefers-color-scheme: light)').matches) {
      return 'light';
    }
    return 'no-preference';
  } catch {
    return undefined;
  }
}

/**
 * Capture generic document and browser environment metadata (`<html lang>`,
 * `prefers-color-scheme`, and sanitized/truncated `class` and `data-*` on `<html>`).
 * Respects `[data-spotnote-mask]` on `<html>` and redacts PII before truncation.
 */
export function captureDocumentEnvironment(
  win: Window,
  doc: Document,
): DocumentEnvironment | undefined {
  const env: DocumentEnvironment = {};
  const colorScheme = detectColorScheme(win);
  if (colorScheme) {
    env.colorScheme = colorScheme;
  }

  const htmlEl = doc.documentElement;
  if (htmlEl && !htmlEl.hasAttribute(MASK_ATTRIBUTE)) {
    const rawLang = htmlEl.getAttribute('lang');
    if (rawLang) {
      const lang = sanitizeShortAttributeValue(rawLang, MAX_LANG_LENGTH);
      if (lang) {
        env.lang = lang;
      }
    }

    const rawClass = htmlEl.getAttribute('class');
    if (rawClass) {
      const htmlClass = sanitizeShortAttributeValue(rawClass, MAX_HTML_CLASS_LENGTH);
      if (htmlClass) {
        env.htmlClass = htmlClass;
      }
    }

    const htmlData: Record<string, string> = {};
    let dataCount = 0;
    for (const attr of Array.from(htmlEl.attributes)) {
      if (dataCount >= MAX_HTML_DATA_ENTRIES) {
        break;
      }
      const lowerName = attr.name.toLowerCase();
      if (
        !HTML_DATA_ATTRIBUTE_PATTERN.test(lowerName) ||
        lowerName === MASK_ATTRIBUTE ||
        lowerName.startsWith('data-spotnote-') ||
        lowerName.length > MAX_HTML_DATA_KEY_LENGTH ||
        containsSensitivePattern(lowerName)
      ) {
        continue;
      }
      htmlData[lowerName] = sanitizeShortAttributeValue(attr.value, MAX_HTML_DATA_VALUE_LENGTH);
      dataCount += 1;
    }
    if (dataCount > 0) {
      env.htmlData = htmlData;
    }
  }

  return Object.keys(env).length > 0 ? env : undefined;
}

/**
 * Capture allowlisted standard ARIA/HTML and headless UI library state attributes
 * on the target element and its ancestors (up to `<body>`, excluding `<html>`).
 * Respects `[data-spotnote-mask]`, protects form controls, and redacts PII before truncation.
 */
export function captureElementState(element: Element): ElementStateEntry[] | undefined {
  const entries: ElementStateEntry[] = [];
  let current: Element | null = element;
  let distance = 0;

  while (current && distance <= MAX_STATE_ANCESTOR_DISTANCE && entries.length < MAX_STATE_ENTRIES) {
    const upperTag = current.tagName.toUpperCase();
    if (upperTag === 'HTML') {
      break;
    }

    if (!isInsideMaskedSubtree(current)) {
      const isFormControl = isFormFieldElement(current);
      const attributes: Record<string, string> = {};
      let attrCount = 0;

      for (const attr of Array.from(current.attributes)) {
        if (attrCount >= MAX_STATE_ATTRS_PER_ENTRY) {
          break;
        }
        const lowerName = attr.name.toLowerCase();
        const allowed = isFormControl
          ? FORM_ALLOWED_STATE_ATTRIBUTES.has(lowerName)
          : ALLOWED_STATE_ATTRIBUTES.has(lowerName);
        if (!allowed) {
          continue;
        }

        const sanitized = sanitizeShortAttributeValue(attr.value, MAX_STATE_VALUE_LENGTH);
        if (sanitized) {
          attributes[lowerName] = sanitized;
          attrCount += 1;
        } else if (BOOLEAN_STATE_ATTRIBUTES.has(lowerName)) {
          attributes[lowerName] = 'true';
          attrCount += 1;
        }
      }

      if (attrCount > 0) {
        const entry: ElementStateEntry = {
          tag: upperTag.toLowerCase(),
          distance,
          attributes,
        };
        const role = current.getAttribute('role')?.trim();
        if (role && role.length <= 64 && !containsSensitivePattern(role)) {
          entry.role = role;
        }
        entries.push(entry);
      }
    }

    current = current.parentElement;
    distance += 1;
  }

  return entries.length > 0 ? entries : undefined;
}

/**
 * Safely invoke the host's optional `getContext()` callback and return a
 * validated, size-capped, depth-capped, PII-redacted plain JSON object.
 */
export function captureHostContext(
  getContext?: SpotnoteContextProvider,
): SpotnoteHostContext | undefined {
  if (typeof getContext !== 'function') {
    return undefined;
  }
  let raw: unknown;
  try {
    raw = getContext();
  } catch {
    return undefined;
  }
  return sanitizeHostContext(raw);
}

export function captureElementContext(
  element: Element,
  win: Window = element.ownerDocument.defaultView ?? window,
  options?: CaptureElementContextOptions,
): NoteContext {
  const doc = element.ownerDocument;
  const { url, route } = sanitizePageUrl(win.location?.href ?? 'http://localhost/', options);
  const structural = captureStructuralFields(element);
  const anchor = findStableAnchor(element, doc);
  const environment = captureDocumentEnvironment(win, doc);
  const state = captureElementState(element);
  const hostContext = captureHostContext(options?.getContext);

  return {
    ...structural,
    url,
    route,
    selector: buildStableSelector(element, doc),
    domPath: buildDomPath(element),
    ...(anchor ? { anchor } : {}),
    elementText: extractMaskedElementText(element),
    htmlExcerpt: extractMaskedHtmlExcerpt(element),
    boundingBox: captureBoundingBox(element),
    viewport: captureViewport(win, doc),
    ...(environment ? { environment } : {}),
    ...(state ? { state } : {}),
    ...(hostContext ? { hostContext } : {}),
  };
}
