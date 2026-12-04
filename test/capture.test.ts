import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Window as HappyWindow } from 'happy-dom';
import { captureElementContext, sanitizePageUrl } from '../src/widget/capture.js';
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
});
