import {
  type BoundingBox,
  type NoteAnchor,
  type NoteAnchorKind,
  type NoteContext,
  type SpotnoteBatchRequest,
  type SpotnoteNote,
  type SpotnoteSchemaVersion,
  SUPPORTED_SCHEMA_VERSIONS,
  type ValidationIssue,
  type ValidationLimits,
  type ViewportInfo,
} from './types.js';

export const DEFAULT_VALIDATION_LIMITS: ValidationLimits = {
  maxBodyBytes: 64 * 1024,
  maxNotesPerBatch: 20,
  maxNoteTextLength: 2_000,
  maxTagLength: 64,
  maxRoleLength: 64,
  maxAriaLabelLength: 128,
  maxTestIdLength: 128,
  maxElementTextLength: 256,
  maxHtmlExcerptLength: 2_000,
  maxSelectorLength: 1_024,
  maxDomPathLength: 2_048,
  maxUrlLength: 2_048,
  maxRouteLength: 1_024,
  maxBuildLength: 128,
  maxIdLength: 64,
  maxAnchorValueLength: 128,
  maxAnchorDistance: 200,
};

const MAX_VALIDATION_ISSUES = 20;

const ISO_TIMESTAMP_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
const TAG_PATTERN = /^[a-z][a-z0-9-]*$/;

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const BATCH_KEYS = new Set(['schemaVersion', 'build', 'notes']);
const NOTE_KEYS = new Set(['id', 'text', 'capturedAt', 'context']);
const V1_CONTEXT_KEYS = new Set([
  'tag',
  'role',
  'ariaLabel',
  'testId',
  'url',
  'route',
  'selector',
  'domPath',
  'elementText',
  'htmlExcerpt',
  'boundingBox',
  'viewport',
]);
const V2_CONTEXT_KEYS = new Set([...V1_CONTEXT_KEYS, 'anchor']);
const ANCHOR_KEYS = new Set(['kind', 'tag', 'value', 'selector', 'distance']);
const ANCHOR_KINDS = new Set<NoteAnchorKind>(['testId', 'id', 'ariaLabel', 'heading']);
const BOUNDING_BOX_KEYS = new Set(['x', 'y', 'width', 'height']);
const VIEWPORT_KEYS = new Set(['width', 'height', 'scrollX', 'scrollY', 'devicePixelRatio']);

export type ValidationResult =
  | { ok: true; data: SpotnoteBatchRequest }
  | { ok: false; issues: ValidationIssue[] };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function pushIssue(issues: ValidationIssue[], path: string, message: string): void {
  if (issues.length < MAX_VALIDATION_ISSUES) {
    issues.push({ path, message });
  }
}

function checkAllowedKeys(
  obj: Record<string, unknown>,
  allowedKeys: Set<string>,
  prefix: string,
  issues: ValidationIssue[],
): void {
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_KEYS.has(key) || !allowedKeys.has(key)) {
      const path = prefix ? `${prefix}.${key}` : key;
      pushIssue(issues, path, 'Unknown property is not allowed.');
    }
  }
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function validateBoundingBox(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): BoundingBox | null {
  if (!isPlainObject(value)) {
    pushIssue(issues, path, 'Must be an object.');
    return null;
  }
  checkAllowedKeys(value, BOUNDING_BOX_KEYS, path, issues);

  const { x, y, width, height } = value;
  let valid = true;

  if (!isFiniteNumber(x)) {
    pushIssue(issues, `${path}.x`, 'Must be a finite number.');
    valid = false;
  }
  if (!isFiniteNumber(y)) {
    pushIssue(issues, `${path}.y`, 'Must be a finite number.');
    valid = false;
  }
  if (!isFiniteNumber(width) || width < 0) {
    pushIssue(issues, `${path}.width`, 'Must be a non-negative finite number.');
    valid = false;
  }
  if (!isFiniteNumber(height) || height < 0) {
    pushIssue(issues, `${path}.height`, 'Must be a non-negative finite number.');
    valid = false;
  }

  if (!valid) {
    return null;
  }

  return {
    x: x as number,
    y: y as number,
    width: width as number,
    height: height as number,
  };
}

