import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { createSpotnote, removeUser as removeNextUser } from '../src/next.js';
import {
  ADMIN_CSP_HEADER,
  ADMIN_REFERRER_POLICY,
  CSRF_COOKIE_NAME,
  createSpotnoteServer,
  LATEST_SCHEMA_VERSION,
  type RateLimitStore,
  removeUser,
  SPOTNOTE_SCHEMA_VERSION,
  type SpotnoteServer,
  type SpotnoteServerOptions,
  SpotnoteStore,
  type SpotnoteUser,
  type SpotnoteWebhookPayload,
  UNTRUSTED_DATA_NOTICE,
} from '../src/server.js';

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
          tag: 'div',
          role: 'region',
          ariaLabel: 'Monthly revenue',
          testId: 'metric-card',
          url: 'https://beta.my-app.example/dashboard',
          route: '/dashboard',
          selector: '[data-testid="metric-card"]',
          domPath: 'html > body > main > section > div',
          elementText: 'Monthly revenue',
          htmlExcerpt: '<div data-testid="metric-card" role="region">Monthly revenue</div>',
          boundingBox: { x: 24, y: 80, width: 300, height: 120 },
          viewport: { width: 1440, height: 900, scrollX: 0, scrollY: 0, devicePixelRatio: 2 },
        },
      },
    ],
    ...overrides,
  };
}

