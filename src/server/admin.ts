/*!
 * Spotnote - https://github.com/fonchaves/spotnote
 * Copyright (c) 2026 Leandro F. Chaves
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import {
  buildCsrfCookieHeader,
  CSRF_COOKIE_NAME,
  CSRF_FORM_FIELD,
  createCsrfToken,
  isSecureRequest,
  parseCookie,
  verifyCsrfToken,
} from './csrf.js';
import { normalizeEmail, type SpotnoteStore } from './store.js';
import type { EnabledUserRecord, SpotnoteUser } from './types.js';

export const ADMIN_CSP_HEADER =
  "default-src 'none'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";
export const ADMIN_REFERRER_POLICY = 'same-origin';

const ADMIN_NOTICES: Record<string, { kind: 'ok' | 'error'; text: string }> = {
  enabled: { kind: 'ok', text: 'User enabled for Spotnote.' },
  disabled: { kind: 'ok', text: 'User disabled for Spotnote.' },
  removed: { kind: 'ok', text: 'User removed from Spotnote.' },
  invalid_email: { kind: 'error', text: 'Please enter a valid email address.' },
  invalid_action: { kind: 'error', text: 'Invalid admin action.' },
};

export const ADMIN_STYLESHEET = `
:root {
  color-scheme: light dark;
  --bg: #f8fafc;
  --surface: #ffffff;
  --border: #e2e8f0;
  --text: #0f172a;
  --muted: #475569;
  --primary: #2563eb;
  --primary-hover: #1d4ed8;
  --danger: #dc2626;
  --danger-hover: #b91c1c;
  --ok-bg: #ecfdf5;
  --ok-text: #065f46;
  --ok-border: #a7f3d0;
  --err-bg: #fef2f2;
  --err-text: #991b1b;
  --err-border: #fecaca;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0f172a;
    --surface: #1e293b;
    --border: #334155;
    --text: #f1f5f9;
    --muted: #94a3b8;
    --ok-bg: #064e3b;
    --ok-text: #a7f3d0;
    --ok-border: #047857;
    --err-bg: #7f1d1d;
    --err-text: #fecaca;
    --err-border: #b91c1c;
  }
}
* { box-sizing: border-box; }
body {
  margin: 0;
  padding: 2rem 1rem;
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  background: var(--bg);
  color: var(--text);
  line-height: 1.5;
}
main {
  max-width: 760px;
  margin: 0 auto;
}
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 1.25rem 1.5rem;
  margin-bottom: 1.25rem;
}
h1 { margin: 0 0 0.25rem; font-size: 1.35rem; }
h2 { margin: 0 0 0.75rem; font-size: 1rem; }
.meta { color: var(--muted); font-size: 0.875rem; margin: 0 0 1rem; overflow-wrap: anywhere; }
.notice {
  padding: 0.65rem 0.9rem;
  border-radius: 8px;
  border: 1px solid transparent;
  margin-bottom: 1rem;
  font-size: 0.9rem;
}
.notice-ok { background: var(--ok-bg); color: var(--ok-text); border-color: var(--ok-border); }
.notice-error { background: var(--err-bg); color: var(--err-text); border-color: var(--err-border); }
.add-form {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
}
.add-form input[type="email"] {
  flex: 1 1 240px;
  padding: 0.5rem 0.75rem;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text);
  font-size: 0.95rem;
}
.btn {
  display: inline-block;
  padding: 0.45rem 0.85rem;
  border-radius: 6px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text);
  font-size: 0.875rem;
  font-weight: 500;
  cursor: pointer;
}
.btn-primary { background: var(--primary); color: #ffffff; border-color: var(--primary); }
.btn-primary:hover { background: var(--primary-hover); }
.btn-danger { color: var(--danger); border-color: var(--danger); }
.btn-danger:hover { background: var(--danger); color: #ffffff; }
.table-wrap { width: 100%; overflow-x: auto; -webkit-overflow-scrolling: touch; }
table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
th, td { text-align: left; padding: 0.6rem 0.5rem; border-bottom: 1px solid var(--border); }
th { color: var(--muted); font-weight: 600; font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.03em; }
.cell-email { overflow-wrap: anywhere; }
.badge {
  display: inline-block;
  padding: 0.15rem 0.5rem;
  border-radius: 999px;
  font-size: 0.75rem;
  font-weight: 600;
}
.badge-on { background: var(--ok-bg); color: var(--ok-text); }
.badge-off { background: var(--border); color: var(--muted); }
.actions { display: flex; gap: 0.4rem; flex-wrap: wrap; }
.inline-form { display: inline; margin: 0; }
.empty { color: var(--muted); font-size: 0.9rem; margin: 0; }
@media (max-width: 600px) {
  body { padding: 1rem 0.75rem; }
  .card { padding: 1rem; }
  table, thead, tbody, tr, td { display: block; width: 100%; }
  thead {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }
  tbody tr {
    padding: 0.75rem 0;
    border-bottom: 1px solid var(--border);
  }
  tbody tr:last-child { border-bottom: 0; padding-bottom: 0; }
  tbody td {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.75rem;
    padding: 0.3rem 0;
    border-bottom: 0;
    text-align: right;
  }
  tbody td::before {
    content: attr(data-label);
    color: var(--muted);
    font-weight: 600;
    font-size: 0.75rem;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    text-align: left;
    flex-shrink: 0;
  }
  tbody td.actions {
    justify-content: flex-end;
    padding-top: 0.5rem;
  }
  tbody td.actions::before {
    margin-right: auto;
  }
}
`.trim();

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function adminSecurityHeaders(): Record<string, string> {
  return {
    'content-security-policy': ADMIN_CSP_HEADER,
    'x-frame-options': 'DENY',
    'x-content-type-options': 'nosniff',
    'referrer-policy': ADMIN_REFERRER_POLICY,
    'cache-control': 'no-store',
  };
}

export function renderAdminStylesheetResponse(): Response {
  return new Response(ADMIN_STYLESHEET, {
    status: 200,
    headers: {
      'content-type': 'text/css; charset=utf-8',
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store',
    },
  });
}

function renderUserRow(record: EnabledUserRecord, adminPath: string, csrfToken: string): string {
  const escapedEmail = escapeHtml(record.email);
  const escapedAction = escapeHtml(adminPath);
  const escapedCsrf = escapeHtml(csrfToken);
  const escapedUpdatedAt = escapeHtml(record.updatedAt);
  const nextAction = record.enabled ? 'disable' : 'enable';
  const toggleLabel = record.enabled ? 'Disable' : 'Enable';
  const badgeClass = record.enabled ? 'badge badge-on' : 'badge badge-off';
  const badgeLabel = record.enabled ? 'Enabled' : 'Disabled';

  return `
    <tr>
      <td class="cell-email" data-label="Email">${escapedEmail}</td>
      <td data-label="Status"><span class="${badgeClass}">${badgeLabel}</span></td>
      <td data-label="Updated">${escapedUpdatedAt}</td>
      <td class="actions" data-label="Actions">
        <form class="inline-form" method="POST" action="${escapedAction}">
          <input type="hidden" name="${CSRF_FORM_FIELD}" value="${escapedCsrf}">
          <input type="hidden" name="action" value="${nextAction}">
          <input type="hidden" name="email" value="${escapedEmail}">
          <button class="btn" type="submit">${toggleLabel}</button>
        </form>
        <form class="inline-form" method="POST" action="${escapedAction}">
          <input type="hidden" name="${CSRF_FORM_FIELD}" value="${escapedCsrf}">
          <input type="hidden" name="action" value="remove">
          <input type="hidden" name="email" value="${escapedEmail}">
          <button class="btn btn-danger" type="submit">Remove</button>
        </form>
      </td>
    </tr>`;
}

export function renderAdminPage(options: {
  request: Request;
  project: string;
  user: SpotnoteUser;
  store: SpotnoteStore;
  adminPath: string;
  nowMs: number;
  noticeKey?: string | null;
}): Response {
  const { request, project, user, store, adminPath, nowMs, noticeKey } = options;
  const csrfSecret = store.getCsrfSecret();

  // Reuse an existing valid CSRF cookie for this user/project so multiple admin tabs keep working.
  const existingCookie = parseCookie(request.headers.get('cookie'), CSRF_COOKIE_NAME);
  const csrfToken =
    existingCookie &&
    verifyCsrfToken(csrfSecret, project, user.id, existingCookie, existingCookie, nowMs)
      ? existingCookie
      : createCsrfToken(csrfSecret, project, user.id, nowMs);

  const users = store.listUsers(project);
  const notice =
    noticeKey && Object.hasOwn(ADMIN_NOTICES, noticeKey) ? ADMIN_NOTICES[noticeKey] : undefined;
  const stylesheetHref = `${adminPath}/styles.css`;

  const noticeMarkup = notice
    ? `<div class="notice notice-${notice.kind}" role="status">${escapeHtml(notice.text)}</div>`
    : '';

  const tableMarkup =
    users.length === 0
      ? '<p class="empty">No users configured for this project yet. Add an email address above to enable Spotnote.</p>'
      : `<div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Email</th>
                <th>Status</th>
                <th>Updated</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${users.map((record) => renderUserRow(record, adminPath, csrfToken)).join('\n')}
            </tbody>
          </table>
        </div>`;

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Spotnote Admin — ${escapeHtml(project)}</title>
  <link rel="stylesheet" href="${escapeHtml(stylesheetHref)}">
</head>
<body>
  <main>
    <div class="card">
      <h1>Spotnote Admin</h1>
      <p class="meta">Project: <strong>${escapeHtml(project)}</strong> &middot; Signed in as ${escapeHtml(user.email)}</p>
      ${noticeMarkup}
      <h2>Enable a user</h2>
      <form class="add-form" method="POST" action="${escapeHtml(adminPath)}">
        <input type="hidden" name="${CSRF_FORM_FIELD}" value="${escapeHtml(csrfToken)}">
        <input type="hidden" name="action" value="enable">
        <input type="email" name="email" required maxlength="254" autocomplete="email" placeholder="user@example.com" aria-label="User email">
        <button class="btn btn-primary" type="submit">Enable</button>
      </form>
    </div>
    <div class="card">
      <h2>Users (${users.length})</h2>
      ${tableMarkup}
    </div>
  </main>
</body>
</html>`;

  const headers = new Headers(adminSecurityHeaders());
  headers.set('content-type', 'text/html; charset=utf-8');
  headers.set('set-cookie', buildCsrfCookieHeader(csrfToken, adminPath, isSecureRequest(request)));

  return new Response(html, { status: 200, headers });
}

export function handleAdminAction(options: {
  formData: URLSearchParams;
  project: string;
  user: SpotnoteUser;
  store: SpotnoteStore;
  adminPath: string;
  nowMs: number;
}): Response {
  const { formData, project, user, store, adminPath, nowMs } = options;
  const action = formData.get('action')?.trim().toLowerCase() ?? '';
  const rawEmail = formData.get('email') ?? '';
  const normalized = normalizeEmail(rawEmail);

  let noticeKey = 'invalid_action';
  if (!normalized) {
    noticeKey = 'invalid_email';
  } else if (action === 'enable') {
    store.setUserEnabled(project, normalized, true, user.email, new Date(nowMs).toISOString());
    noticeKey = 'enabled';
  } else if (action === 'disable') {
    store.setUserEnabled(project, normalized, false, user.email, new Date(nowMs).toISOString());
    noticeKey = 'disabled';
  } else if (action === 'remove') {
    store.removeUser(project, normalized);
    noticeKey = 'removed';
  }

  const headers = new Headers(adminSecurityHeaders());
  headers.set('location', `${adminPath}?notice=${noticeKey}`);
  return new Response(null, { status: 303, headers });
}
