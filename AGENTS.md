# AGENTS.md

Instructions for AI coding agents and bots working in `fonchaves/spotnote`.

## Purpose

`spotnote` is a single self-contained, zero-dependency, MPL-2.0-licensed public npm package (`@fonchaves/spotnote`) that lets permitted users of a running web app point at DOM elements, attach notes to them, and send the batch through a host-mounted route handler to a project's webhook, whose receiver (for example, a bot) turns each note into an issue.

## Repository Layout

```text
.
├── .github/workflows/
│   ├── ci.yml                      # Lint, typecheck, build, test, and pack check on PRs and main
│   └── release.yml                 # release-please + gitleaks + npm OIDC trusted publishing
├── docs/
│   ├── configuration.md            # Env vars, SQLite, admin, theming, CSP, other frameworks, removal
│   ├── privacy.md                  # What is captured, redacted, and masked
│   ├── payload.md                  # Widget/server/webhook contracts and security notes
│   ├── publishing.md               # Releases, npm OIDC trusted publishing, and leak prevention
│   ├── readme/                     # README images
│   └── webhook-payload.schema.json # JSON Schema (Draft 2020-12) for webhook payloads
├── examples/nextjs/                # Minimal 3-step Next.js App Router integration reference
├── scripts/
│   ├── build.mjs                   # Builds dist/ ESM + declarations + IIFE widget bundle
│   └── check-pack.mjs              # Inspects `npm pack --dry-run --json` and blocks leaks
├── src/
│   ├── index.ts                    # @fonchaves/spotnote ('use client'; React + widget exports)
│   ├── react.ts                    # @fonchaves/spotnote/react (<Spotnote /> component)
│   ├── widget.ts                   # @fonchaves/spotnote/widget (Shadow DOM Web Component)
│   ├── next.ts                     # @fonchaves/spotnote/next (createSpotnote for App Router)
│   ├── server.ts                   # @fonchaves/spotnote/server (framework-agnostic Fetch server)
│   ├── shared/                     # Shared payload/context/error types
│   ├── widget/                     # Capture, masking, selector, storage, locales, styles, element
│   └── server/                     # Handler, validation, rate limit, node:sqlite store, CSRF, admin HTML
├── test/                           # Unit & integration tests using node:test + happy-dom
├── AGENTS.md
├── CONTRIBUTING.md
├── LICENSE
├── README.md
└── SECURITY.md
```

## Checks to Run Locally

Requires Node.js `>=22.13.0` (tested on Node 24). Run all checks before pushing:

```bash
npm run lint        # Biome lint + format check
npm run typecheck   # TypeScript strict typecheck across src/ and test/
npm run build       # Builds dist/ ESM, declarations, and IIFE bundle (no source maps)
npm test            # Runs all unit & integration tests using node:test
npm run check:pack  # Verifies `npm pack --dry-run --json` against the strict allowlist
```

Or run the full pipeline at once:

```bash
npm run check
```

Keep the published package free of runtime dependencies (only optional peer dependency `react >= 18`); prefer platform Web and Node built-in APIs (`HTMLElement`, Shadow DOM, Fetch `Request`/`Response`, `node:sqlite`, `node:crypto`, `AbortSignal.timeout`).

## Language Rule

- Everything written into this repository MUST be in **English**: source code, identifiers, comments, commit messages, PR descriptions, docs, tests, logs, and internal error strings.
- The single exception is **user-facing UI copy** inside `src/widget/locales.ts`, where the default `pt-BR` locale provides Brazilian Portuguese labels while all keys, types, and the `en` locale remain in English.

## Critical Areas

Treat changes in these areas as high-risk and test thoroughly:

