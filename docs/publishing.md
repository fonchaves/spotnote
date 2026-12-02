# Publishing `@fonchaves/spotnote` to npmjs.com

`@fonchaves/spotnote` is published as a **public** MIT-licensed package on `npmjs.com` from the private `fonchaves/spotnote` repository using **npm Trusted Publishing (OIDC)** — no `NPM_TOKEN` or long-lived registry secret is stored in GitHub Actions.

## One-Time Owner Setup

npm requires a package name to already exist on `npmjs.com` before a Trusted Publisher can be linked to it. Complete these steps once before merging the first v0.3 release PR:

### 1. Verify npm account (`lfchaves`) and `fonchaves` organization scope

1. Sign in to [npmjs.com](https://www.npmjs.com/) as **`lfchaves`** (with two-factor authentication enabled).
2. Confirm that the **`fonchaves`** npm organization exists (`https://www.npmjs.com/org/fonchaves`) and that `lfchaves` is an **Owner** (or Admin with publish & package-settings permission) for the `@fonchaves` org scope.
   - Public packages under an npm organization are free; ensure you pass `--access public` on the initial publish because scoped packages default to restricted access.

### 2. Perform the one-time initial publish (bootstrap the package name)

Because npm does not allow pre-registering a Trusted Publisher for a package that does not yet exist on the registry, publish an initial placeholder version once from your local machine as `lfchaves` (2FA prompt will appear during `npm login` / `npm publish`) right before configuring the Trusted Publisher and merging the `v0.3.0` release PR:

```bash
# In a temporary empty directory (not your working clone):
mkdir /tmp/spotnote-bootstrap && cd /tmp/spotnote-bootstrap
cat <<'EOF' > package.json
{
  "name": "@fonchaves/spotnote",
  "version": "0.0.0-placeholder",
  "description": "Placeholder package for npm trusted publisher setup.",
  "license": "MIT",
  "repository": {
    "type": "git",
    "url": "git+https://github.com/fonchaves/spotnote.git"
  }
}
EOF

npm login              # Sign in as lfchaves (2FA)
npm whoami             # Verify: lfchaves
npm publish --access public
cd - && rm -rf /tmp/spotnote-bootstrap
```

_(Publishing `0.0.0-placeholder` creates `@fonchaves/spotnote` under the `fonchaves` npm org and lets `release-please`'s `v0.3.0` release PR perform the very first real OIDC publish automatically once merged.)_

### 3. Register the GitHub Actions Trusted Publisher on npm

1. While signed in as `lfchaves` (owner of the `fonchaves` npm org), open `https://www.npmjs.com/package/@fonchaves/spotnote/access` (or navigate to **@fonchaves/spotnote** → **Settings** → **Trusted Publisher**).
2. Select **GitHub Actions** as the provider and fill in:
   - **Organization or user:** `fonchaves`
   - **Repository:** `spotnote`
   - **Workflow filename:** `release.yml`
   - **Environment name:** _(leave blank)_
3. Click **Save**.

Alternatively, configure the same trust relationship from your terminal with npm CLI `>= 11.5.1` (while logged in as `lfchaves` with 2FA):

```bash
npm trust github @fonchaves/spotnote \
  --file release.yml \
  --repo fonchaves/spotnote
```

> [!IMPORTANT]
> Complete your first OIDC publish (by merging the `v0.3.0` release PR) within **2 days** of creating the Trusted Publisher configuration on npm; otherwise npm expires an unused Trusted Publisher configuration and it must be re-added.

### 4. Harden package publishing access (recommended)

After the `v0.3.0` release workflow succeeds via OIDC:

1. Return to `https://www.npmjs.com/package/@fonchaves/spotnote/access`.
2. Under **Publishing access**, select **Require two-factor authentication and disallow tokens** so only the registered GitHub Actions Trusted Publisher (or an interactive 2FA login by an authorized `fonchaves` org member) can publish new versions.

---

## How Automated Releases Work

1. Merging Conventional Commits (`feat:`, `fix:`, `feat!:`) into `main` runs `release-please` ([.github/workflows/release.yml](../.github/workflows/release.yml)), which opens or updates a release PR updating `package.json`, `.release-please-manifest.json`, and `CHANGELOG.md`.
2. Merging the release PR creates the GitHub Release and tag (`v*`), triggering the `publish` job.
3. The `publish` job runs with `permissions: { contents: read, id-token: write }` and **zero npm secrets**:
   - Verifies `npm >= 11.5.1` (required for native OIDC token exchange).
   - Runs `npm run check` (`lint`, `typecheck`, `build`, `test`, and `check:pack`).
   - Runs `gitleaks/gitleaks-action` (pinned by commit SHA) over the repository commits, then runs `gitleaks detect --no-git` over both the full checked-out repository tree (`git archive HEAD`) and the extracted npm tarball (`npm pack`).
   - Publishes with `npm publish --access public` using GitHub OIDC.

### Note on Private Repositories and Provenance

`fonchaves/spotnote` is a private GitHub repository publishing a public package on npmjs.com:

- **OIDC Trusted Publishing works** from private repositories (npm exchanges the GitHub Actions OIDC token for a short-lived publish token).
- **npm Provenance attestations are not supported for private repositories**, so the workflow intentionally omits `--provenance` and `publishConfig.provenance`. npm automatically skips provenance when the OIDC token reports `repository_visibility !== "public"`.

---

## Leak Precautions

Every PR (`ci.yml`) and every publish run (`release.yml`) enforces three independent layers to keep private or accidental files out of the public npm tarball:

1. **Explicit `files` allowlist** in `package.json` (`dist`, `LICENSE`, `README.md`, plus `package.json`), with source maps disabled (`sourceMap: false`, `declarationMap: false`).
2. **Pack-content gate (`scripts/check-pack.mjs` / `npm run check:pack`)**: inspects `npm pack --dry-run --json` and fails on any env file (`.env*`), SQLite/database file (`*.sqlite*`, `*.db*`), key/certificate/credential file (`*.pem`, `*.key`, `.npmrc`, etc.), test or fixture file, source map (`*.map`), repository-only directory (`src/`, `scripts/`, `examples/`, `docs/`, `.github/`), or any file outside the `dist/*.{js,d.ts}` + root allowlist.
3. **Secret scanning (`gitleaks`, pinned by SHA)**: `ci.yml` scans PR and `main` commits with `gitleaks/gitleaks-action`, and `release.yml` additionally scans both the full tracked repository tree (`git archive HEAD`) and the extracted npm tarball before `npm publish` is called; any finding fails the job.
