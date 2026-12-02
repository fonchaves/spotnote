import { createSpotnoteServer } from './server/handler.js';
import type {
  GetUserFn,
  NextRouteContext,
  SpotnoteNextRoute,
  SpotnoteServerOptions,
  SpotnoteUser,
} from './server/types.js';

/**
 * Create Next.js App Router route handlers (`GET`, `POST`) for
 * `app/api/spotnote/[...path]/route.ts`.
 *
 * Serves `/status`, `/notes`, and `/admin` using Spotnote's self-contained
 * `node:sqlite` store (`SPOTNOTE_DB_PATH`) and webhook forwarder
 * (`SPOTNOTE_WEBHOOK_URL`).
 */
export function createSpotnote(options: SpotnoteServerOptions): SpotnoteNextRoute {
  const { GET, POST, close } = createSpotnoteServer(options);
  return { GET, POST, close };
}

export type { GetUserFn, NextRouteContext, SpotnoteNextRoute, SpotnoteServerOptions, SpotnoteUser };
