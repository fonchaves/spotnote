# Next.js App Router Example

Minimal reference files showing how a Next.js App Router host app integrates `@fonchaves/spotnote-server` and `@fonchaves/spotnote-widget`:

- `app/api/spotnote/route.ts` — mounts `createSpotnoteHandler`, authenticates the user, enforces the host app's admin setting, and forwards validated batches to `SPOTNOTE_WEBHOOK_URL`.
- `components/SpotnoteMount.tsx` — lazy-loads `@fonchaves/spotnote-widget` on the client and renders `<spotnote-widget>` only when `enabled` is true.
- `.env.example` — required server-only and optional public environment variables.

Replace the placeholder `getSessionUser` / `isSpotnoteEnabledForUser` helpers in `app/api/spotnote/route.ts` with your app's own session and admin-settings lookup.
