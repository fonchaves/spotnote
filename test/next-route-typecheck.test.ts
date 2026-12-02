import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';

function setupTempNextConsumer(routeImportPath: string): { dir: string; cleanup: () => void } {
  const repoRoot = resolve(process.cwd());
  const dir = mkdtempSync(join(tmpdir(), 'spotnote-next15-typecheck-'));

  mkdirSync(join(dir, 'node_modules/@fonchaves'), { recursive: true });
  symlinkSync(repoRoot, join(dir, 'node_modules/@fonchaves/spotnote'), 'dir');
  symlinkSync(join(repoRoot, 'node_modules/react'), join(dir, 'node_modules/react'), 'dir');
  symlinkSync(join(repoRoot, 'node_modules/@types'), join(dir, 'node_modules/@types'), 'dir');

  mkdirSync(join(dir, 'app/api/spotnote/[...path]'), { recursive: true });
  copyFileSync(
    join(repoRoot, 'examples/nextjs/app/api/spotnote/[...path]/route.ts'),
    join(dir, 'app/api/spotnote/[...path]/route.ts'),
  );
  copyFileSync(join(repoRoot, 'examples/nextjs/app/layout.tsx'), join(dir, 'app/layout.tsx'));

  // Replicates Next.js 15+ route type validation (.next/types/app/.../route.ts)
  // alongside Next.js 14 compatibility and all package subpath imports.
  writeFileSync(
    join(dir, 'route-validator.ts'),
    `import type * as RouteModule from '${routeImportPath}';
import type { SpotnoteProps } from '@fonchaves/spotnote/react';
import type { SpotnoteServerOptions } from '@fonchaves/spotnote/server';
import type { SpotnoteWidget } from '@fonchaves/spotnote/widget';

// Exact Next.js 15+ route handler signature constraint (params is a Promise, never a union).
type Next15RouteHandler = (
  request: Request,
  context: { params: Promise<{ path: string[] }> },
) => Response | Promise<Response>;

// Next.js 14 route handler signature constraint (params is a plain object).
type Next14RouteHandler = (
  request: Request,
  context: { params: { path: string[] } },
) => Response | Promise<Response>;

type AssertAssignable<Actual extends Expected, Expected> = Actual;

export type CheckNext15Get = AssertAssignable<typeof RouteModule.GET, Next15RouteHandler>;
export type CheckNext15Post = AssertAssignable<typeof RouteModule.POST, Next15RouteHandler>;
export type CheckNext14Get = AssertAssignable<typeof RouteModule.GET, Next14RouteHandler>;
export type CheckNext14Post = AssertAssignable<typeof RouteModule.POST, Next14RouteHandler>;

export type CheckSubpathTypes = {
  react: SpotnoteProps;
  server: SpotnoteServerOptions;
  widget: SpotnoteWidget;
};
`,
  );

  return {
    dir,
    cleanup() {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

describe('Next.js 15+ route typecheck & subpath resolution', () => {
  it('type-checks examples/nextjs route and layout against Next 15+ and Next 14 route validators', () => {
    const repoRoot = resolve(process.cwd());
    assert.ok(
      existsSync(join(repoRoot, 'dist/next.d.ts')),
      'dist/ must be built before running Next.js consumer typecheck',
    );

    const tscBin = join(repoRoot, 'node_modules/.bin/tsc');

    const configs = [
      {
        module: 'ESNext',
        moduleResolution: 'bundler',
        routeImport: './app/api/spotnote/[...path]/route',
      },
      {
        module: 'NodeNext',
        moduleResolution: 'nodenext',
        routeImport: './app/api/spotnote/[...path]/route.js',
      },
    ] as const;

    for (const cfg of configs) {
      const { dir, cleanup } = setupTempNextConsumer(cfg.routeImport);
      try {
        writeFileSync(
          join(dir, 'tsconfig.json'),
          JSON.stringify(
            {
              compilerOptions: {
                target: 'ES2022',
                module: cfg.module,
                moduleResolution: cfg.moduleResolution,
                jsx: 'preserve',
                strict: true,
                noEmit: true,
                skipLibCheck: true,
                esModuleInterop: true,
                types: ['node'],
                lib: ['ES2022', 'DOM', 'DOM.Iterable'],
              },
              include: ['app/**/*.ts', 'app/**/*.tsx', 'route-validator.ts'],
            },
            null,
            2,
          ),
        );

        execFileSync(tscBin, ['--noEmit', '-p', join(dir, 'tsconfig.json')], {
          cwd: dir,
          encoding: 'utf8',
          stdio: 'pipe',
        });
      } finally {
        cleanup();
      }
    }
  });

  it('declares valid typesVersions entries pointing to built declarations for legacy moduleResolution: node', () => {
    const repoRoot = resolve(process.cwd());
    const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')) as {
      typesVersions?: Record<string, Record<string, string[]>>;
    };
    const map = pkg.typesVersions?.['*'];
    assert.ok(map, 'Expected package.json typesVersions["*"] map');

    for (const subpath of ['react', 'next', 'server', 'widget']) {
      const targets = map[subpath];
      assert.ok(
        Array.isArray(targets) && targets.length > 0,
        `Missing typesVersions for ${subpath}`,
      );
      const firstTarget = targets[0];
      assert.ok(firstTarget);
      assert.ok(
        existsSync(join(repoRoot, firstTarget)),
        `typesVersions target for ${subpath} does not exist: ${firstTarget}`,
      );
    }
  });
});
