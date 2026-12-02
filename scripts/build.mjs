import { execFileSync } from 'node:child_process';
import { rmSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(scriptDir, '..');
const distDir = resolve(rootDir, 'dist');

rmSync(distDir, { recursive: true, force: true });

execFileSync(resolve(rootDir, 'node_modules/.bin/tsc'), ['-p', resolve(rootDir, 'tsconfig.json')], {
  cwd: rootDir,
  stdio: 'inherit',
});

await esbuild.build({
  entryPoints: [resolve(rootDir, 'src/widget.ts')],
  outfile: resolve(distDir, 'spotnote-widget.global.js'),
  bundle: true,
  format: 'iife',
  globalName: 'SpotnoteWidget',
  target: 'es2022',
  minify: true,
  sourcemap: false,
});

const iifeBytes = statSync(resolve(distDir, 'spotnote-widget.global.js')).size;
console.log(
  `Built @fonchaves/spotnote (dist/ ESM + declarations, spotnote-widget.global.js ${(iifeBytes / 1024).toFixed(1)} kB)`,
);
