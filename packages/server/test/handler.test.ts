import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import {
  createSpotnoteHandler,
  type RateLimitStore,
  SPOTNOTE_SCHEMA_VERSION,
  type SpotnoteHandlerOptions,
  type SpotnoteWebhookPayload,
  UNTRUSTED_DATA_NOTICE,
} from '../src/index.js';

function makeBatchBody(overrides?: Record<string, unknown>) {
  return {
    schemaVersion: SPOTNOTE_SCHEMA_VERSION,
    build: 'sha-123456',
    notes: [
      {
        id: 'n-1',
        text: 'Align label with the input field.',
        capturedAt: '2026-12-02T01:45:00.000Z',
        context: {
          url: 'https://beta.my-app.example/dashboard',
          route: '/dashboard',
          selector: '[data-testid="metric-card"]',
          domPath: 'html > body > main > section > div',
          elementText: 'Monthly revenue',
          htmlExcerpt: '<div data-testid="metric-card">Monthly revenue</div>',
          boundingBox: { x: 24, y: 80, width: 300, height: 120 },
          viewport: { width: 1440, height: 900, scrollX: 0, scrollY: 0, devicePixelRatio: 2 },
        },
      },
    ],
    ...overrides,
  };
}

function makePostRequest(
  body: unknown,
  headers: Record<string, string> = { 'content-type': 'application/json' },
): Request {
  return new Request('https://beta.my-app.example/api/spotnote', {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function makeHandler(overrides: Partial<SpotnoteHandlerOptions> = {}) {
  const capturedCalls: Array<{ url: string; init: RequestInit; payload: SpotnoteWebhookPayload }> =
    [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const payload = JSON.parse(String(init?.body ?? '{}')) as SpotnoteWebhookPayload;
    capturedCalls.push({ url, init: init ?? {}, payload });
    return new Response(JSON.stringify({ received: true }), { status: 202 });
  };

  const handler = createSpotnoteHandler({
    app: { name: 'my-app', repo: 'my-org/my-app', build: 'fallback-build' },
    webhookUrl: 'https://orca.internal.example/webhooks/my-app-secret-token',
    authorize: () => ({ allowed: true, userId: 'usr_42' }),
    fetch: mockFetch,
    now: () => Date.parse('2026-12-02T02:00:00.000Z'),
    generateBatchId: () => 'batch-fixed-uuid',
    ...overrides,
  });

  return { handler, capturedCalls };
}

describe('createSpotnoteHandler', () => {
  it('validates configuration options on creation', () => {
    assert.throws(() =>
      createSpotnoteHandler({
        app: { name: '', repo: 'my-org/my-app' },
        webhookUrl: 'https://example.com/hook',
        authorize: () => ({ allowed: false }),
      }),
    );
    assert.throws(() =>
      createSpotnoteHandler({
        app: { name: 'my-app', repo: 'my-org/my-app' },
        webhookUrl: 'ftp://example.com/hook',
        authorize: () => ({ allowed: false }),
      }),
    );
  });

  it('rejects non-POST methods with 405 and Allow header', async () => {
    const { handler } = makeHandler();
    const res = await handler(
      new Request('https://beta.my-app.example/api/spotnote', { method: 'GET' }),
    );
    assert.equal(res.status, 405);
    assert.equal(res.headers.get('allow'), 'POST');
    const json = (await res.json()) as { error: { code: string } };
    assert.equal(json.error.code, 'METHOD_NOT_ALLOWED');
  });

  it('enforces authorize() returning 401, 403, or 500 on error / invalid userId', async () => {
    const unauth = makeHandler({ authorize: () => ({ allowed: false, status: 401 }) });
    const r401 = await unauth.handler(makePostRequest(makeBatchBody()));
    assert.equal(r401.status, 401);
    assert.equal(((await r401.json()) as { error: { code: string } }).error.code, 'UNAUTHORIZED');
    assert.equal(unauth.capturedCalls.length, 0);

    const forbidden = makeHandler({ authorize: () => ({ allowed: false, status: 403 }) });
    const r403 = await forbidden.handler(makePostRequest(makeBatchBody()));
    assert.equal(r403.status, 403);
    assert.equal(((await r403.json()) as { error: { code: string } }).error.code, 'FORBIDDEN');

    const emptyUser = makeHandler({ authorize: () => ({ allowed: true, userId: '   ' }) });
    const rEmpty = await emptyUser.handler(makePostRequest(makeBatchBody()));
    assert.equal(rEmpty.status, 500);
    assert.equal(
      ((await rEmpty.json()) as { error: { code: string } }).error.code,
      'INTERNAL_ERROR',
    );

    let capturedStage = '';
    const throwingAuth = makeHandler({
      authorize: () => {
        throw new Error('db down');
      },
      onError: (_err, ctx) => {
        capturedStage = ctx.stage;
      },
    });
    const rThrow = await throwingAuth.handler(makePostRequest(makeBatchBody()));
    assert.equal(rThrow.status, 500);
    assert.equal(capturedStage, 'authorize');
  });

  it('enforces per-user rate limit and supports pluggable stores', async () => {
    let currentTime = Date.parse('2026-12-02T02:00:00.000Z');
    const { handler } = makeHandler({
      now: () => currentTime,
      rateLimit: { limit: 2, windowMs: 30_000 },
    });

    const r1 = await handler(makePostRequest(makeBatchBody()));
    assert.equal(r1.status, 202);
    assert.equal(r1.headers.get('x-ratelimit-remaining'), '1');

    const r2 = await handler(makePostRequest(makeBatchBody()));
    assert.equal(r2.status, 202);
    assert.equal(r2.headers.get('x-ratelimit-remaining'), '0');

    const r3 = await handler(makePostRequest(makeBatchBody()));
    assert.equal(r3.status, 429);
    assert.equal(r3.headers.get('retry-after'), '30');
    const errBody = (await r3.json()) as { error: { code: string; retryAfterSeconds: number } };
    assert.equal(errBody.error.code, 'RATE_LIMITED');
    assert.equal(errBody.error.retryAfterSeconds, 30);

    // Advance past window
    currentTime += 31_000;
    const r4 = await handler(makePostRequest(makeBatchBody()));
    assert.equal(r4.status, 202);

    // Failing store fails closed with 503
    const brokenStore: RateLimitStore = {
      consume() {
        throw new Error('redis offline');
      },
    };
    const failing = makeHandler({ rateLimit: { store: brokenStore } });
    const r503 = await failing.handler(makePostRequest(makeBatchBody()));
    assert.equal(r503.status, 503);
    assert.equal(
      ((await r503.json()) as { error: { code: string } }).error.code,
      'SERVICE_UNAVAILABLE',
    );
  });

  it('rejects non-JSON Content-Type and oversized bodies (header or streamed)', async () => {
    const { handler } = makeHandler({ limits: { maxBodyBytes: 256 } });

    const badCt = await handler(makePostRequest(makeBatchBody(), { 'content-type': 'text/plain' }));
    assert.equal(badCt.status, 415);

    const tooLargeByHeader = await handler(
      makePostRequest('{}', {
        'content-type': 'application/json',
        'content-length': '999999',
      }),
    );
    assert.equal(tooLargeByHeader.status, 413);

    // Streamed body without Content-Length header
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('x'.repeat(300)));
        controller.close();
      },
    });
    const streamedRequest = new Request('https://beta.my-app.example/api/spotnote', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: stream,
      duplex: 'half',
    });
    const tooLargeStream = await handler(streamedRequest);
    assert.equal(tooLargeStream.status, 413);
    assert.equal(
      ((await tooLargeStream.json()) as { error: { code: string } }).error.code,
      'PAYLOAD_TOO_LARGE',
    );
  });

  it('rejects malformed JSON and schema validation errors with details', async () => {
    const { handler } = makeHandler();

    const invalidJson = await handler(makePostRequest('{bad json'));
    assert.equal(invalidJson.status, 400);
    assert.equal(
      ((await invalidJson.json()) as { error: { code: string } }).error.code,
      'INVALID_JSON',
    );

    const invalidPayload = await handler(makePostRequest(makeBatchBody({ notes: [] })));
    assert.equal(invalidPayload.status, 400);
    const body = (await invalidPayload.json()) as {
      error: { code: string; details?: Array<{ path: string }> };
    };
    assert.equal(body.error.code, 'VALIDATION_ERROR');
    assert.ok(body.error.details && body.error.details.length > 0);
  });

  it('forwards enriched payload to webhookUrl matching webhook-payload.schema.json', async () => {
    const { handler, capturedCalls } = makeHandler({
      webhookHeaders: { Authorization: 'Bearer secret-hook-token' },
    });

    const response = await handler(makePostRequest(makeBatchBody()));
    assert.equal(response.status, 202);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), {
      ok: true,
      batchId: 'batch-fixed-uuid',
      noteCount: 1,
    });

    assert.equal(capturedCalls.length, 1);
    const call = capturedCalls[0];
    assert.ok(call);
    assert.equal(call.url, 'https://orca.internal.example/webhooks/my-app-secret-token');

    const headers = new Headers(call.init.headers);
    assert.equal(headers.get('authorization'), 'Bearer secret-hook-token');
    assert.equal(headers.get('x-spotnote-batch-id'), 'batch-fixed-uuid');
    assert.equal(headers.get('x-spotnote-schema-version'), '1');

    const payload = call.payload;
    assert.equal(payload.schemaVersion, 1);
    assert.equal(payload.batchId, 'batch-fixed-uuid');
    assert.equal(payload.submittedAt, '2026-12-02T02:00:00.000Z');
    assert.equal(payload.untrustedDataNotice, UNTRUSTED_DATA_NOTICE);
    assert.deepEqual(payload.app, {
      name: 'my-app',
      repo: 'my-org/my-app',
      build: 'sha-123456',
    });
    assert.deepEqual(payload.reporter, { userId: 'usr_42' });
    assert.equal(payload.notes.length, 1);

    // Cross-check forwarded keys against docs/webhook-payload.schema.json
    const schemaPath = resolve(process.cwd(), '../../docs/webhook-payload.schema.json');
    const schema = JSON.parse(readFileSync(schemaPath, 'utf-8')) as {
      required: string[];
      properties: Record<string, unknown>;
    };
    for (const reqKey of schema.required) {
      assert.ok(reqKey in payload, `Missing required webhook key from schema: ${reqKey}`);
    }
    for (const actualKey of Object.keys(payload)) {
      assert.ok(
        actualKey in schema.properties,
        `Forwarded payload contains key not declared in schema: ${actualKey}`,
      );
    }
  });

  it('handles upstream errors and timeouts without leaking webhookUrl', async () => {
    const secretUrl = 'https://orca.internal.example/webhooks/super-secret-path';

    const failing = makeHandler({
      webhookUrl: secretUrl,
      fetch: async () => new Response('upstream secret debug details', { status: 500 }),
    });
    const r502 = await failing.handler(makePostRequest(makeBatchBody()));
    assert.equal(r502.status, 502);
    const bodyText = await r502.text();
    assert.ok(!bodyText.includes(secretUrl), 'Response must never leak webhookUrl');
    assert.ok(
      !bodyText.includes('upstream secret debug'),
      'Response must never leak upstream body',
    );
    assert.equal(
      (JSON.parse(bodyText) as { error: { code: string } }).error.code,
      'UPSTREAM_ERROR',
    );

    const timingOut = makeHandler({
      webhookUrl: secretUrl,
      fetch: async () => {
        const err = new Error('The operation timed out.');
        err.name = 'TimeoutError';
        throw err;
      },
    });
    const r504 = await timingOut.handler(makePostRequest(makeBatchBody()));
    assert.equal(r504.status, 504);
    assert.equal(
      ((await r504.json()) as { error: { code: string } }).error.code,
      'UPSTREAM_TIMEOUT',
    );
  });
});
