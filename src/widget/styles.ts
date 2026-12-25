/*!
 * Spotnote - https://github.com/fonchaves/spotnote
 * Copyright (c) 2026 Leandro F. Chaves
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

export const WIDGET_STYLES = `
:host {
  all: initial;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  font-size: 14px;
  line-height: 1.4;
  color: var(--spotnote-text, var(--_sn-text));
  box-sizing: border-box;

  /* Internal light-mode defaults; public --spotnote-* custom properties always win when set */
  --_sn-surface: #ffffff;
  --_sn-surface-subtle: #f8fafc;
  --_sn-surface-hover: #f1f5f9;
  --_sn-border: #e2e8f0;
  --_sn-border-strong: #cbd5e1;
  --_sn-text: #0f172a;
  --_sn-text-muted: #475569;
  --_sn-text-empty: #64748b;
  --_sn-accent: #2563eb;
  --_sn-accent-hover: #1d4ed8;
  --_sn-accent-text: #ffffff;
  --_sn-accent-ring: #93c5fd;
  --_sn-accent-tint: rgba(37, 99, 235, 0.12);
  --_sn-dock-bg: #0f172a;
  --_sn-dock-bg-hover: #1e293b;
  --_sn-dock-text: #f8fafc;
  --_sn-banner-bg: #0f172a;
  --_sn-banner-text: #f8fafc;
  --_sn-danger-bg: #fef2f2;
  --_sn-danger-bg-hover: #fee2e2;
  --_sn-danger-border: #fecaca;
  --_sn-danger-text: #991b1b;
  --_sn-danger-btn-text: #b91c1c;
  --_sn-danger-accent: #dc2626;
  --_sn-shadow-dock: 0 4px 14px rgba(15, 23, 42, 0.25);
  --_sn-shadow-panel: 0 16px 40px rgba(15, 23, 42, 0.22);
  --_sn-shadow-composer: 0 16px 36px rgba(15, 23, 42, 0.28);
}

:host([theme="dark"]) {
  --_sn-surface: #0f172a;
  --_sn-surface-subtle: #1e293b;
  --_sn-surface-hover: #334155;
  --_sn-border: #334155;
  --_sn-border-strong: #475569;
  --_sn-text: #f8fafc;
  --_sn-text-muted: #cbd5e1;
  --_sn-text-empty: #94a3b8;
  --_sn-accent: #2563eb;
  --_sn-accent-hover: #1d4ed8;
  --_sn-accent-text: #ffffff;
  --_sn-accent-ring: #60a5fa;
  --_sn-accent-tint: rgba(59, 130, 246, 0.18);
  --_sn-dock-bg: #f8fafc;
  --_sn-dock-bg-hover: #e2e8f0;
  --_sn-dock-text: #0f172a;
  --_sn-banner-bg: #1e293b;
  --_sn-banner-text: #f8fafc;
  --_sn-danger-bg: #450a0a;
  --_sn-danger-bg-hover: #7f1d1d;
  --_sn-danger-border: #991b1b;
  --_sn-danger-text: #fecaca;
  --_sn-danger-btn-text: #fecaca;
  --_sn-danger-accent: #dc2626;
  --_sn-shadow-dock: 0 4px 14px rgba(0, 0, 0, 0.45);
  --_sn-shadow-panel: 0 16px 40px rgba(0, 0, 0, 0.5);
  --_sn-shadow-composer: 0 16px 36px rgba(0, 0, 0, 0.55);
}

