import { execFileSync } from 'node:child_process';
import { rmSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const pkgDir = resolve(scriptDir, '..');
const distDir = resolve(pkgDir, 'dist');
const entry = resolve(pkgDir, 'src/index.ts');

rmSync(distDir, { recursive: true, force: true });

execFileSync(
  resolve(pkgDir, '../../node_modules/.bin/tsc'),
  ['-p', resolve(pkgDir, 'tsconfig.json')],
  {
    cwd: pkgDir,
    stdio: 'inherit',
  },
);

await Promise.all([
  esbuild.build({
    entryPoints: [entry],
    outfile: resolve(distDir, 'index.js'),
    bundle: true,
    format: 'esm',
    target: 'es2022',
    minify: true,
    sourcemap: true,
  }),
  esbuild.build({
    entryPoints: [entry],
    outfile: resolve(distDir, 'spotnote-widget.global.js'),
    bundle: true,
    format: 'iife',
    globalName: 'SpotnoteWidget',
    target: 'es2022',
    minify: true,
    sourcemap: true,
  }),
]);

const esmBytes = statSync(resolve(distDir, 'index.js')).size;
const iifeBytes = statSync(resolve(distDir, 'spotnote-widget.global.js')).size;
console.log(
  `Built @fonchaves/spotnote-widget: index.js (${(esmBytes / 1024).toFixed(1)} kB), spotnote-widget.global.js (${(iifeBytes / 1024).toFixed(1)} kB)`,
);
