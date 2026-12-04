import {
  ALLOWED_STATE_ATTRIBUTES,
  COLOR_SCHEMES,
  DEFAULT_HOST_CONTEXT_LIMITS,
  HTML_DATA_ATTRIBUTE_PATTERN,
  utf8ByteLength,
} from '../shared/context.js';
import {
  type BoundingBox,
  type ColorSchemePreference,
  type DocumentEnvironment,
  type ElementStateEntry,
  type NoteAnchor,
  type NoteAnchorKind,
  type NoteContext,
  type SpotnoteBatchRequest,
  type SpotnoteHostContext,
  type SpotnoteJsonValue,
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
  maxLangLength: 32,
  maxHtmlClassLength: 256,
  maxHtmlDataEntries: 16,
  maxHtmlDataKeyLength: 64,
  maxHtmlDataValueLength: 64,
  maxStateEntries: 10,
  maxStateAttrsPerEntry: 16,
  maxStateValueLength: 64,
  maxHostContextBytes: DEFAULT_HOST_CONTEXT_LIMITS.maxBytes,
  maxHostContextDepth: DEFAULT_HOST_CONTEXT_LIMITS.maxDepth,
  maxHostContextKeys: DEFAULT_HOST_CONTEXT_LIMITS.maxKeys,
  maxHostContextKeyLength: DEFAULT_HOST_CONTEXT_LIMITS.maxKeyLength,
  maxHostContextStringLength: DEFAULT_HOST_CONTEXT_LIMITS.maxStringLength,
  maxHostContextArrayLength: DEFAULT_HOST_CONTEXT_LIMITS.maxArrayLength,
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
const V2_CONTEXT_KEYS = new Set([
  ...V1_CONTEXT_KEYS,
  'anchor',
  'environment',
  'state',
  'hostContext',
]);
const ANCHOR_KEYS = new Set(['kind', 'tag', 'value', 'selector', 'distance']);
const ANCHOR_KINDS = new Set<NoteAnchorKind>(['testId', 'id', 'ariaLabel', 'heading']);
const ENVIRONMENT_KEYS = new Set(['lang', 'colorScheme', 'htmlClass', 'htmlData']);
const STATE_ENTRY_KEYS = new Set(['tag', 'distance', 'role', 'attributes']);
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

function validateEnvironment(
  value: unknown,
  path: string,
  limits: ValidationLimits,
  issues: ValidationIssue[],
): DocumentEnvironment | undefined | null {
  if (value === undefined) {
    return undefined;
  }
  if (!isPlainObject(value)) {
    pushIssue(issues, path, 'Must be an object.');
    return null;
  }
  checkAllowedKeys(value, ENVIRONMENT_KEYS, path, issues);

  let valid = true;
  const lang = validateOptionalString(value.lang, `${path}.lang`, limits.maxLangLength, issues);
  if (lang === null) {
    valid = false;
  }

  let colorScheme: ColorSchemePreference | undefined;
  if (value.colorScheme !== undefined) {
    if (
      typeof value.colorScheme !== 'string' ||
      !COLOR_SCHEMES.has(value.colorScheme as ColorSchemePreference)
    ) {
      pushIssue(
        issues,
        `${path}.colorScheme`,
        'Must be one of "light", "dark", or "no-preference".',
      );
      valid = false;
    } else {
      colorScheme = value.colorScheme as ColorSchemePreference;
    }
  }

  const htmlClass = validateOptionalString(
    value.htmlClass,
    `${path}.htmlClass`,
    limits.maxHtmlClassLength,
    issues,
  );
  if (htmlClass === null) {
    valid = false;
  }

  let htmlData: Record<string, string> | undefined;
  if (value.htmlData !== undefined) {
    const dataPath = `${path}.htmlData`;
    if (!isPlainObject(value.htmlData)) {
      pushIssue(issues, dataPath, 'Must be an object.');
      valid = false;
    } else {
      const keys = Object.keys(value.htmlData);
      if (keys.length === 0) {
        pushIssue(issues, dataPath, 'Must contain at least 1 data-* attribute.');
        valid = false;
      } else if (keys.length > limits.maxHtmlDataEntries) {
        pushIssue(
          issues,
          dataPath,
          `Must contain at most ${limits.maxHtmlDataEntries} data-* attributes.`,
        );
        valid = false;
      }
      const validatedData: Record<string, string> = {};
      for (const key of keys.slice(0, limits.maxHtmlDataEntries)) {
        if (
          FORBIDDEN_KEYS.has(key) ||
          !HTML_DATA_ATTRIBUTE_PATTERN.test(key) ||
          key === 'data-spotnote-mask' ||
          key.startsWith('data-spotnote-') ||
          key.length > limits.maxHtmlDataKeyLength
        ) {
          pushIssue(
            issues,
            `${dataPath}.${key}`,
            'Must be a valid lowercase data-* attribute name.',
          );
          valid = false;
          continue;
        }
        const val = validateBoundedString(
          value.htmlData[key],
          `${dataPath}.${key}`,
          { maxLength: limits.maxHtmlDataValueLength, allowEmpty: true, trim: true },
          issues,
        );
        if (val === null) {
          valid = false;
        } else {
          validatedData[key] = val;
        }
      }
      if (Object.keys(validatedData).length > 0) {
        htmlData = validatedData;
      }
    }
  }

  if (!valid || lang === null || htmlClass === null) {
    return null;
  }

  const env: DocumentEnvironment = {};
  if (lang !== undefined) {
    env.lang = lang;
  }
  if (colorScheme !== undefined) {
    env.colorScheme = colorScheme;
  }
  if (htmlClass !== undefined) {
    env.htmlClass = htmlClass;
  }
  if (htmlData !== undefined) {
    env.htmlData = htmlData;
  }

  if (Object.keys(env).length === 0) {
    pushIssue(issues, path, 'Must contain at least one environment property.');
    return null;
  }

  return env;
}

function validateState(
  value: unknown,
  path: string,
  limits: ValidationLimits,
  issues: ValidationIssue[],
): ElementStateEntry[] | undefined | null {
  if (value === undefined) {
    return undefined;
  }
  if (!Array.isArray(value)) {
    pushIssue(issues, path, 'Must be an array.');
    return null;
  }
  if (value.length === 0) {
    pushIssue(issues, path, 'Must contain at least 1 state entry when provided.');
    return null;
  }
  if (value.length > limits.maxStateEntries) {
    pushIssue(issues, path, `Must contain at most ${limits.maxStateEntries} state entries.`);
    return null;
  }

  const entries: ElementStateEntry[] = [];
  let valid = true;

  for (let i = 0; i < value.length; i += 1) {
    const entryPath = `${path}[${i}]`;
    const item = value[i];
    if (!isPlainObject(item)) {
      pushIssue(issues, entryPath, 'Must be an object.');
      valid = false;
      continue;
    }
    checkAllowedKeys(item, STATE_ENTRY_KEYS, entryPath, issues);

    const rawTag = validateBoundedString(
      item.tag,
      `${entryPath}.tag`,
      { maxLength: limits.maxTagLength, trim: true },
      issues,
    );
    const tag = rawTag !== null ? rawTag.toLowerCase() : null;
    if (tag !== null && !TAG_PATTERN.test(tag)) {
      pushIssue(issues, `${entryPath}.tag`, 'Must be a valid lowercase HTML tag name.');
      valid = false;
    }

    const rawDistance = item.distance;
    if (
      typeof rawDistance !== 'number' ||
      !Number.isInteger(rawDistance) ||
      rawDistance < 0 ||
      rawDistance > limits.maxAnchorDistance
    ) {
      pushIssue(
        issues,
        `${entryPath}.distance`,
        `Must be an integer between 0 and ${limits.maxAnchorDistance}.`,
      );
      valid = false;
    }

    const role = validateOptionalString(
      item.role,
      `${entryPath}.role`,
      limits.maxRoleLength,
      issues,
    );
    if (role === null) {
      valid = false;
    }

    const attrsPath = `${entryPath}.attributes`;
    let attributes: Record<string, string> | null = null;
    if (!isPlainObject(item.attributes)) {
      pushIssue(issues, attrsPath, 'Must be an object.');
      valid = false;
    } else {
      const attrKeys = Object.keys(item.attributes);
      if (attrKeys.length === 0) {
        pushIssue(issues, attrsPath, 'Must contain at least 1 allowlisted state attribute.');
        valid = false;
      } else if (attrKeys.length > limits.maxStateAttrsPerEntry) {
        pushIssue(
          issues,
          attrsPath,
          `Must contain at most ${limits.maxStateAttrsPerEntry} state attributes.`,
        );
        valid = false;
      }
      const validatedAttrs: Record<string, string> = {};
      for (const attrKey of attrKeys.slice(0, limits.maxStateAttrsPerEntry)) {
        if (FORBIDDEN_KEYS.has(attrKey) || !ALLOWED_STATE_ATTRIBUTES.has(attrKey)) {
          pushIssue(issues, `${attrsPath}.${attrKey}`, 'State attribute is not allowlisted.');
          valid = false;
          continue;
        }
        const attrVal = validateBoundedString(
          item.attributes[attrKey],
          `${attrsPath}.${attrKey}`,
          { maxLength: limits.maxStateValueLength, trim: true },
          issues,
        );
        if (attrVal === null) {
          valid = false;
        } else {
          validatedAttrs[attrKey] = attrVal;
        }
      }
      if (Object.keys(validatedAttrs).length > 0) {
        attributes = validatedAttrs;
      }
    }

    if (
      tag === null ||
      !TAG_PATTERN.test(tag) ||
      typeof rawDistance !== 'number' ||
      !Number.isInteger(rawDistance) ||
      rawDistance < 0 ||
      rawDistance > limits.maxAnchorDistance ||
      role === null ||
      attributes === null
    ) {
      valid = false;
      continue;
    }

    const entry: ElementStateEntry = {
      tag,
      distance: rawDistance,
      attributes,
    };
    if (role !== undefined) {
      entry.role = role;
    }
    entries.push(entry);
  }

  return valid ? entries : null;
}

function validateHostContext(
  value: unknown,
  path: string,
  limits: ValidationLimits,
  issues: ValidationIssue[],
): SpotnoteHostContext | undefined | null {
  if (value === undefined) {
    return undefined;
  }
  if (!isPlainObject(value)) {
    pushIssue(issues, path, 'Must be a plain JSON object.');
    return null;
  }

  let totalKeys = 0;
  let valid = true;
  const activeAncestors = new WeakSet<object>();

  const walkValue = (node: unknown, nodePath: string, depth: number): SpotnoteJsonValue | null => {
    if (node === null || typeof node === 'boolean') {
      return node;
    }
    if (typeof node === 'number') {
      if (!Number.isFinite(node)) {
        pushIssue(issues, nodePath, 'Must be a finite number.');
        valid = false;
        return null;
      }
      return node;
    }
    if (typeof node === 'string') {
      if (node.length > limits.maxHostContextStringLength) {
        pushIssue(
          issues,
          nodePath,
          `Must be at most ${limits.maxHostContextStringLength} characters.`,
        );
        valid = false;
        return null;
      }
      return node;
    }
    if (Array.isArray(node)) {
      if (depth >= limits.maxHostContextDepth) {
        pushIssue(
          issues,
          nodePath,
          `Exceeds maximum nesting depth of ${limits.maxHostContextDepth}.`,
        );
        valid = false;
        return null;
      }
      if (node.length > limits.maxHostContextArrayLength) {
        pushIssue(
          issues,
          nodePath,
          `Must contain at most ${limits.maxHostContextArrayLength} items.`,
        );
        valid = false;
        return null;
      }
      if (activeAncestors.has(node)) {
        pushIssue(issues, nodePath, 'Circular reference is not allowed.');
        valid = false;
        return null;
      }
      activeAncestors.add(node);
      try {
        const arr: SpotnoteJsonValue[] = [];
        for (let i = 0; i < node.length; i += 1) {
          const item = walkValue(node[i], `${nodePath}[${i}]`, depth + 1);
          if (item !== null || node[i] === null) {
            arr.push(item as SpotnoteJsonValue);
          }
        }
        return arr;
      } finally {
        activeAncestors.delete(node);
      }
    }
    if (isPlainObject(node)) {
      if (depth >= limits.maxHostContextDepth) {
        pushIssue(
          issues,
          nodePath,
          `Exceeds maximum nesting depth of ${limits.maxHostContextDepth}.`,
        );
        valid = false;
        return null;
      }
      if (activeAncestors.has(node)) {
        pushIssue(issues, nodePath, 'Circular reference is not allowed.');
        valid = false;
        return null;
      }
      activeAncestors.add(node);
      try {
        const obj: Record<string, SpotnoteJsonValue> = {};
        for (const key of Object.keys(node)) {
          const keyPath = `${nodePath}.${key}`;
          if (FORBIDDEN_KEYS.has(key)) {
            pushIssue(issues, keyPath, 'Forbidden property name.');
            valid = false;
            continue;
          }
          if (key.length === 0 || key.length > limits.maxHostContextKeyLength) {
            pushIssue(
              issues,
              keyPath,
              `Property name must be 1 to ${limits.maxHostContextKeyLength} characters.`,
            );
            valid = false;
            continue;
          }
          totalKeys += 1;
          if (totalKeys > limits.maxHostContextKeys) {
            pushIssue(
              issues,
              path,
              `Exceeds maximum total key count of ${limits.maxHostContextKeys}.`,
            );
            valid = false;
            break;
          }
          const child = walkValue(node[key], keyPath, depth + 1);
          if (child !== null || node[key] === null) {
            obj[key] = child as SpotnoteJsonValue;
          }
        }
        return obj;
      } finally {
        activeAncestors.delete(node);
      }
    }

    pushIssue(issues, nodePath, 'Must be a plain JSON value.');
    valid = false;
    return null;
  };

  activeAncestors.add(value);
  const root: SpotnoteHostContext = {};
  try {
    for (const key of Object.keys(value)) {
      const keyPath = `${path}.${key}`;
      if (FORBIDDEN_KEYS.has(key)) {
        pushIssue(issues, keyPath, 'Forbidden property name.');
        valid = false;
        continue;
      }
      if (key.length === 0 || key.length > limits.maxHostContextKeyLength) {
        pushIssue(
          issues,
          keyPath,
          `Property name must be 1 to ${limits.maxHostContextKeyLength} characters.`,
        );
        valid = false;
        continue;
      }
      totalKeys += 1;
      if (totalKeys > limits.maxHostContextKeys) {
        pushIssue(issues, path, `Exceeds maximum total key count of ${limits.maxHostContextKeys}.`);
        valid = false;
        break;
      }
      const child = walkValue(value[key], keyPath, 1);
      if (child !== null || value[key] === null) {
        root[key] = child as SpotnoteJsonValue;
      }
    }
  } finally {
    activeAncestors.delete(value);
  }

  if (!valid) {
    return null;
  }

  const serializedBytes = utf8ByteLength(JSON.stringify(root));
  if (serializedBytes > limits.maxHostContextBytes) {
    pushIssue(
      issues,
      path,
      `Serialized size exceeds the ${limits.maxHostContextBytes}-byte limit.`,
    );
    return null;
  }

  return Object.keys(root).length > 0 ? root : undefined;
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
  const environment =
    schemaVersion >= 2
      ? validateEnvironment(value.environment, `${path}.environment`, limits, issues)
      : undefined;
  const state =
    schemaVersion >= 2 ? validateState(value.state, `${path}.state`, limits, issues) : undefined;
  const hostContext =
    schemaVersion >= 2
      ? validateHostContext(value.hostContext, `${path}.hostContext`, limits, issues)
      : undefined;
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
    environment === null ||
    state === null ||
    hostContext === null ||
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
  if (environment !== undefined) {
    context.environment = environment;
  }
  if (state !== undefined) {
    context.state = state;
  }
  if (hostContext !== undefined) {
    context.hostContext = hostContext;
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
