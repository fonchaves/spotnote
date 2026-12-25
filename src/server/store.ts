/*!
 * Spotnote - https://github.com/fonchaves/spotnote
 * Copyright (c) 2026 Leandro F. Chaves
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  EnabledUserRecord,
  RemoveSpotnoteUserOptions,
  RemoveSpotnoteUserResult,
} from './types.js';

const EMAIL_PATTERN = /^[^\s@<>(),;:"[\]\\]+@[^\s@<>(),;:"[\]\\]+\.[^\s@<>(),;:"[\]\\]{2,}$/;
const MAX_EMAIL_LENGTH = 254;
const CSRF_SECRET_META_KEY = 'csrf_secret';

interface Migration {
  version: number;
  name: string;
  sql: string;
}

const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: '001_initial_users_and_meta',
    sql: `
      CREATE TABLE IF NOT EXISTS spotnote_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS spotnote_enabled_users (
        project TEXT NOT NULL,
        email TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL,
        updated_by TEXT NOT NULL,
        PRIMARY KEY (project, email)
      );

      CREATE INDEX IF NOT EXISTS idx_spotnote_enabled_users_project_enabled
        ON spotnote_enabled_users (project, enabled);
    `,
  },
];

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1]?.version ?? 0;

export function normalizeEmail(rawEmail: string): string | null {
  const normalized = rawEmail.trim().toLowerCase();
  if (!normalized || normalized.length > MAX_EMAIL_LENGTH) {
    return null;
  }
  if (/[\r\n\t\0]/.test(normalized)) {
    return null;
  }
  if (!EMAIL_PATTERN.test(normalized)) {
    return null;
  }
  return normalized;
}

export interface SpotnoteStoreOptions {
  /** Path to SQLite file, or `':memory:'`. If omitted/empty, warns and uses `':memory:'`. */
  dbPath?: string;
  onWarn?: (message: string) => void;
  now?: () => number;
}

/**
 * Self-contained SQLite persistence store powered by Node's built-in `node:sqlite`.
 * Creates tables and runs versioned migrations automatically on first use.
 */
export class SpotnoteStore {
  private readonly db: DatabaseSync;
  private readonly isMemory: boolean;
  private readonly now: () => number;
  private closed = false;

  constructor(options: SpotnoteStoreOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    const trimmedPath = options.dbPath?.trim() ?? '';

    if (!trimmedPath) {
      const warn = options.onWarn ?? ((msg: string) => console.warn(msg));
      warn(
        '[spotnote] SPOTNOTE_DB_PATH is not set; using an in-memory SQLite database. Enabled users will not persist across restarts.',
      );
      this.isMemory = true;
      this.db = new DatabaseSync(':memory:');
    } else if (trimmedPath === ':memory:') {
      this.isMemory = true;
      this.db = new DatabaseSync(':memory:');
    } else {
      this.isMemory = false;
      const parentDir = dirname(trimmedPath);
      if (parentDir && parentDir !== '.') {
        mkdirSync(parentDir, { recursive: true });
      }
      this.db = new DatabaseSync(trimmedPath);
    }

    this.initialize();
  }

  get inMemory(): boolean {
    return this.isMemory;
  }

