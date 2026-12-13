import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { Window as HappyWindow } from 'happy-dom';
import type { SpotnoteWidget } from '../src/widget/spotnote-widget.js';
import type { SpotnoteBatchRequest } from '../src/widget/types.js';

type GlobalDomSnapshot = {
  window: unknown;
  document: unknown;
  HTMLElement: unknown;
  Node: unknown;
  Element: unknown;
  CustomEvent: unknown;
  customElements: unknown;
  localStorage: unknown;
};

function installHappyDom(url = 'https://beta.example.com/dashboard') {
  const win = new HappyWindow({ url, width: 1280, height: 800 });
  const prev: GlobalDomSnapshot = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    Node: globalThis.Node,
    Element: globalThis.Element,
    CustomEvent: globalThis.CustomEvent,
    customElements: globalThis.customElements,
    localStorage: globalThis.localStorage,
  };

  Object.assign(globalThis, {
    window: win,
    document: win.document,
    HTMLElement: win.HTMLElement,
    Node: win.Node,
    Element: win.Element,
    CustomEvent: win.CustomEvent,
    customElements: win.customElements,
    localStorage: win.localStorage,
  });

  return {
    win,
    restore() {
      Object.assign(globalThis, prev);
      void win.happyDOM.close();
    },
  };
}

function mockRect(
  win: HappyWindow,
  el: Element,
  rect = { x: 100, y: 200, width: 120, height: 40 },
) {
  el.getBoundingClientRect = () =>
    new win.DOMRect(rect.x, rect.y, rect.width, rect.height) as unknown as DOMRect;
}