function validateViewport(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): ViewportInfo | null {
  if (!isPlainObject(value)) {
    pushIssue(issues, path, 'Must be an object.');
    return null;
  }
  checkAllowedKeys(value, VIEWPORT_KEYS, path, issues);

  const { width, height, scrollX, scrollY, devicePixelRatio } = value;
  let valid = true;

  if (!isFiniteNumber(width) || width <= 0) {
    pushIssue(issues, `${path}.width`, 'Must be a positive finite number.');
    valid = false;
  }
  if (!isFiniteNumber(height) || height <= 0) {
    pushIssue(issues, `${path}.height`, 'Must be a positive finite number.');
    valid = false;
  }
  if (scrollX !== undefined && !isFiniteNumber(scrollX)) {
    pushIssue(issues, `${path}.scrollX`, 'Must be a finite number.');
    valid = false;
  }
  if (scrollY !== undefined && !isFiniteNumber(scrollY)) {
    pushIssue(issues, `${path}.scrollY`, 'Must be a finite number.');
    valid = false;
  }
  if (
    devicePixelRatio !== undefined &&
    (!isFiniteNumber(devicePixelRatio) || devicePixelRatio <= 0)
  ) {
    pushIssue(issues, `${path}.devicePixelRatio`, 'Must be a positive finite number.');
    valid = false;
  }

  if (!valid) {
    return null;
  }

  const viewport: ViewportInfo = {
    width: width as number,
    height: height as number,
  };
  if (scrollX !== undefined) {
    viewport.scrollX = scrollX as number;
  }
  if (scrollY !== undefined) {
    viewport.scrollY = scrollY as number;
  }
  if (devicePixelRatio !== undefined) {
    viewport.devicePixelRatio = devicePixelRatio as number;
  }
  return viewport;
}

function validateHttpUrl(
  value: unknown,
  path: string,
  maxLength: number,
  issues: ValidationIssue[],
): string | null {
  if (typeof value !== 'string') {
    pushIssue(issues, path, 'Must be a string.');
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    pushIssue(issues, path, 'Must not be empty.');
    return null;
  }
  if (trimmed.length > maxLength) {
    pushIssue(issues, path, `Must be at most ${maxLength} characters.`);
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    pushIssue(issues, path, 'Must be a valid URL.');
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    pushIssue(issues, path, 'Must use http or https protocol.');
    return null;
  }
  if (parsed.username || parsed.password) {
    pushIssue(issues, path, 'Must not include embedded credentials.');
    return null;
  }
  return trimmed;
}

function validateBoundedString(
  value: unknown,
  path: string,
  options: { maxLength: number; allowEmpty?: boolean; trim?: boolean },
  issues: ValidationIssue[],
): string | null {
  if (typeof value !== 'string') {
    pushIssue(issues, path, 'Must be a string.');
    return null;
  }
  const normalized = options.trim ? value.trim() : value;
  if (!options.allowEmpty && normalized.length === 0) {
    pushIssue(issues, path, 'Must not be empty.');
    return null;
  }
  if (normalized.length > options.maxLength) {
    pushIssue(issues, path, `Must be at most ${options.maxLength} characters.`);
    return null;
  }
  return normalized;
}

function validateOptionalString(
  value: unknown,
  path: string,
  maxLength: number,
  issues: ValidationIssue[],
): string | undefined | null {
  if (value === undefined) {
    return undefined;
  }
  const validated = validateBoundedString(
    value,
    path,
    { maxLength, allowEmpty: true, trim: true },
    issues,
  );
  if (validated === null) {
    return null;
  }
  return validated.length > 0 ? validated : undefined;
}

function validateAnchor(
  value: unknown,
  path: string,
  limits: ValidationLimits,
  issues: ValidationIssue[],
): NoteAnchor | undefined | null {
  if (value === undefined) {
    return undefined;
  }
  if (!isPlainObject(value)) {
    pushIssue(issues, path, 'Must be an object.');
    return null;
  }
  checkAllowedKeys(value, ANCHOR_KEYS, path, issues);

  let valid = true;
  const rawKind = value.kind;
  if (typeof rawKind !== 'string' || !ANCHOR_KINDS.has(rawKind as NoteAnchorKind)) {
    pushIssue(issues, `${path}.kind`, 'Must be one of "testId", "id", "ariaLabel", or "heading".');
    valid = false;
  }

  const rawTag = validateBoundedString(
    value.tag,
    `${path}.tag`,
    { maxLength: limits.maxTagLength, trim: true },
    issues,
  );
  const tag = rawTag !== null ? rawTag.toLowerCase() : null;
  if (tag !== null && !TAG_PATTERN.test(tag)) {
    pushIssue(issues, `${path}.tag`, 'Must be a valid lowercase HTML tag name.');
    valid = false;
  }

  const anchorValue = validateBoundedString(
    value.value,
    `${path}.value`,
    { maxLength: limits.maxAnchorValueLength, trim: true },
    issues,
  );
  const selector = validateOptionalString(
    value.selector,
    `${path}.selector`,
    limits.maxSelectorLength,
    issues,
  );

  const rawDistance = value.distance;
  if (
    typeof rawDistance !== 'number' ||
    !Number.isInteger(rawDistance) ||
    rawDistance < 0 ||
    rawDistance > limits.maxAnchorDistance
  ) {
    pushIssue(
      issues,
      `${path}.distance`,
      `Must be an integer between 0 and ${limits.maxAnchorDistance}.`,
    );
    valid = false;
  }

  if (!valid || tag === null || anchorValue === null || selector === null) {
    return null;
  }

  const anchor: NoteAnchor = {
    kind: rawKind as NoteAnchorKind,
    tag,
    value: anchorValue,
    distance: rawDistance as number,
  };
  if (selector !== undefined) {
    anchor.selector = selector;
  }
  return anchor;
}

