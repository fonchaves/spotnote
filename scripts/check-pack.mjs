import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REQUIRED_PACK_FILES = [
  'package.json',
  'README.md',
  'LICENSE',
  'dist/index.js',
  'dist/index.d.ts',
  'dist/react.js',
  'dist/react.d.ts',
  'dist/widget.js',
  'dist/widget.d.ts',
  'dist/next.js',
  'dist/next.d.ts',
  'dist/server.js',
  'dist/server.d.ts',
  'dist/spotnote-widget.global.js',
];

const FORBIDDEN_RULES = [
  {
    name: 'environment file',
    pattern: /(^|\/)\.env($|\.)|\.env$/i,
  },
  {
    name: 'database file',
    pattern: /\.(sqlite3?|db)(-wal|-shm|-journal)?$/i,
  },
  {
    name: 'private key, certificate, or credentials file',
    pattern:
      /\.(pem|key|p12|pfx|crt|cer|p8|jks|keystore)$|(^|\/)(id_rsa|id_ed25519|\.npmrc|credentials\.json|secrets?\.)/i,
  },
  {
    name: 'test or fixture file',
    pattern: /(^|\/)(tests?|__tests__|fixtures?|__fixtures__)(\/|$)|\.(test|spec)\.[^/]+$/i,
  },
  {
    name: 'unexpected source map',
    pattern: /\.map$/i,
  },
  {
    name: 'repository-only directory',
    pattern: /^(src|scripts|examples|docs|\.github)\//i,
  },
];

const ALLOWED_ROOT_FILES = new Set(['package.json', 'README.md', 'LICENSE']);

function normalizePackPath(filePath) {
  return String(filePath).replace(/\\/g, '/').replace(/^\.\//, '');
}

/**
 * Validate the file list returned by `npm pack --dry-run --json`.
 * Returns `{ ok: true, files }` when every file passes all leak checks and
 * all required build artifacts are present.
 */
export function inspectPackedFiles(entries) {
  const errors = [];
  const normalizedPaths = new Set();

  for (const entry of entries) {
    const filePath = normalizePackPath(typeof entry === 'string' ? entry : entry.path);
    normalizedPaths.add(filePath);

    let matchedForbidden = false;
    for (const rule of FORBIDDEN_RULES) {
      if (rule.pattern.test(filePath)) {
        errors.push(`Forbidden ${rule.name}: ${filePath}`);
        matchedForbidden = true;
      }
    }

    if (matchedForbidden) {
      continue;
    }

    const isAllowedRoot = ALLOWED_ROOT_FILES.has(filePath);
    const isAllowedDistArtifact =
      filePath.startsWith('dist/') && (filePath.endsWith('.js') || filePath.endsWith('.d.ts'));

    if (!isAllowedRoot && !isAllowedDistArtifact) {
      errors.push(`Unexpected file outside publish allowlist: ${filePath}`);
    }
  }

  for (const required of REQUIRED_PACK_FILES) {
    if (!normalizedPaths.has(required)) {
      errors.push(`Missing required package file: ${required}`);
    }
  }

  return {
    ok: errors.length === 0,
    files: Array.from(normalizedPaths).sort(),
    errors,
  };
}

export function runPackCheck(cwd) {
  const stdout = execFileSync('npm', ['pack', '--dry-run', '--json'], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const parsed = JSON.parse(stdout);
  if (!Array.isArray(parsed) || parsed.length === 0 || !Array.isArray(parsed[0]?.files)) {
    throw new Error('Unexpected output from `npm pack --dry-run --json`.');
  }

  return inspectPackedFiles(parsed[0].files);
}

const isMain =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const result = runPackCheck(rootDir);
  if (!result.ok) {
    console.error('Pack content check failed:');
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
  console.log(`Pack content check passed (${result.files.length} files verified).`);
}
