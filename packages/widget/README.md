# @fonchaves/spotnote-widget

Framework-agnostic Shadow DOM Web Component (`<spotnote-widget>`) for capturing element-anchored UI notes and sending them as a JSON batch.

- Zero runtime dependencies.
- Works on desktop (mouse + keyboard) and touch devices (tablets).
- Captures URL/route, stable CSS selector (`data-testid`/`id`/`aria-label`), DOM path, masked text, masked trimmed `outerHTML`, bounding box, viewport, and host `build` string.
- Always masks form field values and anything inside `[data-spotnote-mask]`. Never captures screenshots.
- Keeps failed batches in `localStorage` with a retry button; clears them on success.
- Requires Node.js `>=22`.

See the [repository README](../../README.md) and [payload specification](../../docs/payload.md) for full integration instructions.
