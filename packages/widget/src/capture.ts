import { extractMaskedElementText, extractMaskedHtmlExcerpt } from './masking.js';
import { buildDomPath, buildStableSelector } from './selector.js';
import type { BoundingBox, NoteContext, ViewportInfo } from './types.js';

function round2(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.round(value * 100) / 100;
}

export function sanitizePageUrl(href: string): { url: string; route: string } {
  try {
    const parsed = new URL(href);
    parsed.username = '';
    parsed.password = '';
    const route = `${parsed.pathname || '/'}${parsed.search}`;
    return {
      url: parsed.toString(),
      route: route.startsWith('/') ? route : `/${route}`,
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

export function captureElementContext(
  element: Element,
  win: Window = element.ownerDocument.defaultView ?? window,
): NoteContext {
  const doc = element.ownerDocument;
  const { url, route } = sanitizePageUrl(win.location?.href ?? 'http://localhost/');

  return {
    url,
    route,
    selector: buildStableSelector(element, doc),
    domPath: buildDomPath(element),
    elementText: extractMaskedElementText(element),
    htmlExcerpt: extractMaskedHtmlExcerpt(element),
    boundingBox: captureBoundingBox(element),
    viewport: captureViewport(win, doc),
  };
}