function validateContext(
  value: unknown,
  path: string,
  schemaVersion: SpotnoteSchemaVersion,
  limits: ValidationLimits,
  issues: ValidationIssue[],
): NoteContext | null {
  if (!isPlainObject(value)) {
    pushIssue(issues, path, 'Must be an object.');
    return null;
  }
  const allowedKeys = schemaVersion === 1 ? V1_CONTEXT_KEYS : V2_CONTEXT_KEYS;
  checkAllowedKeys(value, allowedKeys, path, issues);

  const rawTag = validateBoundedString(
    value.tag,
    `${path}.tag`,
    { maxLength: limits.maxTagLength, trim: true },
    issues,
  );
  const tag = rawTag !== null ? rawTag.toLowerCase() : null;
  if (tag !== null && !TAG_PATTERN.test(tag)) {
    pushIssue(issues, `${path}.tag`, 'Must be a valid lowercase HTML tag name.');
  }

  const role = validateOptionalString(value.role, `${path}.role`, limits.maxRoleLength, issues);
  const ariaLabel = validateOptionalString(
    value.ariaLabel,
    `${path}.ariaLabel`,
    limits.maxAriaLabelLength,
    issues,
  );
  const testId = validateOptionalString(
    value.testId,
    `${path}.testId`,
    limits.maxTestIdLength,
    issues,
  );

  const url = validateHttpUrl(value.url, `${path}.url`, limits.maxUrlLength, issues);
  const route = validateBoundedString(
    value.route,
    `${path}.route`,
    { maxLength: limits.maxRouteLength, trim: true },
    issues,
  );
  if (route !== null && !route.startsWith('/')) {
    pushIssue(issues, `${path}.route`, 'Must start with "/".');
  }

  const selector = validateBoundedString(
    value.selector,
    `${path}.selector`,
    { maxLength: limits.maxSelectorLength, trim: true },
    issues,
  );
  const domPath = validateBoundedString(
    value.domPath,
    `${path}.domPath`,
    { maxLength: limits.maxDomPathLength, trim: true },
    issues,
  );
  const elementText = validateBoundedString(
    value.elementText,
    `${path}.elementText`,
    { maxLength: limits.maxElementTextLength, allowEmpty: true },
    issues,
  );
  const htmlExcerpt = validateBoundedString(
    value.htmlExcerpt,
    `${path}.htmlExcerpt`,
    { maxLength: limits.maxHtmlExcerptLength, allowEmpty: true },
    issues,
  );
  const anchor =
    schemaVersion >= 2 ? validateAnchor(value.anchor, `${path}.anchor`, limits, issues) : undefined;
  const boundingBox = validateBoundingBox(value.boundingBox, `${path}.boundingBox`, issues);
  const viewport = validateViewport(value.viewport, `${path}.viewport`, issues);

  if (
    tag === null ||
    !TAG_PATTERN.test(tag) ||
    role === null ||
    ariaLabel === null ||
    testId === null ||
    url === null ||
    route === null ||
    !route.startsWith('/') ||
    selector === null ||
    domPath === null ||
    anchor === null ||
    elementText === null ||
    htmlExcerpt === null ||
    boundingBox === null ||
    viewport === null
  ) {
    return null;
  }

  const context: NoteContext = {
    tag,
    url,
    route,
    selector,
    domPath,
    elementText,
    htmlExcerpt,
    boundingBox,
    viewport,
  };
  if (role !== undefined) {
    context.role = role;
  }
  if (ariaLabel !== undefined) {
    context.ariaLabel = ariaLabel;
  }
  if (testId !== undefined) {
    context.testId = testId;
  }
  if (anchor !== undefined) {
    context.anchor = anchor;
  }
  return context;
}

