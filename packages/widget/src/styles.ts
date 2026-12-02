export const WIDGET_STYLES = `
:host {
  all: initial;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  font-size: 14px;
  line-height: 1.4;
  color: #111827;
  box-sizing: border-box;
}

*, *::before, *::after {
  box-sizing: border-box;
}

.sn-root {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 2147483640;
}

.sn-highlight {
  position: fixed;
  display: none;
  pointer-events: none;
  border: 2px solid #2563eb;
  background: rgba(37, 99, 235, 0.12);
  border-radius: 4px;
  z-index: 2147483641;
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
  background: #1e293b;
  color: #f8fafc;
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
  z-index: 2147483642;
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
  border: 2px solid #ffffff;
  background: #2563eb;
  color: #ffffff;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.35);
  transform: translate(-50%, -50%);
}

.sn-pin:hover, .sn-pin:focus-visible {
  background: #1d4ed8;
  outline: 2px solid #93c5fd;
  outline-offset: 2px;
}

.sn-banner {
  position: fixed;
  top: 12px;
  left: 50%;
  transform: translateX(-50%);
  pointer-events: auto;
  display: none;
  align-items: center;
  gap: 10px;
  max-width: calc(100vw - 24px);
  background: #0f172a;
  color: #f8fafc;
  padding: 8px 12px;
  border-radius: 9999px;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.3);
  font-size: 13px;
  z-index: 2147483645;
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
  z-index: 2147483644;
}

.sn-dock[data-position="bottom-right"] {
  right: 16px;
  bottom: 16px;
}

.sn-dock[data-position="bottom-left"] {
  left: 16px;
  bottom: 16px;
}

.sn-dock[data-position="top-right"] {
  right: 16px;
  top: 16px;
}

.sn-dock[data-position="top-left"] {
  left: 16px;
  top: 16px;
}

.sn-btn {
  appearance: none;
  border: 1px solid #cbd5e1;
  background: #ffffff;
  color: #0f172a;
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
  background: #f1f5f9;
}

.sn-btn:focus-visible {
  outline: 2px solid #2563eb;
  outline-offset: 2px;
}

.sn-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.sn-btn-primary {
  background: #2563eb;
  border-color: #2563eb;
  color: #ffffff;
}

.sn-btn-primary:hover:not(:disabled) {
  background: #1d4ed8;
  border-color: #1d4ed8;
}

.sn-btn-dark {
  background: #0f172a;
  border-color: #0f172a;
  color: #f8fafc;
  box-shadow: 0 4px 14px rgba(15, 23, 42, 0.25);
}

.sn-btn-dark:hover:not(:disabled) {
  background: #1e293b;
}

.sn-btn-dark[data-active="true"] {
  background: #2563eb;
  border-color: #2563eb;
}

.sn-btn-danger {
  color: #b91c1c;
  border-color: #fecaca;
  background: #fef2f2;
}

.sn-btn-danger:hover:not(:disabled) {
  background: #fee2e2;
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
  background: #2563eb;
  color: #ffffff;
  font-size: 11px;
  font-weight: 700;
}

.sn-badge[data-error="true"] {
  background: #dc2626;
}

.sn-panel {
  position: fixed;
  pointer-events: auto;
  display: none;
  flex-direction: column;
  width: min(380px, calc(100vw - 24px));
  max-height: min(560px, calc(100vh - 96px));
  background: #ffffff;
  color: #0f172a;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  box-shadow: 0 16px 40px rgba(15, 23, 42, 0.22);
  overflow: hidden;
  z-index: 2147483644;
}

.sn-panel[data-open="true"] {
  display: flex;
}

.sn-panel[data-position="bottom-right"] {
  right: 16px;
  bottom: 64px;
}

.sn-panel[data-position="bottom-left"] {
  left: 16px;
  bottom: 64px;
}

.sn-panel[data-position="top-right"] {
  right: 16px;
  top: 64px;
}

.sn-panel[data-position="top-left"] {
  left: 16px;
  top: 64px;
}

.sn-panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px;
  border-bottom: 1px solid #e2e8f0;
  background: #f8fafc;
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
  background: #fef2f2;
  border-bottom: 1px solid #fecaca;
  color: #991b1b;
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
  color: #64748b;
  font-size: 13px;
}

.sn-note-card {
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 10px;
  background: #ffffff;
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
  background: #2563eb;
  color: #ffffff;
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
  color: #475569;
  background: #f1f5f9;
  padding: 2px 6px;
  border-radius: 4px;
}

.sn-note-text {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 13px;
  color: #0f172a;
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
  border-top: 1px solid #e2e8f0;
  background: #f8fafc;
}

.sn-composer {
  position: fixed;
  pointer-events: auto;
  display: none;
  flex-direction: column;
  gap: 8px;
  width: min(340px, calc(100vw - 24px));
  padding: 12px;
  background: #ffffff;
  color: #0f172a;
  border: 1px solid #cbd5e1;
  border-radius: 10px;
  box-shadow: 0 16px 36px rgba(15, 23, 42, 0.28);
  z-index: 2147483646;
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
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  padding: 8px;
  font: inherit;
  font-size: 13px;
  color: #0f172a;
  background: #ffffff;
}

.sn-textarea:focus {
  outline: 2px solid #2563eb;
  outline-offset: 1px;
  border-color: #2563eb;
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
