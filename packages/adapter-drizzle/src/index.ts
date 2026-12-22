import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  lte,
  ne,
  notInArray,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import {
  BadRequestError,
  ConflictError,
  decodeCursor,
  encodeCursor,
  type CompiledQuery,
  type CrudAdapter,
  type CrudError,
  type FilterAST,
  type FilterCondition,
  type FindManyResult,
  type ReadOptions,
} from '@full-crud/core';

export type DrizzleDialect = 'pg' | 'mysql' | 'sqlite';

export interface DrizzleAdapterOptions {
  /** Primary key column name on the Drizzle table object (default: 'id'). */
  idField?: string;
  /** SQL dialect (default: 'sqlite'). Uses `ilike` on 'pg' and `like` on 'sqlite'/'mysql'. */
  dialect?: DrizzleDialect;
  /** Optional ID parser (e.g., `Number` for integer primary keys). */
  parseId?: (id: string) => unknown;
}

function getColumn(table: Record<string, any>, field: string): any {
  const col = table[field];
  if (!col) {
    throw new BadRequestError(`Unknown column '${field}'`);
  }
  return col;
}

function buildCondition(
  table: Record<string, any>,
  cond: FilterCondition,
  dialect: DrizzleDialect,
): SQL {
  const col = getColumn(table, cond.field);
  const val = cond.value;
  const likeFn = dialect === 'pg' ? ilike : like;

  switch (cond.op) {
    case 'eq':
      return eq(col, val);
    case 'ne':
      return ne(col, val);
    case 'gt':
      return gt(col, val);
    case 'gte':
      return gte(col, val);
    case 'lt':
      return lt(col, val);
    case 'lte':
      return lte(col, val);
    case 'in':
      return inArray(col, Array.isArray(val) ? val : [val]);
    case 'nin':
      return notInArray(col, Array.isArray(val) ? val : [val]);
    case 'contains':
      return likeFn(col, `%${String(val)}%`);
    case 'startsWith':
      return likeFn(col, `${String(val)}%`);
    case 'endsWith':
      return likeFn(col, `%${String(val)}`);
    case 'isNull':
      return val ? isNull(col) : isNotNull(col);
  }
}

export function buildDrizzleWhere(
  table: Record<string, any>,
  filter: FilterAST,
  dialect: DrizzleDialect = 'sqlite',
): SQL | undefined {
  const clauses: SQL[] = [];

  for (const cond of filter.conditions) {
    clauses.push(buildCondition(table, cond, dialect));
  }

  if (filter.search && filter.search.term.trim() !== '' && filter.search.fields.length > 0) {
    const likeFn = dialect === 'pg' ? ilike : like;
    const searchClauses = filter.search.fields.map((field) =>
      likeFn(getColumn(table, field), `%${filter.search!.term}%`),
    );
    const searchOr = or(...searchClauses);
    if (searchOr) clauses.push(searchOr);
  }

  if (clauses.length === 0) return undefined;
  if (clauses.length === 1) return clauses[0];
  return and(...clauses);
}

export function mapDrizzleError(error: unknown): CrudError | null {
  if (!error || typeof error !== 'object') return null;
  const err = error as { code?: string; errno?: number; message?: string };
  const code = err.code ?? '';
  const msg = err.message ?? '';

  if (
    code === '23505' ||
    code === 'ER_DUP_ENTRY' ||
    code === 'SQLITE_CONSTRAINT_UNIQUE' ||
    msg.includes('UNIQUE constraint failed')
  ) {
    return new ConflictError('Duplicate entry found');
  }

  if (
    code === '23503' ||
    code === '22P02' ||
    code === 'ER_NO_REFERENCED_ROW_2' ||
    code === 'SQLITE_CONSTRAINT_FOREIGNKEY'
  ) {
    return new BadRequestError('Invalid reference or input format');
  }

  return null;
}

export class DrizzleAdapter<
  T extends Record<string, unknown> = Record<string, unknown>,
  ID = string,
