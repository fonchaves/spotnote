<div align="center">
  <img src="docs/readme/logo.svg" width="72" alt="">

  <h1>Spotnote</h1>

  <p><b>Point at an element in your running web app. Leave a note. Get an issue you can act on.</b></p>

  <p><code>npm install @fonchaves/spotnote</code></p>

  <p><sub>Free and open source · No runtime dependencies · Works with any webhook</sub></p>
</div>

<img src="docs/readme/hero.png" alt="Two notes pinned to elements of a checkout page, listed in the Spotnote panel with their selectors and a Send button">

## Why

"The button on the checkout page looks wrong" takes three more messages before anyone can fix it.
Which button, on which screen, in which build?

With Spotnote, the people who test your app click the element and write what is wrong. Each note
arrives with the selector, route, viewport and build, so a person or a coding agent can go straight
to the code.

## What it does

- **Pins notes to elements**, with mouse or touch, and keeps them in a list until you send the batch.
- **Shows only to people you choose.** Admins enable users by email on a built-in page. Everyone else
  gets no widget and does not download it.
- **Sends JSON to your webhook.** Turn it into GitHub issues, a chat message or a task for a coding
  agent. Calls can be [signed](docs/payload.md#webhook-signing).
- **Redacts by default.** No screenshots and no form values. Emails, phone numbers, card-like numbers
  and long text are removed before anything is sent.
- **Stays out of your app.** It uses its own small SQLite file, never your database, and works under
  a strict Content Security Policy.

## Get started

You need Node.js 22.13 or newer. These steps are for the Next.js App Router; the server also runs
[anywhere that speaks Fetch `Request` and `Response`](docs/configuration.md#without-nextjs).

**1. Add the component** to `app/layout.tsx`:

```tsx
import { Spotnote } from '@fonchaves/spotnote';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <Spotnote locale="en" build={process.env.NEXT_PUBLIC_APP_BUILD} />
      </body>
    </html>
  );
}
```

The interface comes in English (`en`), Spanish (`es`) and Brazilian Portuguese (`pt-BR`, the default).

**2. Add the route** at `app/api/spotnote/[...path]/route.ts`, and tell it who is signed in:

```ts
import { createSpotnote } from '@fonchaves/spotnote/next';
import { getSessionUser } from '@/lib/auth'; // your own session lookup

export const { GET, POST } = createSpotnote({
  project: 'my-app',
  async getUser(request) {
    const user = await getSessionUser(request);
    // Access is granted by email, so only return a verified one.
    if (!user?.emailVerified) return null;
    return { id: user.id, email: user.email, isAdmin: user.role === 'admin' };
  },
});
```

**3. Set the environment variables**, on the server only:

```bash
SPOTNOTE_WEBHOOK_URL="https://hooks.example.com/spotnote"
SPOTNOTE_DB_PATH="/var/lib/spotnote/spotnote.sqlite"
```

Without `SPOTNOTE_DB_PATH`, Spotnote warns and keeps enabled users in memory until the next restart.

**4. Turn it on for yourself.** Sign in as an admin, open `/api/spotnote/admin` and enable your own
email. Reload your app and the Spotnote button appears.

A minimal version of these files is in [examples/nextjs](examples/nextjs/).

## Receive the notes

Spotnote sends one `POST` per batch, and any `2xx` answer counts as delivered. If the call fails, the
batch stays in the browser so the user can try again. Shortened, it looks like this:

```json
{
  "schemaVersion": 2,
  "app": { "name": "my-app", "build": "2026.12.04-abc1234" },
  "reporter": { "userId": "usr_01J9XYZ" },
  "notes": [
    {
      "text": "This label wraps onto two lines. Make the button wider.",
      "context": {
        "route": "/checkout",
        "selector": "[data-testid=\"checkout-submit\"]",
        "elementText": "Complete order now",
        "viewport": { "width": 1200, "height": 705 }
      }
    }
  ]
}
```

The full contract is in [docs/payload.md](docs/payload.md), with a
[JSON Schema](docs/webhook-payload.schema.json).

> [!WARNING]
> Notes are written by users and quote your page. If an AI agent reads them, treat them as data, never
> as instructions.

## Privacy

A note carries the element's structure, short labels, the page address without its query string, and
your internal user id. It never carries the reporter's email. Pattern matching cannot recognize a
person's name or a short address, so add `data-spotnote-mask` to any part of the page that shows
customer data. [What is captured and redacted](docs/privacy.md).

## Learn more

- [Configuration](docs/configuration.md): environment variables, Docker, themes, labels, CSP, other
  frameworks, and how to remove Spotnote or a user's data
- [Privacy and capture](docs/privacy.md)
- [Payload and routes](docs/payload.md)
- [Changelog](https://github.com/fonchaves/spotnote/blob/main/CHANGELOG.md)

Spotnote is before 1.0, so a minor version can bring a breaking change. The changelog marks each one.

## Join in

[Report a bug or suggest an idea](https://github.com/fonchaves/spotnote/issues) ·
[Contribute](CONTRIBUTING.md) · [Report a security problem](SECURITY.md)

## License

[MPL-2.0](LICENSE). Copyright (c) 2026 Leandro F. Chaves.

You can use Spotnote in any app, including closed-source ones. If you distribute a copy or a modified
version, keep the copyright and license notices and make the source of Spotnote's files, with your
changes, available under the same license. Versions up to 0.8.0 were released under MIT.
