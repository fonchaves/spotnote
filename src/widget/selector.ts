import { containsSensitivePattern, isFormFieldElement, isInsideMaskedSubtree } from './masking.js';

const VOLATILE_ID_PATTERNS = [
  /^:r[0-9a-z]+:$/i, // React useId()
  /^radix-/i, // Radix UI generated IDs
  /^headlessui-/i, // Headless UI generated IDs
  /^[0-9]+$/, // Purely numeric IDs
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, // UUIDs
];

export const TEST_ID_ATTRIBUTES = ['data-testid', 'data-test-id', 'data-test'] as const;
const MAX_ARIA_SELECTOR_LENGTH = 80;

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
