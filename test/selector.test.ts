import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Window as HappyWindow } from 'happy-dom';
import { buildDomPath, buildStableSelector, findStableAnchor } from '../src/widget/selector.js';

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

  it('skips Base UI and React 19 volatile IDs in selectors and anchors', () => {
    const { doc } = setupDom(`
      <div id="base-ui-_R_7p6btb_">
        <button id="_r_0_" aria-label="Collapse menu">Collapse</button>
      </div>
    `);
    const btn = must(doc.querySelector('button'));
    assert.equal(buildStableSelector(btn, doc), 'button[aria-label="Collapse menu"]');
    assert.deepEqual(findStableAnchor(btn, doc), {
      kind: 'ariaLabel',
      tag: 'button',
      value: 'Collapse menu',
      selector: 'button[aria-label="Collapse menu"]',
      distance: 0,
    });
  });

  it('finds the nearest stable anchor preferring testId > id > aria-label > section heading', () => {
    const { doc } = setupDom(`
      <main id="app-root">
        <section aria-labelledby="home-pace">
          <div><h2 id="home-pace">Seu ritmo</h2><span>Esta semana</span></div>
          <div><p class="metric">0 <span>de 15 candidaturas</span></p></div>
        </section>
        <section>
          <div class="header"><h3>Billing</h3></div>
          <div class="body"><button class="upgrade">Upgrade</button></div>
        </section>
        <div class="plain-card">
          <h4>Notifications</h4>
          <div><span class="badge">3</span></div>
        </div>
        <div data-testid="outer-card">
          <div id="inner-id">
            <button aria-label="Edit item"><span>Icon</span></button>
          </div>
        </div>
      </main>
    `);

    // Target inside a section with aria-labelledby resolves the section heading
    const metricP = must(doc.querySelector('p.metric'));
    assert.deepEqual(findStableAnchor(metricP, doc), {
      kind: 'heading',
      tag: 'h2',
      value: 'Seu ritmo',
      selector: '#home-pace',
      distance: 2,
    });

    // Clicking the <section> itself also resolves its heading at distance 0
    const paceSection = must(doc.querySelector('section[aria-labelledby="home-pace"]'));
    assert.deepEqual(findStableAnchor(paceSection, doc), {
      kind: 'heading',
      tag: 'h2',
      value: 'Seu ritmo',
      selector: '#home-pace',
      distance: 0,
    });

    // Section without aria-labelledby falls back to its owned heading (even nested in a header wrapper)
    const upgradeBtn = must(doc.querySelector('button.upgrade'));
    const billingAnchor = findStableAnchor(upgradeBtn, doc);
    assert.equal(billingAnchor?.kind, 'heading');
    assert.equal(billingAnchor?.tag, 'h3');
    assert.equal(billingAnchor?.value, 'Billing');
    assert.equal(billingAnchor?.distance, 2);

    // Non-section container with a direct child heading
    const badge = must(doc.querySelector('span.badge'));
    const notifAnchor = findStableAnchor(badge, doc);
    assert.equal(notifAnchor?.kind, 'heading');
    assert.equal(notifAnchor?.tag, 'h4');
    assert.equal(notifAnchor?.value, 'Notifications');
    assert.equal(notifAnchor?.distance, 2);

    // Closest ancestor aria-label beats farther id/testId
    const iconSpan = must(doc.querySelector('button[aria-label="Edit item"] span'));
    assert.deepEqual(findStableAnchor(iconSpan, doc), {
      kind: 'ariaLabel',
      tag: 'button',
      value: 'Edit item',
      selector: 'button[aria-label="Edit item"]',
      distance: 1,
    });
  });

  it('respects [data-spotnote-mask], skips PII and form-control labels, and does not steal nested section headings', () => {
    const { doc } = setupDom(`
      <main data-testid="safe-panel">
        <section id="masked-sec" data-spotnote-mask>
          <h2 id="secret-heading">Maria Silva</h2>
          <button data-testid="secret-btn" aria-label="Secret">Click</button>
        </section>
        <section id="pii-sec">
          <button
            id="row-alice@example.com"
            data-testid="cpf-123.456.789-00"
            aria-label="Call (11) 98765-4321"
          >Details</button>
        </section>
        <section>
          <article><h2>Nested article title</h2></article>
          <div class="orphan"><button>Action</button></div>
        </section>
        <input id="email-input" aria-label="User email" value="alice@example.com" />
      </main>
    `);

    // Inside [data-spotnote-mask]: skips masked subtree and anchors to unmasked outer ancestor
    const maskedBtn = must(doc.querySelector('[data-testid="secret-btn"]'));
    assert.deepEqual(findStableAnchor(maskedBtn, doc), {
      kind: 'testId',
      tag: 'main',
      value: 'safe-panel',
      selector: '[data-testid="safe-panel"]',
      distance: 2,
    });

    // PII-bearing attributes on target are skipped in favor of clean ancestor id
    const piiBtn = must(doc.querySelector('#pii-sec button'));
    assert.deepEqual(findStableAnchor(piiBtn, doc), {
      kind: 'id',
      tag: 'section',
      value: 'pii-sec',
      selector: '#pii-sec',
      distance: 1,
    });

    // Heading inside sibling nested <article> is NOT stolen by parent <section>; falls through to <main>
    const orphanBtn = must(doc.querySelector('.orphan button'));
    assert.deepEqual(findStableAnchor(orphanBtn, doc), {
      kind: 'testId',
      tag: 'main',
      value: 'safe-panel',
      selector: '[data-testid="safe-panel"]',
      distance: 3,
    });

    // Form input uses stable id, never its aria-label
    const emailInput = must(doc.getElementById('email-input'));
    assert.deepEqual(findStableAnchor(emailInput, doc), {
      kind: 'id',
      tag: 'input',
      value: 'email-input',
      selector: '#email-input',
      distance: 0,
    });

    // Heading whose PII email is split across inline tags must not become a heading anchor
    const { doc: splitHeadingDoc } = setupDom(`
      <main data-testid="outer-safe">
        <section>
          <h2>alice@<span>example.com</span></h2>
          <button>Open</button>
        </section>
      </main>
    `);
    const openBtn = must(splitHeadingDoc.querySelector('button'));
    assert.deepEqual(findStableAnchor(openBtn, splitHeadingDoc), {
      kind: 'testId',
      tag: 'main',
      value: 'outer-safe',
      selector: '[data-testid="outer-safe"]',
      distance: 2,
    });
  });

  it('only emits anchor.selector when unique, falling back up the tree or omitting selector when none is unique', () => {
    // 1. Repeated data-testid cards inside a unique id container -> skips repeated card testId and uses unique id
    const { doc: cardsDoc } = setupDom(`
      <section id="orders-list">
        <article data-testid="order-card"><button>View</button></article>
        <article data-testid="order-card"><button>View</button></article>
      </section>
    `);
    const secondCardBtn = must(cardsDoc.querySelectorAll('button')[1]);
    assert.deepEqual(findStableAnchor(secondCardBtn, cardsDoc), {
      kind: 'id',
      tag: 'section',
      value: 'orders-list',
      selector: '#orders-list',
      distance: 2,
    });

    // 2. Repeated data-testid cards with no unique ancestor -> preserves nearest anchor metadata without selector
    const { doc: noUniqueDoc } = setupDom(`
      <main>
        <article data-testid="order-card"><button>View</button></article>
        <article data-testid="order-card"><button>View</button></article>
      </main>
    `);
    const secondOrphanCardBtn = must(noUniqueDoc.querySelectorAll('button')[1]);
    const nonUniqueCardAnchor = findStableAnchor(secondOrphanCardBtn, noUniqueDoc);
    assert.deepEqual(nonUniqueCardAnchor, {
      kind: 'testId',
      tag: 'article',
      value: 'order-card',
      distance: 1,
    });
    assert.equal('selector' in (nonUniqueCardAnchor ?? {}), false);

    // 3. Repeated aria-labels -> falls back to unique id ancestor, or omits selector if none is unique
    const { doc: ariaDoc } = setupDom(`
      <div id="toolbar-primary">
        <button aria-label="Edit"><span>Icon 1</span></button>
        <button aria-label="Edit"><span>Icon 2</span></button>
      </div>
      <div>
        <button aria-label="Delete"><span>Del 1</span></button>
        <button aria-label="Delete"><span>Del 2</span></button>
      </div>
    `);
    const secondEditIcon = must(ariaDoc.querySelectorAll('#toolbar-primary span')[1]);
    assert.deepEqual(findStableAnchor(secondEditIcon, ariaDoc), {
      kind: 'id',
      tag: 'div',
      value: 'toolbar-primary',
      selector: '#toolbar-primary',
      distance: 2,
    });

    const secondDeleteIcon = must(ariaDoc.querySelectorAll('button[aria-label="Delete"] span')[1]);
    const nonUniqueAriaAnchor = findStableAnchor(secondDeleteIcon, ariaDoc);
    assert.deepEqual(nonUniqueAriaAnchor, {
      kind: 'ariaLabel',
      tag: 'button',
      value: 'Delete',
      distance: 1,
    });
    assert.equal('selector' in (nonUniqueAriaAnchor ?? {}), false);

    // 4. Unique id on the same element as a repeated data-testid -> emits unique id selector
    const { doc: sameElDoc } = setupDom(`
      <div data-testid="promo-banner" id="promo-winter">Winter</div>
      <div data-testid="promo-banner" id="promo-summer">Summer</div>
    `);
    const summerBanner = must(sameElDoc.getElementById('promo-summer'));
    assert.deepEqual(findStableAnchor(summerBanner, sameElDoc), {
      kind: 'id',
      tag: 'div',
      value: 'promo-summer',
      selector: '#promo-summer',
      distance: 0,
    });

    // 5. Heading with repeated data-testid -> does not emit non-unique testId selector
    const { doc: headingDoc } = setupDom(`
      <main id="cards-root">
        <section><h2 data-testid="card-title">First</h2><button>Open</button></section>
        <section><h2 data-testid="card-title">Second</h2><button>Open</button></section>
      </main>
    `);
    const secondHeading = must(headingDoc.querySelectorAll('h2')[1]);
    const secondHeadingBtn = must(headingDoc.querySelectorAll('button')[1]);
    const headingAnchor = findStableAnchor(secondHeadingBtn, headingDoc);
    assert.equal(headingAnchor?.kind, 'heading');
    assert.equal(headingAnchor?.value, 'Second');
    assert.ok(headingAnchor?.selector, 'Expected a unique heading selector');
    const matchedHeadings = headingDoc.querySelectorAll(headingAnchor.selector);
    assert.equal(matchedHeadings.length, 1);
    assert.equal(matchedHeadings[0], secondHeading);
  });
});
