/*!
 * Spotnote - https://github.com/fonchaves/spotnote
 * Copyright (c) 2026 Leandro F. Chaves
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import {
  containsSensitivePattern,
  extractMaskedElementText,
  isFormFieldElement,
  isInsideMaskedSubtree,
  MASK_ATTRIBUTE,
  REDACTED_PLACEHOLDER,
  sanitizeStaticLabel,
} from './masking.js';
import type { NoteAnchor } from './types.js';

const VOLATILE_ID_PATTERNS = [
  /^:r[0-9a-z]+:$/i, // React 18 useId()
  /^_[rR]_[0-9a-z_-]+_$/, // React 19 useId()
  /^radix-/i, // Radix UI generated IDs
  /^base-ui-/i, // Base UI generated IDs
  /^headlessui-/i, // Headless UI generated IDs
  /^[0-9]+$/, // Purely numeric IDs
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, // UUIDs
];

export const TEST_ID_ATTRIBUTES = ['data-testid', 'data-test-id', 'data-test'] as const;
const MAX_ARIA_SELECTOR_LENGTH = 80;
const MAX_ANCHOR_VALUE_LENGTH = 128;
const MAX_ANCHOR_SELECTOR_LENGTH = 1_024;
const MAX_ANCHOR_DISTANCE = 200;

const HEADING_TAGS = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6']);
const SECTION_TAGS = new Set([
  'SECTION',
  'ARTICLE',
  'ASIDE',
  'NAV',
  'MAIN',
  'DIALOG',
  'FIELDSET',
  'FIGURE',
]);
const SECTION_ROLES = new Set([
  'region',
  'dialog',
  'alertdialog',
  'navigation',
  'complementary',
  'main',
  'article',
  'tabpanel',
  'group',
]);

export function escapeCssIdent(value: string): string {
  if (typeof globalThis.CSS !== 'undefined' && typeof globalThis.CSS.escape === 'function') {
    return globalThis.CSS.escape(value);
  }
  let result = '';
  for (let i = 0; i < value.length; i += 1) {
    const codeUnit = value.charCodeAt(i);
    if (codeUnit === 0x0000) {
      result += '\uFFFD';
    } else if (
      (codeUnit >= 0x0001 && codeUnit <= 0x001f) ||
      codeUnit === 0x007f ||
      (i === 0 && codeUnit >= 0x0030 && codeUnit <= 0x0039) ||
      (i === 1 && codeUnit >= 0x0030 && codeUnit <= 0x0039 && value.charCodeAt(0) === 0x002d)
    ) {
      result += `\\${codeUnit.toString(16)} `;
    } else if (i === 0 && value.length === 1 && codeUnit === 0x002d) {
      result += `\\${value.charAt(i)}`;
    } else if (
      codeUnit >= 0x0080 ||
      codeUnit === 0x002d ||
      codeUnit === 0x005f ||
      (codeUnit >= 0x0030 && codeUnit <= 0x0039) ||
      (codeUnit >= 0x0041 && codeUnit <= 0x005a) ||
      (codeUnit >= 0x0061 && codeUnit <= 0x007a)
    ) {
      result += value.charAt(i);
    } else {
      result += `\\${value.charAt(i)}`;
    }
  }
  return result;
}

export function escapeCssAttrValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\A ');
}

function isVolatileId(id: string): boolean {
  return VOLATILE_ID_PATTERNS.some((pattern) => pattern.test(id));
}

function isSafeAttributeForSelector(value: string | undefined): value is string {
  return Boolean(value && value.length > 0 && !containsSensitivePattern(value));
}

function isUniqueSelector(root: ParentNode, selector: string, target: Element): boolean {
  try {
    const matches = root.querySelectorAll(selector);
    return matches.length === 1 && matches[0] === target;
  } catch {
    return false;
  }
}

function getDirectAnchorCandidates(element: Element): string[] {
  if (isInsideMaskedSubtree(element)) {
    return [];
  }

  const tag = element.tagName.toLowerCase();
  const candidates: string[] = [];

  for (const attr of TEST_ID_ATTRIBUTES) {
    const val = element.getAttribute(attr)?.trim();
    if (isSafeAttributeForSelector(val)) {
      candidates.push(`[${attr}="${escapeCssAttrValue(val)}"]`);
    }
  }

  const id = element.getAttribute('id')?.trim();
  if (isSafeAttributeForSelector(id) && !isVolatileId(id)) {
    candidates.push(`#${escapeCssIdent(id)}`);
  }

  if (!isFormFieldElement(element)) {
    const ariaLabel = element.getAttribute('aria-label')?.trim();
    if (isSafeAttributeForSelector(ariaLabel) && ariaLabel.length <= MAX_ARIA_SELECTOR_LENGTH) {
      candidates.push(`${tag}[aria-label="${escapeCssAttrValue(ariaLabel)}"]`);
    }
  }

  const role = element.getAttribute('role')?.trim();
  const ariaLabelledBy = element.getAttribute('aria-labelledby')?.trim();
  if (isSafeAttributeForSelector(role) && isSafeAttributeForSelector(ariaLabelledBy)) {
    candidates.push(
      `${tag}[role="${escapeCssAttrValue(role)}"][aria-labelledby="${escapeCssAttrValue(ariaLabelledBy)}"]`,
    );
  }

  const nameAttr = element.getAttribute('name')?.trim();
  if (isSafeAttributeForSelector(nameAttr) && nameAttr.length <= MAX_ARIA_SELECTOR_LENGTH) {
    candidates.push(`${tag}[name="${escapeCssAttrValue(nameAttr)}"]`);
  }

  if (isSafeAttributeForSelector(id) && isVolatileId(id)) {
    candidates.push(`#${escapeCssIdent(id)}`);
  }

  return candidates;
}

function getBestSegment(element: Element): string {
  if (isInsideMaskedSubtree(element)) {
    return getIndexedTagSegment(element);
  }

  const tag = element.tagName.toLowerCase();

  for (const attr of TEST_ID_ATTRIBUTES) {
    const val = element.getAttribute(attr)?.trim();
    if (isSafeAttributeForSelector(val)) {
      return `[${attr}="${escapeCssAttrValue(val)}"]`;
    }
  }

  const id = element.getAttribute('id')?.trim();
  if (isSafeAttributeForSelector(id) && !isVolatileId(id)) {
    return `#${escapeCssIdent(id)}`;
  }

  if (!isFormFieldElement(element)) {
    const ariaLabel = element.getAttribute('aria-label')?.trim();
    if (isSafeAttributeForSelector(ariaLabel) && ariaLabel.length <= MAX_ARIA_SELECTOR_LENGTH) {
      return `${tag}[aria-label="${escapeCssAttrValue(ariaLabel)}"]`;
    }
  }

  return getIndexedTagSegment(element);
}

function getIndexedTagSegment(element: Element): string {
  const tag = element.tagName.toLowerCase();
  const parent = element.parentElement;
  if (!parent) {
    return tag;
  }

  let sameTagCount = 0;
  let position = 0;
  for (const sibling of Array.from(parent.children)) {
    if (sibling.tagName === element.tagName) {
      sameTagCount += 1;
      if (sibling === element) {
        position = sameTagCount;
      }
    }
  }

  if (sameTagCount <= 1 || position === 0) {
    return tag;
  }
  return `${tag}:nth-of-type(${position})`;
}

/**
 * Build a stable, unique CSS selector for an element.
 * Priority: data-testid (and data-test-*), stable id, aria-label / role / name
 * (skipped inside `[data-spotnote-mask]` or when containing PII patterns),
 * anchored ancestor path, and finally a full structural DOM path.
 */
