import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Window as HappyWindow } from 'happy-dom';
import { buildDomPath, buildStableSelector } from '../src/selector.js';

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

  it('never leaks aria-label into selectors for elements inside [data-spotnote-mask]', () => {
    const { doc } = setupDom(`
      <section data-spotnote-mask>
        <button aria-label="CPF 123.456.789-00">Copy</button>
      </section>
    `);
    const btn = must(doc.querySelector('button'));
    const selector = buildStableSelector(btn, doc);
    assert.ok(
      !selector.includes('123.456.789-00'),
      `Selector leaked masked aria-label: ${selector}`,
    );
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
