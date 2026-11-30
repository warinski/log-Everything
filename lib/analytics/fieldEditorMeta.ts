import { coerceFieldValue, ExplorerFieldOption } from '@/lib/analytics/fieldValueExplorer';

export type FieldEditorKind =
  | 'dropdown'
  | 'checkbox'
  | 'date'
  | 'datetime'
  | 'time'
  | 'number'
  | 'text';

export interface FieldEditorMeta {
  kind: FieldEditorKind;
  options: string[];
}

interface CategoryFieldSchema {
  key?: string;
  name?: string;
  label?: string;
  type?: string;
  fieldType?: string;
  options?: string[] | string;
  optionsString?: string;
}

function normalizeLookupKey(val?: string): string {
  if (!val) return '';
  return String(val)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function getNormalizedOptions(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return Array.from(new Set(raw.map((item) => String(item).trim()).filter(Boolean)));
  }
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return Array.from(
      new Set(
        raw
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean)
      )
    );
  }
  return [];
}

function findCategoryFieldSchema(
  category: any,
  fieldOrKey: Partial<ExplorerFieldOption> | string
): CategoryFieldSchema | undefined {
  const fields: CategoryFieldSchema[] = Array.isArray(category?.fields)
    ? category.fields
    : [];

  const rawCandidates =
    typeof fieldOrKey === 'string'
      ? [fieldOrKey]
      : [fieldOrKey.key, fieldOrKey.label, ...(fieldOrKey.aliases || [])];

  const targetKeys = new Set(rawCandidates.map(normalizeLookupKey).filter(Boolean));
  if (targetKeys.size === 0) return undefined;

  return fields.find((f) => {
    const candidates = [f?.key, f?.name, f?.label]
      .map(normalizeLookupKey)
      .filter(Boolean);
    return candidates.some((c) => targetKeys.has(c));
  });
}

export function resolveFieldEditorMeta(
  category: any,
  fieldOrKey: Partial<ExplorerFieldOption> | string,
  currentValue?: unknown
): FieldEditorMeta {
  const schema = findCategoryFieldSchema(category, fieldOrKey);
  const fieldObj = typeof fieldOrKey === 'string' ? undefined : fieldOrKey;

  const rawType = String(
    schema?.fieldType || schema?.type || fieldObj?.type || ''
  )
    .trim()
    .toLowerCase();

  const optionSource =
    schema?.options ?? schema?.optionsString ?? fieldObj?.options;
  const baseOptions = getNormalizedOptions(optionSource);

  if (rawType === 'dropdown' || rawType === 'select' || baseOptions.length > 0) {
    const currentStr =
      currentValue === null || currentValue === undefined
        ? ''
        : String(currentValue).trim();
    const mergedOptions =
      currentStr && !baseOptions.includes(currentStr)
        ? [currentStr, ...baseOptions]
        : baseOptions;
    return { kind: 'dropdown', options: mergedOptions };
  }

  if (
    rawType === 'checkbox' ||
    rawType === 'boolean' ||
    rawType === 'bool' ||
    typeof currentValue === 'boolean'
  ) {
    return { kind: 'checkbox', options: [] };
  }

  if (rawType === 'datetime' || rawType === 'datetime-local') {
    return { kind: 'datetime', options: [] };
  }
  if (rawType === 'date') {
    return { kind: 'date', options: [] };
  }
  if (rawType === 'time') {
    return { kind: 'time', options: [] };
  }

  if (
    rawType === 'number' ||
    rawType === 'numeric' ||
    rawType === 'float' ||
    rawType === 'integer' ||
    rawType === 'int' ||
    typeof currentValue === 'number'
  ) {
    return { kind: 'number', options: [] };
  }

  return { kind: 'text', options: [] };
}

export function getInputTypeForKind(kind: FieldEditorKind): string {
  switch (kind) {
    case 'number':
      return 'number';
    case 'date':
      return 'date';
    case 'datetime':
      return 'datetime-local';
    case 'time':
      return 'time';
    default:
      return 'text';
  }
}

export function coerceByEditorKind(
  rawValue: string | boolean,
  meta: FieldEditorMeta,
  fallbackType?: string
): any {
  if (meta.kind === 'checkbox') {
    if (typeof rawValue === 'boolean') return rawValue;
    const lower = String(rawValue).trim().toLowerCase();
    if (lower === 'true' || lower === '1' || lower === 'yes' || lower === 'checked') {
      return true;
    }
    if (lower === 'false' || lower === '0' || lower === 'no' || lower === 'unchecked') {
      return false;
    }
    return Boolean(rawValue);
  }

  const strVal = String(rawValue);

  if (meta.kind === 'number') {
    if (strVal.trim() === '') return '';
    const num = Number(strVal);
    return Number.isNaN(num) ? strVal : num;
  }

  if (
    meta.kind === 'dropdown' ||
    meta.kind === 'date' ||
    meta.kind === 'datetime' ||
    meta.kind === 'time'
  ) {
    return strVal;
  }

  return coerceFieldValue(strVal, fallbackType);
}

/**
 * Shared helper for LogCard and other inline editors that only have a
 * category object, field key/definition, raw draft value, and current value.
 */
export function coerceLogAttributeValue(
  category: any,
  fieldOrKey: Partial<ExplorerFieldOption> | string,
  rawValue: string | boolean,
  currentValue?: unknown,
  fallbackType?: string
): { coercedValue: any; meta: FieldEditorMeta } {
  const meta = resolveFieldEditorMeta(category, fieldOrKey, currentValue);
  const coercedValue = coerceByEditorKind(rawValue, meta, fallbackType);
  return { coercedValue, meta };
}

export function isMultilineTextValue(
  rawValue: unknown,
  meta: FieldEditorMeta,
  longTextThreshold = 36
): boolean {
  if (meta.kind !== 'text') return false;
  if (rawValue === null || rawValue === undefined) return false;
  const str = String(rawValue);
  return /[\r\n]/.test(str) || str.trim().length > longTextThreshold;
}

export function estimateTextareaRows(
  rawValue: unknown,
  options?: {
    charsPerLine?: number;
    minRows?: number;
    maxRows?: number;
  }
): number {
  const charsPerLine = options?.charsPerLine ?? 18;
  const minRows = options?.minRows ?? 3;
  const maxRows = options?.maxRows ?? 12;

  const str = rawValue === null || rawValue === undefined ? '' : String(rawValue);
  if (!str) return minRows;

  const paragraphs = str.split(/\r?\n/);
  let totalLines = 0;

  for (const para of paragraphs) {
    const trimmedLen = para.trim().length;
    totalLines +=
      trimmedLen === 0 ? 1 : Math.max(1, Math.ceil(trimmedLen / charsPerLine));
  }

  return Math.max(minRows, Math.min(maxRows, totalLines));
}