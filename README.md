# spotnote

Point at elements in a running web app, leave notes on each, and send the batch to your project's Orca bot so it turns each note into a GitHub issue.

`spotnote` is framework-agnostic and split into two zero-dependency private packages under the `@fonchaves` scope on GitHub Packages:

- **`@fonchaves/spotnote-widget`** — Shadow DOM Web Component (`<spotnote-widget>`) with inspect mode (desktop + touch), element-anchored pins, editable/removable note list, automatic masking of form fields and `[data-spotnote-mask]` subtrees, and `localStorage` persistence with retry on failed sends.
- **`@fonchaves/spotnote-server`** — Web Fetch API (`Request -> Promise<Response>`) handler with strict payload validation, host-owned `authorize(request)` permission check, pluggable per-user rate limiting, and server-side forwarding to your Orca webhook URL.

See [docs/payload.md](./docs/payload.md) and [docs/webhook-payload.schema.json](./docs/webhook-payload.schema.json) for the full payload contract and untrusted-input security guidelines.

---

## Installation (GitHub Packages)

Both packages are published privately to GitHub Packages under `@fonchaves`.

1. Point the `@fonchaves` scope to GitHub Packages in your project's `.npmrc`:

```ini
@fonchaves:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
```

2. Provide `NODE_AUTH_TOKEN` (a GitHub token with `read:packages`) in each environment:

- **Local development:** export `NODE_AUTH_TOKEN` in your shell (e.g. a personal access token with `read:packages`) before running `npm install`.
- **GitHub Actions CI:** pass `NODE_AUTH_TOKEN: ${{ secrets.GITHUB_TOKEN }}` to your install/build steps (after completing the one-time package access setup below).
- **Docker builds:** mount the token as a BuildKit secret so it is never persisted in an image layer:

  ```dockerfile
  RUN --mount=type=secret,id=npm_token \
    NODE_AUTH_TOKEN="$(cat /run/secrets/npm_token)" npm ci
  ```

  ```bash
  docker build --secret id=npm_token,env=NODE_AUTH_TOKEN .
  ```

3. **One-time owner setup (package access):** in GitHub, open **Package settings** → **Manage Actions access** for both `@fonchaves/spotnote-widget` and `@fonchaves/spotnote-server`, and grant **Read** access to each consumer repository (`my-org/my-app`, `my-org/other-app`) so their workflows can install the packages with their own `GITHUB_TOKEN`.

4. Install both packages:

```bash
npm install @fonchaves/spotnote-widget @fonchaves/spotnote-server
```

---

## Next.js (App Router) Integration

A complete minimal example lives in [examples/nextjs/](./examples/nextjs/).

### 1. Configure environment variables

Keep the Orca webhook URL and any webhook secret **server-only** (never prefix them with `NEXT_PUBLIC_`).

```bash
# Server-only (required)
SPOTNOTE_WEBHOOK_URL="https://orca.example.com/webhooks/my-app-bot"
SPOTNOTE_APP_NAME="my-app"
SPOTNOTE_APP_REPO="my-org/my-app"

# Server-only (optional bearer token if your webhook requires auth)
SPOTNOTE_WEBHOOK_TOKEN=""

# Public build identifier passed to the widget (optional)
NEXT_PUBLIC_APP_BUILD="2026.12.02-abc1234"
```

### 2. Mount the server handler (`app/api/spotnote/route.ts`)

Your host app owns authentication and the admin setting deciding who can submit spotnotes. Return `{ allowed: true, userId }` with your app's **internal user ID** only (never email or name), or `{ allowed: false, status: 401 | 403 }`.

```ts
import { createSpotnoteHandler } from '@fonchaves/spotnote-server';
// Replace with your app's session and admin-permission lookup:
// import { getSessionUser, isSpotnoteEnabledForUser } from '@/lib/auth';

const webhookUrl = process.env.SPOTNOTE_WEBHOOK_URL;
const appName = process.env.SPOTNOTE_APP_NAME;
const appRepo = process.env.SPOTNOTE_APP_REPO;

if (!webhookUrl || !appName || !appRepo) {
  throw new Error(
    'Missing required Spotnote env vars: SPOTNOTE_WEBHOOK_URL, SPOTNOTE_APP_NAME, SPOTNOTE_APP_REPO',
  );
}

export const POST = createSpotnoteHandler({
  app: {
    name: appName,
    repo: appRepo,
    build: process.env.NEXT_PUBLIC_APP_BUILD,
  },
  webhookUrl,
  webhookHeaders: process.env.SPOTNOTE_WEBHOOK_TOKEN
    ? { Authorization: `Bearer ${process.env.SPOTNOTE_WEBHOOK_TOKEN}` }
    : undefined,
  async authorize(request) {
    const user = await getSessionUser(request);
    if (!user) {
      return { allowed: false, status: 401 };
    }

    // Host app owns the admin toggle / role check for spotnote access.
    const canUseSpotnote = await isSpotnoteEnabledForUser(user.id);
    if (!canUseSpotnote) {
      return { allowed: false, status: 403 };
    }

    return { allowed: true, userId: user.id };
  },
  rateLimit: {
    limit: 10,
    windowMs: 60_000,
    // For multi-instance deployments, pass a shared RateLimitStore (e.g. Redis).
  },
});
```

