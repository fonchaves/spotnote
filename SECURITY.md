# Security

Spotnote reads pages that may show personal data, decides who can use the widget, and holds the URL
and secret of your webhook. Reports about any of these are especially welcome.

## Report a problem

Please do not open a public issue. Use
[**Report a vulnerability**](https://github.com/fonchaves/spotnote/security/advisories/new), which
only the maintainers can see. Say how to reproduce it and what it exposes, and never include real
personal data, webhook URLs or secrets.

This is a personal project, so there is no guaranteed response time. Fixes go into the newest
release, the only supported version.

## What counts

- Form values, masked content or redacted patterns that reach the webhook, a selector or the logs
- Someone who is not enabled sending notes, or a non-admin opening or changing the admin page
- A way around the CSRF check, the admin page's escaping or its Content Security Policy
- The webhook URL, token or signing secret in a response, an error, a log or the browser
- An unsigned or wrongly signed call when a signing secret is set
- An unexpected file or a secret in the npm package

## Known limits

- Pattern matching cannot recognize names, short addresses or amounts. Use `data-spotnote-mask` for
  those ([Privacy and capture](docs/privacy.md)).
- Notes are untrusted input. A receiver that follows instructions found in a note is a problem in the
  receiver ([payload.md](docs/payload.md#security-warning-untrusted-user-input)).
- Spotnote trusts what your `getUser` returns, including the email and `isAdmin`.