> implements CrudAdapter<T, ID>
{
  public readonly name = 'drizzle';
  private readonly db: any;
  private readonly table: Record<string, any>;
  private readonly idField: string;
  private readonly dialect: DrizzleDialect;
  private readonly parseId: (id: unknown) => unknown;

  constructor(db: any, table: Record<string, any>, options: DrizzleAdapterOptions = {}) {
    this.db = db;
    this.table = table;
    this.idField = options.idField ?? 'id';
    this.dialect = options.dialect ?? 'sqlite';
    this.parseId = options.parseId
      ? (id) => options.parseId!(String(id))
      : (id) => id;
  }

  private buildSelectShape(fields?: string[]): Record<string, any> | undefined {
    if (!fields || fields.length === 0) return undefined;
    const shape: Record<string, any> = {};
    for (const field of fields) {
      shape[field] = getColumn(this.table, field);
    }
    return shape;
  }

  public async findMany(query: CompiledQuery): Promise<FindManyResult<T>> {
    const where = buildDrizzleWhere(this.table, query.filter, this.dialect);
    const total = await this.count(query.filter);

    const selectShape = this.buildSelectShape(query.select);
    let q = selectShape
      ? this.db.select(selectShape).from(this.table)
      : this.db.select().from(this.table);

    if (where) {
      q = q.where(where);
    }

    if (query.sort.length > 0) {
      const orderExprs = query.sort.map((s) => {
        const col = getColumn(this.table, s.field);
        return s.dir === 'desc' ? desc(col) : asc(col);
      });
      q = q.orderBy(...orderExprs);
    }

    if (query.pagination.cursor) {
      const decoded = decodeCursor(query.pagination.cursor);
      const allRows: T[] = await q;
      const idx = allRows.findIndex((row) => String(row[this.idField]) === String(decoded.id));
      if (idx === -1) {
        return { items: [], total, nextCursor: null };
      }
      const slice = allRows.slice(idx + 1, idx + 1 + query.pagination.limit + 1);
      const hasMore = slice.length > query.pagination.limit;
      const items = hasMore ? slice.slice(0, query.pagination.limit) : slice;
      const last = items[items.length - 1];
      const nextCursor =
        hasMore && last && last[this.idField] !== undefined
          ? encodeCursor({ id: last[this.idField] as string | number })
          : null;
      return { items, total, nextCursor };
    }

    const rows: T[] = await q.limit(query.pagination.limit + 1).offset(query.pagination.skip);
    const hasMore = rows.length > query.pagination.limit;
    const items = hasMore ? rows.slice(0, query.pagination.limit) : rows;
    const last = items[items.length - 1];
    const nextCursor =
      hasMore && last && last[this.idField] !== undefined
        ? encodeCursor({ id: last[this.idField] as string | number })
        : null;

    return { items, total, nextCursor };
  }

  public async findById(id: ID, options?: ReadOptions): Promise<T | null> {
    const idCol = getColumn(this.table, this.idField);
    const selectShape = this.buildSelectShape(options?.select);
    const q = selectShape
      ? this.db.select(selectShape).from(this.table)
      : this.db.select().from(this.table);

    const rows: T[] = await q.where(eq(idCol, this.parseId(id))).limit(1);
    return rows[0] ?? null;
  }

  public async create(data: Partial<T>): Promise<T> {
    const query = this.db.insert(this.table).values(data);
    if (typeof query.returning === 'function') {
      const rows: T[] = await query.returning();
      return rows[0]!;
    }
    await query;
    return data as T;
  }

  public async update(id: ID, data: Partial<T>): Promise<T | null> {
    const idCol = getColumn(this.table, this.idField);
    const query = this.db
      .update(this.table)
      .set(data)
      .where(eq(idCol, this.parseId(id)));

    if (typeof query.returning === 'function') {
      const rows: T[] = await query.returning();
      return rows[0] ?? null;
    }

    await query;
    return this.findById(id);
  }

  public async delete(id: ID): Promise<T | null> {
    const idCol = getColumn(this.table, this.idField);
    const existing = await this.findById(id);
    if (!existing) return null;

    await this.db.delete(this.table).where(eq(idCol, this.parseId(id)));
    return existing;
  }

  public async count(filter: FilterAST): Promise<number> {
    const where = buildDrizzleWhere(this.table, filter, this.dialect);
    let q = this.db.select({ count: sql<number>`count(*)` }).from(this.table);
    if (where) {
      q = q.where(where);
    }
    const rows: Array<{ count: number | string }> = await q;
    return Number(rows[0]?.count ?? 0);
  }

  public async createMany(data: Partial<T>[]): Promise<T[]> {
    if (data.length === 0) return [];
    const query = this.db.insert(this.table).values(data);
    if (typeof query.returning === 'function') {
      return (await query.returning()) as T[];
    }
    const results: T[] = [];
    for (const item of data) {
      results.push(await this.create(item));
    }
    return results;
  }

  public async deleteMany(filter: FilterAST): Promise<number> {
    const countBefore = await this.count(filter);
    if (countBefore === 0) return 0;
    const where = buildDrizzleWhere(this.table, filter, this.dialect);
    let q = this.db.delete(this.table);
    if (where) {
      q = q.where(where);
    }
    await q;
    return countBefore;
  }

  public async softDelete(id: ID, field: string): Promise<T | null> {
    return this.update(id, { [field]: new Date().toISOString() } as Partial<T>);
  }

  public async restore(id: ID, field: string): Promise<T | null> {
    return this.update(id, { [field]: null } as Partial<T>);
  }

  public mapError(error: unknown): CrudError | null {
    return mapDrizzleError(error);
  }
}

export function drizzleAdapter<
  T extends Record<string, unknown> = Record<string, unknown>,
  ID = string,
>(db: any, table: Record<string, any>, options?: DrizzleAdapterOptions): DrizzleAdapter<T, ID> {
  return new DrizzleAdapter<T, ID>(db, table, options);
}
