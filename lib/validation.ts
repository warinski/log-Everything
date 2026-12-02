// lib/validation.ts
import type { IFieldDefinition } from '@/lib/models/Category';

const MAX_TITLE_LENGTH = 200;
const MAX_NOTES_LENGTH = 5000;
const MAX_TAG_LENGTH = 50;
const MAX_TAGS_COUNT = 25;
const MAX_CATEGORY_NAME_LENGTH = 80;
const MAX_FIELDS_COUNT = 50;
const MAX_STRING_ATTR_LENGTH = 2000;
const MAX_ATTR_KEYS = 75;

type FieldDefLike = IFieldDefinition & {
  key?: string;
  name?: string;
  label?: string;
  type?: string;
  fieldType?: string;
  required?: boolean;
  options?: string[];
};

function isPlainObject(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSafeKey(key: string): boolean {
  if (!key || key.length > 100) return false;
  if (key.startsWith('$') || key.includes('.')) return false;
  return key !== '__proto__' && key !== 'constructor' && key !== 'prototype';
}

function normalizeKey(input?: string): string {
  if (!input || typeof input !== 'string') return '';
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

export function sanitizeString(
  value: unknown,
  options: { maxLength: number; trim?: boolean; allowEmpty?: boolean; fieldLabel: string }
): string {
  if (typeof value !== 'string') {
    throw new Error(`${options.fieldLabel} must be a string.`);
  }
  const normalized = options.trim === false ? value : value.trim();
  if (!options.allowEmpty && normalized.length === 0) {
    throw new Error(`${options.fieldLabel} is required.`);
  }
  if (normalized.length > options.maxLength) {
    throw new Error(
      `${options.fieldLabel} must be ${options.maxLength} characters or fewer.`
    );
  }
  return normalized;
}

export function sanitizeTags(tags: unknown): string[] {
  if (tags === undefined || tags === null) return [];
  if (!Array.isArray(tags)) {
    throw new Error('Tags must be an array.');
  }
  if (tags.length > MAX_TAGS_COUNT) {
    throw new Error(`You can add up to ${MAX_TAGS_COUNT} tags.`);
  }

  const unique = new Set<string>();
  for (const raw of tags) {
    if (typeof raw !== 'string') {
      throw new Error('Each tag must be a string.');
    }
    const clean = raw.trim().toLowerCase().replace(/^#+/, '');
    if (!clean) continue;
    if (clean.length > MAX_TAG_LENGTH) {
      throw new Error(`Each tag must be ${MAX_TAG_LENGTH} characters or fewer.`);
    }
    unique.add(clean);
  }

  return Array.from(unique);
}

export function sanitizeTimestamp(timestamp: unknown): Date | undefined {
  if (timestamp === undefined || timestamp === null || timestamp === '') {
    return undefined;
  }
  const date = timestamp instanceof Date ? timestamp : new Date(String(timestamp));
  if (Number.isNaN(date.getTime())) {
    throw new Error('Invalid timestamp date.');
  }
  return date;
}

function coerceSingleAttribute(
  key: string,
  value: unknown,
  fieldDef?: FieldDefLike
): any {
  const label = fieldDef?.label || key;
  const rawType = String(fieldDef?.fieldType || fieldDef?.type || '')
    .trim()
    .toLowerCase();

  if (value === undefined || value === null || value === '') {
    if (fieldDef?.required) {
      throw new Error(`${label} is required.`);
    }
    return undefined;
  }

  if (rawType === 'number' || rawType === 'currency' || rawType === 'decimal') {
    if (typeof value === 'boolean') {
      throw new Error(`${label} must be a valid number.`);
    }
    const cleaned =
      typeof value === 'string' ? value.replace(/[,$₱€£¥\s]/g, '').trim() : value;
    if (cleaned === '') {
      if (fieldDef?.required) {
        throw new Error(`${label} is required.`);
      }
      return undefined;
    }
    const num = typeof cleaned === 'number' ? cleaned : Number(cleaned);
    if (!Number.isFinite(num)) {
      throw new Error(`${label} must be a valid number.`);
    }
    return num;
  }

  if (rawType === 'boolean' || rawType === 'checkbox') {
    if (typeof value === 'boolean') return value;
    if (value === 'true' || value === '1') return true;
    if (value === 'false' || value === '0') return false;
    throw new Error(`${label} must be true or false.`);
  }

  if (rawType === 'select' || rawType === 'dropdown') {
    const strVal = sanitizeString(value, {
      maxLength: MAX_STRING_ATTR_LENGTH,
      fieldLabel: label,
    });
    if (Array.isArray(fieldDef?.options) && fieldDef.options.length > 0) {
      if (!fieldDef.options.includes(strVal)) {
        throw new Error(`${label} has an invalid option.`);
      }
    }
    return strVal;
  }

  if (rawType === 'date' || rawType === 'datetime') {
    const d = value instanceof Date ? value : new Date(String(value));
    if (Number.isNaN(d.getTime())) {
      throw new Error(`${label} must be a valid date.`);
    }
    return typeof value === 'string' ? value.trim() : d.toISOString();
  }

  // Default / text / time / unknown template field type
  if (typeof value === 'boolean' || typeof value === 'number') {
    const str = String(value);
    if (str.length > MAX_STRING_ATTR_LENGTH) {
      throw new Error(`${label} exceeds maximum length.`);
    }
    return value;
  }

  return sanitizeString(value, {
    maxLength: MAX_STRING_ATTR_LENGTH,
    allowEmpty: !fieldDef?.required,
    fieldLabel: label,
  });
}

export function sanitizeLogAttributes(
  rawAttributes: unknown,
  categoryFields: FieldDefLike[] = [],
  options: { enforceRequired?: boolean } = {}
): Record<string, any> {
  if (rawAttributes !== undefined && rawAttributes !== null && !isPlainObject(rawAttributes)) {
    throw new Error('Attributes must be an object.');
  }

  const input = rawAttributes || {};
  const entries = Object.entries(input);
  if (entries.length > MAX_ATTR_KEYS) {
    throw new Error(`Too many attribute fields (max ${MAX_ATTR_KEYS}).`);
  }

  const fieldByKey = new Map<string, FieldDefLike>();
  for (const field of categoryFields) {
    const candidates = [
      field.key,
      field.name,
      field.label,
      normalizeKey(field.key),
      normalizeKey(field.name),
      normalizeKey(field.label),
    ].filter(Boolean) as string[];

    for (const candidate of candidates) {
      fieldByKey.set(candidate, field);
      fieldByKey.set(candidate.toLowerCase(), field);
    }
  }

  const sanitized: Record<string, any> = {};

  for (const [rawKey, val] of entries) {
    if (!isSafeKey(rawKey)) {
      throw new Error(`Invalid attribute key: ${rawKey}`);
    }
    const def =
      fieldByKey.get(rawKey) ||
      fieldByKey.get(rawKey.toLowerCase()) ||
      fieldByKey.get(normalizeKey(rawKey));
    const coerced = coerceSingleAttribute(rawKey, val, def);
    if (coerced !== undefined) {
      sanitized[rawKey] = coerced;
    }
  }

  if (options.enforceRequired) {
    for (const field of categoryFields) {
      const key =
        field.name ||
        normalizeKey(field.key) ||
        normalizeKey(field.label);
      if (field.required && key) {
        const current =
          sanitized[key] ??
          (field.key ? sanitized[field.key] : undefined) ??
          (field.label ? sanitized[field.label] : undefined);
        if (current === undefined || current === null || String(current).trim() === '') {
          throw new Error(`${field.label || key} is required.`);
        }
      }
    }
  }

  return sanitized;
}

export function validateLogPayload(
  data: Record<string, any>,
  categoryFields: FieldDefLike[] = [],
  options: { partial?: boolean } = {}
) {
  const result: Record<string, any> = {};

  if (!options.partial || data.title !== undefined) {
    result.title = sanitizeString(data.title, {
      maxLength: MAX_TITLE_LENGTH,
      fieldLabel: 'Title',
    });
  }

  if (data.notes !== undefined) {
    result.notes = sanitizeString(data.notes, {
      maxLength: MAX_NOTES_LENGTH,
      allowEmpty: true,
      fieldLabel: 'Notes',
    });
  }

  if (data.categoryName !== undefined && data.categoryName !== null && data.categoryName !== '') {
    result.categoryName = sanitizeString(data.categoryName, {
      maxLength: MAX_CATEGORY_NAME_LENGTH,
      fieldLabel: 'Category name',
    });
  }

  if (data.tags !== undefined) {
    result.tags = sanitizeTags(data.tags);
  }

  if (data.timestamp !== undefined) {
    result.timestamp = sanitizeTimestamp(data.timestamp);
  }

  if (data.attributes !== undefined || !options.partial) {
    result.attributes = sanitizeLogAttributes(data.attributes ?? {}, categoryFields, {
      enforceRequired: !options.partial,
    });
  }

  return result;
}

export function validateCategoryPayload(
  data: Record<string, any>,
  options: { partial?: boolean } = {}
) {
  const result: Record<string, any> = {};

  if (!options.partial || data.name !== undefined) {
    result.name = sanitizeString(data.name, {
      maxLength: MAX_CATEGORY_NAME_LENGTH,
      fieldLabel: 'Category name',
    });
  }

  if (data.color !== undefined) {
    result.color = sanitizeString(data.color, {
      maxLength: 32,
      allowEmpty: true,
      fieldLabel: 'Category color',
    });
  }

  if (data.icon !== undefined) {
    result.icon = sanitizeString(data.icon, {
      maxLength: 32,
      allowEmpty: true,
      fieldLabel: 'Category icon',
    });
  }

  if (data.defaultTags !== undefined) {
    result.defaultTags = sanitizeTags(data.defaultTags);
  }

  if (data.fields !== undefined) {
    if (!Array.isArray(data.fields)) {
      throw new Error('Category fields must be an array.');
    }
    if (data.fields.length > MAX_FIELDS_COUNT) {
      throw new Error(`A category can have up to ${MAX_FIELDS_COUNT} custom fields.`);
    }
    result.fields = data.fields.map((f: any, idx: number) => {
      if (!isPlainObject(f)) {
        throw new Error(`Invalid field definition at position ${idx + 1}.`);
      }
      const label = sanitizeString(f.label ?? f.name ?? `Field ${idx + 1}`, {
        maxLength: 80,
        fieldLabel: 'Field label',
      });
      const name = sanitizeString(
        f.name ||
          normalizeKey(label) ||
          `field_${idx + 1}`,
        { maxLength: 80, fieldLabel: 'Field name' }
      );
      if (!isSafeKey(name)) {
        throw new Error(`Invalid field name: ${name}`);
      }
      const type = sanitizeString(f.fieldType || f.type || 'text', {
        maxLength: 32,
        fieldLabel: 'Field type',
      });
      return {
        ...f,
        name,
        label,
        type,
        fieldType: f.fieldType || type,
        required: Boolean(f.required),
      };
    });
  }

  return result;
}