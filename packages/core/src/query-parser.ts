import { BadRequestError } from './errors.js';
import type {
  CompiledQuery,
  FilterCondition,
  FilterOperator,
  QueryMode,
  ResolvedResourceConfig,
  SortField,
} from './types.js';

const RESERVED_QUERY_KEYS = new Set([
  'page',
  'limit',
  'sort',
  'fields',
  'include',
  'cursor',
  'search',
  'includeDeleted',
]);

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const VALID_FILTER_OPERATORS = new Set<FilterOperator>([
  'eq',
  'ne',
  'gt',
  'gte',
  'lt',
  'lte',
  'in',
  'nin',
  'contains',
  'startsWith',
  'endsWith',
  'isNull',
]);

const BRACKET_KEY_REGEX = /^([^[\]]+)\[([^[\]]+)\]$/;

export function isDangerousKey(key: string): boolean {
  return DANGEROUS_KEYS.has(key) || key.startsWith('$') || key.includes('.$');
}

function isValidOperator(op: string): op is FilterOperator {
  return VALID_FILTER_OPERATORS.has(op as FilterOperator);
}

function coerceFilterValue(op: FilterOperator, raw: unknown): unknown {
  if (op === 'isNull') {
    if (typeof raw === 'boolean') return raw;
    if (typeof raw === 'string') {
      const lower = raw.toLowerCase();
      if (lower === 'true' || lower === '1') return true;
      if (lower === 'false' || lower === '0') return false;
    }
    throw new BadRequestError(`Operator 'isNull' expects a boolean value ('true' or 'false')`);
  }

  if (op === 'in' || op === 'nin') {
    if (Array.isArray(raw)) {
      return raw.map((v) => coerceScalar(v));
    }
    if (typeof raw === 'string') {
      return raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((v) => coerceScalar(v));
    }
    return [coerceScalar(raw)];
  }

  if (op === 'contains' || op === 'startsWith' || op === 'endsWith') {
    return String(raw);
  }

  if (op === 'gt' || op === 'gte' || op === 'lt' || op === 'lte') {
    if (typeof raw === 'number' || raw instanceof Date) return raw;
    if (typeof raw === 'string' && raw.trim() !== '') {
      const num = Number(raw);
      if (Number.isFinite(num)) return num;
    }
    return raw;
  }

  return coerceScalar(raw);
}

function coerceScalar(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  // Preserve leading-zero strings like zip codes or string IDs while coercing plain numbers only if needed?
  // For exact eq/ne, keep numeric coercion conservative: leave strings as strings unless numeric comparison.
  return raw;
}

