# Configuration

Everything beyond the [setup steps](../README.md#get-started). The only required settings are `project`, `getUser` and `SPOTNOTE_WEBHOOK_URL`.

## Environment variables

Keep webhook and database variables **server-only** (never prefix them with `NEXT_PUBLIC_`):

```bash
# Required (server-only): where notes are sent
SPOTNOTE_WEBHOOK_URL="https://hooks.example.com/spotnote"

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

When `SPOTNOTE_WEBHOOK_SECRET` (or the `webhookSecret` option, which wins) is set, every webhook call is signed so the receiver can check who sent it and reject replays. Spotnote only signs; the receiver must verify. A malformed secret makes `/notes` answer `503` instead of sending unsigned. See [webhook signing](./payload.md#webhook-signing).

## Mount path and query parameters

If you mount the route outside `/api/spotnote` (for example, `app/api/feedback/[...path]/route.ts`), pass the same `basePath` to both `createSpotnote({ basePath: '/api/feedback', ... })` and `<Spotnote basePath="/api/feedback" />`. Likewise, if you allowlist query parameter names via `<Spotnote allowedQueryParams={['tab']} />`, pass the same `allowedQueryParams` to `createSpotnote({ allowedQueryParams: ['tab'], ... })` so the server preserves them during defense-in-depth sanitization.

## SQLite file (Docker and Compose)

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

## Admin page

Users for whom `getUser(request)` returns `isAdmin: true` can visit `/api/spotnote/admin` in their browser to enable, disable, or remove users by email for the configured `project`.

- **Access control:** Returns `401` when unauthenticated and `403` when `isAdmin !== true`.
- **CSRF & same-origin protection:** Every state-changing `POST` checks same-origin headers (`Sec-Fetch-Site`, `Origin`/`Referer`) and verifies an HMAC-signed double-submit cookie (`HttpOnly; SameSite=Strict`) bound to the current project and admin user ID.
- **Strict CSP friendly:** The admin page uses plain server-rendered HTML forms with **zero JavaScript** and loads its stylesheet from the same-origin `/api/spotnote/admin/styles.css` route. It sends `Content-Security-Policy: default-src 'none'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`, requiring no CSP nonces, hashes, or `'unsafe-inline'`.

## Customization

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
/>;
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
/>;
```

On `<spotnote-widget>`, assign `el.getContext = () => ({ ... })` as a DOM property. Spotnote validates the return value as plain JSON, enforces depth (4), key (50), string (256), array (32), and byte (2 KiB) limits, and redacts PII patterns before forwarding it in `context.hostContext`.

## Content Security Policy

Spotnote works under strict nonce-based CSPs (without `'unsafe-inline'`):

- **Widget (`<Spotnote />` and `<spotnote-widget>`):**
  - Applies its Shadow DOM styles via a shared constructable stylesheet (`new CSSStyleSheet()` + `shadowRoot.adoptedStyleSheets`), which `style-src` does not gate, and updates dynamic positions only through CSSOM properties (`element.style.*`) rather than `style=""` attributes. No `style-src` hashes, nonces, or `'unsafe-inline'` are required in modern browsers.
  - On older browsers without `adoptedStyleSheets`, the widget falls back to an inline `<style>` inside its Shadow DOM. If you need to support that fallback under a strict `style-src`, pass the request's CSP nonce via `<Spotnote nonce={nonce} />` or `<spotnote-widget nonce="...">`.
  - Ensure `connect-src` allows `'self'` (or the origin of `endpoint` / `basePath`) so `/status` and `/notes` requests succeed.
- **Admin page (`/api/spotnote/admin`):**
  - Serves zero inline scripts or inline styles and emits its own strict `Content-Security-Policy: default-src 'none'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'` header, loading `/api/spotnote/admin/styles.css` from `'self'`. No host CSP changes are needed.

## Without Next.js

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
