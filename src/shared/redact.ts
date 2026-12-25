/*!
 * Spotnote - https://github.com/fonchaves/spotnote
 * Copyright (c) 2026 Leandro F. Chaves
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

export const REDACTED_PLACEHOLDER = '[REDACTED]' as const;

/**
 * Patterns for PII and financial identifiers redacted by default (LGPD):
 * - Email addresses
 * - Formatted CNPJ (numeric and 2026 alphanumeric format: XX.XXX.XXX/XXXX-XX)
 * - Formatted CPF (XXX.XXX.XXX-XX)
 * - Payment card-like numbers (13–19 digits with optional spaces or hyphens)
 * - Phone numbers (international +XX..., (XX) XXXX-XXXX, XX XXXXX-XXXX, XXXXX-XXXX)
 * - Birth/calendar dates in dd/mm/yyyy format (e.g. 01/02/1990)
 * - Unformatted numeric IDs matching CPF (11 digits), CNPJ (14 digits), or phone (10–11 digits)
 */
const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const FORMATTED_CNPJ_PATTERN =
  /(?<![A-Za-z0-9])[A-Za-z0-9]{2}\.[A-Za-z0-9]{3}\.[A-Za-z0-9]{3}\/[A-Za-z0-9]{4}-\d{2}(?!\d)/g;
const FORMATTED_CPF_PATTERN = /(?<!\d)\d{3}\.\d{3}\.\d{3}-\d{2}(?!\d)/g;
const CARD_LIKE_PATTERN = /(?<!\d)(?:\d[ -]?){13,18}\d(?!\d)/g;
const INTERNATIONAL_PHONE_PATTERN =
  /(?<!\w)\+\d{1,3}[\s.-]?(?:\(?\d{1,4}\)?[\s.-]?){2,4}\d{2,4}(?!\d)/g;
const PAREN_PHONE_PATTERN = /\(\d{2,3}\)\s?\d{4,5}[\s.-]?\d{4}(?!\d)/g;
const AREA_PHONE_PATTERN = /(?<!\d)\d{2}[\s.-]\d{4,5}[\s.-]\d{4}(?!\d)/g;
const LOCAL_PHONE_PATTERN = /(?<!\d)\d{4,5}-\d{4}(?!\d)/g;
const SLASH_DATE_PATTERN =
  /(?<!\d)(?:0?[1-9]|[12]\d|3[01])\/(?:0?[1-9]|1[0-2])\/(?:19|20)\d{2}(?!\d)/g;
const UNFORMATTED_ID_OR_PHONE_PATTERN = /(?<!\d)\d{10,14}(?!\d)/g;

const SENSITIVE_PATTERNS: readonly RegExp[] = [
  EMAIL_PATTERN,
  FORMATTED_CNPJ_PATTERN,
  FORMATTED_CPF_PATTERN,
  CARD_LIKE_PATTERN,
  INTERNATIONAL_PHONE_PATTERN,
  PAREN_PHONE_PATTERN,
  AREA_PHONE_PATTERN,
  LOCAL_PHONE_PATTERN,
  SLASH_DATE_PATTERN,
  UNFORMATTED_ID_OR_PHONE_PATTERN,
];

function isCardLikeMatch(match: string): boolean {
  const digitCount = match.replace(/\D/g, '').length;
  return digitCount >= 13 && digitCount <= 19;
}

/**
 * Returns true if the given string matches any default-redacted PII pattern
 * (email, CPF, CNPJ, phone number, dd/mm/yyyy date, or payment card-like sequence).
 */
export function containsSensitivePattern(text: string): boolean {
  for (const pattern of SENSITIVE_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern === CARD_LIKE_PATTERN) {
      let match = pattern.exec(text);
      while (match !== null) {
        if (isCardLikeMatch(match[0])) {
          pattern.lastIndex = 0;
          return true;
        }
        match = pattern.exec(text);
      }
      pattern.lastIndex = 0;
    } else if (pattern.test(text)) {
      pattern.lastIndex = 0;
      return true;
    }
  }
  return false;
}

/**
 * Redact email addresses, CPFs, CNPJs, phone numbers, dd/mm/yyyy dates, and
 * card-like digit sequences from a string.
 */
export function redactSensitivePatterns(text: string): string {
  if (!text) {
    return text;
  }
  let result = text;
  result = result.replace(EMAIL_PATTERN, REDACTED_PLACEHOLDER);
  result = result.replace(FORMATTED_CNPJ_PATTERN, REDACTED_PLACEHOLDER);
  result = result.replace(FORMATTED_CPF_PATTERN, REDACTED_PLACEHOLDER);
  result = result.replace(CARD_LIKE_PATTERN, (match) =>
    isCardLikeMatch(match) ? REDACTED_PLACEHOLDER : match,
  );
  result = result.replace(INTERNATIONAL_PHONE_PATTERN, REDACTED_PLACEHOLDER);
  result = result.replace(PAREN_PHONE_PATTERN, REDACTED_PLACEHOLDER);
  result = result.replace(AREA_PHONE_PATTERN, REDACTED_PLACEHOLDER);
  result = result.replace(LOCAL_PHONE_PATTERN, REDACTED_PLACEHOLDER);
  result = result.replace(SLASH_DATE_PATTERN, REDACTED_PLACEHOLDER);
  result = result.replace(UNFORMATTED_ID_OR_PHONE_PATTERN, REDACTED_PLACEHOLDER);
  return result;
}
