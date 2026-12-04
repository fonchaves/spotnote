import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_VALIDATION_LIMITS,
  SPOTNOTE_SCHEMA_VERSION,
  validateBatchPayload,
} from '../src/server.js';

function makeValidPayload() {
  return {
    schemaVersion: SPOTNOTE_SCHEMA_VERSION,
    build: '2026.12.02-abc1234',
    notes: [
      {
        id: 'note-1',
        text: 'Button overflows on tablet width.',
        capturedAt: '2026-12-02T01:30:00.000Z',
        context: {
          tag: 'button',
          role: 'button',
          ariaLabel: 'Save settings',
          testId: 'save-settings',
          url: 'https://beta.example.com/settings?tab=team',
          route: '/settings?tab=team',
          selector: '[data-testid="save-settings"]',
          domPath: 'html > body > main > form > button',
          elementText: 'Save settings',
          htmlExcerpt: '<button data-testid="save-settings">Save settings</button>',
          boundingBox: { x: 100, y: 200, width: 140, height: 40 },
          viewport: {
            width: 1024,
            height: 768,
            scrollX: 0,
            scrollY: 48,
            devicePixelRatio: 2,
          },
        },
      },
    ],
  };
}

function firstNote(payload: ReturnType<typeof makeValidPayload>) {
  const note = payload.notes[0];
  assert.ok(note);
  return note;
}