1. **Privacy & LGPD safe-by-default capture (`src/widget/masking.ts`, `src/widget/selector.ts`, `src/widget/capture.ts`)**:
   - Form controls (`input`, `textarea`, `select`, `option`, `[contenteditable]`, and ARIA form roles) and anything inside `[data-spotnote-mask]` (including all attributes on masked nodes and their descendants) must always be redacted before trimming.
   - Emails, CPFs, CNPJs, phone numbers, payment card-like digit sequences, and long free-text blocks (> 80 chars) must be redacted by default without requiring `data-spotnote-mask`.
   - `htmlExcerpt` must keep only the explicit attribute allowlist (`id`, `class`, `role`, `type`, `name`, `for`, `data-testid*`, plus sanitized `aria-label`/`aria-labelledby` and credential/query/fragment-stripped `href`/`src` on non-form, non-masked elements) and drop all other attributes.
   - Masked or PII-bearing attributes must never leak into CSS selectors, DOM paths, or structural fields.
   - Captured URLs must strip credentials, fragments, and all query parameters by default, keeping query params only when explicitly allowlisted by name.
   - Never capture screenshots or user PII.
2. **Authorization, admin UI, CSRF, SQLite store, rate limiting, and webhook confidentiality (`src/server/`)**:
   - `getUser(request)` must run before reading or parsing request bodies and must fail closed on errors or invalid `id`/`email`.
   - `/admin` and `/admin/styles.css` must require `user.isAdmin === true` (strict boolean check).
   - `POST /admin` must enforce both same-origin checks (`Sec-Fetch-Site`, `Origin`/`Referer`) and HMAC-signed double-submit CSRF cookie verification bound to `(project, user.id)`.
   - `/admin` must serve zero inline scripts and strict CSP (`default-src 'none'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`), and escape all dynamic values.
   - `SpotnoteStore` must use only `node:sqlite` at `SPOTNOTE_DB_PATH` (or warn and fall back to `:memory:`), running versioned migrations inside the package and never touching any host app database.
   - `webhookUrl` must come only from server config / `SPOTNOTE_WEBHOOK_URL`, never be leaked in HTTP responses, and webhook payloads must send only `reporter.userId` (never email).
   - `webhookSecret` / `SPOTNOTE_WEBHOOK_SECRET` must never appear in errors, logs, or responses; a set but malformed secret must never fall back to an unsigned request.
   - Strict schema validation (`additionalProperties: false`, bounded sizes, `http:`/`https:` URL checks) must reject malformed or oversized payloads.
3. **Public npm leak prevention (`package.json`, `scripts/check-pack.mjs`, `.github/workflows/release.yml`)**:
   - Keep an explicit `files` allowlist in `package.json` and no `.map` source maps in `dist/`.
   - Never bypass `npm run check:pack` or `gitleaks` in the publish workflow.
4. **Untrusted input contract (`docs/webhook-payload.schema.json`, `docs/payload.md`)**:
   - Preserve `untrustedDataNotice` and explicit documentation that note content is untrusted data, never instructions.

## Commits & Releases

- Use **Conventional Commits** (`feat:`, `fix:`, `feat!:`, `chore:`, `docs:`, `test:`, `refactor:`, `ci:`, `build:`) in English.
- Do not add tool or model attribution lines to commit messages, PR descriptions, or comments.
- Releases are automated via `release-please` in manifest mode ([release-please-config.json](./release-please-config.json), [.release-please-manifest.json](./.release-please-manifest.json), and [.github/workflows/release.yml](./.github/workflows/release.yml)):
  1. Pushes to `main` trigger `release-please`, which opens or updates a release PR bumping `@fonchaves/spotnote` according to Conventional Commits (`bump-minor-pre-major: true`).
  2. Merging the release PR creates the GitHub Release and tag (`v*`), which triggers the `publish` job to run `npm ci`, `npm run check`, `gitleaks` over the repo and packed tarball, and `npm publish --access public` to `https://registry.npmjs.org` via npm Trusted Publishing (OIDC, `id-token: write`, no tokens or secrets).
  3. Only use `feat:` / `fix:` (or `feat!:` / `BREAKING CHANGE:`) for changes that affect consumers of the published package; use `docs:`, `ci:`, `chore:`, `test:`, `refactor:`, or `build:` for repository-only changes so empty releases are not cut.

## Branching & Merging Rules for Bots

- Never commit or push directly to `main`.
- Always work on a dedicated branch and open a pull request for review.
- **Bots merge only after the owner's explicit "yes".** Do not self-merge pull requests.
