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
  REDACTED_PLACEHOLDER,
  redactSensitivePatterns,
} from '../shared/redact.js';

export { containsSensitivePattern, REDACTED_PLACEHOLDER, redactSensitivePatterns };

export const MASK_ATTRIBUTE = 'data-spotnote-mask' as const;
/** Maximum length for captured short static labels (longer free text is redacted). */
export const DEFAULT_MAX_ELEMENT_TEXT_LENGTH = 80;
/** Maximum length for an individual static text node before it is treated as long free text. */
export const DEFAULT_MAX_STATIC_LABEL_LENGTH = 80;
/** Cumulative non-redacted text budget across all text nodes in an HTML excerpt. */
export const DEFAULT_MAX_HTML_TEXT_BUDGET = 160;
export const DEFAULT_MAX_HTML_EXCERPT_LENGTH = 1_000;

const STRIPPED_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE']);
const FORM_VALUE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'OPTION']);
const INLINE_TEXT_TAGS = new Set([
  'A',
  'ABBR',
  'B',
  'BDI',
  'BDO',
  'BR',
  'CITE',
  'CODE',
  'DATA',
  'EM',
  'I',
  'KBD',
  'MARK',
  'Q',
  'S',
  'SAMP',
  'SMALL',
  'SPAN',
  'STRONG',
  'SUB',
  'SUP',
  'TIME',
  'U',
  'WBR',
]);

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

const TEXT_NODE_TYPE = 3;
const COMMENT_NODE_TYPE = 8;
const ELEMENT_NODE_TYPE = 1;

