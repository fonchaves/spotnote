import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { Window as HappyWindow } from 'happy-dom';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Spotnote } from '../src/react.js';

type GlobalDomSnapshot = {
  window: unknown;
  document: unknown;
  HTMLElement: unknown;
  Node: unknown;
  Element: unknown;
  CustomEvent: unknown;
  customElements: unknown;
  localStorage: unknown;
  navigator: unknown;
  IS_REACT_ACT_ENVIRONMENT: unknown;
};

function installDomEnv() {
  const win = new HappyWindow({
    url: 'https://beta.example.com/dashboard',
    width: 1280,
    height: 800,
  });
  const prev: GlobalDomSnapshot = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    Node: globalThis.Node,
    Element: globalThis.Element,
    CustomEvent: globalThis.CustomEvent,
    customElements: globalThis.customElements,
    localStorage: globalThis.localStorage,
    navigator: globalThis.navigator,
    IS_REACT_ACT_ENVIRONMENT: (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT,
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
    IS_REACT_ACT_ENVIRONMENT: true,
  });

  return {
    win,
    restore() {
      Object.assign(globalThis, {
        window: prev.window,
        document: prev.document,
        HTMLElement: prev.HTMLElement,
        Node: prev.Node,
        Element: prev.Element,
        CustomEvent: prev.CustomEvent,
        customElements: prev.customElements,
        localStorage: prev.localStorage,
        IS_REACT_ACT_ENVIRONMENT: prev.IS_REACT_ACT_ENVIRONMENT,
      });
      void win.happyDOM.close();
    },
  };
}

describe('<Spotnote /> React component', () => {
  let domEnv: ReturnType<typeof installDomEnv>;
  let root: Root | null = null;
  let container: HTMLDivElement;

  beforeEach(() => {
    domEnv = installDomEnv();
    const rawDiv = domEnv.win.document.createElement('div');
    domEnv.win.document.body.appendChild(rawDiv);
    container = rawDiv as unknown as HTMLDivElement;
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
    domEnv.restore();
  });

  it('renders nothing visible and clears stored failed batches when /status returns { enabled: false }', async () => {
    domEnv.win.localStorage.setItem('spotnote:failed-batch', '{"stale":true}');
    domEnv.win.localStorage.setItem('spotnote:failed-batch:user_a_hash', '{"stale":true}');
    const requestedUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      requestedUrls.push(String(input));
      return new Response(JSON.stringify({ enabled: false }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };

    root = createRoot(container);
    await act(async () => {
      root?.render(createElement(Spotnote, { fetchImpl: mockFetch }));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    assert.deepEqual(requestedUrls, ['/api/spotnote/status']);
    assert.equal(container.innerHTML, '');
    assert.equal(domEnv.win.localStorage.getItem('spotnote:failed-batch'), null);
    assert.equal(domEnv.win.localStorage.getItem('spotnote:failed-batch:user_a_hash'), null);
  });

  it('mounts <spotnote-widget> pointing to <basePath>/notes with user-scoped storage-key when /status returns { enabled: true, subject }', async () => {
    const requestedUrls: string[] = [];
    const mockFetch: typeof fetch = async (input) => {
      requestedUrls.push(String(input));
      return new Response(JSON.stringify({ enabled: true, subject: 'a1b2c3d4e5f60718' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };

    root = createRoot(container);
    await act(async () => {
      root?.render(
        createElement(Spotnote, {
          basePath: '/internal/spotnote/',
          build: 'sha-abc',
          locale: 'en',
          position: 'top-left',
          allowedQueryParams: ['tab'],
          fetchImpl: mockFetch,
        }),
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    assert.deepEqual(requestedUrls, ['/internal/spotnote/status']);
    const widget = container.querySelector('spotnote-widget');
    assert.ok(widget, 'Expected <spotnote-widget> to be mounted');
    assert.equal(widget.getAttribute('endpoint'), '/internal/spotnote/notes');
    assert.equal(widget.getAttribute('storage-key'), 'spotnote:failed-batch:a1b2c3d4e5f60718');
    assert.equal(widget.getAttribute('build'), 'sha-abc');
    assert.equal(widget.getAttribute('locale'), 'en');
    assert.equal(widget.getAttribute('position'), 'top-left');
    assert.equal(widget.getAttribute('allowed-query-params'), 'tab');
  });

  it('forwards the optional nonce, theme, locale, labels, and getContext props to <spotnote-widget>', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ enabled: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });

    const getContext = () => ({ plan: 'pro', role: 'owner' });

    root = createRoot(container);
    await act(async () => {
      root?.render(
        createElement(Spotnote, {
          nonce: 'react-nonce-xyz',
          theme: 'dark',
          locale: 'es',
          labels: { inspectButton: 'Reportar' },
          getContext,
          fetchImpl: mockFetch,
        }),
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    const widget = container.querySelector('spotnote-widget');
    assert.ok(widget, 'Expected <spotnote-widget> to be mounted');
    assert.equal(widget.getAttribute('nonce'), 'react-nonce-xyz');
    assert.equal(widget.getAttribute('theme'), 'dark');
    assert.equal(widget.getAttribute('locale'), 'es');
    assert.equal((widget as unknown as { getContext?: unknown }).getContext, getContext);
    const inspectBtn = widget.shadowRoot?.querySelector<HTMLButtonElement>(
      '[data-spotnote-action="inspect"]',
    );
    assert.equal(inspectBtn?.textContent, 'Reportar');
  });

  it('skips status check and renders nothing when disabled is true', async () => {
    let calls = 0;
    const mockFetch: typeof fetch = async () => {
      calls += 1;
      return new Response(JSON.stringify({ enabled: true }), { status: 200 });
    };

    root = createRoot(container);
    await act(async () => {
      root?.render(createElement(Spotnote, { disabled: true, fetchImpl: mockFetch }));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    assert.equal(calls, 0);
    assert.equal(container.innerHTML, '');
  });

  it('does not clear stored failed batches when the status effect is aborted mid-flight', async () => {
    const storedValue = JSON.stringify({ stale: false, keep: true });
    domEnv.win.localStorage.setItem('spotnote:failed-batch:user_a_hash', storedValue);

    let resolveJson!: (value: unknown) => void;
    const jsonPromise = new Promise((resolve) => {
      resolveJson = resolve;
    });

    const mockFetch: typeof fetch = async () =>
      ({
        ok: true,
        status: 200,
        json: () => jsonPromise,
      }) as unknown as Response;

    root = createRoot(container);
    await act(async () => {
      root?.render(createElement(Spotnote, { fetchImpl: mockFetch }));
    });

    // Unmount before response.json() resolves, aborting the effect
    await act(async () => {
      root?.unmount();
    });
    root = null;

    // Resolve the stale response with { enabled: false } after unmount/abort
    resolveJson({ enabled: false });
    await new Promise((r) => setTimeout(r, 20));

    assert.equal(
      domEnv.win.localStorage.getItem('spotnote:failed-batch:user_a_hash'),
      storedValue,
      'Aborted/inactive effect must not clear persisted failed batch',
    );
  });
});