export function buildStableSelector(
  element: Element,
  root: ParentNode = element.ownerDocument,
): string {
  for (const candidate of getDirectAnchorCandidates(element)) {
    if (isUniqueSelector(root, candidate, element)) {
      return candidate;
    }
  }

  // Prefer anchoring to the closest ancestor with a stable identifier (data-testid, id, aria)
  // before falling back to an unanchored structural selector.
  const anchoredSegments: string[] = [getBestSegment(element)];
  let ancestor: Element | null = element.parentElement;
  let unanchoredFallback: string | null = null;

  while (ancestor) {
    for (const ancestorCandidate of getDirectAnchorCandidates(ancestor)) {
      const combined = `${ancestorCandidate} > ${anchoredSegments.join(' > ')}`;
      if (isUniqueSelector(root, combined, element)) {
        return combined;
      }
    }

    anchoredSegments.unshift(getIndexedTagSegment(ancestor));
    if (unanchoredFallback === null) {
      const candidate = anchoredSegments.join(' > ');
      if (isUniqueSelector(root, candidate, element)) {
        unanchoredFallback = candidate;
      }
    }

    if (ancestor.tagName.toUpperCase() === 'BODY') {
      break;
    }
    ancestor = ancestor.parentElement;
  }

  return unanchoredFallback ?? buildDomPath(element);
}

/**
 * Build a full structural DOM path from the document root to the element.
 */
export function buildDomPath(element: Element): string {
  const segments: string[] = [];
  let current: Element | null = element;

  while (current) {
    const tag = current.tagName.toLowerCase();
    const id = isInsideMaskedSubtree(current) ? undefined : current.getAttribute('id')?.trim();
    if (isSafeAttributeForSelector(id) && !isVolatileId(id)) {
      segments.unshift(`${tag}#${escapeCssIdent(id)}`);
    } else {
      segments.unshift(getIndexedTagSegment(current));
    }
    current = current.parentElement;
  }

  return segments.join(' > ');
}

