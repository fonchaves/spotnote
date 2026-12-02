import { createSpotnote } from '@fonchaves/spotnote/next';

// Replace this placeholder with your application's session/auth lookup.
interface SessionUser {
  id: string;
  email: string;
  emailVerified: boolean;
  role: 'admin' | 'member';
}

async function getSessionUser(_request: Request): Promise<SessionUser | null> {
  return null;
}

export const { GET, POST } = createSpotnote({
  project: process.env.SPOTNOTE_PROJECT ?? 'my-app',
  async getUser(request) {
    const user = await getSessionUser(request);
    // Return only a verified email address; return null otherwise.
    if (!user?.emailVerified) {
      return null;
    }
    return {
      id: user.id,
      email: user.email,
      isAdmin: user.role === 'admin',
    };
  },
});
