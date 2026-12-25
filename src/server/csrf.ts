/*!
 * Spotnote - https://github.com/fonchaves/spotnote
 * Copyright (c) 2026 Leandro F. Chaves
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const CSRF_COOKIE_NAME = 'spotnote_csrf';
export const CSRF_FORM_FIELD = '_csrf';
const CSRF_TTL_SECONDS = 7_200; // 2 hours
const MAX_CLOCK_SKEW_SECONDS = 60;

function signCsrfPayload(
  secret: string,
  project: string,
  userId: string,
  nonce: string,
  issuedAtSeconds: number,
): string {
  return createHmac('sha256', secret)
    .update(`${project}\0${userId}\0${nonce}\0${issuedAtSeconds}`)
    .digest('hex');
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

export function createCsrfToken(
  secret: string,
  project: string,
  userId: string,
  nowMs: number,
): string {
  const nonce = randomBytes(24).toString('hex');
  const issuedAtSeconds = Math.floor(nowMs / 1_000);
  const sig = signCsrfPayload(secret, project, userId, nonce, issuedAtSeconds);
  return `${nonce}.${issuedAtSeconds}.${sig}`;
}

export function verifyCsrfToken(
  secret: string,
  project: string,
  userId: string,
  cookieToken: string | null,
  formToken: string | null,
  nowMs: number,
): boolean {
  if (!cookieToken || !formToken) {
    return false;
  }
  if (!safeEqualStrings(cookieToken, formToken)) {
    return false;
  }

  const parts = cookieToken.split('.');
  if (parts.length !== 3) {
    return false;
  }
  const [nonce, tsRaw, sig] = parts;
  if (!nonce || !tsRaw || !sig) {
    return false;
  }
  if (!/^[0-9a-f]{48}$/.test(nonce) || !/^\d+$/.test(tsRaw) || !/^[0-9a-f]{64}$/.test(sig)) {
    return false;
  }

  const issuedAtSeconds = Number(tsRaw);
  const nowSeconds = Math.floor(nowMs / 1_000);
  if (
    !Number.isSafeInteger(issuedAtSeconds) ||
    issuedAtSeconds > nowSeconds + MAX_CLOCK_SKEW_SECONDS ||
    nowSeconds - issuedAtSeconds > CSRF_TTL_SECONDS
  ) {
    return false;
  }

  const expectedSig = signCsrfPayload(secret, project, userId, nonce, issuedAtSeconds);
  return safeEqualStrings(sig, expectedSig);
}

export function parseCookie(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) {
    return null;
  }
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eqIndex = pair.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const key = pair.slice(0, eqIndex).trim();
    if (key === name) {
      return pair.slice(eqIndex + 1).trim();
    }
  }
  return null;
}

export function isSecureRequest(request: Request): boolean {
  try {
    const parsed = new URL(request.url);
    if (parsed.protocol === 'https:') {
      return true;
    }
  } catch {
    // Fall through to forwarded header check.
  }
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',', 1)[0]?.trim();
  return forwardedProto?.toLowerCase() === 'https';
}

export function buildCsrfCookieHeader(token: string, cookiePath: string, secure: boolean): string {
  const safePath = cookiePath.startsWith('/') ? cookiePath : '/';
  const attributes = [
    `${CSRF_COOKIE_NAME}=${token}`,
    'HttpOnly',
    'SameSite=Strict',
    `Path=${safePath}`,
    `Max-Age=${CSRF_TTL_SECONDS}`,
  ];
  if (secure) {
    attributes.push('Secure');
  }
  return attributes.join('; ');
}

const VALID_HOST_HEADER_PATTERN = /^(?:[a-z0-9.-]+|\[[0-9a-f:]+\])(?::\d{1,5})?$/i;

function getAllowedOrigins(request: Request): Set<string> {
  const allowed = new Set<string>();
  let requestUrl: URL;
  try {
    requestUrl = new URL(request.url);
  } catch {
    return allowed;
  }
  allowed.add(requestUrl.origin);

  const forwardedProto = request.headers
    .get('x-forwarded-proto')
    ?.split(',', 1)[0]
    ?.trim()
    .toLowerCase();
  const isHttpsProxy = forwardedProto === 'https' && requestUrl.protocol === 'http:';

  // Support TLS-terminating reverse proxies (e.g. Traefik/Caddy/Coolify) forwarding
  // HTTPS externally to an HTTP internal origin on the same host.
  if (isHttpsProxy) {
    allowed.add(`https://${requestUrl.host}`);
  }

  // Support Node/Next.js standalone servers where request.url uses an internal bind host
  // (e.g. http://0.0.0.0:3000) while the browser/proxy provides the real Host header.
  const hostHeader = request.headers.get('host')?.trim();
  if (hostHeader && VALID_HOST_HEADER_PATTERN.test(hostHeader)) {
    allowed.add(`${requestUrl.protocol}//${hostHeader}`);
    if (isHttpsProxy || requestUrl.protocol === 'https:') {
      allowed.add(`https://${hostHeader}`);
    }
  }

  return allowed;
}

/**
 * Verify that a state-changing request originates from the same origin.
 *
 * - Rejects cross-site `Sec-Fetch-Site` headers.
 * - When `Origin` is present, requires exact match with the request origin.
 * - When `Origin` is absent and `Referer` is present, requires `Referer`'s origin to match.
 * - When `requireOriginOrReferer` is true (browser form POSTs), requires at least one of
 *   `Origin`, `Referer`, or `Sec-Fetch-Site: same-origin` to be present and valid.
 */
export function verifySameOrigin(
  request: Request,
  options: { requireOriginOrReferer?: boolean } = {},
): boolean {
  const allowedOrigins = getAllowedOrigins(request);
  if (allowedOrigins.size === 0) {
    return false;
  }

  const fetchSite = request.headers.get('sec-fetch-site')?.trim().toLowerCase();
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    return false;
  }

  const originHeader = request.headers.get('origin')?.trim();
  if (originHeader !== undefined) {
    if (!originHeader || originHeader.toLowerCase() === 'null') {
      return false;
    }
    try {
      const parsedOrigin = new URL(originHeader).origin;
      return allowedOrigins.has(parsedOrigin);
    } catch {
      return false;
    }
  }

  const refererHeader = request.headers.get('referer')?.trim();
  if (refererHeader !== undefined) {
    if (!refererHeader) {
      return false;
    }
    try {
      const parsedReferer = new URL(refererHeader).origin;
      return allowedOrigins.has(parsedReferer);
    } catch {
      return false;
    }
  }

  if (options.requireOriginOrReferer) {
    return fetchSite === 'same-origin';
  }

  return true;
}
