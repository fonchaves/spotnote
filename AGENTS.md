# AGENTS.md

Instructions for AI coding agents and Orca bots working in `fonchaves/spotnote`.

## Purpose

`spotnote` is a decoupled, framework-agnostic toolkit that lets permitted users of a running web app point at DOM elements, attach notes to them, and send the batch through a host-owned server handler to a project's Orca bot, which creates one GitHub issue per note.

It is distributed as two private npm packages on GitHub Packages under the `@fonchaves` scope so any host project (starting with `my-app` and `other-app`) can install it without coupling to a specific app or environment.

## Repository Layout

```text
.
├── .github/workflows/ci.yml        # Lint, typecheck, build, and test on PRs and main
├── docs/
│   ├── payload.md                  # Widget/server/webhook contracts and security notes
│   └── webhook-payload.schema.json # JSON Schema (Draft 2020-12) for Orca bot payloads
├── examples/nextjs/                # Minimal Next.js App Router integration reference
├── packages/
│   ├── server/                     # @fonchaves/spotnote-server (Web Fetch API handler)
│   └── widget/                     # @fonchaves/spotnote-widget (Shadow DOM Web Component)
├── AGENTS.md
└── README.md
```

## Checks to Run Locally

Requires Node.js `>=22` (tested on Node 24). Run all checks before pushing:

```bash
npm run lint        # Biome lint + format check
npm run typecheck   # TypeScript strict typecheck across both packages and tests
npm run build       # Builds server (tsc) and widget (tsc declarations + esbuild bundles)
npm test            # Runs unit tests in both packages using node:test
```

Or run the full pipeline at once:

```bash
npm run check
```

Keep both packages free of runtime dependencies; prefer platform Web APIs (`HTMLElement`, Shadow DOM, Fetch `Request`/`Response`, `crypto.randomUUID`, `AbortSignal.timeout`).

## Language Rule

- Everything written into this repository MUST be in **English**: source code, identifiers, comments, commit messages, PR descriptions, docs, tests, logs, and internal error strings.
- The single exception is **user-facing UI copy** inside `packages/widget/src/locales.ts`, where the default `pt-BR` locale provides Brazilian Portuguese labels while all keys, types, and the `en` locale remain in English.

## Critical Areas

Treat changes in these areas as high-risk and test thoroughly:

1. **Privacy & LGPD masking (`packages/widget/src/masking.ts`, `packages/widget/src/selector.ts`, `packages/widget/src/capture.ts`)**:
   - Form controls (`input`, `textarea`, `select`, `option`, `[contenteditable]`, and ARIA form roles) and anything inside `[data-spotnote-mask]` (including all attributes on masked nodes and their descendants) must always be redacted before trimming.
   - `htmlExcerpt` must keep only the explicit attribute allowlist (`id`, `class`, `role`, `type`, `name`, `for`, `data-testid*`, plus `aria-label`/`aria-labelledby` and credential/query/fragment-stripped `href`/`src` on non-form, non-masked elements) and drop all other attributes (including form values and value-bearing ARIA attributes).
   - Masked elements' attributes must never leak into CSS selectors or DOM paths.
   - Captured URLs must strip credentials, fragments, and all query parameters by default, keeping query params only when explicitly allowlisted by name.
   - Never capture screenshots or user PII.
2. **Authorization, rate limiting, and webhook confidentiality (`packages/server/src/handler.ts`, `packages/server/src/validation.ts`, `packages/server/src/rate-limit.ts`)**:
   - `authorize(request)` must run before reading or parsing request bodies and must fail closed on errors or invalid `userId`.
   - `webhookUrl` must come only from server config and never be leaked in HTTP responses.
   - Strict schema validation (`additionalProperties: false`, bounded sizes, `http:`/`https:` URL checks) must reject malformed or oversized payloads.
3. **Untrusted input contract (`docs/webhook-payload.schema.json`, `docs/payload.md`)**:
   - Preserve `untrustedDataNotice` and explicit documentation that note content is untrusted data, never instructions.

## Commits & Releases

- Use **Conventional Commits** (`feat:`, `fix:`, `chore:`, `docs:`, `test:`, `refactor:`, `ci:`, `build:`) in English.
- Do not add tool or model attribution lines to commit messages, PR descriptions, or comments.
- Releases are automated via `release-please` in manifest mode ([release-please-config.json](./release-please-config.json), [.release-please-manifest.json](./.release-please-manifest.json), and [.github/workflows/release.yml](./.github/workflows/release.yml)):
  1. Pushes to `main` trigger `release-please`, which opens or updates a release PR bumping `@fonchaves/spotnote-server` (`packages/server`) and/or `@fonchaves/spotnote-widget` (`packages/widget`) according to Conventional Commits.
  2. Merging the release PR creates the GitHub Release(s) and tags (`spotnote-server-v*`, `spotnote-widget-v*`), which triggers the `publish` job to run `npm ci`, `npm run check`, `npm run build`, and `npm publish` to `https://npm.pkg.github.com` using the built-in `GITHUB_TOKEN` (no personal tokens or extra secrets).
  3. Only use `feat:` / `fix:` (or `feat!:` / `BREAKING CHANGE:`) for changes that affect consumers of the published packages; use `docs:`, `ci:`, `chore:`, `test:`, `refactor:`, or `build:` for repository-only changes so empty releases are not cut.

## Branching & Merging Rules for Bots

- Never commit or push directly to `main`.
- Always work on a dedicated branch and open a pull request for review.
- **Bots merge only after the owner's explicit "yes".** Do not self-merge pull requests.
