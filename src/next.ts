import { createSpotnoteServer } from './server/handler.js';
import { removeUser } from './server/store.js';
import type {
  GetUserFn,
  RemoveSpotnoteUserOptions,
  RemoveSpotnoteUserResult,
  SpotnoteNextRoute,
  SpotnoteRemoveUserInput,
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
  const { GET, POST, removeUser: removeInstanceUser, close } = createSpotnoteServer(options);
  return { GET, POST, removeUser: removeInstanceUser, close };
}

export type {
  GetUserFn,
  RemoveSpotnoteUserOptions,
  RemoveSpotnoteUserResult,
  SpotnoteNextRoute,
  SpotnoteRemoveUserInput,
  SpotnoteServerOptions,
  SpotnoteUser,
};
export { removeUser };
