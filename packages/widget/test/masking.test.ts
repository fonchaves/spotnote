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

  it('masks elements with [data-spotnote-mask] and any nested descendants inside it', () => {
    const { doc } = setupDom(`
      <div id="card">
        <h2>Customer summary</h2>
        <div data-spotnote-mask title="Secret tooltip" aria-label="CPF 123.456.789-00">
          <span id="nested-pii" data-secret="top-secret">John Doe — 123.456.789-00</span>
        </div>
      </div>
    `);

    const nested = must(doc.getElementById('nested-pii'));
    assert.equal(extractMaskedElementText(nested), REDACTED_PLACEHOLDER);
    const nestedHtml = extractMaskedHtmlExcerpt(nested);
    assert.ok(!nestedHtml.includes('John Doe'), nestedHtml);
    assert.ok(!nestedHtml.includes('123.456.789-00'), nestedHtml);
    assert.ok(!nestedHtml.includes('top-secret'), nestedHtml);
    assert.ok(nestedHtml.includes(REDACTED_PLACEHOLDER), nestedHtml);

    const card = must(doc.getElementById('card'));
    const cardText = extractMaskedElementText(card);
    const cardHtml = extractMaskedHtmlExcerpt(card);
    assert.ok(cardText.includes('Customer summary'), cardText);
    assert.ok(!cardText.includes('John Doe'), cardText);
    assert.ok(!cardHtml.includes('Secret tooltip'), cardHtml);
    assert.ok(!cardHtml.includes('123.456.789-00'), cardHtml);
  });

  it('strips scripts, styles, comments, and redacts data: URIs before truncating', () => {
    const { doc } = setupDom(`
      <div id="rich">
        <!-- internal server comment -->
        <script>window.__NEXT_DATA__ = { secret: "leaked-token" };</script>
        <style>.hidden { color: red; }</style>
        <img src="data:image/png;base64,AAAASECRETBASE64DATA" alt="Avatar" />
        <p data-spotnote-mask>${'SENSITIVE-PII-'.repeat(50)}</p>
        <p>Visible label</p>
      </div>
    `);

    const rich = must(doc.getElementById('rich'));
    const text = extractMaskedElementText(rich, 60);
    const html = extractMaskedHtmlExcerpt(rich, 180);

    assert.ok(!text.includes('leaked-token'), text);
    assert.ok(!text.includes('SENSITIVE-PII'), text);
    assert.ok(text.includes('Visible label'), text);

    assert.ok(!html.includes('leaked-token'), html);
    assert.ok(!html.includes('internal server comment'), html);
    assert.ok(!html.includes('AAAASECRETBASE64DATA'), html);
    assert.ok(!html.includes('SENSITIVE-PII'), html);
    assert.ok(html.includes(`data:${REDACTED_PLACEHOLDER}`), html);
    assert.ok(html.length <= 180, `Expected html length <= 180, got ${html.length}`);
  });
});