const NO_LEADING_SPACE_PUNCTUATION = /^[,.;:!?)\]}]/;
const NO_TRAILING_SPACE_PUNCTUATION = /[([{]$/;

function appendReadableSegment(parts: string[], segment: string, forceBreak: boolean): void {
  const collapsed = segment.replace(/\s+/g, ' ').trim();
  if (!collapsed) {
    return;
  }
  if (parts.length === 0) {
    parts.push(collapsed);
    return;
  }
  const prev = parts[parts.length - 1] ?? '';
  const skipSpace =
    !forceBreak &&
    (NO_LEADING_SPACE_PUNCTUATION.test(collapsed) || NO_TRAILING_SPACE_PUNCTUATION.test(prev));
  parts.push(skipSpace ? collapsed : ` ${collapsed}`);
}

interface InlineSegment {
  text: string;
  hadLeadingSpace: boolean;
  hadTrailingSpace: boolean;
}

function formatInlineRun(segments: readonly InlineSegment[]): {
  formatted: string;
  rawForBoundaryCheck: string;
} {
  if (segments.length === 0) {
    return { formatted: '', rawForBoundaryCheck: '' };
  }

  // First check whether concatenating the run without synthetic inline separators
  // reveals PII split across inline tags (e.g. `alice@<span>example.com</span>`).
  let rawConcat = '';
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    if (!seg) {
      continue;
    }
    const prev = i > 0 ? segments[i - 1] : undefined;
    if (i > 0 && (seg.hadLeadingSpace || prev?.hadTrailingSpace)) {
      rawConcat += ' ';
    }
    rawConcat += seg.text;
  }

  if (containsSensitivePattern(rawConcat)) {
    const redacted = redactSensitivePatterns(rawConcat).replace(/\s+/g, ' ').trim();
    return { formatted: redacted, rawForBoundaryCheck: redacted };
  }

  const parts: string[] = [];
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    if (!seg) {
      continue;
    }
    const prev = i > 0 ? segments[i - 1] : undefined;
    const explicitSpace = seg.hadLeadingSpace || prev?.hadTrailingSpace === true;
    appendReadableSegment(parts, seg.text, explicitSpace);
  }
  return { formatted: parts.join(''), rawForBoundaryCheck: rawConcat };
}

/**
 * Extract innerText-style readable text from a DOM subtree (typically a detached
 * sanitized clone) by inserting spaces across element and `<br>` boundaries so
 * sibling nodes never concatenate into unreadable run-on words, while still
 * catching PII split across inline, block, or `<br>` boundaries before adding separators.
 */
function extractReadableText(root: Node): string {
  const blocks: string[] = [];
  const rawBlocks: string[] = [];
  let currentRun: InlineSegment[] = [];
  let pendingWhitespace = false;

  const flushRun = (): void => {
    if (currentRun.length === 0) {
      return;
    }
    const { formatted, rawForBoundaryCheck } = formatInlineRun(currentRun);
    if (formatted) {
      blocks.push(formatted);
      rawBlocks.push(rawForBoundaryCheck);
    }
    currentRun = [];
    pendingWhitespace = false;
  };

  const walk = (node: Node): void => {
    if (node.nodeType === TEXT_NODE_TYPE) {
      const raw = node.textContent ?? '';
      const collapsed = raw.replace(/\s+/g, ' ').trim();
      if (collapsed.length > 0) {
        currentRun.push({
          text: collapsed,
          hadLeadingSpace: pendingWhitespace || /^\s/.test(raw),
          hadTrailingSpace: /\s$/.test(raw),
        });
        pendingWhitespace = false;
      } else if (raw.length > 0) {
        pendingWhitespace = true;
      }
      return;
    }

    if (node.nodeType !== ELEMENT_NODE_TYPE) {
      return;
    }

    const el = node as Element;
    const tag = el.tagName.toUpperCase();
    if (tag === 'BR') {
      flushRun();
      return;
    }

    const isBlock = !INLINE_TEXT_TAGS.has(tag);
    if (isBlock) {
      flushRun();
    }

    for (const child of Array.from(el.childNodes)) {
      walk(child);
    }

    if (isBlock) {
      flushRun();
    }
  };

  walk(root);
  flushRun();

  // Check across block / <br> boundaries using pre-separator text so PII split across
  // `<p>` or `<br>` (or both inline and block tags) is still redacted.
  const combinedRaw = rawBlocks.join('');
  if (containsSensitivePattern(combinedRaw)) {
    return redactSensitivePatterns(combinedRaw).replace(/\s+/g, ' ').trim();
  }

  return blocks.join(' ');
}

/**
 * Sanitize a short static label (such as a text node or `aria-label`):
 * collapses whitespace, redacts PII patterns, and replaces long free text
 * exceeding `maxStaticLength` with `[REDACTED]`.
 */
export function sanitizeStaticLabel(
  rawText: string,
  maxStaticLength: number = DEFAULT_MAX_STATIC_LABEL_LENGTH,
): string {
  const normalized = rawText.replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return '';
  }
  if (normalized.length > maxStaticLength) {
    return REDACTED_PLACEHOLDER;
  }
  return redactSensitivePatterns(normalized);
}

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
 *   with no userinfo (credentials), query string, or fragment, and redacts PII in paths.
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
      return `//${parsed.host}${redactSensitivePatterns(parsed.pathname)}`;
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
      return `${parsed.origin}${redactSensitivePatterns(parsed.pathname)}`;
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
  return redactSensitivePatterns(withoutQueryOrHash);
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
      if (containsSensitivePattern(attr.value)) {
        cloneEl.removeAttribute(attr.name);
      }
      continue;
    }

    if (!isFormControl && NON_FORM_ALLOWED_ATTRIBUTES.has(lowerName)) {
      if (lowerName === 'aria-label') {
        const sanitizedLabel = sanitizeStaticLabel(attr.value);
        if (!sanitizedLabel) {
          cloneEl.removeAttribute(attr.name);
        } else {
          cloneEl.setAttribute(attr.name, sanitizedLabel);
        }
      } else if (containsSensitivePattern(attr.value)) {
        cloneEl.removeAttribute(attr.name);
      }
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

/**
 * Returns true when an element is a prose/text block containing only text and
 * inline formatting tags (no nested blocks or form controls) whose combined
 * normalized text exceeds the short static label threshold.
 */
function isLongInlineProseBlock(
  element: Element,
  maxStaticLength: number = DEFAULT_MAX_STATIC_LABEL_LENGTH,
): boolean {
  let hasNestedBlockOrControl = false;
  const walk = (node: Element): void => {
    for (const child of Array.from(node.children)) {
      const tag = child.tagName.toUpperCase();
      if (
        child.hasAttribute(MASK_ATTRIBUTE) ||
        STRIPPED_TAGS.has(tag) ||
        isFormFieldElement(child) ||
        !INLINE_TEXT_TAGS.has(tag)
      ) {
        hasNestedBlockOrControl = true;
        return;
      }
      walk(child);
      if (hasNestedBlockOrControl) {
        return;
      }
    }
  };
  walk(element);
  if (hasNestedBlockOrControl) {
    return false;
  }
  const normalized = extractReadableText(element);
  return normalized.length > maxStaticLength;
}

interface TextBudgetState {
  remaining: number;
}

function consumeTextWithBudget(
  rawText: string,
  maxStaticLength: number,
  budget: TextBudgetState,
): string {
  const sanitized = sanitizeStaticLabel(rawText, maxStaticLength);
  if (!sanitized || sanitized === REDACTED_PLACEHOLDER) {
    return sanitized;
  }
  if (sanitized.length > budget.remaining) {
    budget.remaining = 0;
    return REDACTED_PLACEHOLDER;
  }
  budget.remaining -= sanitized.length;
  return sanitized;
}

function sanitizeCloneNode(
  cloneEl: Element,
  liveEl: Element | undefined,
  maxStaticLength: number,
  budget: TextBudgetState,
): void {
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

  // Redact long free-text prose blocks (even when split across inline tags like <strong>/<br>).
  if (isLongInlineProseBlock(liveEl ?? cloneEl, maxStaticLength)) {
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

    if (child.nodeType === TEXT_NODE_TYPE) {
      const raw = child.textContent ?? '';
      if (raw.trim().length > 0) {
        child.textContent = consumeTextWithBudget(raw, maxStaticLength, budget);
      }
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

      sanitizeCloneNode(childElement, correspondingLive, maxStaticLength, budget);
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
 * `[data-spotnote-mask]` subtrees, PII patterns, long/split free text, and
 * non-allowlisted attributes removed. Never mutates the live DOM.
 */
export function createSanitizedClone(
  element: Element,
  maxStaticLength: number = DEFAULT_MAX_STATIC_LABEL_LENGTH,
  maxTextBudget: number = DEFAULT_MAX_HTML_TEXT_BUDGET,
): Element {
  if (isInsideMaskedSubtree(element)) {
    return buildMaskedShell(element);
  }
  if (STRIPPED_TAGS.has(element.tagName.toUpperCase())) {
    const shell = element.ownerDocument.createElement(element.tagName.toLowerCase());
    shell.textContent = REDACTED_PLACEHOLDER;
    return shell;
  }
  const clone = element.cloneNode(true) as Element;
  sanitizeCloneNode(clone, element, maxStaticLength, { remaining: maxTextBudget });
  return clone;
}

/**
 * Extract a short, whitespace-normalized static label from an element after
 * masking form fields, `[data-spotnote-mask]` subtrees, PII patterns, and
 * long free text.
 */
export function extractMaskedElementText(
  element: Element,
  maxLength: number = DEFAULT_MAX_ELEMENT_TEXT_LENGTH,
): string {
  if (isInsideMaskedSubtree(element) || isFormFieldElement(element)) {
    return REDACTED_PLACEHOLDER;
  }
  const clone = createSanitizedClone(element, Math.min(maxLength, DEFAULT_MAX_STATIC_LABEL_LENGTH));
  const normalized = redactSensitivePatterns(extractReadableText(clone));
  return truncateText(normalized, maxLength);
}

/**
 * Extract a trimmed outerHTML excerpt after masking all sensitive content,
 * form field values, PII patterns, long/split free text, and non-allowlisted
 * attributes. Masking always runs before truncation.
 */
export function extractMaskedHtmlExcerpt(
  element: Element,
  maxLength: number = DEFAULT_MAX_HTML_EXCERPT_LENGTH,
): string {
  const clone = createSanitizedClone(element);
  const normalized = clone.outerHTML.replace(/\s+/g, ' ').trim();
  return truncateText(normalized, maxLength);
}