describe('<spotnote-widget> lifecycle, inspect mode, persistence, and retry', () => {
  let domEnv: ReturnType<typeof installHappyDom>;

  beforeEach(() => {
    domEnv = installHappyDom();
  });

  afterEach(() => {
    domEnv.restore();
  });

  async function createWidget(attrs: Record<string, string> = {}): Promise<SpotnoteWidget> {
    // Dynamically import after happy-dom globals are installed so SpotnoteWidget extends happy-dom's HTMLElement.
    const mod = (await import(
      `../src/widget/spotnote-widget.js?t=${Date.now()}-${Math.random()}`
    )) as typeof import('../src/widget/spotnote-widget.js');
    const tagName = `spotnote-widget-test-${Math.random().toString(36).slice(2, 8)}`;
    mod.registerSpotnoteWidget(tagName);
    const rawEl = domEnv.win.document.createElement(tagName);
    for (const [k, v] of Object.entries(attrs)) {
      rawEl.setAttribute(k, v);
    }
    domEnv.win.document.body.appendChild(rawEl);
    return rawEl as unknown as SpotnoteWidget;
  }

  it('intercepts element click in inspect mode, creates/edits/removes notes, and renders anchor pins', async () => {
    domEnv.win.document.body.innerHTML = `
      <main>
        <button id="host-btn" data-testid="primary-cta">Save changes</button>
      </main>
    `;
    const hostBtn = domEnv.win.document.getElementById('host-btn') as unknown as Element | null;
    assert.ok(hostBtn);
    mockRect(domEnv.win, hostBtn);

    let hostClickCount = 0;
    hostBtn.addEventListener('click', () => {
      hostClickCount += 1;
    });

    const widget = await createWidget({
      endpoint: '/api/spotnote',
      build: 'build-123',
      locale: 'en',
    });

    const shadow = widget.shadowRoot;
    assert.ok(shadow, 'Widget must render inside Shadow DOM');

    // Enter inspect mode and click the host button
    widget.enterInspectMode();
    assert.equal(widget.isInspecting, true);

    hostBtn.dispatchEvent(
      new domEnv.win.MouseEvent('click', { bubbles: true, cancelable: true }) as unknown as Event,
    );

    assert.equal(hostClickCount, 0, 'Inspect mode must suppress host click handlers');
    assert.equal(widget.isInspecting, false, 'Picking an element exits inspect mode');

    // Fill composer textarea and submit
    const composer = shadow.querySelector('form.sn-composer') as HTMLFormElement | null;
    assert.ok(composer);
    assert.equal(composer.getAttribute('data-open'), 'true');
    const textarea = composer.querySelector('textarea') as HTMLTextAreaElement | null;
    assert.ok(textarea);
    textarea.value = 'Button contrast is too low.';
    textarea.dispatchEvent(new domEnv.win.Event('input') as unknown as Event);
    composer.dispatchEvent(
      new domEnv.win.Event('submit', { bubbles: true, cancelable: true }) as unknown as Event,
    );

    assert.equal(widget.notes.length, 1);
    const firstNote = widget.notes[0];
    assert.ok(firstNote);
    assert.equal(firstNote.text, 'Button contrast is too low.');
    assert.equal(firstNote.context.selector, '[data-testid="primary-cta"]');

    // Pin should be rendered and anchored to the element
    const pins = shadow.querySelectorAll('.sn-pin');
    assert.equal(pins.length, 1);
    assert.equal(pins[0]?.textContent, '1');

    // Edit note
    assert.equal(widget.updateNote(firstNote.id, 'Updated contrast feedback.'), true);
    assert.equal(widget.notes[0]?.text, 'Updated contrast feedback.');

    // Remove note
    assert.equal(widget.removeNote(firstNote.id), true);
    assert.equal(widget.notes.length, 0);
    assert.equal(shadow.querySelectorAll('.sn-pin').length, 0);
  });

  it('persists batch to localStorage on failure, restores on reload, and clears after successful retry', async () => {
    domEnv.win.document.body.innerHTML = `<button data-testid="help-btn">Help</button>`;
    const helpBtn = domEnv.win.document.querySelector(
      '[data-testid="help-btn"]',
    ) as unknown as Element | null;
    assert.ok(helpBtn);
    mockRect(domEnv.win, helpBtn);

    const storageKey = 'spotnote:test-retry';
    const widget = await createWidget({
      endpoint: '/api/spotnote',
      build: 'v1.2.3',
      'storage-key': storageKey,
      locale: 'pt-BR',
    });

    widget.addNoteForElement(helpBtn, 'O botão de ajuda está cortado.');

    // Normal unsubmitted notes should NOT be stored as drafts before a failure
    assert.equal(domEnv.win.localStorage.getItem(storageKey), null);

    // First send fails with 502 UPSTREAM_ERROR
    const sentPayloads: SpotnoteBatchRequest[] = [];
    const errorEvents: unknown[] = [];
    widget.addEventListener('spotnote:error', (event: Event) => {
      errorEvents.push((event as CustomEvent).detail);
    });
    widget.fetchImpl = async (_url: string | URL | Request, init?: RequestInit) => {
      sentPayloads.push(JSON.parse(String(init?.body)) as SpotnoteBatchRequest);
      return new Response(
        JSON.stringify({ error: { code: 'UPSTREAM_ERROR', message: 'Upstream failed' } }),
        { status: 502, headers: { 'content-type': 'application/json' } },
      );
    };

    const firstAttempt = await widget.sendBatch();
    assert.equal(firstAttempt, false);
    assert.equal(widget.notes.length, 1, 'Notes remain visible after failure');
    assert.equal(errorEvents.length, 1);
    assert.equal(sentPayloads[0]?.build, 'v1.2.3');

    const storedRaw = domEnv.win.localStorage.getItem(storageKey);
    assert.ok(storedRaw, 'Failed batch must be saved in localStorage');
    const errorBox = widget.shadowRoot?.querySelector('.sn-error-box');
    assert.ok(errorBox);
    assert.equal(errorBox.getAttribute('data-open'), 'true');
    assert.ok(errorBox.textContent?.includes('Falha ao encaminhar'), errorBox.textContent ?? '');

    // Simulate reload: remove old widget and mount a fresh one with the same storage key
    widget.remove();
    const restoredWidget = await createWidget({
      endpoint: '/api/spotnote',
      build: 'v1.2.3',
      'storage-key': storageKey,
      locale: 'pt-BR',
    });

    assert.equal(restoredWidget.notes.length, 1, 'Failed batch must restore on remount');
    assert.equal(restoredWidget.notes[0]?.text, 'O botão de ajuda está cortado.');
    assert.equal(
      restoredWidget.shadowRoot?.querySelector('.sn-error-box')?.getAttribute('data-open'),
      'true',
    );

    // Retry succeeds -> clears notes and localStorage
    const sentEvents: unknown[] = [];
    restoredWidget.addEventListener('spotnote:sent', (event: Event) => {
      sentEvents.push((event as CustomEvent).detail);
    });
    restoredWidget.fetchImpl = async () =>
      new Response(JSON.stringify({ ok: true, batchId: 'b-1', noteCount: 1 }), {
        status: 202,
        headers: { 'content-type': 'application/json' },
      });

    const retryAttempt = await restoredWidget.sendBatch();
    assert.equal(retryAttempt, true);
    assert.equal(restoredWidget.notes.length, 0);
    assert.equal(domEnv.win.localStorage.getItem(storageKey), null);
    assert.equal(sentEvents.length, 1);
  });

  it('supports custom label overrides, Escape cancel, and UI edit/remove controls', async () => {
    domEnv.win.document.body.innerHTML = `<button data-testid="nav-btn">Home</button>`;
    const navBtn = domEnv.win.document.querySelector(
      '[data-testid="nav-btn"]',
    ) as unknown as Element | null;
    assert.ok(navBtn);
    mockRect(domEnv.win, navBtn);

    const widget = await createWidget({ endpoint: '/api/spotnote', locale: 'en' });
    widget.labels = { inspectButton: 'Leave Feedback' };
    const shadow = widget.shadowRoot;
    assert.ok(shadow);

    const inspectBtn = shadow.querySelector('[data-spotnote-action="inspect"]');
    assert.ok(inspectBtn);
    assert.equal(inspectBtn.textContent, 'Leave Feedback');

    // Enter inspect mode and cancel with Escape
    widget.enterInspectMode();
    assert.equal(widget.isInspecting, true);
    domEnv.win.dispatchEvent(
      new domEnv.win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
    assert.equal(widget.isInspecting, false);

    // Add note, edit via Shadow DOM UI, then remove via Shadow DOM UI
    widget.addNoteForElement(navBtn, 'Initial note');
    const editBtn = shadow.querySelector(
      '[data-spotnote-action="edit-note"]',
    ) as HTMLButtonElement | null;
    assert.ok(editBtn);
    editBtn.click();

    const editTextarea = shadow.querySelector(
      '.sn-note-card textarea',
    ) as HTMLTextAreaElement | null;
    assert.ok(editTextarea);
    editTextarea.value = 'Edited via UI';
    editTextarea.dispatchEvent(new domEnv.win.Event('input') as unknown as Event);

    const saveEditBtn = shadow.querySelector(
      '.sn-note-card .sn-btn-primary',
    ) as HTMLButtonElement | null;
    assert.ok(saveEditBtn);
    saveEditBtn.click();
    assert.equal(widget.notes[0]?.text, 'Edited via UI');

    const removeBtn = shadow.querySelector(
      '[data-spotnote-action="remove-note"]',
    ) as HTMLButtonElement | null;
    assert.ok(removeBtn);
    removeBtn.click();
    assert.equal(widget.notes.length, 0);
  });

  it('strips query and fragment by default and supports allowed-query-params allowlisting', async () => {
    domEnv.restore();
    domEnv = installHappyDom(
      'https://beta.example.com/reset?token=secret-reset&tab=security&email=user@example.com#access_token=abc',
    );
    domEnv.win.document.body.innerHTML = `<button data-testid="reset-btn">Reset</button>`;
    const resetBtn = domEnv.win.document.querySelector(
      '[data-testid="reset-btn"]',
    ) as unknown as Element | null;
    assert.ok(resetBtn);
    mockRect(domEnv.win, resetBtn);

    // Default widget drops query parameters and fragment completely
    const defaultWidget = await createWidget({ endpoint: '/api/spotnote', locale: 'en' });
    const defaultNote = defaultWidget.addNoteForElement(resetBtn, 'Check spacing.');
    assert.equal(defaultNote.context.url, 'https://beta.example.com/reset');
    assert.equal(defaultNote.context.route, '/reset');
    defaultWidget.remove();

    // Attribute allowlist retains only listed query param names and drops secrets/fragment
    const allowlistWidget = await createWidget({
      endpoint: '/api/spotnote',
      locale: 'en',
      'allowed-query-params': 'tab, view',
    });
    const attrNote = allowlistWidget.addNoteForElement(resetBtn, 'Tab alignment issue.');
    assert.equal(attrNote.context.url, 'https://beta.example.com/reset?tab=security');
    assert.equal(attrNote.context.route, '/reset?tab=security');
    assert.equal(allowlistWidget.shadowRoot?.querySelectorAll('.sn-pin').length, 1);

    // Property override takes precedence and clears allowlist when set to []
    allowlistWidget.allowedQueryParams = [];
    const clearedNote = allowlistWidget.addNoteForElement(resetBtn, 'Without query params.');
    assert.equal(clearedNote.context.url, 'https://beta.example.com/reset');
    assert.equal(clearedNote.context.route, '/reset');
  });

  it('registers custom tag names safely even after default spotnote-widget registration', async () => {
    const mod = (await import(
      `../src/widget/spotnote-widget.js?t=custom-tags-${Date.now()}`
    )) as typeof import('../src/widget/spotnote-widget.js');

    const defaultCtor = mod.registerSpotnoteWidget();
    const secondCtor = mod.registerSpotnoteWidget('custom-spotnote');
    const thirdCtor = mod.registerSpotnoteWidget('another-spotnote');
    const idempotentCtor = mod.registerSpotnoteWidget('custom-spotnote');

    assert.equal(defaultCtor, mod.SpotnoteWidget);
    assert.ok(secondCtor);
    assert.ok(thirdCtor);
    assert.notEqual(secondCtor, defaultCtor);
    assert.notEqual(thirdCtor, secondCtor);
    assert.equal(idempotentCtor, secondCtor);

    const customEl = domEnv.win.document.createElement('custom-spotnote');
    domEnv.win.document.body.appendChild(customEl);
    assert.ok((customEl as unknown) instanceof mod.SpotnoteWidget);
    assert.ok(customEl.shadowRoot);
  });

  it('does not reuse cached anchor elements across SPA route transitions', async () => {
    domEnv.win.document.body.innerHTML = `<button data-testid="shared-nav">Nav</button>`;
    const sharedNav = domEnv.win.document.querySelector(
      '[data-testid="shared-nav"]',
    ) as unknown as Element | null;
    assert.ok(sharedNav);
    mockRect(domEnv.win, sharedNav);

    const widget = await createWidget({ endpoint: '/api/spotnote', locale: 'en' });
    widget.addNoteForElement(sharedNav, 'Persistent nav issue on dashboard.');

    const shadow = widget.shadowRoot;
    assert.ok(shadow);
    assert.equal(shadow.querySelectorAll('.sn-pin').length, 1);
    assert.equal(
      shadow.querySelectorAll('.sn-note-card .sn-note-actions button').length,
      3,
      'Locate, Edit, and Remove buttons are shown on the matching route',
    );

    // Simulate SPA route transition via history.pushState while sharedNav remains connected in the DOM
    // without any scroll, resize, or explicit widget interaction
    domEnv.win.history.pushState({}, '', '/settings');

    assert.equal(
      shadow.querySelectorAll('.sn-pin').length,
      0,
      'Note from /dashboard must not render a pin on /settings even if anchor is still connected',
    );
    assert.equal(
      shadow.querySelectorAll('.sn-note-card .sn-note-actions button').length,
      2,
      'Locate button must not be shown on a different route',
    );

    // Navigating back to the note route automatically restores pin and Locate button
    domEnv.win.history.pushState({}, '', '/dashboard');

    assert.equal(shadow.querySelectorAll('.sn-pin').length, 1);
    assert.equal(shadow.querySelectorAll('.sn-note-card .sn-note-actions button').length, 3);

    // Navigating to a route whose anchor mounts after pushState() returns refreshes on the next frame
    domEnv.win.history.pushState({}, '', '/settings');
    const settingsBtn = domEnv.win.document.createElement('button');
    settingsBtn.setAttribute('data-testid', 'settings-save');
    settingsBtn.textContent = 'Save settings';
    mockRect(domEnv.win, settingsBtn as unknown as Element);
    domEnv.win.document.body.appendChild(settingsBtn);
    widget.addNoteForElement(settingsBtn as unknown as Element, 'Settings note.');

    // Leave /settings, remove settingsBtn, then return via pushState and mount settingsBtn afterward
    domEnv.win.history.pushState({}, '', '/dashboard');
    settingsBtn.remove();
    assert.equal(shadow.querySelectorAll('.sn-pin').length, 1);

    domEnv.win.history.pushState({}, '', '/settings');
    assert.equal(shadow.querySelectorAll('.sn-pin').length, 0);
    const remountedSettingsBtn = domEnv.win.document.createElement('button');
    remountedSettingsBtn.setAttribute('data-testid', 'settings-save');
    remountedSettingsBtn.textContent = 'Save settings';
    mockRect(domEnv.win, remountedSettingsBtn as unknown as Element);
    domEnv.win.document.body.appendChild(remountedSettingsBtn);

    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(shadow.querySelectorAll('.sn-pin').length, 1);
  });

  it('disables note editing and removal while sendBatch() is in flight, preserves unsaved edit drafts, and keeps batch on failure for retry', async () => {
    domEnv.win.document.body.innerHTML = `
      <button data-testid="save-btn">Save</button>
      <button data-testid="other-btn">Other</button>
    `;
    const saveBtn = domEnv.win.document.querySelector(
      '[data-testid="save-btn"]',
    ) as unknown as Element | null;
    const otherBtn = domEnv.win.document.querySelector(
      '[data-testid="other-btn"]',
    ) as unknown as Element | null;
    assert.ok(saveBtn);
    assert.ok(otherBtn);
    mockRect(domEnv.win, saveBtn);
    mockRect(domEnv.win, otherBtn);

    const storageKey = 'spotnote:test-in-flight-edit';
    const widget = await createWidget({
      endpoint: '/api/spotnote',
      'storage-key': storageKey,
      locale: 'en',
    });
    const note = widget.addNoteForElement(saveBtn, 'Original note text.');
    const otherNote = widget.addNoteForElement(otherBtn, 'Second note text.');
    const shadow = widget.shadowRoot;
    assert.ok(shadow);

    // Enter inline edit mode on the first note and type an unsaved draft before triggering sendBatch()
    const editBtnBefore = shadow.querySelector(
      '[data-spotnote-action="edit-note"]',
    ) as HTMLButtonElement | null;
    assert.ok(editBtnBefore);
    editBtnBefore.click();
    const editTextareaBefore = shadow.querySelector(
      '.sn-note-card textarea',
    ) as HTMLTextAreaElement | null;
    assert.ok(editTextareaBefore);
    editTextareaBefore.value = 'Unsaved draft edit.';
    editTextareaBefore.dispatchEvent(new domEnv.win.Event('input') as unknown as Event);

    let resolveFetch!: (res: Response) => void;
    widget.fetchImpl = () =>
      new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      });

    const sendPromise = widget.sendBatch();

    // While in flight: inline edit controls are disabled with the draft preserved,
    // non-editing note action buttons are disabled, and programmatic edits/removals are rejected
    const editTextareaDuring = shadow.querySelector(
      '.sn-note-card textarea',
    ) as HTMLTextAreaElement | null;
    const saveEditDuring = shadow.querySelector(
      '.sn-note-card .sn-btn-primary',
    ) as HTMLButtonElement | null;
    const cancelEditDuring = shadow.querySelector(
      '.sn-note-card .sn-note-actions button:last-child',
    ) as HTMLButtonElement | null;
    assert.ok(editTextareaDuring);
    assert.equal(editTextareaDuring.value, 'Unsaved draft edit.');
    assert.equal(editTextareaDuring.disabled, true);
    assert.equal(saveEditDuring?.disabled, true);
    assert.equal(cancelEditDuring?.disabled, true);

    const editBtnDuring = shadow.querySelector(
      '[data-spotnote-action="edit-note"]',
    ) as HTMLButtonElement | null;
    const removeBtnDuring = shadow.querySelector(
      '[data-spotnote-action="remove-note"]',
    ) as HTMLButtonElement | null;
    assert.equal(editBtnDuring?.disabled, true);
    assert.equal(removeBtnDuring?.disabled, true);
    assert.equal(widget.updateNote(note.id, 'Edited while sending'), false);
    assert.equal(widget.removeNote(otherNote.id), false);
    assert.equal(widget.notes[0]?.text, 'Original note text.');

    // Simulate failed response: batch and unsaved draft are preserved and controls are re-enabled
    resolveFetch(
      new Response(JSON.stringify({ error: { code: 'UPSTREAM_ERROR' } }), {
        status: 502,
        headers: { 'content-type': 'application/json' },
      }),
    );
    const firstResult = await sendPromise;
    assert.equal(firstResult, false);
    assert.equal(widget.notes.length, 2);
    assert.equal(widget.notes[0]?.text, 'Original note text.');
    assert.ok(domEnv.win.localStorage.getItem(storageKey));

    const editTextareaAfter = shadow.querySelector(
      '.sn-note-card textarea',
    ) as HTMLTextAreaElement | null;
    const saveEditAfter = shadow.querySelector(
      '.sn-note-card .sn-btn-primary',
    ) as HTMLButtonElement | null;
    assert.ok(editTextareaAfter);
    assert.equal(editTextareaAfter.value, 'Unsaved draft edit.');
    assert.equal(editTextareaAfter.disabled, false);
    assert.equal(saveEditAfter?.disabled, false);

    // User can save the preserved draft and retry successfully after failure
    saveEditAfter?.click();
    assert.equal(widget.notes[0]?.text, 'Unsaved draft edit.');

    const sentPayloads: SpotnoteBatchRequest[] = [];
    widget.fetchImpl = async (_url: string | URL | Request, init?: RequestInit) => {
      sentPayloads.push(JSON.parse(String(init?.body)) as SpotnoteBatchRequest);
      return new Response(JSON.stringify({ ok: true, batchId: 'b-retry', noteCount: 2 }), {
        status: 202,
        headers: { 'content-type': 'application/json' },
      });
    };

    const retryResult = await widget.sendBatch();
    assert.equal(retryResult, true);
    assert.equal(sentPayloads[0]?.notes[0]?.text, 'Unsaved draft edit.');
    assert.equal(widget.notes.length, 0);
    assert.equal(domEnv.win.localStorage.getItem(storageKey), null);
  });

  it('shares a reference-counted history patch across instances regardless of removal order', async () => {
    const mod = (await import(
      `../src/widget/spotnote-widget.js?t=${Date.now()}-${Math.random()}`
    )) as typeof import('../src/widget/spotnote-widget.js');
    const tagName = `spotnote-widget-shared-${Math.random().toString(36).slice(2, 8)}`;
    mod.registerSpotnoteWidget(tagName);

    domEnv.win.document.body.innerHTML = `<button data-testid="shared-btn">Btn</button>`;
    const btn = domEnv.win.document.querySelector(
      '[data-testid="shared-btn"]',
    ) as unknown as Element | null;
    assert.ok(btn);
    mockRect(domEnv.win, btn);

    const origPushState = domEnv.win.history.pushState;
    const origReplaceState = domEnv.win.history.replaceState;

    const createFromSameMod = () => {
      const rawEl = domEnv.win.document.createElement(tagName);
      rawEl.setAttribute('endpoint', '/api/spotnote');
      rawEl.setAttribute('locale', 'en');
      domEnv.win.document.body.appendChild(rawEl);
      return rawEl as unknown as SpotnoteWidget;
    };

    const countRenderCalls = (widget: SpotnoteWidget) => {
      const internal = widget as unknown as { renderAll: () => void };
      const origRenderAll = internal.renderAll.bind(widget);
      let calls = 0;
      internal.renderAll = () => {
        calls += 1;
        origRenderAll();
      };
      return () => calls;
    };

    // Case 1: first instance removed before second
    const w1 = createFromSameMod();
    const w2 = createFromSameMod();
    w1.addNoteForElement(btn, 'Note 1');
    w2.addNoteForElement(btn, 'Note 2');

    assert.notEqual(domEnv.win.history.pushState, origPushState);
    assert.notEqual(domEnv.win.history.replaceState, origReplaceState);

    const getW1Calls = countRenderCalls(w1);
    const getW2Calls = countRenderCalls(w2);

    domEnv.win.history.pushState({}, '', '/route-a');
    assert.equal(getW1Calls(), 1, 'w1 listener called once per pushState');
    assert.equal(getW2Calls(), 1, 'w2 listener called once per pushState');
    assert.equal(w1.shadowRoot?.querySelectorAll('.sn-pin').length, 0);
    assert.equal(w2.shadowRoot?.querySelectorAll('.sn-pin').length, 0);

    // Remove w1 first; w2 must keep receiving history updates and originals must not be restored yet
    (w1 as unknown as HTMLElement).remove();
    assert.notEqual(domEnv.win.history.pushState, origPushState);
    assert.notEqual(domEnv.win.history.replaceState, origReplaceState);

    domEnv.win.history.replaceState({}, '', '/dashboard');
    assert.equal(getW1Calls(), 1, 'removed w1 must not be notified');
    assert.equal(getW2Calls(), 2, 'w2 listener called once per replaceState');
    assert.equal(w2.shadowRoot?.querySelectorAll('.sn-pin').length, 1);

    // Remove w2 (last instance); originals must be restored
    (w2 as unknown as HTMLElement).remove();
    assert.equal(domEnv.win.history.pushState, origPushState);
    assert.equal(domEnv.win.history.replaceState, origReplaceState);

    domEnv.win.history.pushState({}, '', '/route-b');
    assert.equal(getW1Calls(), 1);
    assert.equal(getW2Calls(), 2);

    // Case 2: second instance removed before first
    domEnv.win.history.replaceState({}, '', '/dashboard');
    const w3 = createFromSameMod();
    const w4 = createFromSameMod();
    const getW3Calls = countRenderCalls(w3);
    const getW4Calls = countRenderCalls(w4);

    (w4 as unknown as HTMLElement).remove();
    assert.notEqual(domEnv.win.history.pushState, origPushState);

    domEnv.win.history.pushState({}, '', '/route-c');
    assert.equal(getW3Calls(), 1);
    assert.equal(getW4Calls(), 0);

    (w3 as unknown as HTMLElement).remove();
    assert.equal(domEnv.win.history.pushState, origPushState);
    assert.equal(domEnv.win.history.replaceState, origReplaceState);
  });

  it('leaves third-party history wrappers intact on disconnect and acts as a no-op pass-through', async () => {
    const mod = (await import(
      `../src/widget/spotnote-widget.js?t=${Date.now()}-${Math.random()}`
    )) as typeof import('../src/widget/spotnote-widget.js');
    const tagName = `spotnote-widget-thirdparty-${Math.random().toString(36).slice(2, 8)}`;
    mod.registerSpotnoteWidget(tagName);

    const rawWidget = domEnv.win.document.createElement(tagName);
    rawWidget.setAttribute('endpoint', '/api/spotnote');
    rawWidget.setAttribute('locale', 'en');
    domEnv.win.document.body.appendChild(rawWidget);
    const widget = rawWidget as unknown as SpotnoteWidget;

    const internal = widget as unknown as { renderAll: () => void };
    const origRenderAll = internal.renderAll.bind(widget);
    let widgetRenderCalls = 0;
    internal.renderAll = () => {
      widgetRenderCalls += 1;
      origRenderAll();
    };

    const ourPush = domEnv.win.history.pushState;
    const ourReplace = domEnv.win.history.replaceState;

    let thirdPartyPushCalls = 0;
    const thirdPartyPush: History['pushState'] = (...args) => {
      thirdPartyPushCalls += 1;
      return Reflect.apply(ourPush, domEnv.win.history, args);
    };
    let thirdPartyReplaceCalls = 0;
    const thirdPartyReplace: History['replaceState'] = (...args) => {
      thirdPartyReplaceCalls += 1;
      return Reflect.apply(ourReplace, domEnv.win.history, args);
    };

    domEnv.win.history.pushState = thirdPartyPush;
    domEnv.win.history.replaceState = thirdPartyReplace;

    // Disconnecting the last widget must not clobber the third-party wrappers
    (widget as unknown as HTMLElement).remove();
    assert.equal(domEnv.win.history.pushState, thirdPartyPush);
    assert.equal(domEnv.win.history.replaceState, thirdPartyReplace);

    domEnv.win.history.pushState({}, '', '/third-party-push');
    assert.equal(thirdPartyPushCalls, 1);
    assert.equal(domEnv.win.location.pathname, '/third-party-push');
    assert.equal(widgetRenderCalls, 0);

    domEnv.win.history.replaceState({}, '', '/third-party-replace');
    assert.equal(thirdPartyReplaceCalls, 1);
    assert.equal(domEnv.win.location.pathname, '/third-party-replace');
    assert.equal(widgetRenderCalls, 0);

    // If the third-party later restores the pre-widget methods, a newly connected widget must re-wrap them
    const preThirdPartyPush = domEnv.win.history.pushState;
    const restoredOrigPush: History['pushState'] = (...args) => {
      return Reflect.apply(ourPush, domEnv.win.history, args);
    };
    assert.notEqual(preThirdPartyPush, restoredOrigPush);
    domEnv.win.history.pushState = restoredOrigPush;

    const rawWidget2 = domEnv.win.document.createElement(tagName);
    rawWidget2.setAttribute('endpoint', '/api/spotnote');
    rawWidget2.setAttribute('locale', 'en');
    domEnv.win.document.body.appendChild(rawWidget2);
    const widget2 = rawWidget2 as unknown as SpotnoteWidget;

    const internal2 = widget2 as unknown as { renderAll: () => void };
    const origRenderAll2 = internal2.renderAll.bind(widget2);
    let widget2RenderCalls = 0;
    internal2.renderAll = () => {
      widget2RenderCalls += 1;
      origRenderAll2();
    };

    domEnv.win.history.pushState({}, '', '/after-restore');
    assert.equal(widget2RenderCalls, 1);
    (rawWidget2 as unknown as HTMLElement).remove();
    assert.equal(domEnv.win.history.pushState, restoredOrigPush);
  });

  it('status-gates mounting when base-path is used without explicit endpoint', async () => {
    const mod = (await import(
      `../src/widget/spotnote-widget.js?t=base-path-${Date.now()}-${Math.random()}`
    )) as typeof import('../src/widget/spotnote-widget.js');
    const tagName = `spotnote-widget-gate-${Math.random().toString(36).slice(2, 8)}`;
    mod.registerSpotnoteWidget(tagName);

    // 1. Disabled user: no shadow DOM mounted and no visible UI
    const rawDisabledEl = domEnv.win.document.createElement(tagName);
    const disabledEl = rawDisabledEl as unknown as SpotnoteWidget;
    const statusUrls: string[] = [];
    disabledEl.fetchImpl = async (input) => {
      statusUrls.push(String(input));
      return new Response(JSON.stringify({ enabled: false }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    rawDisabledEl.setAttribute('base-path', '/api/spotnote');
    domEnv.win.document.body.appendChild(rawDisabledEl);
    await new Promise((r) => setTimeout(r, 20));

    assert.deepEqual(statusUrls, ['/api/spotnote/status']);
    assert.equal(disabledEl.shadowRoot, null, 'Non-enabled user must not mount shadow DOM');
    disabledEl.enterInspectMode();
    assert.equal(disabledEl.isInspecting, false);
    rawDisabledEl.remove();

    // 2. Enabled user: mounts shadow DOM and targets <base-path>/notes
    const rawEnabledEl = domEnv.win.document.createElement(tagName);
    const enabledEl = rawEnabledEl as unknown as SpotnoteWidget;
    enabledEl.fetchImpl = async (input) => {
      const url = String(input);
      if (url === '/api/spotnote/status') {
        return new Response(JSON.stringify({ enabled: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ok: true, batchId: 'b-1', noteCount: 1 }), {
        status: 202,
        headers: { 'content-type': 'application/json' },
      });
    };
    rawEnabledEl.setAttribute('base-path', '/api/spotnote');
    domEnv.win.document.body.appendChild(rawEnabledEl);
    await new Promise((r) => setTimeout(r, 20));

    assert.ok(enabledEl.shadowRoot, 'Enabled user must mount shadow DOM');
    assert.equal(enabledEl.endpoint, '/api/spotnote/notes');
    rawEnabledEl.remove();

    // 3. Failed batches are isolated per user subject and cleared when a user is signed out/disabled
    domEnv.win.document.body.innerHTML = '<button id="shared-btn">Save</button>';
    const sharedBtn = domEnv.win.document.getElementById('shared-btn') as unknown as Element;
    mockRect(domEnv.win, sharedBtn);

    const userAEl = domEnv.win.document.createElement(tagName);
    const userAWidget = userAEl as unknown as SpotnoteWidget;
    userAWidget.fetchImpl = async (input) => {
      if (String(input) === '/api/spotnote/status') {
        return new Response(JSON.stringify({ enabled: true, subject: 'subj_user_a' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ error: { code: 'UPSTREAM_ERROR', message: 'fail' } }), {
        status: 502,
        headers: { 'content-type': 'application/json' },
      });
    };
    userAEl.setAttribute('base-path', '/api/spotnote');
    domEnv.win.document.body.appendChild(userAEl);
    await new Promise((r) => setTimeout(r, 20));

    userAWidget.addNoteForElement(sharedBtn, 'User A private draft');
    assert.equal(await userAWidget.sendBatch(), false);
    assert.ok(domEnv.win.localStorage.getItem('spotnote:failed-batch:subj_user_a'));
    userAEl.remove();

    // User B with a different subject must NOT restore User A's failed batch
    const userBEl = domEnv.win.document.createElement(tagName);
    const userBWidget = userBEl as unknown as SpotnoteWidget;
    userBWidget.fetchImpl = async () =>
      new Response(JSON.stringify({ enabled: true, subject: 'subj_user_b' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    userBEl.setAttribute('base-path', '/api/spotnote');
    domEnv.win.document.body.appendChild(userBEl);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(userBWidget.notes.length, 0, 'User B must not see User A failed notes');
    userBEl.remove();

    // Signed-out / disabled status clears stored failed batches
    const signedOutEl = domEnv.win.document.createElement(tagName);
    const signedOutWidget = signedOutEl as unknown as SpotnoteWidget;
    signedOutWidget.fetchImpl = async () =>
      new Response(JSON.stringify({ enabled: false }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    signedOutEl.setAttribute('base-path', '/api/spotnote');
    domEnv.win.document.body.appendChild(signedOutEl);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(domEnv.win.localStorage.getItem('spotnote:failed-batch:subj_user_a'), null);
    signedOutEl.remove();
  });

  it('applies widget styles via a shared adoptedStyleSheets CSSStyleSheet without injecting <style>', async () => {
    const mod = (await import(
      `../src/widget/spotnote-widget.js?t=${Date.now()}-${Math.random()}`
    )) as typeof import('../src/widget/spotnote-widget.js');
    const tagName = `spotnote-widget-sheet-${Math.random().toString(36).slice(2, 8)}`;
    mod.registerSpotnoteWidget(tagName);

    const el1 = domEnv.win.document.createElement(tagName);
    el1.setAttribute('endpoint', '/api/spotnote/notes');
    el1.setAttribute('nonce', 'ignored-when-adopted');
    domEnv.win.document.body.appendChild(el1);

    const el2 = domEnv.win.document.createElement(tagName);
    el2.setAttribute('endpoint', '/api/spotnote/notes');
    domEnv.win.document.body.appendChild(el2);

    const shadow1 = el1.shadowRoot;
    const shadow2 = el2.shadowRoot;
    assert.ok(shadow1);
    assert.ok(shadow2);
    assert.equal(shadow1.querySelector('style'), null);
    assert.equal(shadow2.querySelector('style'), null);
    assert.equal(shadow1.adoptedStyleSheets.length, 1);
    assert.equal(shadow2.adoptedStyleSheets.length, 1);
    assert.equal(
      shadow1.adoptedStyleSheets[0],
      shadow2.adoptedStyleSheets[0],
      'All widget instances in the same window must share one CSSStyleSheet',
    );
    assert.ok((shadow1.adoptedStyleSheets[0]?.cssRules.length ?? 0) > 0);
  });

  it('falls back to a <style> element with optional nonce when adoptedStyleSheets is unsupported', async () => {
    const winWithSheet = domEnv.win as unknown as { CSSStyleSheet?: unknown };
    const prevSheet = winWithSheet.CSSStyleSheet;
    winWithSheet.CSSStyleSheet = undefined;

    try {
      const mod = (await import(
        `../src/widget/spotnote-widget.js?t=${Date.now()}-${Math.random()}`
      )) as typeof import('../src/widget/spotnote-widget.js');
      const tagName = `spotnote-widget-fallback-${Math.random().toString(36).slice(2, 8)}`;
      mod.registerSpotnoteWidget(tagName);

      const withNonceEl = domEnv.win.document.createElement(tagName);
      withNonceEl.setAttribute('endpoint', '/api/spotnote/notes');
      withNonceEl.setAttribute('nonce', 'csp-nonce-123');
      domEnv.win.document.body.appendChild(withNonceEl);

      const fallbackStyle = withNonceEl.shadowRoot?.querySelector('style');
      assert.ok(fallbackStyle, 'Expected fallback <style> element');
      assert.equal((fallbackStyle as unknown as { nonce?: string }).nonce, 'csp-nonce-123');
      assert.equal(fallbackStyle.getAttribute('nonce'), 'csp-nonce-123');
      assert.ok(fallbackStyle.textContent?.includes('.sn-dock'));

      // Updating nonce property updates the fallback <style> IDL property and attribute
      (withNonceEl as unknown as SpotnoteWidget).nonce = 'csp-nonce-456';
      assert.equal((fallbackStyle as unknown as { nonce?: string }).nonce, 'csp-nonce-456');
      assert.equal(fallbackStyle.getAttribute('nonce'), 'csp-nonce-456');

      // Simulates browser CSP nonce hiding where getAttribute('nonce') returns '' and HTMLElement.prototype.nonce holds the value
      const idlDescriptor = Object.getOwnPropertyDescriptor(
        domEnv.win.HTMLElement.prototype,
        'nonce',
      );
      let hiddenNonce = 'hidden-idl-nonce';
      Object.defineProperty(domEnv.win.HTMLElement.prototype, 'nonce', {
        configurable: true,
        get() {
          return hiddenNonce;
        },
        set(val: string) {
          hiddenNonce = val;
        },
      });
      try {
        const hiddenNonceEl = domEnv.win.document.createElement(tagName);
        hiddenNonceEl.setAttribute('endpoint', '/api/spotnote/notes');
        hiddenNonceEl.setAttribute('nonce', '');
        domEnv.win.document.body.appendChild(hiddenNonceEl);

        const hiddenFallbackStyle = hiddenNonceEl.shadowRoot?.querySelector('style');
        assert.ok(hiddenFallbackStyle);
        assert.equal(
          (hiddenFallbackStyle as unknown as { nonce?: string }).nonce,
          'hidden-idl-nonce',
        );
      } finally {
        if (idlDescriptor) {
          Object.defineProperty(domEnv.win.HTMLElement.prototype, 'nonce', idlDescriptor);
        } else {
          delete (domEnv.win.HTMLElement.prototype as unknown as Record<string, unknown>).nonce;
        }
      }

      const withoutNonceEl = domEnv.win.document.createElement(tagName);
      withoutNonceEl.setAttribute('endpoint', '/api/spotnote/notes');
      domEnv.win.document.body.appendChild(withoutNonceEl);

      const styleNoNonce = withoutNonceEl.shadowRoot?.querySelector('style');
      assert.ok(styleNoNonce);
      assert.equal(styleNoNonce.getAttribute('nonce'), null);
    } finally {
      winWithSheet.CSSStyleSheet = prevSheet;
    }
  });

  it('exposes CSS custom properties for offsets, safe-area-insets, z-index, and light/dark themes', async () => {
    const { WIDGET_STYLES } = await import('../src/widget/styles.js');
    const mod = (await import(
      `../src/widget/spotnote-widget.js?t=${Date.now()}-${Math.random()}`
    )) as typeof import('../src/widget/spotnote-widget.js');
    const tagName = `spotnote-widget-theme-${Math.random().toString(36).slice(2, 8)}`;
    mod.registerSpotnoteWidget(tagName);

    // Offsets, safe-area-insets, and z-index (#17)
    assert.ok(WIDGET_STYLES.includes('var(--spotnote-offset-x, 16px)'));
    assert.ok(WIDGET_STYLES.includes('var(--spotnote-offset-y, 16px)'));
    assert.ok(WIDGET_STYLES.includes('env(safe-area-inset-bottom, 0px)'));
    assert.ok(WIDGET_STYLES.includes('env(safe-area-inset-top, 0px)'));
    assert.ok(WIDGET_STYLES.includes('env(safe-area-inset-left, 0px)'));
    assert.ok(WIDGET_STYLES.includes('env(safe-area-inset-right, 0px)'));
    assert.ok(WIDGET_STYLES.includes('var(--spotnote-z-index, 2147483640)'));

    // Theme tokens and prefers-color-scheme (#18)
    assert.ok(WIDGET_STYLES.includes(':host([theme="dark"])'));
    assert.ok(WIDGET_STYLES.includes('@media (prefers-color-scheme: dark)'));
    assert.ok(WIDGET_STYLES.includes(':host(:not([theme="light"]))'));
    assert.ok(WIDGET_STYLES.includes('var(--spotnote-surface,'));
    assert.ok(WIDGET_STYLES.includes('var(--spotnote-border,'));
    assert.ok(WIDGET_STYLES.includes('var(--spotnote-text,'));
    assert.ok(WIDGET_STYLES.includes('var(--spotnote-accent,'));

    const el = domEnv.win.document.createElement(tagName);
    el.setAttribute('endpoint', '/api/spotnote/notes');
    domEnv.win.document.body.appendChild(el);
    const widget = el as unknown as SpotnoteWidget;

    assert.equal(widget.theme, 'auto');
    widget.theme = 'dark';
    assert.equal(el.getAttribute('theme'), 'dark');
    assert.equal(widget.theme, 'dark');

    el.setAttribute('theme', 'light');
    assert.equal(widget.theme, 'light');

    el.setAttribute('theme', 'invalid-value');
    assert.equal(widget.theme, 'auto');
  });

  it('supports the es locale and merges partial label overrides', async () => {
    const { ES_LABELS, resolveLabels } = await import('../src/widget/locales.js');
    const mod = (await import(
      `../src/widget/spotnote-widget.js?t=${Date.now()}-${Math.random()}`
    )) as typeof import('../src/widget/spotnote-widget.js');
    const tagName = `spotnote-widget-es-${Math.random().toString(36).slice(2, 8)}`;
    mod.registerSpotnoteWidget(tagName);

    const merged = resolveLabels('es', {
      inspectButton: 'Reportar',
      errorMessages: { NETWORK_ERROR: 'Sin red' },
    });
    assert.equal(merged.inspectButton, 'Reportar');
    assert.equal(merged.panelTitle, ES_LABELS.panelTitle);
    assert.equal(merged.errorMessages.NETWORK_ERROR, 'Sin red');
    assert.equal(merged.errorMessages.UNAUTHORIZED, ES_LABELS.errorMessages.UNAUTHORIZED);

    const el = domEnv.win.document.createElement(tagName);
    el.setAttribute('endpoint', '/api/spotnote/notes');
    el.setAttribute('locale', 'es');
    domEnv.win.document.body.appendChild(el);

    const widget = el as unknown as SpotnoteWidget;
    assert.equal(widget.locale, 'es');
    const inspectBtn = el.shadowRoot?.querySelector('[data-spotnote-action="inspect"]');
    assert.equal(inspectBtn?.textContent, ES_LABELS.inspectButton);
  });

  it('upgrades pre-existing JS properties set before customElements.define() (#16)', async () => {
    const mod = (await import(
      `../src/widget/spotnote-widget.js?t=${Date.now()}-${Math.random()}`
    )) as typeof import('../src/widget/spotnote-widget.js');
    const tagName = `spotnote-widget-upgrade-${Math.random().toString(36).slice(2, 8)}`;

    // Create and configure element BEFORE registering the custom element
    const el = domEnv.win.document.createElement(tagName);
    const preUpgrade = el as unknown as {
      headers?: Record<string, string>;
      credentials?: RequestCredentials;
      labels?: { inspectButton?: string };
      allowedQueryParams?: string[];
      theme?: string;
      locale?: string;
      fetchImpl?: typeof fetch;
      storage?: Storage;
    };

    const requests: Array<{ url: string; headers: Headers; credentials?: RequestCredentials }> = [];
    const customFetch: typeof fetch = async (input, init) => {
      requests.push({
        url: String(input),
        headers: new Headers(init?.headers),
        credentials: init?.credentials,
      });
      return new Response(JSON.stringify({ enabled: true, subject: 'subj_upgrade' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };

    const backingStorage = new Map<string, string>();
    const customStorage = {
      get length() {
        return backingStorage.size;
      },
      clear: () => backingStorage.clear(),
      getItem: (k: string) => backingStorage.get(k) ?? null,
      key: (i: number) => Array.from(backingStorage.keys())[i] ?? null,
      removeItem: (k: string) => backingStorage.delete(k),
      setItem: (k: string, v: string) => backingStorage.set(k, v),
    } as Storage;

    el.setAttribute('base-path', '/api/spotnote');
    preUpgrade.headers = { 'x-pre-upgrade': 'yes' };
    preUpgrade.credentials = 'include';
    preUpgrade.labels = { inspectButton: 'PreUpgraded' };
    preUpgrade.allowedQueryParams = ['tab'];
    preUpgrade.theme = 'dark';
    preUpgrade.locale = 'es';
    preUpgrade.fetchImpl = customFetch;
    preUpgrade.storage = customStorage;

    domEnv.win.document.body.appendChild(el);

    // Now register the custom element, triggering upgrade + connectedCallback()
    mod.registerSpotnoteWidget(tagName);
    await new Promise((r) => setTimeout(r, 30));

    assert.equal(requests.length, 1);
    assert.equal(requests[0]?.url, '/api/spotnote/status');
    assert.equal(requests[0]?.headers.get('x-pre-upgrade'), 'yes');
    assert.equal(requests[0]?.credentials, 'include');

    const widget = el as unknown as SpotnoteWidget;
    assert.deepEqual(widget.allowedQueryParams, ['tab']);
    assert.equal(widget.theme, 'dark');
    assert.equal(el.getAttribute('theme'), 'dark');
    assert.equal(widget.locale, 'es');
    assert.equal(widget.storage, customStorage);
    assert.equal(Object.hasOwn(el, 'headers'), false);
    assert.equal(Object.hasOwn(el, 'credentials'), false);

    const inspectBtn = el.shadowRoot?.querySelector('[data-spotnote-action="inspect"]');
    assert.equal(inspectBtn?.textContent, 'PreUpgraded');

    // Regression: pre-upgrade own `endpoint` + custom `storage` must not read global localStorage
    domEnv.win.localStorage.setItem(
      'spotnote:failed-batch',
      JSON.stringify({
        schemaVersion: '1',
        failedAt: '2026-01-01T00:00:00.000Z',
        notes: [
          {
            id: 'stale-global',
            text: 'should not leak',
            capturedAt: '2026-01-01T00:00:00.000Z',
            context: {
              tag: 'button',
              route: '/dashboard',
              url: 'https://beta.example.com/dashboard',
              selector: '#btn',
              domPath: 'body > button',
              boundingBox: { x: 0, y: 0, width: 10, height: 10 },
              viewport: { width: 1280, height: 800 },
            },
          },
        ],
      }),
    );
    const directTag = `spotnote-widget-upgrade-direct-${Math.random().toString(36).slice(2, 8)}`;
    const directEl = domEnv.win.document.createElement(directTag);
    const directPre = directEl as unknown as { endpoint?: string; storage?: Storage };
    directPre.endpoint = '/api/spotnote/notes';
    directPre.storage = customStorage;
    domEnv.win.document.body.appendChild(directEl);
    mod.registerSpotnoteWidget(directTag);
    assert.equal((directEl as unknown as SpotnoteWidget).notes.length, 0);

    // Regression: pre-upgrade `endpoint` attribute + custom `storage` JS property
    const attrTag = `spotnote-widget-upgrade-attr-${Math.random().toString(36).slice(2, 8)}`;
    const attrEl = domEnv.win.document.createElement(attrTag);
    attrEl.setAttribute('endpoint', '/api/spotnote/notes');
    (attrEl as unknown as { storage?: Storage }).storage = customStorage;
    domEnv.win.document.body.appendChild(attrEl);
    mod.registerSpotnoteWidget(attrTag);
    assert.equal((attrEl as unknown as SpotnoteWidget).notes.length, 0);
  });

  it('preserves emojis, accented names, and person-like names verbatim through composer and sendBatch', async () => {
    domEnv.win.document.body.innerHTML = `<button id="collapse-btn">Recolher</button>`;
    const collapseBtn = domEnv.win.document.getElementById(
      'collapse-btn',
    ) as unknown as Element | null;
    assert.ok(collapseBtn);
    mockRect(domEnv.win, collapseBtn);

    const widget = await createWidget({ endpoint: '/api/spotnote/notes', locale: 'pt-BR' });
    const shadow = widget.shadowRoot;
    assert.ok(shadow);

    const texts = [
      'mantenha o ícone 🔥 em cima',
      'mantenha o ícone 👨‍💻 e ❤️ em cima',
      'mantenha o ícone João Conceição em cima',
      'mantenha o ícone Maria Silva em cima',
    ];

    for (const sample of texts) {
      widget.enterInspectMode();
      collapseBtn.dispatchEvent(
        new domEnv.win.MouseEvent('click', { bubbles: true, cancelable: true }) as unknown as Event,
      );
      const composer = shadow.querySelector('form.sn-composer') as HTMLFormElement | null;
      assert.ok(composer);
      const textarea = composer.querySelector('textarea') as HTMLTextAreaElement | null;
      assert.ok(textarea);
      textarea.value = sample;
      textarea.dispatchEvent(new domEnv.win.Event('input') as unknown as Event);
      composer.dispatchEvent(
        new domEnv.win.Event('submit', { bubbles: true, cancelable: true }) as unknown as Event,
      );
    }

    const sentPayloads: SpotnoteBatchRequest[] = [];
    widget.fetchImpl = async (_url, init) => {
      sentPayloads.push(JSON.parse(String(init?.body)) as SpotnoteBatchRequest);
      return new Response(
        JSON.stringify({ ok: true, batchId: 'b-utf8', noteCount: texts.length }),
        {
          status: 202,
          headers: { 'content-type': 'application/json' },
        },
      );
    };

    assert.equal(await widget.sendBatch(), true);
    assert.equal(sentPayloads.length, 1);
    assert.deepEqual(
      sentPayloads[0]?.notes.map((n) => n.text),
      texts,
    );
  });

  it('supports optional getContext() property (including pre-upgrade)', async () => {
    domEnv.win.document.body.innerHTML = `<button id="plan-btn">Upgrade</button>`;
    const planBtn = domEnv.win.document.getElementById('plan-btn') as unknown as Element | null;
    assert.ok(planBtn);
    mockRect(domEnv.win, planBtn);

    const mod = (await import(
      `../src/widget/spotnote-widget.js?t=getcontext-${Date.now()}-${Math.random()}`
    )) as typeof import('../src/widget/spotnote-widget.js');
    const tagName = `spotnote-widget-ctx-${Math.random().toString(36).slice(2, 8)}`;

    // Set getContext before customElements.define() to test property upgrade
    const rawEl = domEnv.win.document.createElement(tagName);
    rawEl.setAttribute('endpoint', '/api/spotnote/notes');
    (rawEl as unknown as { getContext?: () => Record<string, unknown> }).getContext = () => ({
      plan: 'pro',
      flags: { ribbon: true },
    });
    domEnv.win.document.body.appendChild(rawEl);
    mod.registerSpotnoteWidget(tagName);

    const widget = rawEl as unknown as SpotnoteWidget;
    const note = widget.addNoteForElement(planBtn, 'Check upgrade button');
    assert.deepEqual(note.context.hostContext, {
      plan: 'pro',
      flags: { ribbon: true },
    });
    rawEl.remove();

    // Without getContext, hostContext is omitted
    const plainWidget = await createWidget({ endpoint: '/api/spotnote/notes', locale: 'en' });
    const plainNote = plainWidget.addNoteForElement(planBtn, 'No host context');
    assert.equal(plainNote.context.hostContext, undefined);
    plainWidget.remove();
  });

  for (const [locale, reloadPrompt] of [
    ['pt-BR', 'Recarregue a página'],
    ['en', 'Reload the page'],
    ['es', 'Recarga la página'],
  ] as const) {
    it(`prompts users to reload in ${locale} when the schema version is unsupported`, async () => {
      const button = document.createElement('button');
      document.body.appendChild(button);
      mockRect(domEnv.win, button);
      const widget = await createWidget({ endpoint: '/api/spotnote/notes', locale });
      widget.addNoteForElement(button, 'Review this button');
      widget.fetchImpl = async () =>
        Response.json({ error: { code: 'UNSUPPORTED_SCHEMA_VERSION' } }, { status: 400 });

      assert.equal(await widget.sendBatch(), false);
      const errorBox = widget.shadowRoot?.querySelector('.sn-error-box');
      assert.equal(errorBox?.getAttribute('data-open'), 'true');
      assert.ok(errorBox?.textContent?.includes(reloadPrompt));
    });
  }

  it('discards persisted v1 failed batches', async () => {
    const storageKey = 'spotnote:test-v1-restore';
    domEnv.win.localStorage.setItem(
      storageKey,
      JSON.stringify({
        schemaVersion: 1,
        failedAt: '2026-12-03T00:00:00.000Z',
        notes: [
          {
            id: 'legacy-1',
            text: 'Legacy v1 note',
            capturedAt: '2026-12-03T00:00:00.000Z',
            context: {
              tag: 'button',
              url: 'https://beta.example.com/dashboard',
              route: '/dashboard',
              selector: '#plan-btn',
              domPath: 'html > body > button#plan-btn',
              elementText: 'Upgrade',
              htmlExcerpt: '<button id="plan-btn">Upgrade</button>',
              boundingBox: { x: 0, y: 0, width: 100, height: 32 },
              viewport: { width: 1280, height: 800 },
            },
          },
        ],
      }),
    );
    const restored = await createWidget({
      endpoint: '/api/spotnote/notes',
      'storage-key': storageKey,
      locale: 'en',
    });
    assert.equal(restored.notes.length, 0);
  });
});