function makeNotesRequest(
  body: unknown,
  headers: Record<string, string> = { 'content-type': 'application/json' },
  url = 'https://beta.my-app.example/api/spotnote/notes',
): Request {
  return new Request(url, {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function extractCsrfFromAdminGet(
  response: Response,
  html: string,
): {
  cookieHeader: string;
  csrfToken: string;
} {
  const setCookie = response.headers.get('set-cookie') ?? '';
  const cookieMatch = setCookie.match(new RegExp(`${CSRF_COOKIE_NAME}=([^;]+)`));
  assert.ok(cookieMatch?.[1], `Expected ${CSRF_COOKIE_NAME} Set-Cookie header, got: ${setCookie}`);

  const inputMatch = html.match(/name="_csrf"\s+value="([^"]+)"/);
  assert.ok(inputMatch?.[1], 'Expected hidden _csrf input in admin HTML');
  assert.equal(cookieMatch[1], inputMatch[1], 'Cookie token and hidden form token must match');

  return {
    cookieHeader: `${CSRF_COOKIE_NAME}=${cookieMatch[1]}`,
    csrfToken: inputMatch[1],
  };
}

function makeAdminPost(
  params: Record<string, string>,
  options: {
    cookie?: string;
    origin?: string | null;
    referer?: string;
    secFetchSite?: string;
    contentType?: string;
    url?: string;
  } = {},
): Request {
  const headers = new Headers();
  if (options.contentType !== undefined) {
    headers.set('content-type', options.contentType);
  } else {
    headers.set('content-type', 'application/x-www-form-urlencoded');
  }
  if (options.cookie) {
    headers.set('cookie', options.cookie);
  }
  if (options.origin !== null) {
    headers.set('origin', options.origin ?? 'https://beta.my-app.example');
  }
  if (options.referer) {
    headers.set('referer', options.referer);
  }
  if (options.secFetchSite) {
    headers.set('sec-fetch-site', options.secFetchSite);
  }

  return new Request(options.url ?? 'https://beta.my-app.example/api/spotnote/admin', {
    method: 'POST',
    headers,
    body: new URLSearchParams(params).toString(),
  });
}

const ADMIN_USER: SpotnoteUser = {
  id: 'usr_admin',
  email: 'admin@my-app.example',
  isAdmin: true,
};

const REGULAR_USER: SpotnoteUser = {
  id: 'usr_42',
  email: 'alice@my-app.example',
  isAdmin: false,
};

describe('createSpotnoteServer & createSpotnote', () => {
  const serversToClose: SpotnoteServer[] = [];
  const tempDirs: string[] = [];

  afterEach(() => {
    while (serversToClose.length > 0) {
      serversToClose.pop()?.close();
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir) {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  function makeTempDbPath(): string {
    const dir = mkdtempSync(join(tmpdir(), 'spotnote-test-'));
    tempDirs.push(dir);
    return join(dir, 'nested', 'spotnote.sqlite');
  }

  function createTestServer(overrides: Partial<SpotnoteServerOptions> = {}) {
    const capturedCalls: Array<{
      url: string;
      init: RequestInit;
      payload: SpotnoteWebhookPayload;
    }> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const payload = JSON.parse(String(init?.body ?? '{}')) as SpotnoteWebhookPayload;
      capturedCalls.push({ url, init: init ?? {}, payload });
      return new Response(JSON.stringify({ received: true }), { status: 202 });
    };

    const server = createSpotnoteServer({
      project: 'my-app',
      repo: 'my-org/my-app',
      build: 'fallback-build',
      webhookUrl: 'https://orca.internal.example/webhooks/my-app-secret-hook',
      dbPath: ':memory:',
      getUser: () => REGULAR_USER,
      fetch: mockFetch,
      now: () => Date.parse('2026-12-02T02:00:00.000Z'),
      generateBatchId: () => 'batch-fixed-uuid',
      ...overrides,
    });
    serversToClose.push(server);

    return { server, capturedCalls };
  }

  async function enableEmailViaAdmin(
    server: SpotnoteServer,
    email: string,
    adminHeader?: Record<string, string>,
  ): Promise<void> {
    const getRes = await server.handler(
      new Request('https://beta.my-app.example/api/spotnote/admin', {
        method: 'GET',
        headers: adminHeader,
      }),
    );
    assert.equal(getRes.status, 200);
    const html = await getRes.text();
    const { cookieHeader, csrfToken } = extractCsrfFromAdminGet(getRes, html);

    const postReq = makeAdminPost(
      { _csrf: csrfToken, action: 'enable', email },
      { cookie: cookieHeader },
    );
    if (adminHeader) {
      for (const [k, v] of Object.entries(adminHeader)) {
        postReq.headers.set(k, v);
      }
    }
    const postRes = await server.handler(postReq);
    assert.equal(postRes.status, 303);
    assert.equal(postRes.headers.get('location'), '/api/spotnote/admin?notice=enabled');
  }

  it('validates configuration options on creation', () => {
    assert.throws(() =>
      createSpotnoteServer({
        project: '   ',
        getUser: () => null,
      }),
    );
    assert.throws(() =>
      createSpotnoteServer({
        project: 'my-app',
        webhookUrl: 'ftp://example.com/hook',
        getUser: () => null,
      }),
    );
  });

  it('warns and falls back to an in-memory SQLite database when SPOTNOTE_DB_PATH is unset', async () => {
    const previousEnv = process.env.SPOTNOTE_DB_PATH;
    delete process.env.SPOTNOTE_DB_PATH;
    const warnings: string[] = [];

    try {
      const { server } = createTestServer({
        dbPath: undefined,
        getUser: () => ADMIN_USER,
        onWarn: (msg) => warnings.push(msg),
      });

      const statusBefore = await server.handler(
        new Request('https://beta.my-app.example/api/spotnote/status'),
      );
      assert.equal(statusBefore.status, 200);
      assert.deepEqual(await statusBefore.json(), { enabled: false });
      assert.equal(warnings.length, 1);
      assert.ok(warnings[0]?.includes('SPOTNOTE_DB_PATH'));
      assert.ok(warnings[0]?.includes('in-memory'));

      await enableEmailViaAdmin(server, ADMIN_USER.email);
      const statusAfter = await server.handler(
        new Request('https://beta.my-app.example/api/spotnote/status'),
      );
      const afterJson = (await statusAfter.json()) as { enabled: boolean; subject?: string };
      assert.equal(afterJson.enabled, true);
      assert.match(afterJson.subject ?? '', /^[0-9a-f]{16}$/);
      assert.ok(!JSON.stringify(afterJson).includes(ADMIN_USER.email));
      assert.ok(!JSON.stringify(afterJson).includes(ADMIN_USER.id));
    } finally {
      if (previousEnv !== undefined) {
        process.env.SPOTNOTE_DB_PATH = previousEnv;
      }
    }
  });

  it('persists enabled/disabled users across separate SQLite handler instances and isolates projects', async () => {
    const dbPath = makeTempDbPath();

    // Instance 1: enable Alice for project "my-app"
    const s1 = createTestServer({
      project: 'my-app',
      dbPath,
      getUser: (req) => (req.headers.get('x-role') === 'admin' ? ADMIN_USER : REGULAR_USER),
    });
    await enableEmailViaAdmin(s1.server, 'Alice@MY-APP.example', { 'x-role': 'admin' });
    s1.server.close();

    // Verify migration version in SQLite directly
    const directStore = new SpotnoteStore({ dbPath });
    assert.equal(directStore.getSchemaVersion(), LATEST_SCHEMA_VERSION);
    assert.equal(directStore.isUserEnabled('my-app', 'alice@my-app.example'), true);
    assert.equal(directStore.isUserEnabled('other-app', 'alice@my-app.example'), false);
    directStore.close();

    // Instance 2 (fresh handler on same SQLite file): Alice is enabled in my-app and can submit notes
    const s2 = createTestServer({
      project: 'my-app',
      dbPath,
      getUser: (req) => (req.headers.get('x-role') === 'admin' ? ADMIN_USER : REGULAR_USER),
    });
    const status2 = await s2.server.handler(
      new Request('https://beta.my-app.example/api/spotnote/status'),
    );
    assert.equal(status2.status, 200);
    const status2Json = (await status2.json()) as { enabled: boolean; subject?: string };
    assert.equal(status2Json.enabled, true);
    assert.match(status2Json.subject ?? '', /^[0-9a-f]{16}$/);

    const noteRes = await s2.server.handler(makeNotesRequest(makeBatchBody()));
    assert.equal(noteRes.status, 202);
    assert.equal(s2.capturedCalls.length, 1);

    // Instance for another project sharing the same DB file sees Alice as disabled
    const otherProject = createTestServer({
      project: 'other-app',
      dbPath,
      getUser: () => REGULAR_USER,
    });
    const otherStatus = await otherProject.server.handler(
      new Request('https://beta.other-app.example/api/spotnote/status'),
    );
    assert.deepEqual(await otherStatus.json(), { enabled: false });
    otherProject.server.close();

    // Disable Alice via admin POST in instance 2
    const adminGet = await s2.server.handler(
      new Request('https://beta.my-app.example/api/spotnote/admin', {
        headers: { 'x-role': 'admin' },
      }),
    );
    const { cookieHeader, csrfToken } = extractCsrfFromAdminGet(adminGet, await adminGet.text());
    const disableReq = makeAdminPost(
      { _csrf: csrfToken, action: 'disable', email: 'alice@my-app.example' },
      { cookie: cookieHeader },
    );
    disableReq.headers.set('x-role', 'admin');
    const disableRes = await s2.server.handler(disableReq);
    assert.equal(disableRes.status, 303);
    assert.equal(disableRes.headers.get('location'), '/api/spotnote/admin?notice=disabled');
    s2.server.close();

    // Instance 3: Alice is now disabled and rejected with 403 on /notes
    const s3 = createTestServer({
      project: 'my-app',
      dbPath,
      getUser: () => REGULAR_USER,
    });
    const status3 = await s3.server.handler(
      new Request('https://beta.my-app.example/api/spotnote/status'),
    );
    assert.deepEqual(await status3.json(), { enabled: false });

    const forbiddenRes = await s3.server.handler(makeNotesRequest(makeBatchBody()));
    assert.equal(forbiddenRes.status, 403);
  });

  it('enforces auth on /status, /notes, and /admin (including getUser errors and invalid fields)', async () => {
    const anon = createTestServer({ getUser: () => null });

    // /status returns { enabled: false } for anonymous users
    const stAnon = await anon.server.handler(
      new Request('https://beta.my-app.example/api/spotnote/status'),
    );
    assert.equal(stAnon.status, 200);
    assert.deepEqual(await stAnon.json(), { enabled: false });

    // /notes returns 401
    const notesAnon = await anon.server.handler(makeNotesRequest(makeBatchBody()));
    assert.equal(notesAnon.status, 401);
    assert.equal(anon.capturedCalls.length, 0);

    // /admin and /admin/styles.css return 401 for anonymous
    const adminAnon = await anon.server.handler(
      new Request('https://beta.my-app.example/api/spotnote/admin'),
    );
    assert.equal(adminAnon.status, 401);
    const cssAnon = await anon.server.handler(
      new Request('https://beta.my-app.example/api/spotnote/admin/styles.css'),
    );
    assert.equal(cssAnon.status, 401);

    // Non-admin authenticated user gets 403 on /admin and /admin/styles.css
    const regular = createTestServer({ getUser: () => REGULAR_USER });
    const adminNonAdmin = await regular.server.handler(
      new Request('https://beta.my-app.example/api/spotnote/admin'),
    );
    assert.equal(adminNonAdmin.status, 403);
    const cssNonAdmin = await regular.server.handler(
      new Request('https://beta.my-app.example/api/spotnote/admin/styles.css'),
    );
    assert.equal(cssNonAdmin.status, 403);

    // Throwing getUser fails closed with 500
    let errorStage = '';
    const broken = createTestServer({
      getUser: () => {
        throw new Error('session store offline');
      },
      onError: (_err, ctx) => {
        errorStage = ctx.stage;
      },
    });
    const r500 = await broken.server.handler(makeNotesRequest(makeBatchBody()));
    assert.equal(r500.status, 500);
    assert.equal(errorStage, 'auth');

    // Invalid user email/id fails closed with 500
    const badUser = createTestServer({
      getUser: () => ({ id: '   ', email: 'not-an-email', isAdmin: true }),
    });
    const badRes = await badUser.server.handler(
      new Request('https://beta.my-app.example/api/spotnote/admin'),
    );
    assert.equal(badRes.status, 500);
  });

  it('serves a strict-CSP zero-JS admin HTML page and enforces same-origin + CSRF protection on POST /admin', async () => {
    let activeUser: SpotnoteUser = ADMIN_USER;
    const { server } = createTestServer({
      project: 'my-app <script>alert(1)</script>',
      getUser: () => activeUser,
    });

    const getRes = await server.handler(
      new Request('https://beta.my-app.example/api/spotnote/admin'),
    );
    assert.equal(getRes.status, 200);
    assert.equal(getRes.headers.get('content-security-policy'), ADMIN_CSP_HEADER);
    assert.equal(getRes.headers.get('referrer-policy'), ADMIN_REFERRER_POLICY);
    assert.equal(getRes.headers.get('x-frame-options'), 'DENY');
    assert.equal(getRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(getRes.headers.get('cache-control'), 'no-store');
    const setCookie = getRes.headers.get('set-cookie') ?? '';
    assert.ok(setCookie.includes('HttpOnly'));
    assert.ok(setCookie.includes('SameSite=Strict'));
    assert.ok(setCookie.includes('Secure'));

    const html = await getRes.text();
    assert.ok(!html.includes('<script'), 'Admin HTML must contain zero script tags');
    assert.ok(!html.includes('style='), 'Admin HTML must contain zero inline style attributes');
    assert.ok(html.includes('href="/api/spotnote/admin/styles.css"'));
    assert.ok(
      html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'),
      'Project name must be escaped',
    );

    const cssRes = await server.handler(
      new Request('https://beta.my-app.example/api/spotnote/admin/styles.css'),
    );
    assert.equal(cssRes.status, 200);
    assert.equal(cssRes.headers.get('content-type'), 'text/css; charset=utf-8');

    const { cookieHeader, csrfToken } = extractCsrfFromAdminGet(getRes, html);

    // 1. Reject cross-origin Origin header
    const crossOrigin = await server.handler(
      makeAdminPost(
        { _csrf: csrfToken, action: 'enable', email: 'bob@my-app.example' },
        { cookie: cookieHeader, origin: 'https://evil.example' },
      ),
    );
    assert.equal(crossOrigin.status, 403);

    // 2. Reject Origin: null
    const nullOrigin = await server.handler(
      makeAdminPost(
        { _csrf: csrfToken, action: 'enable', email: 'bob@my-app.example' },
        { cookie: cookieHeader, origin: 'null' },
      ),
    );
    assert.equal(nullOrigin.status, 403);

    // 3. Reject Sec-Fetch-Site: cross-site
    const crossSite = await server.handler(
      makeAdminPost(
        { _csrf: csrfToken, action: 'enable', email: 'bob@my-app.example' },
        { cookie: cookieHeader, secFetchSite: 'cross-site' },
      ),
    );
    assert.equal(crossSite.status, 403);

    // 4. Reject missing Origin/Referer/Sec-Fetch-Site
    const missingOrigin = await server.handler(
      makeAdminPost(
        { _csrf: csrfToken, action: 'enable', email: 'bob@my-app.example' },
        { cookie: cookieHeader, origin: null },
      ),
    );
    assert.equal(missingOrigin.status, 403);

    // 5. Reject missing or mismatched CSRF token
    const missingCsrf = await server.handler(
      makeAdminPost({ action: 'enable', email: 'bob@my-app.example' }, { cookie: cookieHeader }),
    );
    assert.equal(missingCsrf.status, 403);

    const mismatchedCsrf = await server.handler(
      makeAdminPost(
        { _csrf: 'wrong-token', action: 'enable', email: 'bob@my-app.example' },
        { cookie: cookieHeader },
      ),
    );
    assert.equal(mismatchedCsrf.status, 403);

    // 6. Reject token bound to a different admin user
    activeUser = { id: 'usr_other_admin', email: 'other@my-app.example', isAdmin: true };
    const wrongUserRes = await server.handler(
      makeAdminPost(
        { _csrf: csrfToken, action: 'enable', email: 'bob@my-app.example' },
        { cookie: cookieHeader },
      ),
    );
    assert.equal(wrongUserRes.status, 403);
    activeUser = ADMIN_USER;

    // 7. Accept valid same-origin + matching CSRF token, including reverse-proxy HTTPS origin
    const validRes = await server.handler(
      makeAdminPost(
        { _csrf: csrfToken, action: 'enable', email: 'bob@my-app.example' },
        {
          cookie: cookieHeader,
          url: 'http://beta.my-app.example/api/spotnote/admin',
          origin: 'https://beta.my-app.example',
        },
      ),
    );
    // Without x-forwarded-proto=https, http vs https origin mismatches -> rejected!
    assert.equal(validRes.status, 403);

    const proxiedReq = makeAdminPost(
      { _csrf: csrfToken, action: 'enable', email: 'bob@my-app.example' },
      {
        cookie: cookieHeader,
        url: 'http://beta.my-app.example/api/spotnote/admin',
        origin: 'https://beta.my-app.example',
      },
    );
    proxiedReq.headers.set('x-forwarded-proto', 'https');
    const proxiedRes = await server.handler(proxiedReq);
    assert.equal(proxiedRes.status, 303);

    // Next.js standalone internal bind URL with Host + X-Forwarded-Proto headers
    const standaloneProxyReq = makeAdminPost(
      { _csrf: csrfToken, action: 'enable', email: 'bob@my-app.example' },
      {
        cookie: cookieHeader,
        url: 'http://0.0.0.0:3000/api/spotnote/admin',
        origin: 'https://beta.my-app.example',
      },
    );
    standaloneProxyReq.headers.set('host', 'beta.my-app.example');
    standaloneProxyReq.headers.set('x-forwarded-proto', 'https');
    const standaloneProxyRes = await server.handler(standaloneProxyReq);
    assert.equal(standaloneProxyRes.status, 303);

    // Verify remove action also works
    const removeRes = await server.handler(
      makeAdminPost(
        { _csrf: csrfToken, action: 'remove', email: 'bob@my-app.example' },
        { cookie: cookieHeader },
      ),
    );
    assert.equal(removeRes.status, 303);
    assert.equal(removeRes.headers.get('location'), '/api/spotnote/admin?notice=removed');
  });

  it('sends Referrer-Policy: same-origin on /admin so browser form POSTs succeed while Origin: null stays rejected', async () => {
    const { server } = createTestServer({ getUser: () => ADMIN_USER });
    const adminUrl = 'https://beta.my-app.example/api/spotnote/admin';

    const getRes = await server.handler(new Request(adminUrl));
    assert.equal(getRes.status, 200);
    const referrerPolicy = getRes.headers.get('referrer-policy')?.trim().toLowerCase() ?? '';

    const html = await getRes.text();
    const { cookieHeader, csrfToken } = extractCsrfFromAdminGet(getRes, html);

    // Per the Fetch/HTML spec, a <form method="POST"> from a document with
    // `Referrer-Policy: no-referrer` sends `Origin: null` and omits `Referer`
    // even alongside `Sec-Fetch-Site: same-origin`. With `same-origin`, browsers
    // send the real document Origin and Referer on same-origin form POSTs.
    const deriveBrowserFormHeaders = (
      policy: string,
    ): { origin: string; referer?: string; secFetchSite: string } =>
      policy === 'no-referrer'
        ? { origin: 'null', secFetchSite: 'same-origin' }
        : {
            origin: new URL(adminUrl).origin,
            referer: adminUrl,
            secFetchSite: 'same-origin',
          };

    assert.equal(referrerPolicy, 'same-origin');
    const browserHeaders = deriveBrowserFormHeaders(referrerPolicy);

    const formPostRes = await server.handler(
      makeAdminPost(
        { _csrf: csrfToken, action: 'enable', email: 'alice@my-app.example' },
        { cookie: cookieHeader, url: adminUrl, ...browserHeaders },
      ),
    );
    assert.equal(formPostRes.status, 303);
    assert.equal(formPostRes.headers.get('location'), '/api/spotnote/admin?notice=enabled');
    assert.equal(formPostRes.headers.get('referrer-policy'), 'same-origin');

    // Origin: null must still be rejected even when Sec-Fetch-Site: same-origin is present
    // (for example, from sandboxed iframes or data: documents).
    const nullOriginWithSameSite = await server.handler(
      makeAdminPost(
        { _csrf: csrfToken, action: 'disable', email: 'alice@my-app.example' },
        {
          cookie: cookieHeader,
          url: adminUrl,
          origin: 'null',
          secFetchSite: 'same-origin',
        },
      ),
    );
    assert.equal(nullOriginWithSameSite.status, 403);
    assert.equal(
      ((await nullOriginWithSameSite.json()) as { error: { code: string } }).error.code,
      'CSRF_INVALID',
    );

    // Real cross-origin form POSTs must still be rejected.
    const crossOriginPost = await server.handler(
      makeAdminPost(
        { _csrf: csrfToken, action: 'disable', email: 'alice@my-app.example' },
        {
          cookie: cookieHeader,
          url: adminUrl,
          origin: 'https://evil.example',
          referer: 'https://evil.example/form',
          secFetchSite: 'cross-site',
        },
      ),
    );
    assert.equal(crossOriginPost.status, 403);
    assert.equal(
      ((await crossOriginPost.json()) as { error: { code: string } }).error.code,
      'CSRF_INVALID',
    );
  });

  it('renders a responsive users table inside .table-wrap without inline styles for narrow viewports', async () => {
    const { server } = createTestServer({ getUser: () => ADMIN_USER });
    await enableEmailViaAdmin(server, 'very-long-user-email-address@subdomain.example.com');

    const getRes = await server.handler(
      new Request('https://beta.my-app.example/api/spotnote/admin'),
    );
    assert.equal(getRes.status, 200);
    assert.equal(getRes.headers.get('content-security-policy'), ADMIN_CSP_HEADER);
    const html = await getRes.text();

    assert.ok(!html.includes('<script'), 'Admin HTML must contain zero script tags');
    assert.ok(!html.includes('style='), 'Admin HTML must contain zero inline style attributes');
    assert.ok(html.includes('<div class="table-wrap">'));
    assert.ok(html.includes('data-label="Email"'));
    assert.ok(html.includes('data-label="Status"'));
    assert.ok(html.includes('data-label="Updated"'));
    assert.ok(html.includes('data-label="Actions"'));

    const cssRes = await server.handler(
      new Request('https://beta.my-app.example/api/spotnote/admin/styles.css'),
    );
    assert.equal(cssRes.status, 200);
    const css = await cssRes.text();
    assert.ok(css.includes('.table-wrap'));
    assert.ok(css.includes('overflow-x: auto'));
    assert.ok(css.includes('@media (max-width: 600px)'));
    assert.ok(css.includes('content: attr(data-label)'));
  });

  it('enforces per-user rate limit and supports pluggable stores on /notes', async () => {
    let currentTime = Date.parse('2026-12-02T02:00:00.000Z');
    const { server } = createTestServer({
      getUser: () => ADMIN_USER,
      now: () => currentTime,
      rateLimit: { limit: 2, windowMs: 30_000 },
    });
    await enableEmailViaAdmin(server, ADMIN_USER.email);

    const r1 = await server.handler(makeNotesRequest(makeBatchBody()));
    assert.equal(r1.status, 202);
    assert.equal(r1.headers.get('x-ratelimit-remaining'), '1');

    const r2 = await server.handler(makeNotesRequest(makeBatchBody()));
    assert.equal(r2.status, 202);
    assert.equal(r2.headers.get('x-ratelimit-remaining'), '0');

    const r3 = await server.handler(makeNotesRequest(makeBatchBody()));
    assert.equal(r3.status, 429);
    assert.equal(r3.headers.get('retry-after'), '30');
    const errBody = (await r3.json()) as { error: { code: string; retryAfterSeconds: number } };
    assert.equal(errBody.error.code, 'RATE_LIMITED');
    assert.equal(errBody.error.retryAfterSeconds, 30);

    currentTime += 31_000;
    const r4 = await server.handler(makeNotesRequest(makeBatchBody()));
    assert.equal(r4.status, 202);

    const brokenStore: RateLimitStore = {
      consume() {
        throw new Error('store offline');
      },
    };
    const failing = createTestServer({
      getUser: () => ADMIN_USER,
      rateLimit: { store: brokenStore },
    });
    await enableEmailViaAdmin(failing.server, ADMIN_USER.email);
    const r503 = await failing.server.handler(makeNotesRequest(makeBatchBody()));
    assert.equal(r503.status, 503);
    assert.equal(
      ((await r503.json()) as { error: { code: string } }).error.code,
      'SERVICE_UNAVAILABLE',
    );
  });

  it('rejects non-JSON Content-Type, cross-origin /notes, oversized bodies, malformed JSON, and invalid schema', async () => {
    const { server } = createTestServer({
      getUser: () => ADMIN_USER,
      limits: { maxBodyBytes: 256 },
    });
    await enableEmailViaAdmin(server, ADMIN_USER.email);

    const crossOrigin = await server.handler(
      makeNotesRequest(makeBatchBody(), {
        'content-type': 'application/json',
        origin: 'https://evil.example',
      }),
    );
    assert.equal(crossOrigin.status, 403);

    const badCt = await server.handler(
      makeNotesRequest(makeBatchBody(), { 'content-type': 'text/plain' }),
    );
    assert.equal(badCt.status, 415);

    const tooLargeHeader = await server.handler(
      makeNotesRequest('{}', {
        'content-type': 'application/json',
        'content-length': '999999',
      }),
    );
    assert.equal(tooLargeHeader.status, 413);

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('x'.repeat(300)));
        controller.close();
      },
    });
    const streamedRequest = new Request('https://beta.my-app.example/api/spotnote/notes', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: stream,
      duplex: 'half',
    } as RequestInit);
    const tooLargeStream = await server.handler(streamedRequest);
    assert.equal(tooLargeStream.status, 413);

    const invalidJson = await server.handler(makeNotesRequest('{bad json'));
    assert.equal(invalidJson.status, 400);
    assert.equal(
      ((await invalidJson.json()) as { error: { code: string } }).error.code,
      'INVALID_JSON',
    );

    const normal = createTestServer({ getUser: () => ADMIN_USER });
    await enableEmailViaAdmin(normal.server, ADMIN_USER.email);
    const invalidPayload = await normal.server.handler(
      makeNotesRequest(makeBatchBody({ notes: [] })),
    );
    assert.equal(invalidPayload.status, 400);
    const body = (await invalidPayload.json()) as {
      error: { code: string; details?: Array<{ path: string }> };
    };
    assert.equal(body.error.code, 'VALIDATION_ERROR');
    assert.ok(body.error.details && body.error.details.length > 0);
  });

  it('forwards enriched payload to webhookUrl matching webhook-payload.schema.json and never leaks email or webhookUrl', async () => {
    const { server, capturedCalls } = createTestServer({
      getUser: () => ADMIN_USER,
      webhookHeaders: { Authorization: 'Bearer test-hook-auth' },
    });
    await enableEmailViaAdmin(server, ADMIN_USER.email);

    const response = await server.handler(makeNotesRequest(makeBatchBody()));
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
    assert.equal(call.url, 'https://orca.internal.example/webhooks/my-app-secret-hook');
    assert.equal(call.init.redirect, 'error', 'Webhook fetch must not follow redirects');

    const payload = call.payload;
    assert.equal(payload.schemaVersion, 2);
    assert.equal(new Headers(call.init.headers).get('x-spotnote-schema-version'), '2');
    assert.equal(payload.batchId, 'batch-fixed-uuid');
    assert.equal(payload.submittedAt, '2026-12-02T02:00:00.000Z');
    assert.equal(payload.untrustedDataNotice, UNTRUSTED_DATA_NOTICE);
    assert.deepEqual(payload.app, {
      name: 'my-app',
      repo: 'my-org/my-app',
      build: 'sha-123456',
    });
    assert.deepEqual(payload.reporter, { userId: 'usr_admin' });
    assert.ok(
      !JSON.stringify(payload).includes(ADMIN_USER.email),
      'Webhook payload must never leak reporter email',
    );

    const schemaPath = resolve(process.cwd(), 'docs/webhook-payload.schema.json');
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

    // Upstream errors and timeouts never leak webhookUrl
    const secretUrl = 'https://orca.internal.example/webhooks/super-secret-path';
    const failing = createTestServer({
      getUser: () => ADMIN_USER,
      webhookUrl: secretUrl,
      fetch: async () => new Response('upstream secret debug details', { status: 500 }),
    });
    await enableEmailViaAdmin(failing.server, ADMIN_USER.email);
    const r502 = await failing.server.handler(makeNotesRequest(makeBatchBody()));
    assert.equal(r502.status, 502);
    const text502 = await r502.text();
    assert.ok(!text502.includes(secretUrl));
    assert.ok(!text502.includes('upstream secret debug'));

    const timingOut = createTestServer({
      getUser: () => ADMIN_USER,
      webhookUrl: secretUrl,
      fetch: async () => {
        const err = new Error('The operation timed out.');
        err.name = 'TimeoutError';
        throw err;
      },
    });
    await enableEmailViaAdmin(timingOut.server, ADMIN_USER.email);
    const r504 = await timingOut.server.handler(makeNotesRequest(makeBatchBody()));
    assert.equal(r504.status, 504);
    assert.equal(
      ((await r504.json()) as { error: { code: string } }).error.code,
      'UPSTREAM_TIMEOUT',
    );
  });

  it('sanitizes url/route query and fragment, warns once on stripped query, and redacts PII server-side', async () => {
    const warnings: string[] = [];
    const { server, capturedCalls } = createTestServer({
      getUser: () => ADMIN_USER,
      onWarn: (msg) => warnings.push(msg),
    });
    await enableEmailViaAdmin(server, ADMIN_USER.email);

    const dirtyBatch = makeBatchBody();
    const first = dirtyBatch.notes[0];
    assert.ok(first);
    first.context.url =
      'https://beta.my-app.example/users/alice@example.com?token=secret-123&tab=billing#frag';
    first.context.route = '/users/123.456.789-00?token=secret-123&tab=billing#frag';
    first.context.elementText = 'Contact alice@example.com on 01/02/1990';
    first.context.htmlExcerpt = '<div>CPF 123.456.789-00 tel (11) 98765-4321</div>';
    first.context.ariaLabel = 'Email bob@example.com';

    const res = await server.handler(makeNotesRequest(dirtyBatch));
    assert.equal(res.status, 202);
    // Second submission with query params must not emit a duplicate warning
    const resAgain = await server.handler(makeNotesRequest(dirtyBatch));
    assert.equal(resAgain.status, 202);
    assert.equal(warnings.length, 1, 'Expected one-time warning for stripped query params');
    assert.ok(warnings[0]?.includes('allowedQueryParams'));
    assert.ok(!warnings[0]?.includes('secret-123'), 'Warning must never leak query values');
    const forwarded = capturedCalls[0]?.payload.notes[0]?.context;
    assert.ok(forwarded);
    assert.equal(forwarded.url, 'https://beta.my-app.example/users/[REDACTED]');
    assert.equal(forwarded.route, '/users/[REDACTED]');
    assert.ok(!forwarded.url.includes('secret-123'));
    assert.ok(!forwarded.url.includes('#frag'));
    assert.ok(!forwarded.route.includes('secret-123'));
    assert.ok(!forwarded.route.includes('#frag'));
    assert.ok(!forwarded.elementText.includes('alice@example.com'));
    assert.ok(!forwarded.elementText.includes('01/02/1990'));
    assert.ok(!forwarded.htmlExcerpt.includes('123.456.789-00'));
    assert.ok(!forwarded.htmlExcerpt.includes('98765-4321'));
    assert.ok(!forwarded.ariaLabel?.includes('bob@example.com'));

    // Server-side allowedQueryParams keeps only allowlisted query params and still strips fragments
    const allowlisted = createTestServer({
      getUser: () => ADMIN_USER,
      allowedQueryParams: ['tab'],
    });
    await enableEmailViaAdmin(allowlisted.server, ADMIN_USER.email);
    const res2 = await allowlisted.server.handler(makeNotesRequest(dirtyBatch));
    assert.equal(res2.status, 202);
    const forwarded2 = allowlisted.capturedCalls[0]?.payload.notes[0]?.context;
    assert.ok(forwarded2);
    assert.equal(forwarded2.url, 'https://beta.my-app.example/users/[REDACTED]?tab=billing');
    assert.equal(forwarded2.route, '/users/[REDACTED]?tab=billing');
  });

  it('preserves user-authored note.text verbatim (emojis, accented names, person names, split UTF-8 chunks) while sanitizing context', async () => {
    const { server, capturedCalls } = createTestServer({ getUser: () => ADMIN_USER });
    await enableEmailViaAdmin(server, ADMIN_USER.email);

    const sampleTexts = [
      'Ao clicar no botão de recolher, mantenha o ícone 🔥 em cima do botão.',
      'mantenha o ícone 👨‍💻 e ❤️ em cima',
      'mantenha o ícone João Conceição em cima',
      'mantenha o ícone Maria Silva em cima',
      'mantenha o ícone <svg> "my-app" em cima',
    ];

    const baseBatch = makeBatchBody();
    const baseNote = baseBatch.notes[0];
    assert.ok(baseNote);

    const batchWithRichText = {
      ...baseBatch,
      notes: sampleTexts.map((text, idx) => ({
        ...baseNote,
        id: `utf8-${idx}`,
        text,
        context: {
          ...baseNote.context,
          elementText: 'Contact alice@example.com',
        },
      })),
    };

    // Split the serialized UTF-8 payload right through the middle of the 4-byte 🔥 emoji
    const encoded = new TextEncoder().encode(JSON.stringify(batchWithRichText));
    const fireBytes = new TextEncoder().encode('🔥');
    let splitIdx = -1;
    for (let i = 0; i <= encoded.length - fireBytes.length; i += 1) {
      if (
        encoded[i] === fireBytes[0] &&
        encoded[i + 1] === fireBytes[1] &&
        encoded[i + 2] === fireBytes[2] &&
        encoded[i + 3] === fireBytes[3]
      ) {
        splitIdx = i + 2;
        break;
      }
    }
    assert.ok(splitIdx > 0, 'Expected to locate 4-byte 🔥 sequence in UTF-8 payload');

    const chunkedStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoded.slice(0, splitIdx));
        controller.enqueue(encoded.slice(splitIdx));
        controller.close();
      },
    });

    const streamedReq = new Request('https://beta.my-app.example/api/spotnote/notes', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: chunkedStream,
      duplex: 'half',
    } as RequestInit);

    const res = await server.handler(streamedReq);
    assert.equal(res.status, 202);
    assert.equal(capturedCalls.length, 1);

    const forwardedNotes = capturedCalls[0]?.payload.notes ?? [];
    assert.equal(forwardedNotes.length, sampleTexts.length);
    for (let i = 0; i < sampleTexts.length; i += 1) {
      assert.equal(forwardedNotes[i]?.text, sampleTexts[i]);
      assert.equal(forwardedNotes[i]?.context.elementText, 'Contact [REDACTED]');
    }
  });

  it('rejects v1 batches without calling the webhook', async () => {
    const { server, capturedCalls } = createTestServer({ getUser: () => ADMIN_USER });
    await enableEmailViaAdmin(server, ADMIN_USER.email);

    const response = await server.handler(makeNotesRequest(makeBatchBody({ schemaVersion: 1 })));
    assert.equal(response.status, 400);
    const body = (await response.json()) as {
      error: { code: string; details: Array<{ path: string }> };
    };
    assert.equal(body.error.code, 'UNSUPPORTED_SCHEMA_VERSION');
    assert.equal(body.error.details[0]?.path, 'schemaVersion');
    assert.equal(capturedCalls.length, 0);
  });

  it('redacts PII in v2 context fields before forwarding', async () => {
    const { server, capturedCalls } = createTestServer({ getUser: () => ADMIN_USER });
    await enableEmailViaAdmin(server, ADMIN_USER.email);

    const v2Batch = makeBatchBody();
    const note = v2Batch.notes[0];
    assert.ok(note);
    (note.context as Record<string, unknown>).anchor = {
      kind: 'heading',
      tag: 'h2',
      value: 'Account alice@example.com',
      selector: '[aria-label="CPF 123.456.789-00"]',
      distance: 1,
    };
    const v2Res = await server.handler(makeNotesRequest(v2Batch));
    assert.equal(v2Res.status, 202);
    assert.deepEqual(capturedCalls[0]?.payload.notes[0]?.context.anchor, {
      kind: 'heading',
      tag: 'h2',
      value: 'Account [REDACTED]',
      selector: '[aria-label="CPF [REDACTED]"]',
      distance: 1,
    });

    // The environment, state, and hostContext are validated and PII-redacted server-side
    const v2ContextBatch = makeBatchBody();
    const ctxNote = v2ContextBatch.notes[0];
    assert.ok(ctxNote);
    (ctxNote.context as Record<string, unknown>).environment = {
      lang: 'pt-BR',
      colorScheme: 'dark',
      htmlClass: 'dark user-alice@example.com',
      htmlData: {
        'data-theme': 'dark',
        'data-contact': '(11) 98765-4321',
        'data-12345678900': 'drop-pii-key',
      },
    };
    (ctxNote.context as Record<string, unknown>).state = [
      {
        tag: 'button',
        distance: 0,
        attributes: { 'data-state': 'alice@example.com', 'aria-expanded': 'true' },
      },
    ];
    (ctxNote.context as Record<string, unknown>).hostContext = {
      plan: 'pro',
      nested: { owner: 'CPF 123.456.789-00', tags: ['beta', 'bob@example.com'] },
      'alice@example.com': 'drop-key',
    };
    const v2CtxRes = await server.handler(makeNotesRequest(v2ContextBatch));
    assert.equal(v2CtxRes.status, 202);
    const forwardedCtx = capturedCalls[1]?.payload.notes[0]?.context;
    assert.deepEqual(forwardedCtx?.environment, {
      lang: 'pt-BR',
      colorScheme: 'dark',
      htmlClass: 'dark [REDACTED]',
      htmlData: {
        'data-theme': 'dark',
        'data-contact': '[REDACTED]',
      },
    });
    assert.deepEqual(forwardedCtx?.state, [
      {
        tag: 'button',
        distance: 0,
        attributes: { 'data-state': '[REDACTED]', 'aria-expanded': 'true' },
      },
    ]);
    assert.deepEqual(forwardedCtx?.hostContext, {
      plan: 'pro',
      nested: { owner: 'CPF [REDACTED]', tags: ['beta', '[REDACTED]'] },
    });

    // Reapplies schema length and byte bounds when repeated short PII matches expand to [REDACTED]
    const repeatedEmails125 = Array.from({ length: 18 }, () => 'a@b.co').join(' ');
    assert.equal(repeatedEmails125.length, 125);
    const repeatedEmails62 = Array.from({ length: 9 }, () => 'a@b.co').join(' ');
    assert.equal(repeatedEmails62.length, 62);
    const repeatedEmails244 = Array.from({ length: 35 }, () => 'a@b.co').join(' ');
    assert.equal(repeatedEmails244.length, 244);

    const expandingBatch = makeBatchBody();
    const expNote = expandingBatch.notes[0];
    assert.ok(expNote);
    (expNote.context as Record<string, unknown>).anchor = {
      kind: 'heading',
      tag: 'h2',
      value: repeatedEmails125,
      distance: 1,
    };
    (expNote.context as Record<string, unknown>).environment = {
      htmlData: { 'data-info': repeatedEmails62 },
    };
    (expNote.context as Record<string, unknown>).state = [
      { tag: 'div', distance: 0, attributes: { 'data-state': repeatedEmails62 } },
    ];
    (expNote.context as Record<string, unknown>).hostContext = {
      a: repeatedEmails244,
      b: repeatedEmails244,
      c: repeatedEmails244,
      d: repeatedEmails244,
      e: repeatedEmails244,
      f: repeatedEmails244,
      g: repeatedEmails244,
      h: repeatedEmails244,
    };

    const expRes = await server.handler(makeNotesRequest(expandingBatch));
    assert.equal(expRes.status, 202);
    const expCtx = capturedCalls[2]?.payload.notes[0]?.context;
    assert.ok(expCtx?.anchor);
    assert.ok(expCtx.anchor.value.length <= 128, `anchor.value len=${expCtx.anchor.value.length}`);
    assert.ok(!expCtx.anchor.value.includes('a@b.co'));
    assert.ok(
      (expCtx.environment?.htmlData?.['data-info']?.length ?? 0) <= 64,
      'htmlData value must remain <= 64 chars after redaction',
    );
    assert.ok(
      (expCtx.state?.[0]?.attributes['data-state']?.length ?? 0) <= 64,
      'state value must remain <= 64 chars after redaction',
    );
    assert.ok(expCtx.hostContext);
    for (const val of Object.values(expCtx.hostContext)) {
      assert.equal(typeof val, 'string');
      assert.ok((val as string).length <= 256);
    }
    assert.ok(
      new TextEncoder().encode(JSON.stringify(expCtx.hostContext)).byteLength <= 2_048,
      'hostContext must remain <= 2048 UTF-8 bytes after redaction',
    );

    // Enforces URL/route caps at component boundaries without breaking percent-encoding on query redaction
    const tightServer = createTestServer({
      getUser: () => ADMIN_USER,
      allowedQueryParams: ['tab', 'q'],
      limits: { maxUrlLength: 60, maxRouteLength: 40 },
    });
    await enableEmailViaAdmin(tightServer.server, ADMIN_USER.email);
    const urlBatch = makeBatchBody();
    const urlNote = urlBatch.notes[0];
    assert.ok(urlNote);
    // Input fits inside limits (url=52<=60, route=30<=40), but redacting a@b.co -> %5BREDACTED%5D expands q past the cap
    urlNote.context.url = 'https://beta.my-app.example/items?tab=open&q=a@b.co';
    urlNote.context.route = '/items?tab=open&q=a@b.co&q=b@c.co';
    const tightRes = await tightServer.server.handler(makeNotesRequest(urlBatch));
    assert.equal(tightRes.status, 202);
    const tightCtx = tightServer.capturedCalls[0]?.payload.notes[0]?.context;
    assert.ok(tightCtx);
    assert.ok(tightCtx.url.length <= 60, `url len=${tightCtx.url.length}`);
    assert.ok(tightCtx.route.length <= 40, `route len=${tightCtx.route.length}`);
    assert.equal(tightCtx.url, 'https://beta.my-app.example/items?tab=open&q=%5BREDACTED%5D');
    assert.equal(tightCtx.route, '/items?tab=open&q=%5BREDACTED%5D');
    assert.doesNotThrow(() => decodeURIComponent(tightCtx.url));
    assert.doesNotThrow(() => decodeURIComponent(tightCtx.route));
  });

  it('logs sanitized operational errors by default without leaking webhook URL or note text', async () => {
    const logged: unknown[][] = [];
    const origConsoleError = console.error;
    console.error = (...args: unknown[]) => {
      logged.push(args);
    };

    const previousWebhookEnv = process.env.SPOTNOTE_WEBHOOK_URL;
    delete process.env.SPOTNOTE_WEBHOOK_URL;

    try {
      const missingWebhook = createTestServer({
        getUser: () => ADMIN_USER,
        webhookUrl: undefined,
        onError: undefined,
      });
      await enableEmailViaAdmin(missingWebhook.server, ADMIN_USER.email);
      const r503 = await missingWebhook.server.handler(makeNotesRequest(makeBatchBody()));
      assert.equal(r503.status, 503);
      assert.ok(
        logged.some((args) => String(args[0]).includes('[spotnote] config:')),
        `Expected default console.error log for missing webhook config, got: ${JSON.stringify(logged)}`,
      );

      logged.length = 0;
      const secretUrl = 'https://orca.internal.example/webhooks/top-secret-token';
      const throwingFetch = createTestServer({
        getUser: () => ADMIN_USER,
        webhookUrl: secretUrl,
        onError: undefined,
        fetch: async () => {
          throw new Error(`connect ECONNREFUSED ${secretUrl}`);
        },
      });
      await enableEmailViaAdmin(throwingFetch.server, ADMIN_USER.email);
      const r502 = await throwingFetch.server.handler(makeNotesRequest(makeBatchBody()));
      assert.equal(r502.status, 502);
      const combinedLogs = logged.map((args) => args.join(' ')).join('\n');
      assert.ok(combinedLogs.includes('[spotnote] webhook:'), combinedLogs);
      assert.ok(
        !combinedLogs.includes(secretUrl),
        `Default logger leaked webhook URL: ${combinedLogs}`,
      );
      assert.ok(
        !combinedLogs.includes('Align label'),
        `Default logger leaked note text: ${combinedLogs}`,
      );
    } finally {
      console.error = origConsoleError;
      if (previousWebhookEnv !== undefined) {
        process.env.SPOTNOTE_WEBHOOK_URL = previousWebhookEnv;
      }
    }
  });

  it('works via the @fonchaves/spotnote/next createSpotnote adapter with one-parameter Next.js route handlers', async () => {
    const dbPath = makeTempDbPath();
    const nextRoute = createSpotnote({
      project: 'my-app',
      basePath: '/custom-prefix',
      dbPath,
      webhookUrl: 'https://orca.internal.example/webhooks/my-app',
      getUser: () => ADMIN_USER,
      fetch: async () => new Response(JSON.stringify({ ok: true }), { status: 202 }),
    });

    try {
      const statusRes = await nextRoute.GET(
        new Request('https://beta.my-app.example/custom-prefix/status'),
      );
      assert.equal(statusRes.status, 200);
      assert.deepEqual(await statusRes.json(), { enabled: false });

      const adminGet = await nextRoute.GET(
        new Request('https://beta.my-app.example/custom-prefix/admin'),
      );
      assert.equal(adminGet.status, 200);
      const { cookieHeader, csrfToken } = extractCsrfFromAdminGet(adminGet, await adminGet.text());

      const adminPost = await nextRoute.POST(
        makeAdminPost(
          { _csrf: csrfToken, action: 'enable', email: ADMIN_USER.email },
          {
            cookie: cookieHeader,
            url: 'https://beta.my-app.example/custom-prefix/admin',
          },
        ),
      );
      assert.equal(adminPost.status, 303);
      assert.equal(adminPost.headers.get('location'), '/custom-prefix/admin?notice=enabled');

      const notesRes = await nextRoute.POST(
        makeNotesRequest(
          makeBatchBody(),
          { 'content-type': 'application/json' },
          'https://beta.my-app.example/custom-prefix/notes',
        ),
      );
      assert.equal(notesRes.status, 202);

      const unknownRes = await nextRoute.GET(
        new Request('https://beta.my-app.example/custom-prefix/unknown'),
      );
      assert.equal(unknownRes.status, 404);
    } finally {
      nextRoute.close();
    }

    // Even when basePath is omitted, known trailing Spotnote subpaths derive cleanly under custom mounts
    const autoDerivedRoute = createSpotnote({
      project: 'my-app',
      dbPath,
      webhookUrl: 'https://orca.internal.example/webhooks/my-app',
      getUser: () => ADMIN_USER,
      fetch: async () => new Response(JSON.stringify({ ok: true }), { status: 202 }),
    });
    try {
      const autoStatus = await autoDerivedRoute.GET(
        new Request('https://beta.my-app.example/api/feedback/status'),
      );
      assert.equal(autoStatus.status, 200);
      assert.equal(((await autoStatus.json()) as { enabled: boolean }).enabled, true);

      const autoCss = await autoDerivedRoute.GET(
        new Request('https://beta.my-app.example/api/feedback/admin/styles.css'),
      );
      assert.equal(autoCss.status, 200);

      const autoUnknown = await autoDerivedRoute.GET(
        new Request('https://beta.my-app.example/api/feedback/unknown'),
      );
      assert.equal(autoUnknown.status, 404);
    } finally {
      autoDerivedRoute.close();
    }
  });

  it('erases user data via instance removeUser() (SQLite row, audit references, and rate-limit state)', async () => {
    const dbPath = makeTempDbPath();
    const { server } = createTestServer({
      project: 'my-app',
      dbPath,
      getUser: (req) => (req.headers.get('x-role') === 'admin' ? ADMIN_USER : REGULAR_USER),
      rateLimit: { limit: 1, windowMs: 60_000 },
    });

    // Admin enables both themselves and Alice, and another project also has Alice enabled.
    await enableEmailViaAdmin(server, ADMIN_USER.email, { 'x-role': 'admin' });
    await enableEmailViaAdmin(server, REGULAR_USER.email, { 'x-role': 'admin' });

    const otherProject = createTestServer({
      project: 'other-app',
      dbPath,
      getUser: () => ADMIN_USER,
    });
    await enableEmailViaAdmin(otherProject.server, REGULAR_USER.email);

    // Alice exhausts her rate limit on /notes.
    const firstNote = await server.handler(makeNotesRequest(makeBatchBody()));
    assert.equal(firstNote.status, 202);
    const limitedNote = await server.handler(makeNotesRequest(makeBatchBody()));
    assert.equal(limitedNote.status, 429);

    // Erase Alice via instance removeUser({ email, userId }) (case-insensitive email).
    const aliceRemoved = await server.removeUser({
      email: 'ALICE@MY-APP.EXAMPLE',
      userId: REGULAR_USER.id,
    });
    assert.deepEqual(aliceRemoved, {
      removed: true,
      deletedEnabledUsers: 1,
      scrubbedAuditReferences: 0,
      clearedRateLimit: true,
    });

    // Alice is no longer enabled in my-app, but remains enabled in other-app.
    const statusAfter = await server.handler(
      new Request('https://beta.my-app.example/api/spotnote/status'),
    );
    assert.deepEqual(await statusAfter.json(), { enabled: false });

    const verifyStore = new SpotnoteStore({ dbPath });
    try {
      assert.equal(verifyStore.isUserEnabled('my-app', REGULAR_USER.email), false);
      assert.equal(verifyStore.isUserEnabled('other-app', REGULAR_USER.email), true);
    } finally {
      verifyStore.close();
    }

    // Re-enabling Alice proves her rate-limit bucket was cleared (immediately allowed again).
    await enableEmailViaAdmin(server, REGULAR_USER.email, { 'x-role': 'admin' });
    const postResetNote = await server.handler(makeNotesRequest(makeBatchBody()));
    assert.equal(postResetNote.status, 202);

    // Erasing the admin user removes their row AND scrubs their email from updated_by on Alice's row.
    const adminRemoved = await server.removeUser({ email: ADMIN_USER.email });
    assert.deepEqual(adminRemoved, {
      removed: true,
      deletedEnabledUsers: 1,
      scrubbedAuditReferences: 1,
      clearedRateLimit: false,
    });

    const verifyAfterAdmin = new SpotnoteStore({ dbPath });
    try {
      const remaining = verifyAfterAdmin.listUsers('my-app');
      assert.equal(remaining.length, 1);
      assert.equal(remaining[0]?.email, REGULAR_USER.email);
      assert.equal(remaining[0]?.updatedBy, '[removed]');
    } finally {
      verifyAfterAdmin.close();
    }

    // Repeating removal for an unknown/already-removed user is a safe idempotent no-op.
    const repeat = await server.removeUser({ email: ADMIN_USER.email, userId: ADMIN_USER.id });
    assert.deepEqual(repeat, {
      removed: false,
      deletedEnabledUsers: 0,
      scrubbedAuditReferences: 0,
      clearedRateLimit: false,
    });
  });

  it('erases user data via standalone removeUser() reading SPOTNOTE_DB_PATH and SPOTNOTE_PROJECT', async () => {
    const dbPath = makeTempDbPath();
    const nextRoute = createSpotnote({
      project: 'my-app',
      dbPath,
      webhookUrl: 'https://orca.internal.example/webhooks/my-app',
      getUser: () => ADMIN_USER,
    });
    try {
      const adminGet = await nextRoute.GET(
        new Request('https://beta.my-app.example/api/spotnote/admin'),
      );
      const { cookieHeader, csrfToken } = extractCsrfFromAdminGet(adminGet, await adminGet.text());
      const enableRes = await nextRoute.POST(
        makeAdminPost(
          { _csrf: csrfToken, action: 'enable', email: REGULAR_USER.email },
          { cookie: cookieHeader },
        ),
      );
      assert.equal(enableRes.status, 303);

      // Next.js adapter also exposes removeUser on the returned object.
      assert.equal(typeof nextRoute.removeUser, 'function');
    } finally {
      nextRoute.close();
    }

    const prevDbPath = process.env.SPOTNOTE_DB_PATH;
    const prevProject = process.env.SPOTNOTE_PROJECT;
    process.env.SPOTNOTE_DB_PATH = dbPath;
    process.env.SPOTNOTE_PROJECT = 'my-app';

    try {
      // Standalone export from @fonchaves/spotnote/server reads env vars automatically.
      const res = await removeUser({ email: REGULAR_USER.email });
      assert.deepEqual(res, {
        removed: true,
        deletedEnabledUsers: 1,
        scrubbedAuditReferences: 0,
        clearedRateLimit: false,
      });

      // Standalone export from @fonchaves/spotnote/next is the same helper and is idempotent.
      const res2 = await removeNextUser({ email: REGULAR_USER.email });
      assert.deepEqual(res2, {
        removed: false,
        deletedEnabledUsers: 0,
        scrubbedAuditReferences: 0,
        clearedRateLimit: false,
      });

      // Non-existent SQLite file is a safe no-op and does not create a file on disk.
      const missingPath = makeTempDbPath();
      const missingRes = await removeUser({
        project: 'my-app',
        email: REGULAR_USER.email,
        dbPath: missingPath,
      });
      assert.deepEqual(missingRes, {
        removed: false,
        deletedEnabledUsers: 0,
        scrubbedAuditReferences: 0,
        clearedRateLimit: false,
      });
      assert.equal(existsSync(missingPath), false);

      // Missing SPOTNOTE_DB_PATH warns and returns removed: false.
      delete process.env.SPOTNOTE_DB_PATH;
      const warnings: string[] = [];
      const noDbRes = await removeUser({
        project: 'my-app',
        email: REGULAR_USER.email,
        onWarn: (msg) => warnings.push(msg),
      });
      assert.equal(noDbRes.removed, false);
      assert.equal(warnings.length, 1);
      assert.ok(warnings[0]?.includes('SPOTNOTE_DB_PATH'));

      // Missing project throws.
      delete process.env.SPOTNOTE_PROJECT;
      await assert.rejects(() => removeUser({ email: REGULAR_USER.email }), /project/i);
    } finally {
      if (prevDbPath !== undefined) {
        process.env.SPOTNOTE_DB_PATH = prevDbPath;
      } else {
        delete process.env.SPOTNOTE_DB_PATH;
      }
      if (prevProject !== undefined) {
        process.env.SPOTNOTE_PROJECT = prevProject;
      } else {
        delete process.env.SPOTNOTE_PROJECT;
      }
    }
  });
});
