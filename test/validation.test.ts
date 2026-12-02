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
      assert.equal(result.data.schemaVersion, 1);
      assert.equal(result.data.build, '2026.12.02-abc1234');
      assert.equal(result.data.notes.length, 1);
      assert.equal(result.data.notes[0]?.text, 'Button overflows on tablet width.');
      assert.equal(result.data.notes[0]?.context.tag, 'button');
      assert.equal(result.data.notes[0]?.context.testId, 'save-settings');
    }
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

    const wrongVersion = { ...makeValidPayload(), schemaVersion: 2 };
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