@media (prefers-color-scheme: dark) {
  :host(:not([theme="light"])) {
    --_sn-surface: #0f172a;
    --_sn-surface-subtle: #1e293b;
    --_sn-surface-hover: #334155;
    --_sn-border: #334155;
    --_sn-border-strong: #475569;
    --_sn-text: #f8fafc;
    --_sn-text-muted: #cbd5e1;
    --_sn-text-empty: #94a3b8;
    --_sn-accent: #2563eb;
    --_sn-accent-hover: #1d4ed8;
    --_sn-accent-text: #ffffff;
    --_sn-accent-ring: #60a5fa;
    --_sn-accent-tint: rgba(59, 130, 246, 0.18);
    --_sn-dock-bg: #f8fafc;
    --_sn-dock-bg-hover: #e2e8f0;
    --_sn-dock-text: #0f172a;
    --_sn-banner-bg: #1e293b;
    --_sn-banner-text: #f8fafc;
    --_sn-danger-bg: #450a0a;
    --_sn-danger-bg-hover: #7f1d1d;
    --_sn-danger-border: #991b1b;
    --_sn-danger-text: #fecaca;
    --_sn-danger-btn-text: #fecaca;
    --_sn-danger-accent: #dc2626;
    --_sn-shadow-dock: 0 4px 14px rgba(0, 0, 0, 0.45);
    --_sn-shadow-panel: 0 16px 40px rgba(0, 0, 0, 0.5);
    --_sn-shadow-composer: 0 16px 36px rgba(0, 0, 0, 0.55);
  }
}

*, *::before, *::after {
  box-sizing: border-box;
}

.sn-root {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: var(--spotnote-z-index, 2147483640);
}

.sn-highlight {
  position: fixed;
  display: none;
  pointer-events: none;
  border: 2px solid var(--spotnote-accent, var(--_sn-accent));
  background: var(--_sn-accent-tint);
  border-radius: 4px;
  z-index: calc(var(--spotnote-z-index, 2147483640) + 1);
  transition: top 40ms linear, left 40ms linear, width 40ms linear, height 40ms linear;
}

.sn-highlight-label {
  position: absolute;
  top: -24px;
  left: -2px;
  max-width: 280px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  background: var(--spotnote-banner-bg, var(--_sn-banner-bg));
  color: var(--spotnote-banner-text, var(--_sn-banner-text));
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  padding: 2px 6px;
  border-radius: 4px;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.25);
}

.sn-pins {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: calc(var(--spotnote-z-index, 2147483640) + 2);
}

.sn-pin {
  position: fixed;
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 24px;
  height: 24px;
  padding: 0 6px;
  border-radius: 9999px;
  border: 2px solid var(--spotnote-accent-text, var(--_sn-accent-text));
  background: var(--spotnote-accent, var(--_sn-accent));
  color: var(--spotnote-accent-text, var(--_sn-accent-text));
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.35);
  transform: translate(-50%, -50%);
}

.sn-pin:hover, .sn-pin:focus-visible {
  background: var(--spotnote-accent-hover, var(--_sn-accent-hover));
  outline: 2px solid var(--_sn-accent-ring);
  outline-offset: 2px;
}

.sn-banner {
  position: fixed;
  top: calc(12px + env(safe-area-inset-top, 0px));
  left: 50%;
  transform: translateX(-50%);
  pointer-events: auto;
  display: none;
  align-items: center;
  gap: 10px;
  max-width: calc(100vw - 24px);
  background: var(--spotnote-banner-bg, var(--_sn-banner-bg));
  color: var(--spotnote-banner-text, var(--_sn-banner-text));
  padding: 8px 12px;
  border-radius: 9999px;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.3);
  font-size: 13px;
  z-index: calc(var(--spotnote-z-index, 2147483640) + 5);
}

.sn-banner[data-open="true"] {
  display: inline-flex;
}

.sn-dock {
  position: fixed;
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  z-index: calc(var(--spotnote-z-index, 2147483640) + 4);
}

.sn-dock[data-position="bottom-right"] {
  right: calc(var(--spotnote-offset-x, 16px) + env(safe-area-inset-right, 0px));
  bottom: calc(var(--spotnote-offset-y, 16px) + env(safe-area-inset-bottom, 0px));
}

.sn-dock[data-position="bottom-left"] {
  left: calc(var(--spotnote-offset-x, 16px) + env(safe-area-inset-left, 0px));
  bottom: calc(var(--spotnote-offset-y, 16px) + env(safe-area-inset-bottom, 0px));
}

.sn-dock[data-position="top-right"] {
  right: calc(var(--spotnote-offset-x, 16px) + env(safe-area-inset-right, 0px));
  top: calc(var(--spotnote-offset-y, 16px) + env(safe-area-inset-top, 0px));
}

.sn-dock[data-position="top-left"] {
  left: calc(var(--spotnote-offset-x, 16px) + env(safe-area-inset-left, 0px));
  top: calc(var(--spotnote-offset-y, 16px) + env(safe-area-inset-top, 0px));
}

