import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Window as HappyWindow } from 'happy-dom';
import { captureElementContext, sanitizePageUrl } from '../src/capture.js';
import { REDACTED_PLACEHOLDER } from '../src/masking.js';

describe('captureElementContext & sanitizePageUrl', () => {
  it('strips embedded credentials from URLs and computes route', () => {
    const sanitized = sanitizePageUrl(
      'https://alice:hunter2@beta.example.com/orders/42?tab=items#top',
    );
    assert.equal(sanitized.url, 'https://beta.example.com/orders/42?tab=items#top');
    assert.equal(sanitized.route, '/orders/42?tab=items');
  });

  it('captures complete context with masked values and geometry', () => {
    const win = new HappyWindow({
      url: 'https://beta.example.com/checkout?step=2',
      width: 1280,
      height: 800,
    });
    win.document.body.innerHTML = `
      <main id="checkout">
        <button data-testid="pay-now">Pay now</button>
        <input data-testid="card-input" type="text" value="4111-1111-1111-1111" />
      </main>
    `;

    const button = win.document.querySelector('[data-testid="pay-now"]');
    assert.ok(button);
    button.getBoundingClientRect = () => new win.DOMRect(120.456, 340.123, 180, 44);

    const ctx = captureElementContext(button as unknown as Element, win as unknown as Window);
    assert.equal(ctx.url, 'https://beta.example.com/checkout?step=2');
    assert.equal(ctx.route, '/checkout?step=2');
    assert.equal(ctx.selector, '[data-testid="pay-now"]');
    assert.equal(ctx.domPath, 'html > body > main#checkout > button');
    assert.equal(ctx.elementText, 'Pay now');
    assert.equal(ctx.htmlExcerpt, '<button data-testid="pay-now">Pay now</button>');
    assert.deepEqual(ctx.boundingBox, { x: 120.46, y: 340.12, width: 180, height: 44 });
    assert.equal(ctx.viewport.width, 1280);
    assert.equal(ctx.viewport.height, 800);

    const cardInput = win.document.querySelector('[data-testid="card-input"]');
    assert.ok(cardInput);
    const inputCtx = captureElementContext(
      cardInput as unknown as Element,
      win as unknown as Window,
    );
    assert.equal(inputCtx.elementText, REDACTED_PLACEHOLDER);
    assert.ok(!inputCtx.htmlExcerpt.includes('4111-1111-1111-1111'));
  });
});
