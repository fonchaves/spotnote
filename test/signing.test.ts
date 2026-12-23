import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { decodeWebhookSecret, signWebhook } from '../src/server/signing.js';
import { createSpotnoteServer, type SpotnoteServerOptions } from '../src/server.js';

const NOW_MS = Date.parse('2026-12-02T02:00:00.000Z');
const SIGNATURE_HEADERS = ['webhook-id', 'webhook-timestamp', 'webhook-signature'];

/** Synthetic secrets built at runtime, so no key literal lives in the repository. */
const makeSecret = (fill: number, bytes = 32) =>
  `whsec_${Buffer.alloc(bytes, fill).toString('base64')}`;
const OPTION_SECRET = makeSecret(1);
const ENV_SECRET = makeSecret(2);

const MALFORMED_SECRETS = {
  'missing prefix': Buffer.alloc(32, 3).toString('base64'),
  'invalid base64 characters': `whsec_${'!'.repeat(32)}`,
  'URL-safe base64': `whsec_${'-_'.repeat(16)}`,
  'missing padding': makeSecret(4).replace(/=+$/, ''),
  'key below 24 bytes': makeSecret(5, 23),
  'key above 64 bytes': makeSecret(6, 65),
};

function makeNotesRequest(
  text = 'Align the label.',
  context: Record<string, string> = {},
): Request {
  return new Request('https://app.example.com/api/spotnote/notes', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      schemaVersion: 2,
      notes: [
        {
          id: 'n-1',
          text,
          capturedAt: '2026-12-02T01:45:00.000Z',
          context: {
            tag: 'div',
            url: 'https://app.example.com/dashboard',
            route: '/dashboard',
            selector: 'div',
            domPath: 'html > body > div',
            elementText: 'Revenue',
            htmlExcerpt: '<div>Revenue</div>',
            boundingBox: { x: 0, y: 0, width: 10, height: 10 },
            viewport: { width: 1440, height: 900, scrollX: 0, scrollY: 0, devicePixelRatio: 2 },
            ...context,
          },
        },
      ],
    }),
  });
}

/** Recompute the signature over the bytes a real request built from `init` would carry. */
async function assertSigned(init: RequestInit, secret: string): Promise<void> {
  const sent = new Request('https://receiver.example.com', init);
  const id = sent.headers.get('webhook-id') ?? '';
  const timestamp = sent.headers.get('webhook-timestamp') ?? '';
  const expected = createHmac('sha256', Buffer.from(secret.slice('whsec_'.length), 'base64'))
    .update(`${id}.${timestamp}.`)
    .update(Buffer.from(await sent.arrayBuffer()))
    .digest('base64');
  assert.match(id, /^msg_[A-Za-z0-9_-]{43}$/);
  assert.equal(timestamp, String(NOW_MS / 1_000));
  assert.equal(sent.headers.get('webhook-signature'), `v1,${expected}`);
}