### 3. Mount the widget in a Client Component (`components/SpotnoteMount.tsx`)

Render `<spotnote-widget>` only when the server already determined the current user is permitted by the host app's admin setting. The server handler still enforces `authorize(request)` on every `POST`.

```tsx
'use client';

import { useEffect } from 'react';

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'spotnote-widget': React.DetailedHTMLProps<
        React.HTMLAttributes<HTMLElement> & {
          endpoint?: string;
          build?: string;
          locale?: 'pt-BR' | 'en';
          position?: 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';
          'storage-key'?: string;
          'allowed-query-params'?: string;
        },
        HTMLElement
      >;
    }
  }
}

interface SpotnoteMountProps {
  enabled: boolean;
  build?: string;
}

export function SpotnoteMount({ enabled, build }: SpotnoteMountProps) {
  useEffect(() => {
    if (!enabled) {
      return;
    }
    void import('@fonchaves/spotnote-widget');
  }, [enabled]);

  if (!enabled) {
    return null;
  }

  return (
    <spotnote-widget
      endpoint="/api/spotnote"
      build={build ?? process.env.NEXT_PUBLIC_APP_BUILD ?? ''}
      locale="pt-BR"
    />
  );
}
```

Then include `<SpotnoteMount enabled={canUseSpotnote} />` in your root layout (Server Component) after checking the signed-in user's admin setting.

---

## Widget Configuration

| Attribute | JS Property | Default | Description |
| --- | --- | --- | --- |
| `endpoint` | `endpoint` | `""` | URL to `POST` the JSON batch to (for example, `/api/spotnote`). |
| `build` | `build` | `""` | Host app build string included in the batch payload. |
| `locale` | `locale` | `"pt-BR"` | Built-in UI copy locale (`"pt-BR"` or `"en"`). |
| `position` | `position` | `"bottom-right"` | Dock and panel corner (`bottom-right`, `bottom-left`, `top-right`, `top-left`). |
| `storage-key` | `storageKey` | `"spotnote:failed-batch"` | `localStorage` key used to retain a batch after a failed send. |
| `allowed-query-params` | `allowedQueryParams` | `[]` | Comma-separated attribute (or string iterable property) of query parameter names explicitly allowed in captured URLs/routes. Fragments and non-allowlisted query params are always dropped. |
| `disabled` | `disabled` | `false` | Hides and disables the widget. |
| — | `labels` | `undefined` | Partial `SpotnoteLabels` override for custom UI copy or error strings. |
| — | `headers` | `undefined` | Optional `Record<string, string>` or async factory for extra request headers (e.g. CSRF token). |
| — | `credentials` | `"same-origin"` | Fetch `credentials` mode. |

Custom DOM events emitted by `<spotnote-widget>` (`bubbles: true, composed: true`):

- `spotnote:sent` — `detail: { batchId?: string; noteCount: number }`
- `spotnote:error` — `detail: { code: SpotnoteErrorCode; status: number; message: string }`

---

## Privacy & Masking (LGPD)

- **No screenshots** are taken.
- **URLs** capture only `origin + pathname` by default; credentials, fragments, and query parameters are stripped unless specific query parameter names are explicitly allowlisted via `allowed-query-params`.
- **Form controls & attribute allowlist:** Native form fields (`<input>`, `<textarea>`, `<select>`, `<option>`, `[contenteditable]`) and ARIA form roles never emit values or value-bearing ARIA attributes (`aria-valuenow`, `aria-valuetext`, etc.). Captured `htmlExcerpt` keeps only a strict structural attribute allowlist (`id`, `class`, `role`, `type`, `name`, `for`, `data-testid*`, plus `aria-label`/`aria-labelledby` and credential/query/fragment-stripped `href`/`src` on non-form, non-masked elements) and drops all other attributes.
- Mark any sensitive DOM container or element with `data-spotnote-mask`:

```html
<section data-spotnote-mask>
  <p>CPF: 123.456.789-00</p>
</section>
```

Everything inside `[data-spotnote-mask]` is redacted in both `elementText` and `htmlExcerpt`, and its `aria-label` is excluded from CSS selectors.

---

## Development

```bash
npm install
npm run check   # lint + typecheck + build + test
```

See [AGENTS.md](./AGENTS.md) for repository conventions and workflows.
