# Contributing

Bug reports, ideas and pull requests are welcome. Open an issue before a large change, so we can
agree on it first. Small fixes can go straight to a pull request.

## Report a bug

[Open an issue](https://github.com/fonchaves/spotnote/issues) with the Spotnote version, your
framework, the browser, and what you expected to happen. Remove personal data, webhook URLs and
secrets from payloads, logs and screenshots.

For a security problem, follow [SECURITY.md](SECURITY.md) instead.

## Set up

You need Node.js 22.13 or newer. CI runs on Node 24.

```sh
npm install
npm run check   # lint, types, build, tests and package contents
```

`npm run lint:fix` fixes formatting. The tests use a simulated DOM, temporary SQLite files and a fake
webhook, so they need no network or accounts.

## Find your way around

- `src/widget/`: the `<spotnote-widget>` element, capture, masking, selectors and interface text
- `src/server/`: the route handler, validation, admin page, CSRF, SQLite store and webhook signing
- `src/react.ts` and `src/next.ts`: thin wrappers for React and Next.js
- `src/shared/`: types and redaction used on both sides
- `docs/payload.md`: the contract between widget, server and webhook

[AGENTS.md](AGENTS.md) has the full map and the areas that need extra care. It is written for coding
agents and useful to people too.

## Project rules

- No runtime dependencies. Use what browsers and Node.js already provide.
- Capture less, not more. A new captured field needs an issue first, redaction in the widget and on
  the server, and tests for both.
- Never log or return the webhook URL, token, signing secret or note text.
- A change to the payload updates `docs/payload.md` and the JSON Schema in the same pull request.
- Never remove or loosen a test to make the checks pass.
- Every file in `src/` starts with the license header, right after `'use client'` where there is one.
  Copy it from a neighboring file.
- Code, comments, docs and commits are in English. Interface text lives in `src/widget/locales.ts`,
  in every locale.

## Pull requests

Keep each one to a single change, add a test for it, and run `npm run check`. Add a screenshot when
the widget or the admin page looks different.

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/), which decide the
next version: `feat:` and `fix:` make a release, `docs:`, `test:`, `chore:` and the like do not. Mark a
breaking change with `!`. Leave `version` and `CHANGELOG.md` alone; the release updates them.

Maintainers: releases are described in [docs/publishing.md](docs/publishing.md).

## License

By contributing, you agree that your work is licensed under [MPL-2.0](LICENSE), like the rest of the
project.