function isHeadingElement(element: Element): boolean {
  if (HEADING_TAGS.has(element.tagName.toUpperCase())) {
    return true;
  }
  return element.getAttribute('role')?.trim().toLowerCase() === 'heading';
}

function isSectionContainer(element: Element): boolean {
  if (SECTION_TAGS.has(element.tagName.toUpperCase())) {
    return true;
  }
  const role = element.getAttribute('role')?.trim().toLowerCase();
  return role !== undefined && SECTION_ROLES.has(role);
}

function extractHeadingAnchorText(element: Element): string | null {
  if (isInsideMaskedSubtree(element) || isFormFieldElement(element)) {
    return null;
  }
  const text = extractMaskedElementText(element);
  if (!text || text === REDACTED_PLACEHOLDER) {
    return null;
  }
  return text.length <= MAX_ANCHOR_VALUE_LENGTH ? text : text.slice(0, MAX_ANCHOR_VALUE_LENGTH);
}

function buildHeadingAnchorSelector(heading: Element, root: ParentNode): string | undefined {
  if (isInsideMaskedSubtree(heading)) {
    return undefined;
  }
  for (const attr of TEST_ID_ATTRIBUTES) {
    const val = heading.getAttribute(attr)?.trim();
    if (isSafeAttributeForSelector(val) && val.length <= MAX_ANCHOR_VALUE_LENGTH) {
      const sel = `[${attr}="${escapeCssAttrValue(val)}"]`;
      if (sel.length <= MAX_ANCHOR_SELECTOR_LENGTH && isUniqueSelector(root, sel, heading)) {
        return sel;
      }
    }
  }
  const id = heading.getAttribute('id')?.trim();
  if (isSafeAttributeForSelector(id) && !isVolatileId(id) && id.length <= MAX_ANCHOR_VALUE_LENGTH) {
    const sel = `#${escapeCssIdent(id)}`;
    if (sel.length <= MAX_ANCHOR_SELECTOR_LENGTH && isUniqueSelector(root, sel, heading)) {
      return sel;
    }
  }
  const fallback = buildStableSelector(heading, root);
  return fallback.length <= MAX_ANCHOR_SELECTOR_LENGTH && isUniqueSelector(root, fallback, heading)
    ? fallback
    : undefined;
}

function resolveAriaLabelledByHeading(
  container: Element,
  doc: Document | null,
): { element: Element; text: string } | null {
  if (!doc || isFormFieldElement(container)) {
    return null;
  }
  const rawIds = container.getAttribute('aria-labelledby')?.trim();
  if (!rawIds) {
    return null;
  }
  for (const refId of rawIds.split(/\s+/)) {
    if (!refId) {
      continue;
    }
    const refEl = doc.getElementById(refId);
    if (!refEl) {
      continue;
    }
    const text = extractHeadingAnchorText(refEl);
    if (text) {
      return { element: refEl, text };
    }
  }
  return null;
}

function findOwnedSectionHeading(container: Element): { element: Element; text: string } | null {
  const containerTag = container.tagName.toUpperCase();
  const stack: Element[] = Array.from(container.children).reverse();

  while (stack.length > 0) {
    const child = stack.pop();
    if (!child) {
      continue;
    }
    if (child.hasAttribute(MASK_ATTRIBUTE) || isFormFieldElement(child)) {
      continue;
    }
    const childTag = child.tagName.toUpperCase();
    const isCaptionMatch =
      (containerTag === 'FIELDSET' && childTag === 'LEGEND') ||
      (containerTag === 'FIGURE' && childTag === 'FIGCAPTION');

    if (isHeadingElement(child) || isCaptionMatch) {
      const text = extractHeadingAnchorText(child);
      if (text) {
        return { element: child, text };
      }
      continue;
    }

    // Do not cross into nested sectioning containers whose headings belong to that child section.
    if (isSectionContainer(child)) {
      continue;
    }

    const grandChildren = Array.from(child.children);
    for (let i = grandChildren.length - 1; i >= 0; i -= 1) {
      const grandChild = grandChildren[i];
      if (grandChild) {
        stack.push(grandChild);
      }
    }
  }

  return null;
}

function findDirectChildHeading(container: Element): { element: Element; text: string } | null {
  for (const child of Array.from(container.children)) {
    if (child.hasAttribute(MASK_ATTRIBUTE) || !isHeadingElement(child)) {
      continue;
    }
    const text = extractHeadingAnchorText(child);
    if (text) {
      return { element: child, text };
    }
  }
  return null;
}

