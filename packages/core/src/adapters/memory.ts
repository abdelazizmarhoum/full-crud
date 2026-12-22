import { decodeCursor, encodeCursor } from '../pagination.js';
import type {
  CompiledQuery,
  CrudAdapter,
  FilterAST,
  FilterCondition,
  FindManyResult,
  ReadOptions,
  SortField,
} from '../types.js';

export interface MemoryAdapterOptions<T extends Record<string, unknown>, ID = string> {
  idField?: string;
  initialData?: T[];
  idGenerator?: () => ID;
  timestamps?: boolean;
}

function cloneRecord<T>(value: T): T {
  if (typeof structuredClone === 'function') {
    return structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value)) as T;
}

function matchesCondition(record: Record<string, unknown>, cond: FilterCondition): boolean {
  const actual = record[cond.field];
  const expected = cond.value;

  switch (cond.op) {
    case 'eq':
      return actual === expected;
    case 'ne':
      return actual !== expected;
    case 'gt':
      return (
        (typeof actual === 'number' && typeof expected === 'number' && actual > expected) ||
        (typeof actual === 'string' && typeof expected === 'string' && actual > expected) ||
        (actual instanceof Date && expected instanceof Date && actual.getTime() > expected.getTime())
      );
    case 'gte':
      return (
        (typeof actual === 'number' && typeof expected === 'number' && actual >= expected) ||
        (typeof actual === 'string' && typeof expected === 'string' && actual >= expected) ||
        (actual instanceof Date && expected instanceof Date && actual.getTime() >= expected.getTime())
      );
    case 'lt':
      return (
        (typeof actual === 'number' && typeof expected === 'number' && actual < expected) ||
        (typeof actual === 'string' && typeof expected === 'string' && actual < expected) ||
        (actual instanceof Date && expected instanceof Date && actual.getTime() < expected.getTime())
      );
    case 'lte':
      return (
        (typeof actual === 'number' && typeof expected === 'number' && actual <= expected) ||
        (typeof actual === 'string' && typeof expected === 'string' && actual <= expected) ||
        (actual instanceof Date && expected instanceof Date && actual.getTime() <= expected.getTime())
      );
    case 'in':
      return Array.isArray(expected) && expected.includes(actual);
    case 'nin':
      return Array.isArray(expected) && !expected.includes(actual);
    case 'contains':
      return (
        typeof actual === 'string' &&
        typeof expected === 'string' &&
        actual.toLowerCase().includes(expected.toLowerCase())
      );
    case 'startsWith':
      return (
        typeof actual === 'string' &&
        typeof expected === 'string' &&
        actual.toLowerCase().startsWith(expected.toLowerCase())
      );
    case 'endsWith':
      return (
        typeof actual === 'string' &&
        typeof expected === 'string' &&
        actual.toLowerCase().endsWith(expected.toLowerCase())
      );
    case 'isNull':
      return Boolean(expected) ? actual === null || actual === undefined : actual !== null && actual !== undefined;
    default:
      return false;
  }
}

function matchesFilter(record: Record<string, unknown>, filter: FilterAST): boolean {
  for (const cond of filter.conditions) {
    if (!matchesCondition(record, cond)) {
      return false;
    }
  }

  if (filter.search && filter.search.term.trim() !== '' && filter.search.fields.length > 0) {
    const term = filter.search.term.toLowerCase();
    const matched = filter.search.fields.some((field) => {
      const val = record[field];
      return typeof val === 'string' && val.toLowerCase().includes(term);
    });
    if (!matched) {
      return false;
    }
  }

  return true;
}

function compareValues(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === undefined || a === null) return -1;
  if (b === undefined || b === null) return 1;
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b));
}

function applySort<T extends Record<string, unknown>>(items: T[], sort: SortField[]): T[] {
  if (sort.length === 0) return items;
  return [...items].sort((a, b) => {
    for (const s of sort) {
      const cmp = compareValues(a[s.field], b[s.field]);
      if (cmp !== 0) {
        return s.dir === 'desc' ? -cmp : cmp;
      }
    }
    return 0;
  });
}

function applySelect<T extends Record<string, unknown>>(record: T, select?: string[]): T {
  if (!select || select.length === 0) {
    return cloneRecord(record);
  }
  const picked: Record<string, unknown> = {};
  for (const field of select) {
    if (field in record) {
      picked[field] = cloneRecord(record[field]);
    }
  }
  return picked as T;
}

export class MemoryAdapter<
  T extends Record<string, unknown> = Record<string, unknown>,
  ID = string,
