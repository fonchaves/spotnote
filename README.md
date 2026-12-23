# spotnote

Point at elements in a running web app, leave notes on each, and send the batch to your project's Orca bot so it turns each note into a GitHub issue.

`@fonchaves/spotnote` is a single self-contained, zero-dependency, MIT-licensed public package on `npmjs.com`:

- **Widget & React component (`@fonchaves/spotnote`, `@fonchaves/spotnote/react`, `@fonchaves/spotnote/widget`, `@fonchaves/spotnote/bundle`)** — `<Spotnote />` checks `GET /api/spotnote/status` and loads nothing visible for non-enabled or signed-out users; enabled users get a Shadow DOM `<spotnote-widget>` with inspect mode (desktop + touch), element-anchored pins, editable notes, safe-by-default LGPD capture, and `localStorage` retry on failed sends.
- **Self-contained server (`@fonchaves/spotnote/next`, `@fonchaves/spotnote/server`)** — handles `/status`, `/notes` (strict schema validation, size limits, per-user rate limit, webhook forwarding), and `/admin` (CSRF-protected, zero-JS HTML page where app admins enable/disable users by email). Persists only in its own SQLite file via Node's built-in `node:sqlite`, never touching the host app's database.

Requires **Node.js >= 22.13.0** (tested on Node 24).

See [docs/payload.md](./docs/payload.md), [docs/webhook-payload.schema.json](./docs/webhook-payload.schema.json), and [docs/publishing.md](./docs/publishing.md).

---

## 3-Step Next.js (App Router) Integration

A minimal reference example lives in [examples/nextjs/](./examples/nextjs/).

### Step 1: Install the package

```bash
npm install @fonchaves/spotnote
```

### Step 2: Add one line to your root layout (`app/layout.tsx`)

`<Spotnote />` is a Client Component that checks `GET /api/spotnote/status` on mount. Signed-out and non-enabled users render nothing and never load the widget bundle.

```tsx
import { Spotnote } from '@fonchaves/spotnote';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>
        {children}
        <Spotnote build={process.env.NEXT_PUBLIC_APP_BUILD} />
      </body>
    </html>
  );
}
```

### Step 3: Add the catch-all route (`app/api/spotnote/[...path]/route.ts`)

Provide only `project` and a tiny `getUser(request)` adapter returning `{ id, email, isAdmin }` or `null`. Because Spotnote authorizes users by email, **return only a verified email address; return `null` otherwise**:

```ts
import { createSpotnote } from '@fonchaves/spotnote/next';
import { getSessionUser } from '@/lib/auth';

export const { GET, POST } = createSpotnote({
  project: 'my-app',
  async getUser(request) {
    const user = await getSessionUser(request);
    if (!user || !user.emailVerified) {
      return null;
    }
    return {
      id: user.id,
      email: user.email,
      isAdmin: user.role === 'admin',
    };
  },
});
```

If you mount the route outside `/api/spotnote` (for example, `app/api/feedback/[...path]/route.ts`), pass the same `basePath` to both `createSpotnote({ basePath: '/api/feedback', ... })` and `<Spotnote basePath="/api/feedback" />`. Likewise, if you allowlist query parameter names via `<Spotnote allowedQueryParams={['tab']} />`, pass the same `allowedQueryParams` to `createSpotnote({ allowedQueryParams: ['tab'], ... })` so the server preserves them during defense-in-depth sanitization.

### Environment variables

Keep webhook and database variables **server-only** (never prefix them with `NEXT_PUBLIC_`):

```bash
# Required (server-only): Orca bot webhook URL
SPOTNOTE_WEBHOOK_URL="https://orca.example.com/webhooks/my-app-bot"

# Recommended (server-only): path to Spotnote's dedicated SQLite file.
# If unset, Spotnote logs a warning and falls back to an in-memory DB.
SPOTNOTE_DB_PATH="/var/lib/spotnote/spotnote.sqlite"

# Optional (server-only)
SPOTNOTE_APP_REPO="my-org/my-app"
SPOTNOTE_WEBHOOK_TOKEN=""
# Signs webhook calls (Standard Webhooks). Generate with:
#   echo "whsec_$(openssl rand -base64 32)"
SPOTNOTE_WEBHOOK_SECRET=""
SPOTNOTE_PROJECT="my-app"

# Optional (public): build identifier included in submitted batches
NEXT_PUBLIC_APP_BUILD="2026.12.02-abc1234"
```

