export const REDACTED_PLACEHOLDER = '[REDACTED]' as const;
export const MASK_ATTRIBUTE = 'data-spotnote-mask' as const;
export const DEFAULT_MAX_ELEMENT_TEXT_LENGTH = 500;
export const DEFAULT_MAX_HTML_EXCERPT_LENGTH = 1_000;

const STRIPPED_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
const FORM_VALUE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'OPTION']);
const ARIA_FORM_ROLES = new Set([
  'textbox',
  'searchbox',
  'combobox',
  'listbox',
  'slider',
  'spinbutton',
  'checkbox',
  'radio',
  'switch',
  'progressbar',
  'meter',
  'scrollbar',
]);

/** Structural attributes allowed on non-masked nodes in captured HTML excerpts. */
const BASE_ALLOWED_ATTRIBUTES = new Set([
  'id',
  'class',
  'role',
  'type',
  'name',
  'for',
  'data-testid',
  'data-test-id',
  'data-test',
]);

/** Labeling attributes allowed only on non-masked, non-form elements. */
const NON_FORM_ALLOWED_ATTRIBUTES = new Set(['aria-label', 'aria-labelledby']);

/** URL attributes allowed only on non-masked, non-form elements after sanitization. */
const URL_ALLOWED_ATTRIBUTES = new Set(['href', 'src']);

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

function isAriaFormControl(element: Element): boolean {
  const role = element.getAttribute('role')?.trim().toLowerCase();
  return role !== undefined && ARIA_FORM_ROLES.has(role);
}

export function isFormFieldElement(element: Element): boolean {
  if (FORM_VALUE_TAGS.has(element.tagName.toUpperCase())) {
    return true;
  }
  if (isContentEditableElement(element)) {
    return true;
  }
  return isAriaFormControl(element);
}

/**
 * Build a minimal redacted shell for any element inside `[data-spotnote-mask]`.
 * Strips all attributes so user-derived attribute values can never bypass masking.
 */
function buildMaskedShell(element: Element): Element {
  const doc = element.ownerDocument;
  const shell = doc.createElement(element.tagName.toLowerCase());
  shell.setAttribute(MASK_ATTRIBUTE, '');
  shell.textContent = REDACTED_PLACEHOLDER;
  return shell;
}

function redactMaskedNodeInPlace(cloneEl: Element): void {
  for (const attr of Array.from(cloneEl.attributes)) {
    cloneEl.removeAttribute(attr.name);
  }
  cloneEl.setAttribute(MASK_ATTRIBUTE, '');
  cloneEl.textContent = REDACTED_PLACEHOLDER;
}

/**
 * Sanitize an `href` or `src` attribute value for captured HTML excerpts:
 * - Redacts `data:`, `mailto:`, and `tel:` URIs.
 * - Reduces `http:`/`https:` and protocol-relative URLs to origin/host + pathname
 *   with no userinfo (credentials), query string, or fragment.
 * - Strips query/fragment from relative paths, dropping empty/fragment-only values.
 * - Drops unknown or unsafe schemes (e.g. `javascript:`).
 */
export function sanitizeUrlAttributeValue(rawValue: string): string | null {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    return null;
  }
  if (/^data:/i.test(trimmed)) {
    return `data:${REDACTED_PLACEHOLDER}`;
  }
  if (/^(mailto|tel):/i.test(trimmed)) {
    const scheme = trimmed.split(':', 1)[0]?.toLowerCase() ?? 'mailto';
    return `${scheme}:${REDACTED_PLACEHOLDER}`;
  }
  if (trimmed.startsWith('//')) {
    try {
      const parsed = new URL(`https:${trimmed}`);
      return `//${parsed.host}${parsed.pathname}`;
    } catch {
      return null;
    }
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return null;
      }
      // URL.origin excludes embedded username/password credentials.
      return `${parsed.origin}${parsed.pathname}`;
    } catch {
      return null;
    }
  }

  // Relative URL: drop query and fragment components.
  const withoutQueryOrHash = trimmed.split(/[?#]/, 1)[0]?.trim() ?? '';
  if (!withoutQueryOrHash) {
    return null;
  }
  // Guard against schemeless userinfo-like strings (e.g. "user:pass@host/path").
  if (withoutQueryOrHash.includes('@')) {
    return null;
  }
  return withoutQueryOrHash;
}

/**
 * Filter element attributes against the strict allowlist.
 * Every attribute not explicitly allowlisted (including form values, placeholders,
 * value-bearing ARIA attributes like aria-valuenow/aria-valuetext, arbitrary data-*,
 * title, alt, inline styles, and event handlers) is dropped.
 */
function filterAllowedAttributes(cloneEl: Element, isFormControl: boolean): void {
  for (const attr of Array.from(cloneEl.attributes)) {
    const lowerName = attr.name.toLowerCase();

    if (BASE_ALLOWED_ATTRIBUTES.has(lowerName)) {
      continue;
    }

    if (!isFormControl && NON_FORM_ALLOWED_ATTRIBUTES.has(lowerName)) {
      continue;
    }

    if (!isFormControl && URL_ALLOWED_ATTRIBUTES.has(lowerName)) {
      const sanitized = sanitizeUrlAttributeValue(attr.value);
      if (sanitized === null) {
        cloneEl.removeAttribute(attr.name);
      } else if (sanitized !== attr.value) {
        cloneEl.setAttribute(attr.name, sanitized);
      }
      continue;
    }

    cloneEl.removeAttribute(attr.name);
  }
}

function sanitizeCloneNode(cloneEl: Element, liveEl?: Element): void {
  const tag = cloneEl.tagName.toUpperCase();

  if (cloneEl.hasAttribute(MASK_ATTRIBUTE)) {
    redactMaskedNodeInPlace(cloneEl);
    return;
  }

  // Detect form controls BEFORE filtering attributes (e.g. contenteditable / role).
  const isFormControl =
    isFormFieldElement(cloneEl) || (liveEl ? isFormFieldElement(liveEl) : false);
  filterAllowedAttributes(cloneEl, isFormControl);

  if (tag === 'INPUT') {
    return;
  }

  if (isFormControl) {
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
 * Create a sanitized detached clone of an element with all form field values,
 * `[data-spotnote-mask]` subtrees, and non-allowlisted attributes removed.
 * Never mutates the live DOM.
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
 * Extract a trimmed outerHTML excerpt after masking all sensitive content,
 * form field values, and non-allowlisted attributes. Masking always runs
 * before truncation.
 */
export function extractMaskedHtmlExcerpt(
  element: Element,
  maxLength: number = DEFAULT_MAX_HTML_EXCERPT_LENGTH,
): string {
  const clone = createSanitizedClone(element);
  const normalized = clone.outerHTML.replace(/\s+/g, ' ').trim();
  return truncateText(normalized, maxLength);
}
