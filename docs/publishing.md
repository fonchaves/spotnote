# Publishing (maintainers)

`@fonchaves/spotnote` is published to npmjs.com by GitHub Actions with [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers) (OIDC). No npm token is stored in the repository.

## How Automated Releases Work

1. Merging Conventional Commits (`feat:`, `fix:`, `feat!:`) into `main` runs `release-please` ([.github/workflows/release.yml](../.github/workflows/release.yml)), which opens or updates a release PR updating `package.json`, `.release-please-manifest.json`, and `CHANGELOG.md`.
2. Merging the release PR creates the GitHub Release and tag (`v*`), triggering the `publish` job.
3. The `publish` job runs with `permissions: { contents: read, id-token: write }` and **zero npm secrets**:
   - Verifies `npm >= 11.5.1` (required for native OIDC token exchange).
   - Runs `npm run check` (`lint`, `typecheck`, `build`, `test`, and `check:pack`).
   - Runs `gitleaks/gitleaks-action` (pinned by commit SHA) over the repository commits, then runs `gitleaks detect --no-git` over both the full checked-out repository tree (`git archive HEAD`) and the extracted npm tarball (`npm pack`).
   - Publishes with `npm publish --access public` using GitHub OIDC.

## npm Settings

The package's trusted publisher on npmjs.com must match this repository. Renaming the repository or the workflow file breaks publishing until it is updated:

| Setting              | Value          |
| -------------------- | -------------- |
| Provider             | GitHub Actions |
| Organization or user | `fonchaves`    |
| Repository           | `spotnote`     |
| Workflow filename    | `release.yml`  |
| Environment name     | _(blank)_      |

Under **Publishing access**, keep **Require two-factor authentication and disallow tokens** selected.

## Provenance

npm adds a provenance attestation on its own when a public package is published through Trusted Publishing from a public repository, so the workflow needs no `--provenance` flag. Versions up to 0.8.0 were published while the repository was private and have none.

---

## Leak Precautions

Every PR (`ci.yml`) and every publish run (`release.yml`) enforces three independent layers to keep private or accidental files out of the public npm tarball:

1. **Explicit `files` allowlist** in `package.json` (`dist`, `LICENSE`, `README.md`, plus `package.json`), with source maps disabled (`sourceMap: false`, `declarationMap: false`).
2. **Pack-content gate (`scripts/check-pack.mjs` / `npm run check:pack`)**: inspects `npm pack --dry-run --json` and fails on any env file (`.env*`), SQLite/database file (`*.sqlite*`, `*.db*`), key/certificate/credential file (`*.pem`, `*.key`, `.npmrc`, etc.), test or fixture file, source map (`*.map`), repository-only directory (`src/`, `scripts/`, `examples/`, `docs/`, `.github/`), or any file outside the `dist/*.{js,d.ts}` + root allowlist.
3. **Secret scanning (`gitleaks`, pinned by SHA)**: `ci.yml` scans PR and `main` commits with `gitleaks/gitleaks-action`, and `release.yml` additionally scans both the full tracked repository tree (`git archive HEAD`) and the extracted npm tarball before `npm publish` is called; any finding fails the job.
