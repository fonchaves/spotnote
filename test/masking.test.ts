import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Window as HappyWindow } from 'happy-dom';
import {
  containsSensitivePattern,
  extractMaskedElementText,
  extractMaskedHtmlExcerpt,
  REDACTED_PLACEHOLDER,
  redactSensitivePatterns,
  sanitizeStaticLabel,
  sanitizeUrlAttributeValue,
} from '../src/widget/masking.js';

function setupDom(html: string) {
  const win = new HappyWindow({ url: 'https://beta.example.com/form' });
  win.document.body.innerHTML = html;
  return { win, doc: win.document as unknown as Document };
}

function must<T>(value: T | null | undefined, label = 'element'): T {
  assert.ok(value !== null && value !== undefined, `Expected ${label} to exist`);
  return value;
}

describe('masking (LGPD, safe-by-default PII patterns, form controls, and strict attribute allowlist)', () => {
  it('redacts emails, CPFs, CNPJs, phone numbers, and card-like numbers while preserving short UI labels', () => {
    const sensitiveCases = [
      {
        label: 'email',
        input: 'Contact alice.smith+billing@example.com.br',
        expectedHidden: 'alice.smith+billing@example.com.br',
      },
      { label: 'formatted CPF', input: 'CPF: 123.456.789-00', expectedHidden: '123.456.789-00' },
      { label: 'unformatted CPF', input: 'Doc 12345678900', expectedHidden: '12345678900' },
      {
        label: 'formatted CNPJ',
        input: 'CNPJ 12.345.678/0001-99',
        expectedHidden: '12.345.678/0001-99',
      },
      {
        label: 'alphanumeric CNPJ',
        input: 'CNPJ AB.123.CDE/0001-99',
        expectedHidden: 'AB.123.CDE/0001-99',
      },
      { label: 'unformatted CNPJ', input: '12345678000199', expectedHidden: '12345678000199' },
      {
        label: 'international phone',
        input: 'Call +55 11 98765-4321',
        expectedHidden: '98765-4321',
      },
      { label: 'paren phone', input: 'Tel: (11) 98765-4321', expectedHidden: '98765-4321' },
      { label: 'area phone', input: '11 98765-4321', expectedHidden: '98765-4321' },
      { label: 'local phone', input: 'Phone 98765-4321', expectedHidden: '98765-4321' },
      { label: 'hyphen card', input: 'Card 4111-1111-1111-1111', expectedHidden: '4111' },
      { label: 'spaced card', input: 'Card 4111 1111 1111 1111', expectedHidden: '4111' },
      { label: 'amex card', input: '3782 822463 10005', expectedHidden: '3782' },
      { label: 'plain 16-digit card', input: '4111111111111111', expectedHidden: '4111' },
      { label: 'dd/mm/yyyy birth date', input: 'Born 01/02/1990', expectedHidden: '01/02/1990' },
    ];

    for (const tc of sensitiveCases) {
      assert.equal(
        containsSensitivePattern(tc.input),
        true,
        `Expected containsSensitivePattern=true for ${tc.label}: ${tc.input}`,
      );
      const redacted = redactSensitivePatterns(tc.input);
      assert.ok(
        redacted.includes(REDACTED_PLACEHOLDER),
        `Expected placeholder for ${tc.label}: ${redacted}`,
      );
      assert.ok(
        !redacted.includes(tc.expectedHidden),
        `Expected value "${tc.expectedHidden}" removed for ${tc.label}: ${redacted}`,
      );
    }

    const safeLabels = [
      'Save changes',
      'Complete order',
      'Order #42',
      '2026-12-02',
      'v0.3.0',
      'R$ 199,90',
      'Page 1 of 12',
      'mantenha o ícone 🔥 em cima',
      'mantenha o ícone 👨‍💻 e ❤️ em cima',
      'mantenha o ícone João Conceição em cima',
      'mantenha o ícone Maria Silva em cima',
    ];
    for (const label of safeLabels) {
      assert.equal(containsSensitivePattern(label), false, `False positive on "${label}"`);
      assert.equal(redactSensitivePatterns(label), label);
      assert.equal(sanitizeStaticLabel(label), label);
    }
  });

  it('redacts long free text and PII patterns in DOM elements without needing data-spotnote-mask', () => {
    const longParagraph =
      'This is a long user-authored paragraph describing personal circumstances and private details that exceed the short static UI label threshold.';
    const { doc } = setupDom(`
      <section id="customer-view">
        <button id="save-btn" aria-label="Save changes">Save changes</button>
        <span id="email-chip" aria-label="Email alice@example.com">alice@example.com</span>
        <span id="cpf-chip">123.456.789-00</span>
        <span id="phone-chip">(11) 98765-4321</span>
        <span id="card-chip">4111 1111 1111 1111</span>
        <p id="free-text">${longParagraph}</p>
        <p id="inline-free-text">Hello <strong>Maria Silva</strong>, please review my private medical symptoms and home address details sent earlier today.</p>
      </section>
    `);

    assert.equal(extractMaskedElementText(must(doc.getElementById('save-btn'))), 'Save changes');
    assert.equal(
      extractMaskedElementText(must(doc.getElementById('email-chip'))),
      REDACTED_PLACEHOLDER,
    );
    assert.ok(
      !extractMaskedHtmlExcerpt(must(doc.getElementById('email-chip'))).includes(
        'alice@example.com',
      ),
    );
    assert.equal(
      extractMaskedElementText(must(doc.getElementById('cpf-chip'))),
      REDACTED_PLACEHOLDER,
    );
    assert.equal(
      extractMaskedElementText(must(doc.getElementById('phone-chip'))),
      REDACTED_PLACEHOLDER,
    );
    assert.equal(
      extractMaskedElementText(must(doc.getElementById('card-chip'))),
      REDACTED_PLACEHOLDER,
    );

    const freeTextEl = must(doc.getElementById('free-text'));
    assert.equal(extractMaskedElementText(freeTextEl), REDACTED_PLACEHOLDER);
    assert.equal(
      extractMaskedHtmlExcerpt(freeTextEl),
      `<p id="free-text">${REDACTED_PLACEHOLDER}</p>`,
    );

    const inlineFreeTextEl = must(doc.getElementById('inline-free-text'));
    assert.equal(extractMaskedElementText(inlineFreeTextEl), REDACTED_PLACEHOLDER);
    const inlineHtml = extractMaskedHtmlExcerpt(inlineFreeTextEl);
    assert.ok(!inlineHtml.includes('Maria Silva'), inlineHtml);
    assert.ok(!inlineHtml.includes('medical symptoms'), inlineHtml);
    assert.equal(inlineHtml, `<p id="inline-free-text">${REDACTED_PLACEHOLDER}</p>`);

    // Multi-line prose split by <br> must also be redacted as a single long free-text block
    const { doc: brDoc } = setupDom(
      '<p id="br-text">First private line about patient history<br>Second private line with home address details</p>',
    );
    const brEl = must(brDoc.getElementById('br-text'));
    assert.equal(extractMaskedElementText(brEl), REDACTED_PLACEHOLDER);
    assert.equal(extractMaskedHtmlExcerpt(brEl), `<p id="br-text">${REDACTED_PLACEHOLDER}</p>`);

    // Prose split across multiple short <p> blocks must hit the cumulative htmlExcerpt text budget
    const { doc: splitDoc } = setupDom(`
      <div id="multi-block">
        <p>Block one contains fifty-eight chars of static header text.</p>
        <p>Block two contains fifty-eight chars of customer note text.</p>
        <p>Block three contains sixty-two chars of extra personal context.</p>
        <p>Block four secret tail that must be redacted past budget.</p>
      </div>
    `);
    const splitHtml = extractMaskedHtmlExcerpt(must(splitDoc.getElementById('multi-block')));
    assert.ok(!splitHtml.includes('extra personal context'), splitHtml);
    assert.ok(!splitHtml.includes('secret tail'), splitHtml);
    assert.ok(splitHtml.includes(REDACTED_PLACEHOLDER), splitHtml);

    // PII embedded inside href/src pathnames must also be redacted
    assert.equal(
      sanitizeUrlAttributeValue('https://beta.example.com/users/alice@example.com/profile'),
      'https://beta.example.com/users/[REDACTED]/profile',
    );
    assert.equal(
      sanitizeUrlAttributeValue('/customers/123.456.789-00/invoices'),
      '/customers/[REDACTED]/invoices',
    );
  });

  it('drops form values, checked, placeholders, and value-bearing ARIA on form controls without mutating DOM', () => {
    const { doc } = setupDom(`
      <form id="profile-form" data-custom="drop-me" title="drop-title">
        <label for="email">Email</label>
        <input id="email" name="email" type="email" value="initial@example.com" placeholder="alice@example.com" aria-label="Secret email" />
        <input id="password" type="password" />
        <input id="csrf" type="hidden" value="secret-csrf-token" />
        <input id="optin" type="checkbox" checked aria-checked="true" />
        <input id="salary-range" type="range" value="42000" aria-valuenow="42000" aria-valuetext="R$ 42.000" />
        <div id="custom-slider" role="slider" aria-valuenow="99" aria-valuetext="99%" aria-label="Score">99</div>
      </form>
    `);

    const passwordInput = must(doc.getElementById('password')) as unknown as HTMLInputElement;
    passwordInput.value = 'MySuperSecretPassword!';

    const form = must(doc.getElementById('profile-form'));
    const excerpt = extractMaskedHtmlExcerpt(form);

    for (const leaked of [
      'initial@example.com',
      'alice@example.com',
      'Secret email',
      'MySuperSecretPassword!',
      'secret-csrf-token',
      'checked',
      '42000',
      'R$ 42.000',
      'aria-valuenow',
      'aria-valuetext',
      'aria-checked',
      '99',
      'Score',
      'drop-me',
      'drop-title',
      'placeholder',
      'value=',
    ]) {
      assert.ok(!excerpt.includes(leaked), `htmlExcerpt leaked "${leaked}": ${excerpt}`);
    }

    // Structural allowlisted attributes remain intact
    assert.ok(excerpt.includes('id="profile-form"'), excerpt);
    assert.ok(excerpt.includes('for="email"'), excerpt);
    assert.ok(excerpt.includes('id="email"'), excerpt);
    assert.ok(excerpt.includes('type="range"'), excerpt);
    assert.ok(excerpt.includes('role="slider"'), excerpt);

    // Targeting native or ARIA form controls directly must redact elementText
    assert.equal(
      extractMaskedElementText(passwordInput as unknown as Element),
      REDACTED_PLACEHOLDER,
    );
    assert.equal(
      extractMaskedElementText(must(doc.getElementById('custom-slider'))),
      REDACTED_PLACEHOLDER,
    );

    // Live DOM must remain untouched
    assert.equal(passwordInput.value, 'MySuperSecretPassword!');
    assert.equal(doc.getElementById('email')?.getAttribute('value'), 'initial@example.com');
  });

  it('masks textarea, select, option, and contenteditable values', () => {
    const { doc } = setupDom(`
      <div id="container">
        <textarea id="bio" aria-label="Bio">Private medical note</textarea>
        <select id="account">
          <option value="acct-1" selected>Checking 9999-1</option>
          <option value="acct-2">Savings 8888-2</option>
        </select>
        <div id="editor" contenteditable="true" data-draft="secret">Draft secret contract text</div>
      </div>
    `);

    const container = must(doc.getElementById('container'));
    const text = extractMaskedElementText(container);
    const html = extractMaskedHtmlExcerpt(container);

    for (const secret of [
      'Private medical note',
      'Checking 9999-1',
      'Savings 8888-2',
      'acct-1',
      'Draft secret contract text',
      'data-draft',
      'aria-label',
    ]) {
      assert.ok(!text.includes(secret), `elementText leaked "${secret}": ${text}`);
      assert.ok(!html.includes(secret), `htmlExcerpt leaked "${secret}": ${html}`);
    }

    assert.equal(extractMaskedElementText(must(doc.getElementById('bio'))), REDACTED_PLACEHOLDER);
    assert.equal(
      extractMaskedElementText(must(doc.getElementById('account'))),
      REDACTED_PLACEHOLDER,
    );
    assert.equal(
      extractMaskedElementText(must(doc.getElementById('editor'))),
      REDACTED_PLACEHOLDER,
    );
  });

  it('masks elements with [data-spotnote-mask] and redacts all attribute values on masked nodes and descendants', () => {
    const { doc } = setupDom(`
      <div id="card">
        <h2>Customer summary</h2>
        <div
          id="user-john@example.com"
          name="john@example.com"
          data-spotnote-mask="cpf-123.456.789-00"
          data-testid="customer-john"
          title="Secret tooltip"
          aria-label="CPF 123.456.789-00"
        >
          <input
            id="nested-pii"
            name="alice@example.com"
            value="secret-value"
            placeholder="123.456.789-00"
            data-secret="top-secret"
            data-testid="pii-input-42"
            title="Private title"
            aria-label="Alice CPF"
          />
          <a
            id="reset-link"
            href="https://beta.example.com/reset?token=secret-reset-token#frag"
            title="Reset for alice@example.com"
          >
            John Doe — 123.456.789-00
          </a>
        </div>
      </div>
    `);

    const nestedInput = must(doc.getElementById('nested-pii'));
    assert.equal(extractMaskedElementText(nestedInput), REDACTED_PLACEHOLDER);
    const nestedInputHtml = extractMaskedHtmlExcerpt(nestedInput);
    for (const secret of [
      'nested-pii',
      'alice@example.com',
      'secret-value',
      '123.456.789-00',
      'top-secret',
      'pii-input-42',
      'Private title',
      'Alice CPF',
    ]) {
      assert.ok(
        !nestedInputHtml.includes(secret),
        `nestedInputHtml leaked "${secret}": ${nestedInputHtml}`,
      );
    }
    assert.equal(nestedInputHtml, '<input data-spotnote-mask="">');

    const resetLink = must(doc.getElementById('reset-link'));
    const resetLinkHtml = extractMaskedHtmlExcerpt(resetLink);
    for (const secret of [
      'reset-link',
      'secret-reset-token',
      'frag',
      'alice@example.com',
      'John Doe',
    ]) {
      assert.ok(
        !resetLinkHtml.includes(secret),
        `resetLinkHtml leaked "${secret}": ${resetLinkHtml}`,
      );
    }
    assert.equal(resetLinkHtml, `<a data-spotnote-mask="">${REDACTED_PLACEHOLDER}</a>`);

    const card = must(doc.getElementById('card'));
    const cardText = extractMaskedElementText(card);
    const cardHtml = extractMaskedHtmlExcerpt(card);
    assert.ok(cardText.includes('Customer summary'), cardText);
    for (const secret of [
      'John Doe',
      'user-john@example.com',
      'john@example.com',
      'customer-john',
      'Secret tooltip',
      '123.456.789-00',
      'alice@example.com',
      'secret-reset-token',
    ]) {
      assert.ok(!cardText.includes(secret), `cardText leaked "${secret}": ${cardText}`);
      assert.ok(!cardHtml.includes(secret), `cardHtml leaked "${secret}": ${cardHtml}`);
    }
  });

  it('sanitizes DOM URL attributes including embedded credentials without query/fragment and drops non-allowlisted attributes', () => {
    assert.equal(
      sanitizeUrlAttributeValue('https://user:pass@beta.example.com/private/path'),
      'https://beta.example.com/private/path',
    );
    assert.equal(
      sanitizeUrlAttributeValue('https://user:pass@beta.example.com/reset?token=abc#frag'),
      'https://beta.example.com/reset',
    );
    assert.equal(
      sanitizeUrlAttributeValue('//user:pass@cdn.example.com/img.png'),
      '//cdn.example.com/img.png',
    );
    assert.equal(sanitizeUrlAttributeValue('/invite?token=xyz#top'), '/invite');
    assert.equal(sanitizeUrlAttributeValue('#only-fragment'), null);
    assert.equal(sanitizeUrlAttributeValue('javascript:alert(1)'), null);
    assert.equal(sanitizeUrlAttributeValue('mailto:alice@example.com'), 'mailto:[REDACTED]');
    assert.equal(sanitizeUrlAttributeValue('tel:+5511999999999'), 'tel:[REDACTED]');
    assert.equal(sanitizeUrlAttributeValue('data:image/png;base64,AAAA'), 'data:[REDACTED]');

    const { doc } = setupDom(`
      <div id="rich" aria-label="Notifications" aria-valuenow="5" data-user-id="u_99" title="Private hover">
        <!-- internal server comment -->
        <script>window.__NEXT_DATA__ = { secret: "leaked-token" };</script>
        <style>.hidden { color: red; }</style>
        <img src="data:image/png;base64,AAAASECRETBASE64DATA" alt="Alice Avatar" />
        <img src="https://alice:hunter2@cdn.example.com/photo.jpg" srcset="https://alice:hunter2@cdn.example.com/photo2x.jpg 2x" />
        <a href="https://alice:hunter2@beta.example.com/account">Account</a>
        <a href="https://beta.example.com/invite?token=secret-invite#hash">Invite</a>
        <a href="mailto:private@example.com">Email</a>
        <a href="tel:+5511999999999">Call</a>
        <p data-spotnote-mask>${'SENSITIVE-PII-'.repeat(50)}</p>
        <p>Visible label</p>
      </div>
    `);

    const rich = must(doc.getElementById('rich'));
    const text = extractMaskedElementText(rich, 120);
    const html = extractMaskedHtmlExcerpt(rich, 600);

    assert.ok(!text.includes('leaked-token'), text);
    assert.ok(!text.includes('SENSITIVE-PII'), text);
    assert.ok(text.includes('Visible label'), text);

    for (const leaked of [
      'leaked-token',
      'internal server comment',
      'AAAASECRETBASE64DATA',
      'Alice Avatar',
      'hunter2',
      'srcset',
      'secret-invite',
      '#hash',
      'private@example.com',
      '+5511999999999',
      'SENSITIVE-PII',
      'aria-valuenow',
      'u_99',
      'Private hover',
    ]) {
      assert.ok(!html.includes(leaked), `htmlExcerpt leaked "${leaked}": ${html}`);
    }

    assert.ok(html.includes('aria-label="Notifications"'), html);
    assert.ok(html.includes('src="https://cdn.example.com/photo.jpg"'), html);
    assert.ok(html.includes('href="https://beta.example.com/account"'), html);
    assert.ok(html.includes('href="https://beta.example.com/invite"'), html);
    assert.ok(html.includes(`data:${REDACTED_PLACEHOLDER}`), html);
    assert.ok(html.includes(`mailto:${REDACTED_PLACEHOLDER}`), html);
    assert.ok(html.includes(`tel:${REDACTED_PLACEHOLDER}`), html);
    assert.ok(html.length <= 600, `Expected html length <= 600, got ${html.length}`);
  });

  it('inserts readable spaces between sibling and block text nodes in elementText without mutating punctuation', () => {
    const { doc } = setupDom(`
      <section id="pace-card" aria-labelledby="home-pace">
        <div><h2 id="home-pace">Seu ritmo</h2><span>Esta semana</span></div>
        <div><p>0 <span>de 15 candidaturas</span></p></div>
        <figure><figcaption>Últimas 8 semanas</figcaption></figure>
      </section>
      <div id="flex-row"><span>Status</span><span>Active</span></div>
      <p id="inline-punct">Save <strong>now</strong>!</p>
      <p id="inline-parens">Click (<strong>here</strong>).</p>
      <p id="line-break">Line 1<br />Line 2</p>
      <div id="masked-card"><h2>Customer</h2><span data-spotnote-mask>Secret</span></div>
    `);

    const paceText = extractMaskedElementText(must(doc.getElementById('pace-card')));
    assert.equal(paceText, 'Seu ritmo Esta semana 0 de 15 candidaturas Últimas 8 semanas');
    assert.ok(!paceText.includes('ritmoEsta'), paceText);
    assert.ok(!paceText.includes('semana0'), paceText);

    assert.equal(extractMaskedElementText(must(doc.getElementById('flex-row'))), 'Status Active');
    assert.equal(extractMaskedElementText(must(doc.getElementById('inline-punct'))), 'Save now!');
    assert.equal(
      extractMaskedElementText(must(doc.getElementById('inline-parens'))),
      'Click (here).',
    );
    assert.equal(extractMaskedElementText(must(doc.getElementById('line-break'))), 'Line 1 Line 2');
    assert.equal(
      extractMaskedElementText(must(doc.getElementById('masked-card'))),
      `Customer ${REDACTED_PLACEHOLDER}`,
    );

    // PII split across inline, block, or <br> tags must still be redacted instead of split by synthetic spaces
    const { doc: splitPiiDoc } = setupDom(`
      <p id="split-email">alice@<span>example.com</span></p>
      <p id="split-email-prefix">Email: alice@<span>example.com</span></p>
      <p id="split-cpf"><span>123.456.</span><span>789-00</span></p>
      <div id="split-block-email"><p>alice@</p><p>example.com</p></div>
      <p id="split-br-email">alice@<br />example.com</p>
      <div id="split-mixed-email"><div><span>a</span><span>lice@</span></div><div><span>example</span><span>.com</span></div></div>
      <section id="safe-plus-pii"><h2>Customer</h2><p>alice@example.com</p></section>
    `);
    assert.equal(
      extractMaskedElementText(must(splitPiiDoc.getElementById('split-email'))),
      REDACTED_PLACEHOLDER,
    );
    assert.equal(
      extractMaskedElementText(must(splitPiiDoc.getElementById('split-email-prefix'))),
      `Email: ${REDACTED_PLACEHOLDER}`,
    );
    assert.equal(
      extractMaskedElementText(must(splitPiiDoc.getElementById('split-cpf'))),
      REDACTED_PLACEHOLDER,
    );
    assert.equal(
      extractMaskedElementText(must(splitPiiDoc.getElementById('split-block-email'))),
      REDACTED_PLACEHOLDER,
    );
    assert.equal(
      extractMaskedElementText(must(splitPiiDoc.getElementById('split-br-email'))),
      REDACTED_PLACEHOLDER,
    );
    assert.equal(
      extractMaskedElementText(must(splitPiiDoc.getElementById('split-mixed-email'))),
      REDACTED_PLACEHOLDER,
    );
    assert.equal(
      extractMaskedElementText(must(splitPiiDoc.getElementById('safe-plus-pii'))),
      `Customer ${REDACTED_PLACEHOLDER}`,
    );
  });
});