When `SPOTNOTE_WEBHOOK_SECRET` (or the `webhookSecret` option, which wins) is set, every webhook call is signed so the receiver can check who sent it and reject replays. Spotnote only signs; the receiver must verify. A malformed secret makes `/notes` answer `503` instead of sending unsigned. See [webhook signing](./docs/payload.md#webhook-signing).

---

## SQLite Persistence (Docker & Compose)

Spotnote stores enabled user emails in its own SQLite file (`node:sqlite`, WAL mode, automatic versioned migrations on first use) and never touches your application's database.

In your **Dockerfile**, create a writable directory owned by the runtime user:

```dockerfile
RUN mkdir -p /var/lib/spotnote && chown -R node:node /var/lib/spotnote
```

In your **Docker Compose** file, mount a named volume at that directory and point `SPOTNOTE_DB_PATH` inside it:

```yaml
services:
  web:
    environment:
      SPOTNOTE_WEBHOOK_URL: ${SPOTNOTE_WEBHOOK_URL}
      SPOTNOTE_WEBHOOK_SECRET: ${SPOTNOTE_WEBHOOK_SECRET:-}
      SPOTNOTE_DB_PATH: /var/lib/spotnote/spotnote.sqlite
    volumes:
      - spotnote-data:/var/lib/spotnote

volumes:
  spotnote-data:
```

If `SPOTNOTE_DB_PATH` is unset, Spotnote logs a warning and uses an in-memory SQLite database (`:memory:`) so local development works immediately without extra setup.

---

## Admin Page (`/api/spotnote/admin`)

Users for whom `getUser(request)` returns `isAdmin: true` can visit `/api/spotnote/admin` in their browser to enable, disable, or remove users by email for the configured `project`.

- **Access control:** Returns `401` when unauthenticated and `403` when `isAdmin !== true`.
- **CSRF & same-origin protection:** Every state-changing `POST` checks same-origin headers (`Sec-Fetch-Site`, `Origin`/`Referer`) and verifies an HMAC-signed double-submit cookie (`HttpOnly; SameSite=Strict`) bound to the current project and admin user ID.
- **Strict CSP friendly:** The admin page uses plain server-rendered HTML forms with **zero JavaScript** and loads its stylesheet from the same-origin `/api/spotnote/admin/styles.css` route. It sends `Content-Security-Policy: default-src 'none'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`, requiring no CSP nonces, hashes, or `'unsafe-inline'`.

---

## Customization (Theming, Offsets & Strings)

All customization options are optional. With no extra configuration, `<Spotnote />` and `<spotnote-widget>` keep their default bottom-right placement, `pt-BR` copy, and `auto` theme (which follows the user's OS `prefers-color-scheme`).

### Theming (`theme` & CSS Custom Properties)

Set `theme` on `<Spotnote theme="dark" />` or `<spotnote-widget theme="dark">` to `'light'`, `'dark'`, or `'auto'` (default `'auto'`). Under `'auto'`, the widget uses the light palette and switches to the dark palette when `prefers-color-scheme: dark` matches.

Override any color token from outside the Shadow DOM using CSS custom properties on `:root` or `spotnote-widget`:

```css
spotnote-widget {
  --spotnote-surface: #18181b;
  --spotnote-surface-subtle: #27272a;
  --spotnote-surface-hover: #3f3f46;
  --spotnote-border: #3f3f46;
  --spotnote-border-strong: #52525b;
  --spotnote-text: #fafafa;
  --spotnote-text-muted: #d4d4d8;
  --spotnote-accent: #2563eb;
  --spotnote-accent-hover: #1d4ed8;
  --spotnote-accent-text: #ffffff;
  --spotnote-dock-bg: #fafafa;
  --spotnote-dock-bg-hover: #e4e4e7;
  --spotnote-dock-text: #18181b;
  --spotnote-danger-bg: #450a0a;
  --spotnote-danger-border: #991b1b;
  --spotnote-danger-text: #fecaca;
  --spotnote-danger-accent: #dc2626;
}
```

### Offsets & Safe Areas

Dock and panel offsets default to `16px` plus `env(safe-area-inset-*)` on mobile viewports. Override them from outside the Shadow DOM to clear fixed headers, bottom navigation bars, or custom stacking layers:

```css
@media (max-width: 1024px) {
  spotnote-widget {
    --spotnote-offset-x: 16px;
    --spotnote-offset-y: 80px;
    --spotnote-z-index: 2147483640;
  }
}
```

### Locales & Custom Strings (`locale` & `labels`)

Built-in locales are `'pt-BR'` (default), `'en'`, and `'es'`. Pass `labels` to override any subset of UI strings (including individual `errorMessages`):

```tsx
<Spotnote
  locale="es"
  labels={{
    inspectButton: 'Reportar',
    errorMessages: {
      NETWORK_ERROR: 'Sin conexión. Inténtalo de nuevo.',
    },
  }}
/>
```

On `<spotnote-widget>`, `locale="es"` can be set as an attribute and `el.labels = { ... }` as a DOM property.

### Optional Host Context (`getContext`)

Host apps can optionally pass a `getContext()` callback returning an opaque plain JSON object (such as plan tier, role, or active feature flags). Without it, nothing changes:

```tsx
<Spotnote
  build={process.env.NEXT_PUBLIC_APP_BUILD}
  getContext={() => ({
    plan: workspace.plan,
    role: user.role,
    flags: { compactSidebar: featureFlags.compactSidebar },
  })}
/>
```

On `<spotnote-widget>`, assign `el.getContext = () => ({ ... })` as a DOM property. Spotnote validates the return value as plain JSON, enforces depth (4), key (50), string (256), array (32), and byte (2 KiB) limits, and redacts PII patterns before forwarding it in `context.hostContext`.

---

## Content Security Policy (CSP)

Spotnote works under strict nonce-based CSPs (without `'unsafe-inline'`):

- **Widget (`<Spotnote />` and `<spotnote-widget>`):**
  - Applies its Shadow DOM styles via a shared constructable stylesheet (`new CSSStyleSheet()` + `shadowRoot.adoptedStyleSheets`), which `style-src` does not gate, and updates dynamic positions only through CSSOM properties (`element.style.*`) rather than `style=""` attributes. No `style-src` hashes, nonces, or `'unsafe-inline'` are required in modern browsers.
  - On older browsers without `adoptedStyleSheets`, the widget falls back to an inline `<style>` inside its Shadow DOM. If you need to support that fallback under a strict `style-src`, pass the request's CSP nonce via `<Spotnote nonce={nonce} />` or `<spotnote-widget nonce="...">`.
  - Ensure `connect-src` allows `'self'` (or the origin of `endpoint` / `basePath`) so `/status` and `/notes` requests succeed.
- **Admin page (`/api/spotnote/admin`):**
  - Serves zero inline scripts or inline styles and emits its own strict `Content-Security-Policy: default-src 'none'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'` header, loading `/api/spotnote/admin/styles.css` from `'self'`. No host CSP changes are needed.

---

## Removing Spotnote

Removing Spotnote from a host app takes the same small footprint:

1. Delete `app/api/spotnote/[...path]/route.ts`.
2. Remove `<Spotnote />` (and its import) from `app/layout.tsx`.
3. Run `npm uninstall @fonchaves/spotnote`, remove the `/var/lib/spotnote` line from your `Dockerfile`, and remove `SPOTNOTE_*` env vars and the `spotnote-data` Compose volume.

No host app database migrations, tables, or `data-spotnote-mask` edits need to be unwound.

### Removing a user's data

Spotnote only stores enabled/disabled user emails (and `updated_by` audit references) in its own SQLite database; note payloads are forwarded directly to the webhook and never persisted in SQLite. You can remove a user's Spotnote data in two ways:

1. **Admin page (default):** Visit `/api/spotnote/admin` and click **Remove** next to the user. Hosts do not need any extra code for this.
2. **Optional programmatic erasure (`removeUser`):** If your host app has an automated account-deletion flow, you can optionally call `removeUser` to delete the user's SQLite row, scrub their email from `updated_by` audit references for the project, and (on a server instance) clear any in-memory or pluggable rate-limit entry for `userId`:

```ts
// Option A: standalone export (reads SPOTNOTE_DB_PATH and optional SPOTNOTE_PROJECT)
import { removeUser } from '@fonchaves/spotnote/next'; // or '@fonchaves/spotnote/server'

await removeUser({
  project: 'my-app',
  email: deletedUser.email,
});

// Option B: method on the object returned by createSpotnote() / createSpotnoteServer()
// (also clears the instance's rate-limit entry when userId is provided)
await spotnote.removeUser({
  email: deletedUser.email,
  userId: deletedUser.id,
});
```

---

## Framework-Agnostic Usage (Non-Next.js)

### Server (`@fonchaves/spotnote/server`)

`createSpotnoteServer` returns a standard Web Fetch API handler `(request: Request) => Promise<Response>` compatible with Hono, Express adapters, Node HTTP servers, Fastify, Remix, SvelteKit, etc.:

```ts
import { createSpotnoteServer } from '@fonchaves/spotnote/server';

const spotnote = createSpotnoteServer({
  project: 'my-app',
  basePath: '/api/spotnote',
  getUser: async (request) => getSessionUser(request),
});

// Forward GET/POST requests under /api/spotnote/* to spotnote.handler(request)
```

### Browser custom element (`@fonchaves/spotnote/widget` or `@fonchaves/spotnote/bundle`)

```html
<script type="module">
  import '@fonchaves/spotnote/widget';
</script>
<spotnote-widget base-path="/api/spotnote" locale="pt-BR"></spotnote-widget>
```

When `base-path` is set (without `endpoint`), `<spotnote-widget>` checks `GET <base-path>/status` first and keeps itself unmounted/hidden unless `{ enabled: true }` is returned.

---

## Safe-by-Default Capture (LGPD)

- **No screenshots** are taken.
- **Structure first:** Captures `tag`, `role`, `ariaLabel`, `testId`, `route`, `url`, `selector`, `domPath`, nearest stable `anchor` (`data-testid`, stable `id`, `aria-label`, or section heading), `boundingBox`, `viewport` (including scroll position and `devicePixelRatio`), `environment` (`<html lang>`, `prefers-color-scheme`, and sanitized `<html>` `class`/`data-*`), allowlisted UI `state` attributes on the element and its ancestors, optional `hostContext`, and `build`.
- **URL sanitization:** Captures only `origin + pathname` by default; credentials, fragments, and query parameters are stripped unless explicitly allowlisted by name on **both** the client (`allowedQueryParams` / `allowed-query-params`) and the server (`createSpotnote({ allowedQueryParams })` / `createSpotnoteServer({ allowedQueryParams })`).
- **Automatic PII & free-text protection:**
  - Native form controls (`<input>`, `<textarea>`, `<select>`, `<option>`, `[contenteditable]`) and ARIA form roles never emit values or value-bearing ARIA/state attributes.
  - Email addresses, CPFs, CNPJs, phone numbers, `dd/mm/yyyy` dates, and payment card-like digit sequences are redacted with `[REDACTED]` by default in captured text, HTML excerpts, anchors, `<html>` attributes, UI state, host `getContext()` output, URLs, and selectors/DOM paths — and re-sanitized server-side before forwarding to the webhook.
  - Long free-text blocks (> 80 characters) and cumulative text exceeding the `htmlExcerpt` text budget (160 characters) are replaced with `[REDACTED]`, keeping only short static UI labels (with readable spacing between text nodes).
  - Captured `htmlExcerpt` keeps only a strict structural attribute allowlist (`id`, `class`, `role`, `type`, `name`, `for`, `data-testid*`, plus sanitized `aria-label`/`aria-labelledby` and credential/query/fragment-stripped `href`/`src` on non-form, non-masked elements).
  - Captured `state` keeps only explicitly allowlisted standard ARIA/HTML and headless UI library state attributes (`aria-expanded`, `aria-pressed`, `aria-selected`, `aria-current`, `aria-disabled`, `open`, `disabled`, and `data-state`-style attributes from Radix UI / Base UI), truncated after PII redaction.
- **Optional explicit masking (`data-spotnote-mask`):** Pattern and length heuristics cannot distinguish short unpatterned personal text (such as person names, short addresses, or currency amounts) from static UI labels. Place `data-spotnote-mask` on tables, cards, or lists displaying people or customer records to redact their entire subtree, anchors, state, and attributes unconditionally.
- **User data erasure:** Spotnote persists only enabled/disabled user emails (and `updated_by` audit references) in its own SQLite file. Admins can erase a user at any time via the **Remove** button on `/api/spotnote/admin` (the default, requiring zero host code), or hosts can optionally call `removeUser` from `@fonchaves/spotnote/next` / `@fonchaves/spotnote/server` (or `spotnote.removeUser({ email, userId })` on the `createSpotnote` / `createSpotnoteServer` instance) during account deletion. See [Removing a user's data](#removing-a-users-data).

---

## Development

```bash
npm install
npm run check   # lint + typecheck + build + test + pack check
```

See [AGENTS.md](./AGENTS.md) for repository conventions and workflows.
