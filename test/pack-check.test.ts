import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';

interface CheckPackModule {
  REQUIRED_PACK_FILES: string[];
  inspectPackedFiles: (entries: Array<string | { path: string }>) => {
    ok: boolean;
    files: string[];
    errors: string[];
  };
}

async function loadCheckPack(): Promise<CheckPackModule> {
  const scriptUrl = pathToFileURL(resolve(process.cwd(), 'scripts/check-pack.mjs')).href;
  return (await import(scriptUrl)) as CheckPackModule;
}

describe('pack-content leak check (scripts/check-pack.mjs)', () => {
  it('passes for a clean dist + metadata file list', async () => {
    const { inspectPackedFiles, REQUIRED_PACK_FILES } = await loadCheckPack();
    const entries = [
      ...REQUIRED_PACK_FILES,
      'dist/server/handler.js',
      'dist/server/handler.d.ts',
    ].map((path) => ({ path }));
    const result = inspectPackedFiles(entries);
    assert.equal(result.ok, true, result.errors.join('\n'));
    assert.equal(result.errors.length, 0);
  });

  it('rejects env files, databases, keys/certs, tests, fixtures, source maps, and repo-only dirs', async () => {
    const { inspectPackedFiles, REQUIRED_PACK_FILES } = await loadCheckPack();
    const forbiddenCases = [
      '.env',
      '.env.local',
      'dist/.env.production',
      'spotnote.sqlite',
      'data/spotnote.sqlite3',
      'data/spotnote.sqlite-wal',
      'data/app.db',
      'certs/server.pem',
      'certs/private.key',
      'certs/bundle.p12',
      'id_rsa',
      '.npmrc',
      'test/handler.test.ts',
      'dist/handler.test.js',
      'dist/helper.spec.js',
      'fixtures/sample.json',
      'dist/__fixtures__/mock.json',
      'dist/index.js.map',
      'dist/index.d.ts.map',
      'src/index.ts',
      'scripts/check-pack.mjs',
      'examples/nextjs/app/layout.tsx',
      'docs/publishing.md',
      '.github/workflows/release.yml',
      'unexpected-file.txt',
    ];

    for (const badPath of forbiddenCases) {
      const entries = [...REQUIRED_PACK_FILES, badPath].map((path) => ({ path }));
      const result = inspectPackedFiles(entries);
      assert.equal(result.ok, false, `Expected pack check to reject "${badPath}"`);
      assert.ok(
        result.errors.some((e) => e.includes(badPath)),
        `Expected error mentioning "${badPath}", got: ${result.errors.join('; ')}`,
      );
    }
  });

  it('rejects packs missing required build entrypoints', async () => {
    const { inspectPackedFiles, REQUIRED_PACK_FILES } = await loadCheckPack();
    const missingNext = REQUIRED_PACK_FILES.filter((f) => f !== 'dist/next.js').map((path) => ({
      path,
    }));
    const result = inspectPackedFiles(missingNext);
    assert.equal(result.ok, false);
    assert.ok(result.errors.some((e) => e.includes('dist/next.js')));
  });

  it('preserves the "use client" directive at the top of built dist/index.js and dist/react.js', () => {
    for (const relPath of ['dist/index.js', 'dist/react.js']) {
      const fullPath = resolve(process.cwd(), relPath);
      if (!existsSync(fullPath)) {
        continue;
      }
      const firstLine = readFileSync(fullPath, 'utf8').split(/\r?\n/, 1)[0]?.trim();
      assert.equal(
        firstLine,
        "'use client';",
        `Expected ${relPath} to start with 'use client'; directive, got: ${firstLine}`,
      );
    }
  });
});
