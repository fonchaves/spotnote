import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Window as HappyWindow } from 'happy-dom';
import {
  extractMaskedElementText,
  extractMaskedHtmlExcerpt,
  REDACTED_PLACEHOLDER,
} from '../src/masking.js';

function setupDom(html: string) {
  const win = new HappyWindow({ url: 'https://beta.example.com/form' });
  win.document.body.innerHTML = html;
  return { win, doc: win.document as unknown as Document };
}

function must<T>(value: T | null | undefined, label = 'element'): T {
  assert.ok(value !== null && value !== undefined, `Expected ${label} to exist`);
  return value;
}

describe('masking (LGPD & form field protection)', () => {
  it('masks input attributes, live input values, checkboxes, and hidden inputs without mutating DOM', () => {
    const { doc } = setupDom(`
      <form id="profile-form">
        <input id="email" type="email" value="initial@example.com" />
        <input id="password" type="password" />
        <input id="csrf" type="hidden" value="secret-csrf-token" />
        <input id="optin" type="checkbox" checked />
      </form>
    `);

    const passwordInput = must(doc.getElementById('password')) as unknown as HTMLInputElement;
    passwordInput.value = 'MySuperSecretPassword!';

    const form = must(doc.getElementById('profile-form'));
    const excerpt = extractMaskedHtmlExcerpt(form);

    assert.ok(!excerpt.includes('initial@example.com'), excerpt);
    assert.ok(!excerpt.includes('MySuperSecretPassword!'), excerpt);
    assert.ok(!excerpt.includes('secret-csrf-token'), excerpt);
    assert.ok(!excerpt.includes('checked'), excerpt);
    assert.ok(excerpt.includes(`value="${REDACTED_PLACEHOLDER}"`), excerpt);

    // Targeting the input directly must redact elementText too
    assert.equal(
      extractMaskedElementText(passwordInput as unknown as Element),
      REDACTED_PLACEHOLDER,
    );

    // Live DOM must remain untouched
    assert.equal(passwordInput.value, 'MySuperSecretPassword!');
    assert.equal(doc.getElementById('email')?.getAttribute('value'), 'initial@example.com');
  });

  it('masks textarea, select, option, and contenteditable values', () => {
    const { doc } = setupDom(`
      <div id="container">
        <textarea id="bio">Private medical note</textarea>
        <select id="account">
          <option value="acct-1" selected>Checking 9999-1</option>
          <option value="acct-2">Savings 8888-2</option>
        </select>
        <div id="editor" contenteditable="true">Draft secret contract text</div>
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

  it('strips scripts, styles, comments, and sanitizes data:, mailto:, tel:, and href/src query strings before truncating', () => {
    const { doc } = setupDom(`
      <div id="rich">
        <!-- internal server comment -->
        <script>window.__NEXT_DATA__ = { secret: "leaked-token" };</script>
        <style>.hidden { color: red; }</style>
        <img src="data:image/png;base64,AAAASECRETBASE64DATA" alt="Avatar" />
        <a href="https://beta.example.com/invite?token=secret-invite#hash">Invite</a>
        <a href="mailto:private@example.com">Email</a>
        <a href="tel:+5511999999999">Call</a>
        <p data-spotnote-mask>${'SENSITIVE-PII-'.repeat(50)}</p>
        <p>Visible label</p>
      </div>
    `);

    const rich = must(doc.getElementById('rich'));
    const text = extractMaskedElementText(rich, 80);
    const html = extractMaskedHtmlExcerpt(rich, 400);

    assert.ok(!text.includes('leaked-token'), text);
    assert.ok(!text.includes('SENSITIVE-PII'), text);
    assert.ok(text.includes('Visible label'), text);

    assert.ok(!html.includes('leaked-token'), html);
    assert.ok(!html.includes('internal server comment'), html);
    assert.ok(!html.includes('AAAASECRETBASE64DATA'), html);
    assert.ok(!html.includes('secret-invite'), html);
    assert.ok(!html.includes('#hash'), html);
    assert.ok(!html.includes('private@example.com'), html);
    assert.ok(!html.includes('+5511999999999'), html);
    assert.ok(!html.includes('SENSITIVE-PII'), html);
    assert.ok(html.includes(`data:${REDACTED_PLACEHOLDER}`), html);
    assert.ok(html.includes(`mailto:${REDACTED_PLACEHOLDER}`), html);
    assert.ok(html.includes(`tel:${REDACTED_PLACEHOLDER}`), html);
    assert.ok(html.includes('href="https://beta.example.com/invite"'), html);
    assert.ok(html.length <= 400, `Expected html length <= 400, got ${html.length}`);
  });
});
