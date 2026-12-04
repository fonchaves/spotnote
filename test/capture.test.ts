import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Window as HappyWindow } from 'happy-dom';
import {
  captureDocumentEnvironment,
  captureElementContext,
  captureElementState,
  captureHostContext,
  sanitizePageUrl,
} from '../src/widget/capture.js';
import { REDACTED_PLACEHOLDER } from '../src/widget/masking.js';

describe('captureElementContext & sanitizePageUrl', () => {
  it('captures only origin and pathname by default, stripping credentials, query, and fragment', () => {
    const sanitized = sanitizePageUrl(
      'https://alice:hunter2@beta.example.com/reset-password?token=secret-123&email=user@example.com#access_token=abc',
    );
    assert.equal(sanitized.url, 'https://beta.example.com/reset-password');
    assert.equal(sanitized.route, '/reset-password');

    const piiPath = sanitizePageUrl(
      'https://beta.example.com/users/alice@example.com/cpf/123.456.789-00',
    );
    assert.equal(piiPath.url, 'https://beta.example.com/users/[REDACTED]/cpf/[REDACTED]');
    assert.equal(piiPath.route, '/users/[REDACTED]/cpf/[REDACTED]');
  });

  it('keeps only explicitly allowlisted query parameter names and still drops fragment and credentials', () => {
    const sanitized = sanitizePageUrl(
      'https://alice:hunter2@beta.example.com/orders/42?tab=items&token=secret&filter=open&filter=paid&email=a@b.com#section-2',
      { allowedQueryParams: ['tab', 'filter', '  '] },
    );
    assert.equal(
      sanitized.url,
      'https://beta.example.com/orders/42?tab=items&filter=open&filter=paid',
    );
    assert.equal(sanitized.route, '/orders/42?tab=items&filter=open&filter=paid');
    assert.ok(!sanitized.url.includes('secret'));
    assert.ok(!sanitized.url.includes('a@b.com'));
    assert.ok(!sanitized.url.includes('#section-2'));
    assert.ok(!sanitized.url.includes('hunter2'));
  });

  it('falls back safely for invalid or non-http(s) URLs', () => {
    assert.deepEqual(sanitizePageUrl('not-a-url'), { url: 'http://localhost/', route: '/' });
    assert.deepEqual(sanitizePageUrl('javascript:alert(1)'), {
      url: 'http://localhost/',
      route: '/',
    });
  });

  it('captures structure-first context with masked values, sanitized URLs, and geometry', () => {
    const win = new HappyWindow({
      url: 'https://beta.example.com/checkout?step=2&token=secret-token#card-section',
      width: 1280,
      height: 800,
    });
    win.document.body.innerHTML = `
      <main id="checkout">
        <button data-testid="pay-now" role="button" aria-label="Pay now">Pay now</button>
        <input data-testid="card-input" type="text" value="4111-1111-1111-1111" aria-label="Card number" />
        <div data-spotnote-mask>
          <span role="note" data-testid="secret-id" aria-label="Secret">Hidden</span>
        </div>
      </main>
    `;

    const button = win.document.querySelector('[data-testid="pay-now"]');
    assert.ok(button);
    button.getBoundingClientRect = () => new win.DOMRect(120.456, 340.123, 180, 44);

    // Default capture strips query params and fragment and includes structure-first fields
    const ctx = captureElementContext(button as unknown as Element, win as unknown as Window);
    assert.equal(ctx.tag, 'button');
    assert.equal(ctx.role, 'button');
    assert.equal(ctx.ariaLabel, 'Pay now');
    assert.equal(ctx.testId, 'pay-now');
    assert.equal(ctx.url, 'https://beta.example.com/checkout');
    assert.equal(ctx.route, '/checkout');
    assert.equal(ctx.selector, '[data-testid="pay-now"]');
    assert.equal(ctx.domPath, 'html > body > main#checkout > button');
    assert.deepEqual(ctx.anchor, {
      kind: 'testId',
      tag: 'button',
      value: 'pay-now',
      selector: '[data-testid="pay-now"]',
      distance: 0,
    });
    assert.equal(ctx.elementText, 'Pay now');
    assert.equal(
      ctx.htmlExcerpt,
      '<button data-testid="pay-now" role="button" aria-label="Pay now">Pay now</button>',
    );
    assert.deepEqual(ctx.boundingBox, { x: 120.46, y: 340.12, width: 180, height: 44 });
    assert.equal(ctx.viewport.width, 1280);
    assert.equal(ctx.viewport.height, 800);

    // Explicit allowlist retains only allowlisted query params and still drops fragment and secrets
    const allowlistedCtx = captureElementContext(
      button as unknown as Element,
      win as unknown as Window,
      { allowedQueryParams: ['step'] },
    );
    assert.equal(allowlistedCtx.url, 'https://beta.example.com/checkout?step=2');
    assert.equal(allowlistedCtx.route, '/checkout?step=2');

    // Form control omits ariaLabel and redacts elementText and values
    const cardInput = win.document.querySelector('[data-testid="card-input"]');
    assert.ok(cardInput);
    const inputCtx = captureElementContext(
      cardInput as unknown as Element,
      win as unknown as Window,
    );
    assert.equal(inputCtx.tag, 'input');
    assert.equal(inputCtx.testId, 'card-input');
    assert.equal(inputCtx.ariaLabel, undefined);
    assert.equal(inputCtx.elementText, REDACTED_PLACEHOLDER);
    assert.ok(!inputCtx.htmlExcerpt.includes('4111-1111-1111-1111'));

    // Masked subtree omits role, ariaLabel, and testId
    const maskedSpan = win.document.querySelector('[data-spotnote-mask] span');
    assert.ok(maskedSpan);
    const maskedCtx = captureElementContext(
      maskedSpan as unknown as Element,
      win as unknown as Window,
    );
    assert.equal(maskedCtx.tag, 'span');
    assert.equal(maskedCtx.role, undefined);
    assert.equal(maskedCtx.ariaLabel, undefined);
    assert.equal(maskedCtx.testId, undefined);
    assert.equal(maskedCtx.elementText, REDACTED_PLACEHOLDER);
  });

  it('captures generic document environment (lang, prefers-color-scheme, html class/data-*) with PII redaction and mask support', () => {
    const win = new HappyWindow({
      url: 'https://beta.example.com/dashboard',
      width: 1440,
      height: 900,
    });
    win.document.documentElement.setAttribute('lang', 'pt-BR');
    win.document.documentElement.setAttribute('class', 'dark antialiased user-alice@example.com');
    win.document.documentElement.setAttribute('data-theme', 'dark');
    win.document.documentElement.setAttribute('data-owner', 'CPF 123.456.789-00');
    win.document.documentElement.setAttribute('data-alice@example.com', 'drop-key');
    win.document.documentElement.setAttribute('data-spotnote-internal', 'ignored');
    win.document.documentElement.setAttribute('data-long', 'a'.repeat(100));
    win.matchMedia = ((query: string) => ({
      matches: query === '(prefers-color-scheme: dark)',
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {
        return false;
      },
    })) as unknown as typeof win.matchMedia;

    const env = captureDocumentEnvironment(
      win as unknown as Window,
      win.document as unknown as Document,
    );
    assert.ok(env);
    assert.equal(env.lang, 'pt-BR');
    assert.equal(env.colorScheme, 'dark');
    assert.equal(env.htmlClass, 'dark antialiased [REDACTED]');
    assert.deepEqual(env.htmlData, {
      'data-theme': 'dark',
      'data-owner': 'CPF [REDACTED]',
      'data-long': `${'a'.repeat(63)}…`,
    });

    // Respects [data-spotnote-mask] on <html>: omits lang, htmlClass, and htmlData
    win.document.documentElement.setAttribute('data-spotnote-mask', '');
    const maskedEnv = captureDocumentEnvironment(
      win as unknown as Window,
      win.document as unknown as Document,
    );
    assert.deepEqual(maskedEnv, { colorScheme: 'dark' });
  });

  it('captures allowlisted ARIA/HTML and UI-library state attributes on element and ancestors while respecting masking and form controls', () => {
    const win = new HappyWindow({ url: 'https://beta.example.com/app' });
    win.document.body.innerHTML = `
      <aside role="navigation" data-state="collapsed" data-secret="drop-me" data-orientation="vertical">
        <details open data-expanded>
          <button
            id="trigger"
            aria-expanded="true"
            aria-pressed="false"
            aria-current="page"
            aria-valuenow="99"
            data-open=""
            data-custom="ignored"
            disabled
          >Menu</button>
        </details>
        <div data-spotnote-mask data-state="secret-open">
          <button id="masked-btn" aria-expanded="true" data-state="open">Hidden</button>
        </div>
        <input id="form-input" disabled aria-disabled="true" data-state="checked" aria-selected="true" />
      </aside>
    `;

    const trigger = win.document.getElementById('trigger') as unknown as Element;
    const state = captureElementState(trigger);
    assert.deepEqual(state, [
      {
        tag: 'button',
        distance: 0,
        attributes: {
          'aria-expanded': 'true',
          'aria-pressed': 'false',
          'aria-current': 'page',
          'data-open': 'true',
          disabled: 'true',
        },
      },
      {
        tag: 'details',
        distance: 1,
        attributes: {
          open: 'true',
          'data-expanded': 'true',
        },
      },
      {
        tag: 'aside',
        distance: 2,
        role: 'navigation',
        attributes: {
          'data-state': 'collapsed',
          'data-orientation': 'vertical',
        },
      },
    ]);

    // Masked subtree skips masked nodes' state but retains unmasked outer ancestor state
    const maskedBtn = win.document.getElementById('masked-btn') as unknown as Element;
    const maskedState = captureElementState(maskedBtn);
    assert.deepEqual(maskedState, [
      {
        tag: 'aside',
        distance: 2,
        role: 'navigation',
        attributes: {
          'data-state': 'collapsed',
          'data-orientation': 'vertical',
        },
      },
    ]);

    // Form control only captures disabled / aria-disabled, never value/selection state
    const formInput = win.document.getElementById('form-input') as unknown as Element;
    const formState = captureElementState(formInput);
    assert.equal(formState?.[0]?.tag, 'input');
    assert.deepEqual(formState?.[0]?.attributes, {
      disabled: 'true',
      'aria-disabled': 'true',
    });
  });

  it('validates, PII-redacts, and caps optional host getContext() output', () => {
    // Omitted when absent or returning null/undefined
    assert.equal(captureHostContext(undefined), undefined);
    assert.equal(
      captureHostContext(() => null),
      undefined,
    );
    assert.equal(
      captureHostContext(() => undefined),
      undefined,
    );

    // Valid opaque JSON object passes through with PII redacted and undefined props skipped
    const ok = captureHostContext(() => ({
      plan: 'pro',
      role: 'owner',
      seats: 5,
      trial: false,
      note: 'Contact alice@example.com',
      flags: { compactSidebar: true, experiments: ['a', 'b'] },
      'bob@example.com': 'drop-pii-key',
      optional: undefined as unknown as null,
    }));
    assert.deepEqual(ok, {
      plan: 'pro',
      role: 'owner',
      seats: 5,
      trial: false,
      note: 'Contact [REDACTED]',
      flags: { compactSidebar: true, experiments: ['a', 'b'] },
    });

    // Throwing callback fails safely to undefined
    assert.equal(
      captureHostContext(() => {
        throw new Error('boom');
      }),
      undefined,
    );

    // Rejects non-plain JSON values (Date, functions, NaN, arrays at root, circular refs)
    assert.equal(
      captureHostContext(() => ['not', 'an', 'object'] as unknown as Record<string, never>),
      undefined,
    );
    assert.equal(
      captureHostContext(() => ({ when: new Date() }) as unknown as Record<string, never>),
      undefined,
    );
    assert.equal(
      captureHostContext(() => ({ fn: () => 1 }) as unknown as Record<string, never>),
      undefined,
    );
    assert.equal(
      captureHostContext(() => ({ bad: Number.NaN })),
      undefined,
    );

    const cyclic: Record<string, unknown> = { plan: 'pro' };
    cyclic.self = cyclic;
    assert.equal(
      captureHostContext(() => cyclic as Record<string, never>),
      undefined,
    );

    // Rejects exceeding depth (> 4)
    assert.equal(
      captureHostContext(() => ({ a: { b: { c: { d: { tooDeep: true } } } } })),
      undefined,
    );
    // Allows exact depth 4 (root=1, a=2, b=3, c=4 with primitive leaf)
    assert.deepEqual(
      captureHostContext(() => ({ a: { b: { c: 'ok' } } })),
      {
        a: { b: { c: 'ok' } },
      },
    );

    // Rejects exceeding serialized byte cap (2048 bytes)
    const oversized: Record<string, string> = {};
    for (let i = 0; i < 20; i += 1) {
      oversized[`k${i}`] = 'x'.repeat(200);
    }
    assert.equal(
      captureHostContext(() => oversized),
      undefined,
    );

    // Rejects exceeding total key cap (50 keys)
    const tooManyKeys: Record<string, number> = {};
    for (let i = 0; i < 51; i += 1) {
      tooManyKeys[`k${i}`] = i;
    }
    assert.equal(
      captureHostContext(() => tooManyKeys),
      undefined,
    );
  });
});
