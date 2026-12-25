/*!
 * Spotnote - https://github.com/fonchaves/spotnote
 * Copyright (c) 2026 Leandro F. Chaves
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import type { RateLimitConsumeOptions, RateLimitResult, RateLimitStore } from './types.js';

export interface MemoryRateLimitStoreOptions {
  /** Maximum number of distinct keys retained in memory before pruning/eviction. */
  maxKeys?: number;
}

/**
 * In-memory sliding-window rate-limit store.
 * Suitable for single-instance deployments and tests; multi-instance deployments
 * should pass a shared RateLimitStore implementation (for example, Redis).
 */
export class MemoryRateLimitStore implements RateLimitStore {
  private readonly buckets = new Map<string, number[]>();
  private readonly maxKeys: number;

  constructor(options: MemoryRateLimitStoreOptions = {}) {
    const maxKeys = options.maxKeys ?? 10_000;
    if (!Number.isInteger(maxKeys) || maxKeys <= 0) {
      throw new Error('MemoryRateLimitStore maxKeys must be a positive integer.');
    }
    this.maxKeys = maxKeys;
  }

  consume(key: string, options: RateLimitConsumeOptions): RateLimitResult {
    const { limit, windowMs, now } = options;
    const windowStart = now - windowMs;

    const existing = this.buckets.get(key);
    const active = existing ? existing.filter((ts) => ts > windowStart) : [];

    if (active.length === 0) {
      this.buckets.delete(key);
    }

    if (active.length >= limit) {
      const oldest = active[0] ?? now;
      const resetAt = oldest + windowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - now) / 1_000));
      // Refresh insertion order for active keys.
      this.buckets.delete(key);
      this.buckets.set(key, active);
      return {
        allowed: false,
        limit,
        remaining: 0,
        resetAt,
        retryAfterSeconds,
      };
    }

    if (!this.buckets.has(key) && this.buckets.size >= this.maxKeys) {
      this.prune(windowStart);
      if (this.buckets.size >= this.maxKeys) {
        const oldestKey = this.buckets.keys().next().value;
        if (oldestKey !== undefined) {
          this.buckets.delete(oldestKey);
        }
      }
    }

    active.push(now);
    this.buckets.delete(key);
    this.buckets.set(key, active);

    const oldest = active[0] ?? now;
    return {
      allowed: true,
      limit,
      remaining: Math.max(0, limit - active.length),
      resetAt: oldest + windowMs,
    };
  }

  delete(key: string): boolean {
    return this.buckets.delete(key);
  }

  clear(): void {
    this.buckets.clear();
  }

  get size(): number {
    return this.buckets.size;
  }

  private prune(windowStart: number): void {
    for (const [key, timestamps] of this.buckets) {
      const latest = timestamps[timestamps.length - 1];
      if (latest === undefined || latest <= windowStart) {
        this.buckets.delete(key);
      }
    }
  }
}