  private initialize(): void {
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    if (!this.isMemory) {
      this.db.exec('PRAGMA journal_mode = WAL;');
    }

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS spotnote_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );
    `);

    const appliedRows = this.db
      .prepare('SELECT version FROM spotnote_migrations ORDER BY version ASC')
      .all() as Array<{ version: number }>;
    const applied = new Set(appliedRows.map((row) => Number(row.version)));

    const pending = MIGRATIONS.filter((m) => !applied.has(m.version));
    if (pending.length > 0) {
      this.db.exec('BEGIN IMMEDIATE;');
      try {
        // Re-check inside exclusive transaction to stay safe under concurrent cold starts.
        const currentRows = this.db
          .prepare('SELECT version FROM spotnote_migrations')
          .all() as Array<{ version: number }>;
        const currentApplied = new Set(currentRows.map((row) => Number(row.version)));
        const insertMigration = this.db.prepare(
          'INSERT INTO spotnote_migrations (version, name, applied_at) VALUES (?, ?, ?)',
        );
        const appliedAt = new Date(this.now()).toISOString();

        for (const migration of pending) {
          if (currentApplied.has(migration.version)) {
            continue;
          }
          this.db.exec(migration.sql);
          insertMigration.run(migration.version, migration.name, appliedAt);
        }
        this.db.exec('COMMIT;');
      } catch (error) {
        this.db.exec('ROLLBACK;');
        throw error;
      }
    }

    this.ensureCsrfSecret();
  }

  private ensureCsrfSecret(): void {
    const existing = this.db
      .prepare('SELECT value FROM spotnote_meta WHERE key = ?')
      .get(CSRF_SECRET_META_KEY) as { value?: string } | undefined;
    if (existing?.value) {
      return;
    }
    const generated = randomBytes(32).toString('hex');
    this.db
      .prepare('INSERT OR IGNORE INTO spotnote_meta (key, value) VALUES (?, ?)')
      .run(CSRF_SECRET_META_KEY, generated);
  }

  getCsrfSecret(): string {
    const row = this.db
      .prepare('SELECT value FROM spotnote_meta WHERE key = ?')
      .get(CSRF_SECRET_META_KEY) as { value?: string } | undefined;
    if (!row?.value) {
      this.ensureCsrfSecret();
      const reloaded = this.db
        .prepare('SELECT value FROM spotnote_meta WHERE key = ?')
        .get(CSRF_SECRET_META_KEY) as { value?: string } | undefined;
      if (!reloaded?.value) {
        throw new Error('Could not initialize Spotnote CSRF secret.');
      }
      return reloaded.value;
    }
    return row.value;
  }

  getSchemaVersion(): number {
    const row = this.db.prepare('SELECT MAX(version) AS version FROM spotnote_migrations').get() as
      | { version?: number | null }
      | undefined;
    return Number(row?.version ?? 0);
  }

  isUserEnabled(project: string, email: string): boolean {
    const normalized = normalizeEmail(email);
    if (!normalized) {
      return false;
    }
    const row = this.db
      .prepare('SELECT enabled FROM spotnote_enabled_users WHERE project = ? AND email = ?')
      .get(project, normalized) as { enabled?: number } | undefined;
    return row?.enabled === 1;
  }

  listUsers(project: string): EnabledUserRecord[] {
    const rows = this.db
      .prepare(
        `
        SELECT project, email, enabled, updated_at, updated_by
        FROM spotnote_enabled_users
        WHERE project = ?
        ORDER BY enabled DESC, updated_at DESC, email ASC
        `,
      )
      .all(project) as Array<{
      project: string;
      email: string;
      enabled: number;
      updated_at: string;
      updated_by: string;
    }>;

    return rows.map((row) => ({
      project: row.project,
      email: row.email,
      enabled: row.enabled === 1,
      updatedAt: row.updated_at,
      updatedBy: row.updated_by,
    }));
  }

  setUserEnabled(
    project: string,
    email: string,
    enabled: boolean,
    updatedBy: string,
    updatedAt?: string,
  ): EnabledUserRecord {
    const normalized = normalizeEmail(email);
    if (!normalized) {
      throw new Error('Invalid email address.');
    }
    const timestamp = updatedAt ?? new Date(this.now()).toISOString();
    const actor = updatedBy.trim() || 'admin';
    this.db
      .prepare(
        `
        INSERT INTO spotnote_enabled_users (project, email, enabled, updated_at, updated_by)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(project, email) DO UPDATE SET
          enabled = excluded.enabled,
          updated_at = excluded.updated_at,
          updated_by = excluded.updated_by
        `,
      )
      .run(project, normalized, enabled ? 1 : 0, timestamp, actor);

    return {
      project,
      email: normalized,
      enabled,
      updatedAt: timestamp,
      updatedBy: actor,
    };
  }

  removeUserData(
    project: string,
    email: string,
  ): { deletedEnabledUsers: number; scrubbedAuditReferences: number } {
    const normalized = normalizeEmail(email);
    if (!normalized) {
      return { deletedEnabledUsers: 0, scrubbedAuditReferences: 0 };
    }
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const deleted = this.db
        .prepare('DELETE FROM spotnote_enabled_users WHERE project = ? AND email = ?')
        .run(project, normalized);
      const scrubbed = this.db
        .prepare(
          "UPDATE spotnote_enabled_users SET updated_by = '[removed]' WHERE project = ? AND lower(updated_by) = ?",
        )
        .run(project, normalized);
      this.db.exec('COMMIT;');
      return {
        deletedEnabledUsers: Number(deleted.changes),
        scrubbedAuditReferences: Number(scrubbed.changes),
      };
    } catch (error) {
      this.db.exec('ROLLBACK;');
      throw error;
    }
  }

  removeUser(project: string, email: string): boolean {
    return this.removeUserData(project, email).deletedEnabledUsers > 0;
  }

  close(): void {
    if (!this.closed) {
      this.closed = true;
      this.db.close();
    }
  }
}

/**
 * Optional standalone helper to erase all data Spotnote stores for a user in
 * its SQLite database (`SPOTNOTE_DB_PATH` or `options.dbPath`) for a project.
 *
 * Hosts do not have to call this; the `/admin` page's Remove button remains the
 * default way to remove a user.
 */
export async function removeUser(
  options: RemoveSpotnoteUserOptions,
): Promise<RemoveSpotnoteUserResult> {
  const project = (options.project ?? process.env.SPOTNOTE_PROJECT ?? '').trim();
  if (!project) {
    throw new Error('Spotnote project name is required to remove a user.');
  }

  const dbPath = (options.dbPath ?? process.env.SPOTNOTE_DB_PATH ?? '').trim();
  if (!dbPath || dbPath === ':memory:') {
    const warn = options.onWarn ?? ((msg: string) => console.warn(msg));
    warn(
      '[spotnote] SPOTNOTE_DB_PATH is not set; standalone removeUser() cannot access an in-memory SQLite database. Call removeUser() on your createSpotnote() / createSpotnoteServer() instance instead.',
    );
    return {
      removed: false,
      deletedEnabledUsers: 0,
      scrubbedAuditReferences: 0,
      clearedRateLimit: false,
    };
  }

  const rawEmail = options.email?.trim() ?? '';
  if (!rawEmail || !existsSync(dbPath)) {
    return {
      removed: false,
      deletedEnabledUsers: 0,
      scrubbedAuditReferences: 0,
      clearedRateLimit: false,
    };
  }

  const store = new SpotnoteStore({ dbPath, onWarn: options.onWarn });
  try {
    const { deletedEnabledUsers, scrubbedAuditReferences } = store.removeUserData(
      project,
      rawEmail,
    );
    return {
      removed: deletedEnabledUsers > 0 || scrubbedAuditReferences > 0,
      deletedEnabledUsers,
      scrubbedAuditReferences,
      clearedRateLimit: false,
    };
  } finally {
    store.close();
  }
}
