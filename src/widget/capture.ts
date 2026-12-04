import {
  containsSensitivePattern,
  extractMaskedElementText,
  extractMaskedHtmlExcerpt,
  isFormFieldElement,
  isInsideMaskedSubtree,
  redactSensitivePatterns,
  sanitizeStaticLabel,
} from './masking.js';
import {
  buildDomPath,
  buildStableSelector,
  findStableAnchor,
  TEST_ID_ATTRIBUTES,
} from './selector.js';
import type { BoundingBox, NoteContext, ViewportInfo } from './types.js';

export interface SanitizePageUrlOptions {
  /**
   * Query parameter names explicitly allowlisted by the host app.
   * By default no query parameters are kept (only origin + pathname).
   */
  allowedQueryParams?: Iterable<string>;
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

export function captureElementContext(
  element: Element,
  win: Window = element.ownerDocument.defaultView ?? window,
  options?: SanitizePageUrlOptions,
): NoteContext {
  const doc = element.ownerDocument;
  const { url, route } = sanitizePageUrl(win.location?.href ?? 'http://localhost/', options);
  const structural = captureStructuralFields(element);
  const anchor = findStableAnchor(element, doc);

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
  };
}