.sn-btn {
  appearance: none;
  border: 1px solid var(--spotnote-border-strong, var(--_sn-border-strong));
  background: var(--spotnote-surface, var(--_sn-surface));
  color: var(--spotnote-text, var(--_sn-text));
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.2;
  padding: 8px 12px;
  border-radius: 8px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 36px;
}

.sn-btn:hover:not(:disabled) {
  background: var(--spotnote-surface-hover, var(--_sn-surface-hover));
}

.sn-btn:focus-visible {
  outline: 2px solid var(--spotnote-accent, var(--_sn-accent));
  outline-offset: 2px;
}

.sn-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.sn-btn-primary {
  background: var(--spotnote-accent, var(--_sn-accent));
  border-color: var(--spotnote-accent, var(--_sn-accent));
  color: var(--spotnote-accent-text, var(--_sn-accent-text));
}

.sn-btn-primary:hover:not(:disabled) {
  background: var(--spotnote-accent-hover, var(--_sn-accent-hover));
  border-color: var(--spotnote-accent-hover, var(--_sn-accent-hover));
}

.sn-btn-dark {
  background: var(--spotnote-dock-bg, var(--_sn-dock-bg));
  border-color: var(--spotnote-dock-bg, var(--_sn-dock-bg));
  color: var(--spotnote-dock-text, var(--_sn-dock-text));
  box-shadow: var(--_sn-shadow-dock);
}

.sn-btn-dark:hover:not(:disabled) {
  background: var(--spotnote-dock-bg-hover, var(--_sn-dock-bg-hover));
  border-color: var(--spotnote-dock-bg-hover, var(--_sn-dock-bg-hover));
}

.sn-btn-dark[data-active="true"] {
  background: var(--spotnote-accent, var(--_sn-accent));
  border-color: var(--spotnote-accent, var(--_sn-accent));
  color: var(--spotnote-accent-text, var(--_sn-accent-text));
}

.sn-btn-danger {
  color: var(--spotnote-danger-text, var(--_sn-danger-btn-text));
  border-color: var(--spotnote-danger-border, var(--_sn-danger-border));
  background: var(--spotnote-danger-bg, var(--_sn-danger-bg));
}

.sn-btn-danger:hover:not(:disabled) {
  background: var(--spotnote-danger-bg-hover, var(--_sn-danger-bg-hover));
}

.sn-btn-sm {
  font-size: 12px;
  padding: 5px 8px;
  min-height: 28px;
}

.sn-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  border-radius: 9999px;
  background: var(--spotnote-accent, var(--_sn-accent));
  color: var(--spotnote-accent-text, var(--_sn-accent-text));
  font-size: 11px;
  font-weight: 700;
}

.sn-badge[data-error="true"] {
  background: var(--spotnote-danger-accent, var(--_sn-danger-accent));
}

.sn-panel {
  position: fixed;
  pointer-events: auto;
  display: none;
  flex-direction: column;
  width: min(380px, calc(100vw - 24px));
  max-height: min(560px, calc(100vh - 96px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px)));
  background: var(--spotnote-surface, var(--_sn-surface));
  color: var(--spotnote-text, var(--_sn-text));
  border: 1px solid var(--spotnote-border, var(--_sn-border));
  border-radius: 12px;
  box-shadow: var(--_sn-shadow-panel);
  overflow: hidden;
  z-index: calc(var(--spotnote-z-index, 2147483640) + 4);
}

.sn-panel[data-open="true"] {
  display: flex;
}

.sn-panel[data-position="bottom-right"] {
  right: calc(var(--spotnote-offset-x, 16px) + env(safe-area-inset-right, 0px));
  bottom: calc(var(--spotnote-offset-y, 16px) + env(safe-area-inset-bottom, 0px) + 48px);
}

.sn-panel[data-position="bottom-left"] {
  left: calc(var(--spotnote-offset-x, 16px) + env(safe-area-inset-left, 0px));
  bottom: calc(var(--spotnote-offset-y, 16px) + env(safe-area-inset-bottom, 0px) + 48px);
}