function parsePositiveInt(value: unknown, fallback: number): number {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number.parseInt(String(value), 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return parsed;
}

function handleDisallowed(mode: QueryMode, message: string): void {
  if (mode === 'strict') {
    throw new BadRequestError(message);
  }
}

function isFieldAllowed(field: string, allowlist: string[] | undefined, hiddenFields: string[]): boolean {
  if (isDangerousKey(field)) return false;
  if (hiddenFields.includes(field)) return false;
  if (allowlist === undefined) return true;
  return allowlist.includes(field);
}

export function parseSelectParam(
  rawFields: unknown,
  config: Pick<ResolvedResourceConfig<any, any, any>, 'selectableFields' | 'hiddenFields' | 'queryMode'>,
): string[] | undefined {
  if (typeof rawFields !== 'string' || rawFields.trim() === '') {
    return undefined;
  }

  const requested = rawFields
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const allowed: string[] = [];

  for (const rawField of requested) {
    // Reject Mongoose-style "+password" / "-field" force-selection modifiers
    const cleanField = rawField.replace(/^[+-]/, '');
    if (rawField.startsWith('+') || rawField.startsWith('-')) {
      handleDisallowed(
        config.queryMode,
        `Field selection modifier in '${rawField}' is not allowed`,
      );
      continue;
    }

    if (isDangerousKey(cleanField) || config.hiddenFields.includes(cleanField)) {
      handleDisallowed(config.queryMode, `Field '${cleanField}' cannot be selected`);
      continue;
    }

    if (config.selectableFields !== undefined && !config.selectableFields.includes(cleanField)) {
      handleDisallowed(config.queryMode, `Field '${cleanField}' is not selectable`);
      continue;
    }

    allowed.push(cleanField);
  }

  return allowed.length > 0 ? allowed : undefined;
}

export function parseIncludeParam(
  rawInclude: unknown,
  config: Pick<ResolvedResourceConfig<any, any, any>, 'includableRelations' | 'queryMode'>,
): string[] | undefined {
  if (typeof rawInclude !== 'string' || rawInclude.trim() === '') {
    return undefined;
  }

  const requested = rawInclude
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const allowed: string[] = [];

  for (const rel of requested) {
    if (isDangerousKey(rel)) {
      handleDisallowed(config.queryMode, `Invalid relation '${rel}'`);
      continue;
    }

    if (config.includableRelations !== undefined && !config.includableRelations.includes(rel)) {
      handleDisallowed(config.queryMode, `Relation '${rel}' is not includable`);
      continue;
    }

    allowed.push(rel);
  }

  return allowed.length > 0 ? allowed : undefined;
}

function parseSortParam(
  rawSort: unknown,
  config: Pick<ResolvedResourceConfig<any, any, any>, 'sortableFields' | 'hiddenFields' | 'defaultSort' | 'queryMode'>,
): SortField[] {
  if (typeof rawSort !== 'string' || rawSort.trim() === '') {
    return [...config.defaultSort];
  }

  const parts = rawSort
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

  const result: SortField[] = [];

  for (const part of parts) {
    const dir: 'asc' | 'desc' = part.startsWith('-') ? 'desc' : 'asc';
    const field = part.startsWith('-') || part.startsWith('+') ? part.slice(1) : part;

    if (!field) continue;

    if (!isFieldAllowed(field, config.sortableFields, config.hiddenFields)) {
      handleDisallowed(config.queryMode, `Sorting by field '${field}' is not allowed`);
      continue;
    }

    result.push({ field, dir });
  }

  return result.length > 0 ? result : [...config.defaultSort];
}

export function compileQuery(
  rawQuery: Record<string, unknown>,
  config: ResolvedResourceConfig<any, any, any>,
): CompiledQuery {
  const mode = config.queryMode;
  const paginationMode = config.pagination.mode;

  const rawCursor = typeof rawQuery.cursor === 'string' && rawQuery.cursor.trim() !== ''
    ? rawQuery.cursor.trim()
    : undefined;

  if (rawCursor && paginationMode === 'offset') {
    throw new BadRequestError('Cursor pagination is not enabled on this resource');
  }

  const page = parsePositiveInt(rawQuery.page, 1);
  const requestedLimit = parsePositiveInt(rawQuery.limit, config.pagination.defaultLimit);
  const limit = Math.min(requestedLimit, config.pagination.maxLimit);
  const skip = rawCursor ? 0 : (page - 1) * limit;

  const conditions: FilterCondition[] = [];

  for (const [rawKey, rawValue] of Object.entries(rawQuery)) {
    if (RESERVED_QUERY_KEYS.has(rawKey) || rawValue === undefined) continue;

    if (isDangerousKey(rawKey)) {
      handleDisallowed(mode, `Invalid query parameter '${rawKey}'`);
      continue;
    }

    // Case 1: Flat bracket syntax e.g. ?age[gte]=18
    const bracketMatch = BRACKET_KEY_REGEX.exec(rawKey);
    if (bracketMatch) {
      const field = bracketMatch[1]!;
      const op = bracketMatch[2]!;

      if (!isFieldAllowed(field, config.filterableFields, config.hiddenFields)) {
        handleDisallowed(mode, `Filtering by field '${field}' is not allowed`);
        continue;
      }

      if (isDangerousKey(op) || !isValidOperator(op)) {
        handleDisallowed(mode, `Unsupported filter operator '${op}' on field '${field}'`);
        continue;
      }

      conditions.push({
        field,
        op,
        value: coerceFilterValue(op, rawValue),
      });
      continue;
    }

    // Case 2: Nested object syntax from Express/qs e.g. { age: { gte: '18' } }
    if (typeof rawValue === 'object' && rawValue !== null && !Array.isArray(rawValue)) {
      if (!isFieldAllowed(rawKey, config.filterableFields, config.hiddenFields)) {
        handleDisallowed(mode, `Filtering by field '${rawKey}' is not allowed`);
        continue;
      }

      for (const [op, opVal] of Object.entries(rawValue as Record<string, unknown>)) {
        if (isDangerousKey(op) || !isValidOperator(op)) {
          handleDisallowed(mode, `Unsupported filter operator '${op}' on field '${rawKey}'`);
          continue;
        }
        conditions.push({
          field: rawKey,
          op,
          value: coerceFilterValue(op, opVal),
        });
      }
      continue;
    }

    // Case 3: Plain equality e.g. ?status=active
    if (!isFieldAllowed(rawKey, config.filterableFields, config.hiddenFields)) {
      handleDisallowed(mode, `Filtering by field '${rawKey}' is not allowed`);
      continue;
    }

    if (typeof rawValue === 'string' || typeof rawValue === 'number' || typeof rawValue === 'boolean') {
      conditions.push({
        field: rawKey,
        op: 'eq',
        value: coerceFilterValue('eq', rawValue),
      });
    } else if (Array.isArray(rawValue)) {
      conditions.push({
        field: rawKey,
        op: 'in',
        value: coerceFilterValue('in', rawValue),
      });
    }
  }

  // Search
  const rawSearch = typeof rawQuery.search === 'string' ? rawQuery.search.trim() : '';
  let search: { term: string; fields: string[] } | undefined;
  if (rawSearch !== '') {
    if (!config.searchableFields || config.searchableFields.length === 0) {
      handleDisallowed(mode, 'Search is not enabled on this resource');
    } else {
      const safeSearchFields = config.searchableFields.filter(
        (f) => !config.hiddenFields.includes(f) && !isDangerousKey(f),
      );
      if (safeSearchFields.length > 0) {
        search = { term: rawSearch, fields: safeSearchFields };
      }
    }
  }

  const sort = parseSortParam(rawQuery.sort, config);
  const select = parseSelectParam(rawQuery.fields, config);
  const include = parseIncludeParam(rawQuery.include, config);

  return {
    filter: {
      conditions,
      ...(search ? { search } : {}),
    },
    sort,
    ...(select ? { select } : {}),
    ...(include ? { include } : {}),
    pagination: {
      page,
      limit,
      skip,
      ...(rawCursor ? { cursor: rawCursor } : {}),
    },
  };
}