function pickUniqueAnchor(
  root: ParentNode,
  target: Element,
  candidate: NoteAnchor,
  selector: string | undefined,
): NoteAnchor | null {
  if (
    selector &&
    selector.length <= MAX_ANCHOR_SELECTOR_LENGTH &&
    isUniqueSelector(root, selector, target)
  ) {
    return { ...candidate, selector };
  }
  return null;
}

/**
 * Find the nearest stable anchor (self or ancestor) carrying a `data-testid`,
 * non-volatile `id`, `aria-label`, or section heading. Respects `[data-spotnote-mask]`
 * and skips PII-bearing or form-control values.
 *
 * Emits `selector` only when `root.querySelectorAll(selector)` resolves uniquely to the
 * anchor element; otherwise continues trying candidates up the tree and, if none is
 * unique, returns the nearest anchor without `selector`.
 */
export function findStableAnchor(
  element: Element,
  root: ParentNode = element.ownerDocument,
): NoteAnchor | undefined {
  const doc = element.ownerDocument;
  let current: Element | null = element;
  let distance = 0;
  let fallback: NoteAnchor | undefined;

  while (current && distance <= MAX_ANCHOR_DISTANCE) {
    const upperTag = current.tagName.toUpperCase();
    if (upperTag === 'BODY' || upperTag === 'HTML') {
      break;
    }

    if (!isInsideMaskedSubtree(current)) {
      const tag = upperTag.toLowerCase();

      for (const attr of TEST_ID_ATTRIBUTES) {
        const val = current.getAttribute(attr)?.trim();
        if (isSafeAttributeForSelector(val) && val.length <= MAX_ANCHOR_VALUE_LENGTH) {
          const sel = `[${attr}="${escapeCssAttrValue(val)}"]`;
          const candidate: NoteAnchor = { kind: 'testId', tag, value: val, distance };
          const unique = pickUniqueAnchor(root, current, candidate, sel);
          if (unique) {
            return unique;
          }
          fallback ??= candidate;
        }
      }

      const id = current.getAttribute('id')?.trim();
      if (
        isSafeAttributeForSelector(id) &&
        !isVolatileId(id) &&
        id.length <= MAX_ANCHOR_VALUE_LENGTH
      ) {
        const sel = `#${escapeCssIdent(id)}`;
        const candidate: NoteAnchor = { kind: 'id', tag, value: id, distance };
        const unique = pickUniqueAnchor(root, current, candidate, sel);
        if (unique) {
          return unique;
        }
        fallback ??= candidate;
      }

      if (!isFormFieldElement(current)) {
        const rawAriaLabel = current.getAttribute('aria-label');
        if (rawAriaLabel && !containsSensitivePattern(rawAriaLabel)) {
          const sanitized = sanitizeStaticLabel(rawAriaLabel);
          if (
            sanitized &&
            sanitized !== REDACTED_PLACEHOLDER &&
            sanitized.length <= MAX_ANCHOR_VALUE_LENGTH
          ) {
            const sel = `${tag}[aria-label="${escapeCssAttrValue(sanitized)}"]`;
            const candidate: NoteAnchor = { kind: 'ariaLabel', tag, value: sanitized, distance };
            const unique = pickUniqueAnchor(root, current, candidate, sel);
            if (unique) {
              return unique;
            }
            fallback ??= candidate;
          }
        }
      }

      // Heading anchor: self heading, aria-labelledby reference, section heading, or direct child heading.
      if (isHeadingElement(current)) {
        const text = extractHeadingAnchorText(current);
        if (text) {
          const sel = buildHeadingAnchorSelector(current, root);
          const candidate: NoteAnchor = { kind: 'heading', tag, value: text, distance };
          if (sel) {
            return { ...candidate, selector: sel };
          }
          fallback ??= candidate;
        }
      }

      const labelledBy = resolveAriaLabelledByHeading(current, doc);
      if (labelledBy) {
        const sel = buildHeadingAnchorSelector(labelledBy.element, root);
        const candidate: NoteAnchor = {
          kind: 'heading',
          tag: labelledBy.element.tagName.toLowerCase(),
          value: labelledBy.text,
          distance,
        };
        if (sel) {
          return { ...candidate, selector: sel };
        }
        fallback ??= candidate;
      }

      const sectionHeading = isSectionContainer(current)
        ? findOwnedSectionHeading(current)
        : findDirectChildHeading(current);
      if (sectionHeading) {
        const sel = buildHeadingAnchorSelector(sectionHeading.element, root);
        const candidate: NoteAnchor = {
          kind: 'heading',
          tag: sectionHeading.element.tagName.toLowerCase(),
          value: sectionHeading.text,
          distance,
        };
        if (sel) {
          return { ...candidate, selector: sel };
        }
        fallback ??= candidate;
      }
    }

    current = current.parentElement;
    distance += 1;
  }

  return fallback;
}
