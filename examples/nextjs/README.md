# Next.js App Router Example

Minimal 3-step reference showing how a Next.js App Router host app integrates `@fonchaves/spotnote`:

- `app/layout.tsx` — renders `<Spotnote />`, which checks `GET /api/spotnote/status` and loads nothing visible unless the signed-in user is enabled.
- `app/api/spotnote/[...path]/route.ts` — mounts `createSpotnote({ project, getUser })` serving `/status`, `/notes`, and `/admin` backed by Spotnote's own SQLite file (`SPOTNOTE_DB_PATH`).
- `.env.example` — server-only webhook and SQLite path environment variables.

Replace the placeholder `getSessionUser` helper in `app/api/spotnote/[...path]/route.ts` with your app's own session lookup.
