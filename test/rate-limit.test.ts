import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MemoryRateLimitStore } from '../src/server.js';

describe('MemoryRateLimitStore', () => {
  it('enforces per-user sliding window limits and resets after windowMs', () => {
    const store = new MemoryRateLimitStore();
    const opts = { limit: 2, windowMs: 10_000 };

    const r1 = store.consume('user-1', { ...opts, now: 1_000 });
    assert.equal(r1.allowed, true);
    assert.equal(r1.remaining, 1);

    const r2 = store.consume('user-1', { ...opts, now: 3_000 });
    assert.equal(r2.allowed, true);
    assert.equal(r2.remaining, 0);

    const r3 = store.consume('user-1', { ...opts, now: 4_000 });
    assert.equal(r3.allowed, false);
    assert.equal(r3.remaining, 0);
    assert.equal(r3.resetAt, 11_000);
    assert.equal(r3.retryAfterSeconds, 7);

    // Different user is unaffected.
    const otherUser = store.consume('user-2', { ...opts, now: 4_000 });
    assert.equal(otherUser.allowed, true);
    assert.equal(otherUser.remaining, 1);

    // Once the first request slides out of the window (at t=11_000), a slot opens.
    const r4 = store.consume('user-1', { ...opts, now: 11_000 });
    assert.equal(r4.allowed, true);
    assert.equal(r4.remaining, 0);
  });

  it('bounds memory usage via maxKeys pruning and eviction', () => {
    const store = new MemoryRateLimitStore({ maxKeys: 2 });
    store.consume('user-a', { limit: 5, windowMs: 1_000, now: 100 });
    store.consume('user-b', { limit: 5, windowMs: 1_000, now: 200 });
    assert.equal(store.size, 2);

    store.consume('user-c', { limit: 5, windowMs: 1_000, now: 300 });
    assert.equal(store.size, 2);
  });

  it('deletes individual user rate-limit buckets', () => {
    const store = new MemoryRateLimitStore();
    store.consume('proj:usr_1', { limit: 1, windowMs: 60_000, now: 1_000 });
    assert.equal(
      store.consume('proj:usr_1', { limit: 1, windowMs: 60_000, now: 1_100 }).allowed,
      false,
    );

    assert.equal(store.delete('proj:usr_1'), true);
    assert.equal(store.delete('proj:usr_1'), false);
    assert.equal(
      store.consume('proj:usr_1', { limit: 1, windowMs: 60_000, now: 1_200 }).allowed,
      true,
    );
  });
});