.sn-panel[data-position="top-right"] {
  right: calc(var(--spotnote-offset-x, 16px) + env(safe-area-inset-right, 0px));
  top: calc(var(--spotnote-offset-y, 16px) + env(safe-area-inset-top, 0px) + 48px);
}

.sn-panel[data-position="top-left"] {
  left: calc(var(--spotnote-offset-x, 16px) + env(safe-area-inset-left, 0px));
  top: calc(var(--spotnote-offset-y, 16px) + env(safe-area-inset-top, 0px) + 48px);
}

.sn-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  border-bottom: 1px solid var(--spotnote-border, var(--_sn-border));
  background: var(--spotnote-surface-subtle, var(--_sn-surface-subtle));
}

.sn-panel-title {
  margin: 0;
  font-size: 14px;
  font-weight: 700;
  display: flex;
  align-items: center;
  gap: 8px;
}

.sn-error-box {
  display: none;
  flex-direction: column;
  gap: 8px;
  padding: 10px 14px;
  background: var(--spotnote-danger-bg, var(--_sn-danger-bg));
  border-bottom: 1px solid var(--spotnote-danger-border, var(--_sn-danger-border));
  color: var(--spotnote-danger-text, var(--_sn-danger-text));
  font-size: 13px;
}

.sn-error-box[data-open="true"] {
  display: flex;
}

.sn-list {
  flex: 1;
  overflow-y: auto;
  padding: 10px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sn-empty {
  margin: 16px 0;
  text-align: center;
  color: var(--_sn-text-empty);
  font-size: 13px;
}

.sn-note-card {
  border: 1px solid var(--spotnote-border, var(--_sn-border));
  border-radius: 8px;
  padding: 10px;
  background: var(--spotnote-surface, var(--_sn-surface));
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sn-note-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.sn-note-index {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 9999px;
  background: var(--spotnote-accent, var(--_sn-accent));
  color: var(--spotnote-accent-text, var(--_sn-accent-text));
  font-size: 11px;
  font-weight: 700;
}

.sn-note-selector {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 11px;
  color: var(--spotnote-text-muted, var(--_sn-text-muted));
  background: var(--spotnote-surface-hover, var(--_sn-surface-hover));
  padding: 2px 6px;
  border-radius: 4px;
}

.sn-note-text {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 13px;
  color: var(--spotnote-text, var(--_sn-text));
}

.sn-note-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 2px;
}

.sn-panel-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding: 10px 14px;
  border-top: 1px solid var(--spotnote-border, var(--_sn-border));
  background: var(--spotnote-surface-subtle, var(--_sn-surface-subtle));
}

.sn-composer {
  position: fixed;
  pointer-events: auto;
  display: none;
  flex-direction: column;
  gap: 8px;
  width: min(340px, calc(100vw - 24px));
  padding: 12px;
  background: var(--spotnote-surface, var(--_sn-surface));
  color: var(--spotnote-text, var(--_sn-text));
  border: 1px solid var(--spotnote-border-strong, var(--_sn-border-strong));
  border-radius: 10px;
  box-shadow: var(--_sn-shadow-composer);
  z-index: calc(var(--spotnote-z-index, 2147483640) + 6);
}

.sn-composer[data-open="true"] {
  display: flex;
}

.sn-composer-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.sn-composer-title {
  margin: 0;
  font-size: 13px;
  font-weight: 700;
}

.sn-textarea {
  width: 100%;
  min-height: 84px;
  resize: vertical;
  border: 1px solid var(--spotnote-border-strong, var(--_sn-border-strong));
  border-radius: 6px;
  padding: 8px;
  font: inherit;
  font-size: 13px;
  color: var(--spotnote-text, var(--_sn-text));
  background: var(--spotnote-surface, var(--_sn-surface));
}

.sn-textarea:focus {
  outline: 2px solid var(--spotnote-accent, var(--_sn-accent));
  outline-offset: 1px;
  border-color: var(--spotnote-accent, var(--_sn-accent));
}

.sn-composer-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

@media (pointer: coarse) {
  .sn-btn {
    min-height: 40px;
    padding: 9px 14px;
  }

  .sn-btn-sm {
    min-height: 36px;
    padding: 6px 10px;
  }

  .sn-pin {
    min-width: 28px;
    height: 28px;
  }
}
`;