> implements CrudAdapter<T, ID>
{
  public readonly name = 'memory';
  private readonly idField: string;
  private readonly timestamps: boolean;
  private readonly idGenerator: () => ID;
  private store: T[] = [];
  private sequence = 1;

  constructor(options: MemoryAdapterOptions<T, ID> = {}) {
    this.idField = options.idField ?? 'id';
    this.timestamps = options.timestamps ?? true;
    this.idGenerator =
      options.idGenerator ??
      (() => {
        while (this.store.some((item) => String(item[this.idField]) === String(this.sequence))) {
          this.sequence++;
        }
        return String(this.sequence++) as unknown as ID;
      });

    if (options.initialData) {
      this.seed(options.initialData);
    }
  }

  public seed(items: T[]): void {
    for (const item of items) {
      const cloned = cloneRecord(item);
      if (cloned[this.idField] === undefined) {
        (cloned as Record<string, unknown>)[this.idField] = this.idGenerator();
      }
      this.store.push(cloned);
    }
  }

  public clear(): void {
    this.store = [];
    this.sequence = 1;
  }

  public async findMany(query: CompiledQuery): Promise<FindManyResult<T>> {
    const filtered = this.store.filter((item) => matchesFilter(item, query.filter));
    const total = filtered.length;
    const sorted = applySort(filtered, query.sort);

    let startIndex = query.pagination.skip;
    if (query.pagination.cursor) {
      const decoded = decodeCursor(query.pagination.cursor);
      const cursorIdx = sorted.findIndex(
        (item) => String(item[this.idField]) === String(decoded.id),
      );
      if (cursorIdx === -1) {
        return { items: [], total, nextCursor: null };
      }
      startIndex = cursorIdx + 1;
    }

    const slice = sorted.slice(startIndex, startIndex + query.pagination.limit + 1);
    const hasMore = slice.length > query.pagination.limit;
    const pageItems = hasMore ? slice.slice(0, query.pagination.limit) : slice;
    const lastItem = pageItems[pageItems.length - 1];
    const nextCursor =
      hasMore && lastItem !== undefined
        ? encodeCursor({ id: lastItem[this.idField] as string | number })
        : null;

    const items = pageItems.map((item) => applySelect(item, query.select));
    return { items, total, nextCursor };
  }

  public async findById(id: ID, options?: ReadOptions): Promise<T | null> {
    const found = this.store.find((item) => String(item[this.idField]) === String(id));
    if (!found) return null;
    return applySelect(found, options?.select);
  }

  public async create(data: Partial<T>): Promise<T> {
    const now = new Date().toISOString();
    const record: Record<string, unknown> = {
      ...cloneRecord(data),
    };

    if (record[this.idField] === undefined) {
      record[this.idField] = this.idGenerator();
    }
    if (this.timestamps) {
      if (record.createdAt === undefined) record.createdAt = now;
      if (record.updatedAt === undefined) record.updatedAt = now;
    }

    const typed = record as T;
    this.store.push(typed);
    return cloneRecord(typed);
  }

  public async update(id: ID, data: Partial<T>): Promise<T | null> {
    const idx = this.store.findIndex((item) => String(item[this.idField]) === String(id));
    if (idx === -1) return null;

    const existing = this.store[idx]!;
    const updated: Record<string, unknown> = {
      ...existing,
      ...cloneRecord(data),
      [this.idField]: existing[this.idField],
    };

    if (this.timestamps) {
      updated.updatedAt = new Date().toISOString();
    }

    const typed = updated as T;
    this.store[idx] = typed;
    return cloneRecord(typed);
  }

  public async delete(id: ID): Promise<T | null> {
    const idx = this.store.findIndex((item) => String(item[this.idField]) === String(id));
    if (idx === -1) return null;
    const [removed] = this.store.splice(idx, 1);
    return removed ? cloneRecord(removed) : null;
  }

  public async count(filter: FilterAST): Promise<number> {
    return this.store.filter((item) => matchesFilter(item, filter)).length;
  }

  public async createMany(data: Partial<T>[]): Promise<T[]> {
    const created: T[] = [];
    for (const item of data) {
      created.push(await this.create(item));
    }
    return created;
  }

  public async deleteMany(filter: FilterAST): Promise<number> {
    const before = this.store.length;
    this.store = this.store.filter((item) => !matchesFilter(item, filter));
    return before - this.store.length;
  }

  public async softDelete(id: ID, field: string): Promise<T | null> {
    return this.update(id, { [field]: new Date().toISOString() } as Partial<T>);
  }

  public async restore(id: ID, field: string): Promise<T | null> {
    return this.update(id, { [field]: null } as Partial<T>);
  }
}

export function memoryAdapter<
  T extends Record<string, unknown> = Record<string, unknown>,
  ID = string,
>(options?: MemoryAdapterOptions<T, ID>): MemoryAdapter<T, ID> {
  return new MemoryAdapter<T, ID>(options);
}