describe('validateBatchPayload', () => {
  it('accepts a valid payload with structure-first fields', () => {
    const result = validateBatchPayload(makeValidPayload());
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.data.schemaVersion, 2);
      assert.equal(result.data.build, '2026.12.02-abc1234');
      assert.equal(result.data.notes.length, 1);
      assert.equal(result.data.notes[0]?.text, 'Button overflows on tablet width.');
      assert.equal(result.data.notes[0]?.context.tag, 'button');
      assert.equal(result.data.notes[0]?.context.testId, 'save-settings');
    }
  });

  it('accepts v1 payloads for backwards compatibility and rejects v2-only fields on v1', () => {
    const v1Payload = { ...makeValidPayload(), schemaVersion: 1 };
    const v1Result = validateBatchPayload(v1Payload);
    assert.equal(v1Result.ok, true);
    if (v1Result.ok) {
      assert.equal(v1Result.data.schemaVersion, 1);
    }

    const v1WithAnchor = makeValidPayload();
    (v1WithAnchor as { schemaVersion: number }).schemaVersion = 1;
    (firstNote(v1WithAnchor).context as Record<string, unknown>).anchor = {
      kind: 'id',
      tag: 'section',
      value: 'billing',
      distance: 1,
    };
    const rejected = validateBatchPayload(v1WithAnchor);
    assert.equal(rejected.ok, false);
    if (!rejected.ok) {
      assert.ok(rejected.issues.some((i) => i.path === 'notes[0].context.anchor'));
    }
  });

  it('validates optional v2 context.anchor strictly', () => {
    const valid = makeValidPayload();
    (firstNote(valid).context as Record<string, unknown>).anchor = {
      kind: 'heading',
      tag: 'h2',
      value: 'Seu ritmo',
      selector: '#home-pace',
      distance: 2,
    };
    const okRes = validateBatchPayload(valid);
    assert.equal(okRes.ok, true);
    if (okRes.ok) {
      assert.deepEqual(okRes.data.notes[0]?.context.anchor, {
        kind: 'heading',
        tag: 'h2',
        value: 'Seu ritmo',
        selector: '#home-pace',
        distance: 2,
      });
    }

    const badKind = makeValidPayload();
    (firstNote(badKind).context as Record<string, unknown>).anchor = {
      kind: 'className',
      tag: 'div',
      value: 'card',
      distance: 0,
    };
    assert.equal(validateBatchPayload(badKind).ok, false);

    const badDistance = makeValidPayload();
    (firstNote(badDistance).context as Record<string, unknown>).anchor = {
      kind: 'id',
      tag: 'div',
      value: 'card',
      distance: -1,
    };
    assert.equal(validateBatchPayload(badDistance).ok, false);

    const extraKey = makeValidPayload();
    (firstNote(extraKey).context as Record<string, unknown>).anchor = {
      kind: 'id',
      tag: 'div',
      value: 'card',
      distance: 0,
      extra: true,
    };
    assert.equal(validateBatchPayload(extraKey).ok, false);
  });

  it('accepts a payload without optional build, optional structural fields, and optional viewport properties', () => {
    const payload = makeValidPayload();
    delete (payload as { build?: string }).build;
    const note = firstNote(payload);
    delete (note.context as { role?: string }).role;
    delete (note.context as { ariaLabel?: string }).ariaLabel;
    delete (note.context as { testId?: string }).testId;
    note.context.viewport = { width: 1280, height: 720 } as typeof note.context.viewport;

    const result = validateBatchPayload(payload);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.data.build, undefined);
      assert.equal(result.data.notes[0]?.context.role, undefined);
      assert.deepEqual(result.data.notes[0]?.context.viewport, { width: 1280, height: 720 });
    }
  });

  it('rejects missing or invalid tag name', () => {
    const payload = makeValidPayload();
    firstNote(payload).context.tag = 'not a tag!';
    const result = validateBatchPayload(payload);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.ok(result.issues.some((i) => i.path === 'notes[0].context.tag'));
    }
  });

  it('rejects non-object roots and wrong schemaVersion', () => {
    assert.equal(validateBatchPayload(null).ok, false);
    assert.equal(validateBatchPayload([]).ok, false);
    assert.equal(validateBatchPayload('hello').ok, false);

    const wrongVersion = { ...makeValidPayload(), schemaVersion: 3 };
    const result = validateBatchPayload(wrongVersion);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.ok(result.issues.some((i) => i.path === 'schemaVersion'));
    }
  });

  it('rejects unknown keys and prototype pollution keys', () => {
    const withExtra = { ...makeValidPayload(), extraField: true };
    const extraResult = validateBatchPayload(withExtra);
    assert.equal(extraResult.ok, false);
    if (!extraResult.ok) {
      assert.ok(extraResult.issues.some((i) => i.path === 'extraField'));
    }

    const withProto = JSON.parse(
      JSON.stringify(makeValidPayload()).replace(
        '"notes":[',
        '"__proto__":{"polluted":true},"notes":[',
      ),
    );
    const protoResult = validateBatchPayload(withProto);
    assert.equal(protoResult.ok, false);
    if (!protoResult.ok) {
      assert.ok(protoResult.issues.some((i) => i.path === '__proto__'));
    }
  });

  it('rejects empty notes array and batches exceeding maxNotesPerBatch', () => {
    const empty = { ...makeValidPayload(), notes: [] };
    assert.equal(validateBatchPayload(empty).ok, false);

    const base = makeValidPayload();
    const baseNote = firstNote(base);
    const tooMany = {
      ...base,
      notes: Array.from({ length: DEFAULT_VALIDATION_LIMITS.maxNotesPerBatch + 1 }, (_, idx) => ({
        ...baseNote,
        id: `note-${idx}`,
      })),
    };
    const result = validateBatchPayload(tooMany);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.ok(result.issues.some((i) => i.path === 'notes'));
    }
  });

  it('rejects whitespace-only or oversized note text', () => {
    const blank = makeValidPayload();
    firstNote(blank).text = '   \n\t  ';
    assert.equal(validateBatchPayload(blank).ok, false);

    const oversized = makeValidPayload();
    firstNote(oversized).text = 'x'.repeat(DEFAULT_VALIDATION_LIMITS.maxNoteTextLength + 1);
    const result = validateBatchPayload(oversized);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.ok(result.issues.some((i) => i.path === 'notes[0].text'));
    }
  });

  it('rejects non-http(s) URLs, embedded credentials, and invalid routes', () => {
    for (const badUrl of [
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'file:///etc/passwd',
      'https://user:secret@example.com/page',
    ]) {
      const payload = makeValidPayload();
      firstNote(payload).context.url = badUrl;
      const result = validateBatchPayload(payload);
      assert.equal(result.ok, false, `Expected ${badUrl} to fail validation`);
    }

    const badRoute = makeValidPayload();
    firstNote(badRoute).context.route = 'relative/path';
    const routeResult = validateBatchPayload(badRoute);
    assert.equal(routeResult.ok, false);
    if (!routeResult.ok) {
      assert.ok(routeResult.issues.some((i) => i.path === 'notes[0].context.route'));
    }
  });

  it('rejects invalid timestamps, negative box sizes, and non-positive viewport', () => {
    const badTime = makeValidPayload();
    firstNote(badTime).capturedAt = 'not-a-date';
    assert.equal(validateBatchPayload(badTime).ok, false);

    const badBox = makeValidPayload();
    firstNote(badBox).context.boundingBox.width = -10;
    assert.equal(validateBatchPayload(badBox).ok, false);

    const badViewport = makeValidPayload();
    firstNote(badViewport).context.viewport.height = 0;
    assert.equal(validateBatchPayload(badViewport).ok, false);
  });
});