function validateNote(
  value: unknown,
  index: number,
  schemaVersion: SpotnoteSchemaVersion,
  limits: ValidationLimits,
  issues: ValidationIssue[],
): SpotnoteNote | null {
  const path = `notes[${index}]`;
  if (!isPlainObject(value)) {
    pushIssue(issues, path, 'Must be an object.');
    return null;
  }
  checkAllowedKeys(value, NOTE_KEYS, path, issues);

  const id = validateBoundedString(
    value.id,
    `${path}.id`,
    { maxLength: limits.maxIdLength, trim: true },
    issues,
  );
  const text = validateBoundedString(
    value.text,
    `${path}.text`,
    { maxLength: limits.maxNoteTextLength, trim: true },
    issues,
  );

  let capturedAt: string | null = null;
  if (typeof value.capturedAt !== 'string') {
    pushIssue(issues, `${path}.capturedAt`, 'Must be an ISO-8601 timestamp string.');
  } else if (
    value.capturedAt.length > 64 ||
    !ISO_TIMESTAMP_PATTERN.test(value.capturedAt) ||
    Number.isNaN(Date.parse(value.capturedAt))
  ) {
    pushIssue(issues, `${path}.capturedAt`, 'Must be a valid ISO-8601 timestamp.');
  } else {
    capturedAt = value.capturedAt;
  }

  const context = validateContext(value.context, `${path}.context`, schemaVersion, limits, issues);

  if (id === null || text === null || capturedAt === null || context === null) {
    return null;
  }

  return { id, text, capturedAt, context };
}

export function resolveValidationLimits(overrides?: Partial<ValidationLimits>): ValidationLimits {
  const merged: ValidationLimits = {
    ...DEFAULT_VALIDATION_LIMITS,
    ...overrides,
  };

  for (const [key, val] of Object.entries(merged)) {
    if (!Number.isInteger(val) || val <= 0) {
      throw new Error(`Spotnote validation limit "${key}" must be a positive integer.`);
    }
  }

  return merged;
}

export function validateBatchPayload(
  payload: unknown,
  limits: ValidationLimits = DEFAULT_VALIDATION_LIMITS,
): ValidationResult {
  const issues: ValidationIssue[] = [];

  if (!isPlainObject(payload)) {
    return {
      ok: false,
      issues: [{ path: '$', message: 'Request body must be a JSON object.' }],
    };
  }

  checkAllowedKeys(payload, BATCH_KEYS, '', issues);

  const isSupportedVersion = SUPPORTED_SCHEMA_VERSIONS.includes(
    payload.schemaVersion as SpotnoteSchemaVersion,
  );
  if (!isSupportedVersion) {
    pushIssue(issues, 'schemaVersion', `Must be one of ${SUPPORTED_SCHEMA_VERSIONS.join(', ')}.`);
  }
  const effectiveVersion: SpotnoteSchemaVersion = isSupportedVersion
    ? (payload.schemaVersion as SpotnoteSchemaVersion)
    : 2;

  let build: string | undefined;
  if (payload.build !== undefined) {
    const validatedBuild = validateBoundedString(
      payload.build,
      'build',
      { maxLength: limits.maxBuildLength, allowEmpty: true, trim: true },
      issues,
    );
    if (validatedBuild !== null && validatedBuild.length > 0) {
      build = validatedBuild;
    }
  }

  if (!Array.isArray(payload.notes)) {
    pushIssue(issues, 'notes', 'Must be a non-empty array of notes.');
    return { ok: false, issues };
  }

  if (payload.notes.length === 0) {
    pushIssue(issues, 'notes', 'Must contain at least 1 note.');
  } else if (payload.notes.length > limits.maxNotesPerBatch) {
    pushIssue(issues, 'notes', `Must contain at most ${limits.maxNotesPerBatch} notes.`);
  }

  const validatedNotes: SpotnoteNote[] = [];
  const checkCount = Math.min(payload.notes.length, limits.maxNotesPerBatch);
  for (let i = 0; i < checkCount; i += 1) {
    const note = validateNote(payload.notes[i], i, effectiveVersion, limits, issues);
    if (note !== null) {
      validatedNotes.push(note);
    }
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }

  const data: SpotnoteBatchRequest = {
    schemaVersion: effectiveVersion,
    notes: validatedNotes,
  };
  if (build !== undefined) {
    data.build = build;
  }

  return { ok: true, data };
}