describe('webhook signing', () => {
  const previousEnv = {
    SPOTNOTE_WEBHOOK_SECRET: process.env.SPOTNOTE_WEBHOOK_SECRET,
    SPOTNOTE_WEBHOOK_TOKEN: process.env.SPOTNOTE_WEBHOOK_TOKEN,
  };
  const closers: Array<() => void> = [];

  beforeEach(() => {
    delete process.env.SPOTNOTE_WEBHOOK_SECRET;
    delete process.env.SPOTNOTE_WEBHOOK_TOKEN;
  });

  afterEach(() => {
    for (const close of closers.splice(0)) {
      close();
    }
    for (const [name, value] of Object.entries(previousEnv)) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
  });

  async function createEnabledServer(overrides: Partial<SpotnoteServerOptions> = {}) {
    const calls: RequestInit[] = [];
    const errors: Array<{ error: unknown; stage: string }> = [];
    let batch = 0;
    const server = createSpotnoteServer({
      project: 'demo',
      webhookUrl: 'https://receiver.example.com/hook',
      dbPath: ':memory:',
      getUser: () => ({ id: 'usr_1', email: 'admin@example.com', isAdmin: true }),
      now: () => NOW_MS,
      generateBatchId: () => `batch-${++batch}`,
      onError: (error, context) => errors.push({ error, stage: context.stage }),
      fetch: async (_input, init) => {
        calls.push(init ?? {});
        return new Response(null, { status: 202 });
      },
      ...overrides,
    });
    closers.push(() => server.close());

    const adminUrl = 'https://app.example.com/api/spotnote/admin';
    const page = await server.handler(new Request(adminUrl));
    const token = (await page.text()).match(/name="_csrf"\s+value="([^"]+)"/)?.[1] ?? '';
    const enabled = await server.handler(
      new Request(adminUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          origin: 'https://app.example.com',
          cookie: page.headers.get('set-cookie')?.split(';')[0] ?? '',
        },
        body: new URLSearchParams({
          _csrf: token,
          action: 'enable',
          email: 'admin@example.com',
        }).toString(),
      }),
    );
    assert.equal(enabled.status, 303);

    return { server, calls, errors };
  }

  it('matches the published Standard Webhooks vector', () => {
    // Public test vector from the specification's reference libraries, not a real secret.
    const key = decodeWebhookSecret('whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw');
    const headers = signWebhook(
      key,
      'msg_p5jXN8AQM9LWM0D4loKWxJek',
      1614265330,
      '{"test": 2432232314}',
    );
    assert.equal(headers['webhook-signature'], 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=');
  });

  it('signs exactly the bytes sent for non-ASCII note text', async () => {
    const { server, calls } = await createEnabledServer({ webhookSecret: OPTION_SECRET });
    const text = 'Botão “Salvar” não aparece — ação 漢字 🚀';
    assert.equal((await server.handler(makeNotesRequest(text))).status, 202);
    const [call] = calls;
    assert.ok(call);
    assert.ok(String(call.body).includes(text));
    await assertSigned(call, OPTION_SECRET);
  });

  it('accepts the 24 and 64 byte key bounds', () => {
    assert.equal(decodeWebhookSecret(makeSecret(7, 24)).length, 24);
    assert.equal(decodeWebhookSecret(makeSecret(7, 64)).length, 64);
  });

  it('keeps webhook-id stable for a resubmitted batch and changes it for another', async () => {
    const { server, calls } = await createEnabledServer({ webhookSecret: OPTION_SECRET });
    for (const text of ['first', 'first', 'edited']) {
      assert.equal((await server.handler(makeNotesRequest(text))).status, 202);
    }
    const [first, retry, edited] = calls.map((call) => new Headers(call.headers).get('webhook-id'));
    assert.equal(first, retry);
    assert.notEqual(first, edited);
  });

  it('derives webhook-id only from what is sent, not from redacted or stripped values', async () => {
    const { server, calls } = await createEnabledServer({
      webhookSecret: OPTION_SECRET,
      onWarn: () => {},
    });
    const secrets = ['alice', 'bruno'].map((name) => [`${name}@example.com`, `token-${name}`]);
    for (const [email, token] of secrets) {
      const context = {
        elementText: `Contact ${email}`,
        url: `https://app.example.com/dashboard?q=${token}`,
      };
      const response = await server.handler(makeNotesRequest(undefined, context));
      assert.equal(response.status, 202);
    }
    const [first, second] = calls.map((call) => new Headers(call.headers).get('webhook-id'));
    assert.equal(first, second);
    for (const [index, call] of calls.entries()) {
      const sent = `${String(call.body)}\n${JSON.stringify([...new Headers(call.headers)])}`;
      for (const value of secrets[index] ?? []) {
        assert.ok(!sent.includes(value));
      }
    }
  });

  it('sends no signature headers when the secret is unset or blank', async () => {
    for (const [option, env] of [
      [undefined, undefined],
      ['', ''],
      ['   ', '   '],
    ]) {
      if (env !== undefined) {
        process.env.SPOTNOTE_WEBHOOK_SECRET = env;
      }
      const { server, calls } = await createEnabledServer({ webhookSecret: option });
      assert.equal((await server.handler(makeNotesRequest())).status, 202);
      assert.deepEqual([...new Headers(calls[0]?.headers).keys()].sort(), [
        'accept',
        'content-type',
        'x-spotnote-batch-id',
        'x-spotnote-schema-version',
      ]);
    }
  });

  it('reads the env var at request time, and lets the option win over it', async () => {
    const fromEnv = await createEnabledServer();
    const fromOption = await createEnabledServer({ webhookSecret: OPTION_SECRET });
    process.env.SPOTNOTE_WEBHOOK_SECRET = ENV_SECRET;

    await fromEnv.server.handler(makeNotesRequest());
    await fromOption.server.handler(makeNotesRequest());

    assert.ok(fromEnv.calls[0] && fromOption.calls[0]);
    await assertSigned(fromEnv.calls[0], ENV_SECRET);
    await assertSigned(fromOption.calls[0], OPTION_SECRET);
  });

  for (const [name, secret] of Object.entries(MALFORMED_SECRETS)) {
    it(`throws at construction for an option with ${name}, without echoing it`, () => {
      assert.throws(
        () => createSpotnoteServer({ project: 'demo', getUser: () => null, webhookSecret: secret }),
        (error: Error) => !`${error.message}\n${error.stack}`.includes(secret),
      );
    });

    it(`returns 503 and sends nothing for an env secret with ${name}`, async (t) => {
      const logged: unknown[] = [];
      for (const method of ['log', 'warn', 'error'] as const) {
        t.mock.method(console, method, (...args: unknown[]) => logged.push(...args));
      }
      process.env.SPOTNOTE_WEBHOOK_SECRET = secret;
      const { server, calls, errors } = await createEnabledServer();

      const response = await server.handler(makeNotesRequest());
      assert.equal(response.status, 503);
      assert.equal(calls.length, 0);
      assert.deepEqual(
        errors.map((entry) => entry.stage),
        ['config'],
      );

      const exposed = [
        await response.text(),
        JSON.stringify([...response.headers]),
        ...errors.map(({ error }) => `${(error as Error).message}\n${(error as Error).stack}`),
        ...logged.map(String),
      ].join('\n');
      assert.ok(!exposed.includes(secret));
    });
  }

  it('does not let webhookHeaders override the signature headers in any letter case', async () => {
    const { server, calls } = await createEnabledServer({
      webhookSecret: OPTION_SECRET,
      webhookHeaders: {
        'Webhook-Id': 'forged-id',
        'WEBHOOK-TIMESTAMP': '1',
        'webHook-Signature': 'v1,forged',
      },
    });
    assert.equal((await server.handler(makeNotesRequest())).status, 202);
    assert.ok(calls[0]);
    await assertSigned(calls[0], OPTION_SECRET);
  });

  it('keeps the bearer token next to the signature', async () => {
    process.env.SPOTNOTE_WEBHOOK_TOKEN = 'synthetic-token';
    const { server, calls } = await createEnabledServer({ webhookSecret: OPTION_SECRET });
    assert.equal((await server.handler(makeNotesRequest())).status, 202);
    assert.ok(calls[0]);
    const headers = new Headers(calls[0].headers);
    assert.equal(headers.get('authorization'), 'Bearer synthetic-token');
    for (const name of SIGNATURE_HEADERS) {
      assert.ok(headers.get(name));
    }
    await assertSigned(calls[0], OPTION_SECRET);
  });
});
