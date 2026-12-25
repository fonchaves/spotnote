/*!
 * Spotnote - https://github.com/fonchaves/spotnote
 * Copyright (c) 2026 Leandro F. Chaves
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { createHash, createHmac } from 'node:crypto';
import type { SpotnoteNote } from './types.js';

/** Standard Webhooks: https://github.com/standard-webhooks/standard-webhooks */
const SECRET_PREFIX = 'whsec_';
const MIN_KEY_BYTES = 24;
const MAX_KEY_BYTES = 64;

/**
 * Decode a `whsec_<base64>` secret into its HMAC key. Error messages are fixed
 * strings so the secret can never reach a log or response through them.
 */
export function decodeWebhookSecret(secret: string): Buffer {
  const trimmed = secret.trim();
  if (!trimmed.startsWith(SECRET_PREFIX)) {
    throw new Error('Spotnote webhookSecret must start with "whsec_".');
  }
  const encoded = trimmed.slice(SECRET_PREFIX.length);
  const key = Buffer.from(encoded, 'base64');
  // Buffer.from() silently skips invalid characters, so require an exact round trip.
  if (key.toString('base64') !== encoded) {
    throw new Error('Spotnote webhookSecret must be valid base64 after "whsec_".');
  }
  if (key.length < MIN_KEY_BYTES || key.length > MAX_KEY_BYTES) {
    throw new Error('Spotnote webhookSecret must decode to a key of 24 to 64 bytes.');
  }
  return key;
}

/**
 * Identify a batch by who sent it and what it holds, so that resubmitting the
 * same notes (the widget's retry) yields the same `webhook-id`.
 *
 * Pass the sanitized notes, never the submitted ones: the ID is sent next to the
 * body, so hashing a redacted value would let the receiver guess it offline.
 */
export function computeWebhookId(
  project: string,
  userId: string,
  notes: readonly SpotnoteNote[],
): string {
  const digest = createHash('sha256')
    .update(JSON.stringify([project, userId, notes]))
    .digest('base64url');
  return `msg_${digest}`;
}

/** Build the three Standard Webhooks headers for the exact `body` that will be sent. */
export function signWebhook(
  key: Buffer,
  id: string,
  timestampSeconds: number,
  body: string,
): Record<'webhook-id' | 'webhook-timestamp' | 'webhook-signature', string> {
  const signature = createHmac('sha256', key)
    .update(`${id}.${timestampSeconds}.${body}`)
    .digest('base64');
  return {
    'webhook-id': id,
    'webhook-timestamp': String(timestampSeconds),
    'webhook-signature': `v1,${signature}`,
  };
}
