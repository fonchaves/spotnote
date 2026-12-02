import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Window as HappyWindow } from 'happy-dom';
import { buildDomPath, buildStableSelector } from '../src/widget/selector.js';

function setupDom(html: string) {
  const win = new HappyWindow({ url: 'https://beta.example.com/app' });
  win.document.body.innerHTML = html;
  return { win, doc: win.document as unknown as Document };
}

function must<T>(value: T | null | undefined, label = 'element'): T {
  assert.ok(value !== null && value !== undefined, `Expected ${label} to exist`);
  return value;
}

describe('buildStableSelector & buildDomPath', () => {
  it('prefers data-testid over id and aria-label', () => {
    const { doc } = setupDom(
      '<button id="btn-submit" aria-label="Submit form" data-testid="checkout-submit">Submit</button>',
    );
    const btn = must(doc.querySelector('button'));
    const selector = buildStableSelector(btn, doc);
    assert.equal(selector, '[data-testid="checkout-submit"]');
    assert.equal(doc.querySelector(selector), btn);
  });

  it('prefers stable id when data-testid is absent and skips volatile IDs in favor of aria-label', () => {
    const { doc } = setupDom(`
      <button id="save-profile" aria-label="Save profile">Save</button>
      <button id=":r1a:" aria-label="Close modal">X</button>
      <button id="radix-123" aria-label="Open menu">Menu</button>
    `);
    const buttons = Array.from(doc.querySelectorAll('button'));
    assert.equal(buildStableSelector(must(buttons[0]), doc), '#save-profile');
    assert.equal(buildStableSelector(must(buttons[1]), doc), 'button[aria-label="Close modal"]');
    assert.equal(buildStableSelector(must(buttons[2]), doc), 'button[aria-label="Open menu"]');
  });

  it('never leaks attributes into selectors or DOM paths for elements inside [data-spotnote-mask]', () => {
    const { doc } = setupDom(`
      <main data-testid="account-panel">
        <section id="masked-john@example.com" data-spotnote-mask>
          <button
            id="btn-user@example.com"
            name="user@example.com"
            data-testid="cpf-12345678900"
            aria-label="CPF 123.456.789-00"
          >Copy</button>
        </section>
      </main>
    `);
    const btn = must(doc.querySelector('button'));
    const selector = buildStableSelector(btn, doc);
    const domPath = buildDomPath(btn);

    for (const secret of [
      'john@example.com',
      'user@example.com',
      'cpf-12345678900',
      '123.456.789-00',
    ]) {
      assert.ok(!selector.includes(secret), `Selector leaked masked attr "${secret}": ${selector}`);
      assert.ok(!domPath.includes(secret), `DOM path leaked masked attr "${secret}": ${domPath}`);
    }
    assert.equal(selector, '[data-testid="account-panel"] > section > button');
    assert.equal(doc.querySelector(selector), btn);
  });

  it('skips PII-bearing attributes in selectors and DOM paths even without [data-spotnote-mask]', () => {
    const { doc } = setupDom(`
      <main data-testid="billing-panel">
        <button
          id="row-alice@example.com"
          data-testid="cpf-123.456.789-00"
          aria-label="Call (11) 98765-4321"
        >Details</button>
      </main>
    `);
    const btn = must(doc.querySelector('button'));
    const selector = buildStableSelector(btn, doc);
    const domPath = buildDomPath(btn);

    for (const secret of ['alice@example.com', '123.456.789-00', '98765-4321']) {
      assert.ok(!selector.includes(secret), `Selector leaked PII "${secret}": ${selector}`);
      assert.ok(!domPath.includes(secret), `DOM path leaked PII "${secret}": ${domPath}`);
    }
    assert.equal(selector, '[data-testid="billing-panel"] > button');
    assert.equal(doc.querySelector(selector), btn);
  });

  it('anchors to closest stable ancestor when direct attributes are duplicated or absent', () => {
    const { doc } = setupDom(`
      <main data-testid="billing-section">
        <ul>
          <li><button>Edit</button></li>
          <li><button>Edit</button></li>
        </ul>
      </main>
    `);
    const secondButton = must(doc.querySelectorAll('button')[1]);
    const selector = buildStableSelector(secondButton, doc);
    assert.ok(selector.startsWith('[data-testid="billing-section"] > '), selector);
    assert.equal(doc.querySelectorAll(selector).length, 1);
    assert.equal(doc.querySelector(selector), secondButton);
  });

  it('escapes quotes and special characters in attributes and IDs', () => {
    const { doc } = setupDom(
      '<div data-testid=\'card "primary"\'><span id="item:1.2">Hello</span></div>',
    );
    const card = must(doc.querySelector('div'));
    const span = must(doc.querySelector('span'));

    const cardSel = buildStableSelector(card, doc);
    assert.equal(doc.querySelector(cardSel), card);

    const spanSel = buildStableSelector(span, doc);
    assert.equal(doc.querySelector(spanSel), span);
  });

  it('builds a complete structural DOM path', () => {
    const { doc } = setupDom(`
      <main id="app-root">
        <section><p>First</p><p>Second</p></section>
      </main>
    `);
    const secondP = must(doc.querySelectorAll('p')[1]);
    const path = buildDomPath(secondP);
    assert.equal(path, 'html > body > main#app-root > section > p:nth-of-type(2)');
  });
});
