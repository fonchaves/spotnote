# @fonchaves/spotnote-server

Framework-agnostic Web Fetch API (`Request -> Promise<Response>`) request handler for `@fonchaves/spotnote-widget` batches.

- Zero runtime dependencies.
- Enforces host-owned `authorize(request)` returning the app's internal `userId` (or denying with `401`/`403`).
- Pluggable per-user `RateLimitStore` with a bounded sliding-window `MemoryRateLimitStore` default.
- Strict payload schema validation and raw byte-size limits.
- Forwards validated batches enriched with `reporter.userId`, `app.name`, `app.repo`, and `untrustedDataNotice` to a server-configured Orca webhook URL.
- Requires Node.js `>=22`.

See the [repository README](../../README.md) and [payload specification](../../docs/payload.md) for full integration instructions.
