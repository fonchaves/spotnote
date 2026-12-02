import { createSpotnoteHandler } from '@fonchaves/spotnote-server';

// Replace these placeholders with your host application's authentication
// and admin-setting lookup (e.g. session cookie + database feature flag / role).
interface SessionUser {
  id: string;
  spotnoteEnabled: boolean;
}

async function getSessionUser(_request: Request): Promise<SessionUser | null> {
  // Example placeholder: read your session cookie or auth middleware here.
  return null;
}

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

const spotnoteWebhookToken = process.env.SPOTNOTE_WEBHOOK_TOKEN?.trim();

export const POST = createSpotnoteHandler({
  app: {
    name: requireEnv('SPOTNOTE_APP_NAME'),
    repo: requireEnv('SPOTNOTE_APP_REPO'),
    build: process.env.NEXT_PUBLIC_APP_BUILD?.trim() || undefined,
  },
  webhookUrl: requireEnv('SPOTNOTE_WEBHOOK_URL'),
  webhookHeaders: spotnoteWebhookToken
    ? { Authorization: `Bearer ${spotnoteWebhookToken}` }
    : undefined,
  async authorize(request) {
    const user = await getSessionUser(request);
    if (!user) {
      return { allowed: false, status: 401 };
    }
    if (!user.spotnoteEnabled) {
      return { allowed: false, status: 403 };
    }
    return { allowed: true, userId: user.id };
  },
  rateLimit: {
    limit: 10,
    windowMs: 60_000,
  },
});
