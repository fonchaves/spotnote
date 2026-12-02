export const REDACTED_PLACEHOLDER = '[REDACTED]' as const;
export const MASK_ATTRIBUTE = 'data-spotnote-mask' as const;
export const DEFAULT_MAX_ELEMENT_TEXT_LENGTH = 500;
export const DEFAULT_MAX_HTML_EXCERPT_LENGTH = 1_000;

const SAFE_MASKED_ATTRIBUTES = new Set([
  'id',
  'class',
  'role',
  'type',
  'name',
  'data-testid',
  'data-test-id',
  'data-test',
  MASK_ATTRIBUTE,
]);

const STRIPPED_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
const FORM_VALUE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'OPTION']);
const COMMENT_NODE_TYPE = 8;
const ELEMENT_NODE_TYPE = 1;

export function isInsideMaskedSubtree(element: Element): boolean {
  return element.closest(`[${MASK_ATTRIBUTE}]`) !== null;
}

export function isContentEditableElement(element: Element): boolean {
  const attr = element.getAttribute('contenteditable');
  if (attr !== null) {
    return attr.trim().toLowerCase() !== 'false';
  }
  const htmlEl = element as HTMLElement;
  return htmlEl.isContentEditable === true;
}

export function isFormFieldElement(element: Element): boolean {
  if (FORM_VALUE_TAGS.has(element.tagName.toUpperCase())) {
    return true;
  }
  return isContentEditableElement(element);
}

function buildMaskedShell(element: Element): Element {
  const doc = element.ownerDocument;
  const shell = doc.createElement(element.tagName.toLowerCase());
  for (const attr of Array.from(element.attributes)) {
    const lowerName = attr.name.toLowerCase();
    if (SAFE_MASKED_ATTRIBUTES.has(lowerName)) {
      shell.setAttribute(attr.name, attr.value);
    }
  }
  if (!shell.hasAttribute(MASK_ATTRIBUTE)) {
    shell.setAttribute(MASK_ATTRIBUTE, '');
  }
  shell.textContent = REDACTED_PLACEHOLDER;
  return shell;
}

function sanitizeAttributeValues(element: Element): void {
  for (const attr of Array.from(element.attributes)) {
    const lowerName = attr.name.toLowerCase();
    if ((lowerName === 'src' || lowerName === 'href') && /^\s*data:/i.test(attr.value)) {
      element.setAttribute(attr.name, `data:${REDACTED_PLACEHOLDER}`);
    }
  }
}

function sanitizeInputElement(cloneEl: Element, liveEl?: Element): void {
  const liveInput = liveEl as HTMLInputElement | undefined;
  const hasLiveValue = typeof liveInput?.value === 'string' && liveInput.value.length > 0;
  const hasAttrValue = cloneEl.hasAttribute('value');
  if (hasAttrValue || hasLiveValue) {
    cloneEl.setAttribute('value', REDACTED_PLACEHOLDER);
  }
  cloneEl.removeAttribute('checked');
  cloneEl.removeAttribute('aria-valuetext');
}

function sanitizeCloneNode(cloneEl: Element, liveEl?: Element): void {
  const tag = cloneEl.tagName.toUpperCase();

  if (cloneEl.hasAttribute(MASK_ATTRIBUTE)) {
    for (const attr of Array.from(cloneEl.attributes)) {
      if (!SAFE_MASKED_ATTRIBUTES.has(attr.name.toLowerCase())) {
        cloneEl.removeAttribute(attr.name);
      }
    }
    cloneEl.textContent = REDACTED_PLACEHOLDER;
    return;
  }

  sanitizeAttributeValues(cloneEl);

  if (tag === 'INPUT') {
    sanitizeInputElement(cloneEl, liveEl);
    return;
  }

  if (tag === 'TEXTAREA') {
    cloneEl.removeAttribute('value');
    cloneEl.textContent = REDACTED_PLACEHOLDER;
    return;
  }

  if (tag === 'SELECT' || tag === 'OPTION') {
    cloneEl.removeAttribute('value');
    cloneEl.removeAttribute('selected');
    cloneEl.textContent = REDACTED_PLACEHOLDER;
    return;
  }

  if (isContentEditableElement(cloneEl)) {
    cloneEl.textContent = REDACTED_PLACEHOLDER;
    return;
  }

  const cloneChildren = Array.from(cloneEl.childNodes);
  const liveElementChildren = liveEl ? Array.from(liveEl.children) : [];
  let liveElementIdx = 0;

  for (const child of cloneChildren) {
    if (child.nodeType === COMMENT_NODE_TYPE) {
      child.parentNode?.removeChild(child);
      continue;
    }

    if (child.nodeType === ELEMENT_NODE_TYPE) {
      const childElement = child as Element;
      const correspondingLive = liveElementChildren[liveElementIdx];
      liveElementIdx += 1;

      if (STRIPPED_TAGS.has(childElement.tagName.toUpperCase())) {
        childElement.parentNode?.removeChild(childElement);
        continue;
      }

      sanitizeCloneNode(childElement, correspondingLive);
    }
  }
}

function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) {
    return text;
  }
  if (maxLength <= 1) {
    return text.slice(0, Math.max(0, maxLength));
  }
  return `${text.slice(0, maxLength - 1)}…`;
}

/**
 * Create a sanitized detached clone of an element with all form field values
 * and `[data-spotnote-mask]` subtrees redacted. Never mutates the live DOM.
 */
export function createSanitizedClone(element: Element): Element {
  if (isInsideMaskedSubtree(element)) {
    return buildMaskedShell(element);
  }
  if (STRIPPED_TAGS.has(element.tagName.toUpperCase())) {
    const shell = element.ownerDocument.createElement(element.tagName.toLowerCase());
    shell.textContent = REDACTED_PLACEHOLDER;
    return shell;
  }
  const clone = element.cloneNode(true) as Element;
  sanitizeCloneNode(clone, element);
  return clone;
}

/**
 * Extract trimmed, whitespace-normalized text from an element after masking
 * form fields and `[data-spotnote-mask]` subtrees.
 */
export function extractMaskedElementText(
  element: Element,
  maxLength: number = DEFAULT_MAX_ELEMENT_TEXT_LENGTH,
): string {
  if (isInsideMaskedSubtree(element) || isFormFieldElement(element)) {
    return REDACTED_PLACEHOLDER;
  }
  const clone = createSanitizedClone(element);
  const normalized = (clone.textContent ?? '').replace(/\s+/g, ' ').trim();
  return truncateText(normalized, maxLength);
}

/**
 * Extract a trimmed outerHTML excerpt after masking all sensitive content and
 * form field values. Masking always runs before truncation.
 */
export function extractMaskedHtmlExcerpt(
  element: Element,
  maxLength: number = DEFAULT_MAX_HTML_EXCERPT_LENGTH,
): string {
  const clone = createSanitizedClone(element);
  const normalized = clone.outerHTML.replace(/\s+/g, ' ').trim();
  return truncateText(normalized, maxLength);
}
