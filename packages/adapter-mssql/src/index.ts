import crypto from 'node:crypto';
import type sql from 'mssql';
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

const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function quoteMssqlIdentifier(name: string): string {
  if (!IDENTIFIER_RE.test(name)) {
    throw new BadRequestError(`Invalid SQL identifier '${name}'`);
  }
  return `[${name}]`;
}

export interface MssqlAdapterOptions {
  /** Primary key column name (default: 'id'). */
  idField?: string;
  /** Optional schema prefix (e.g. 'dbo'). */
  schema?: string;
  /** Custom ID generator when inserting without an ID (default: crypto.randomUUID). */
  idGenerator?: () => string | number;
}

export function mapMssqlError(error: unknown): CrudError | null {
  const err = error as { number?: number } | null;
  if (err?.number === 2627 || err?.number === 2601) {
    return new ConflictError('Duplicate entry found');
  }
  if (err?.number === 547) {
    return new BadRequestError('Foreign key constraint failed');
  }
  if (err?.number === 245 || err?.number === 8114) {
    return new BadRequestError('Invalid data type or ID format');
  }
  return null;
}

export class MssqlAdapter<
  T extends Record<string, unknown> = Record<string, unknown>,
  ID = string,
> implements CrudAdapter<T, ID>
{
  public readonly name = 'mssql';
  private readonly pool: sql.ConnectionPool;
  private readonly tableName: string;
  private readonly idField: string;
  private readonly idGenerator: () => string | number;

  constructor(pool: sql.ConnectionPool, tableName: string, options: MssqlAdapterOptions = {}) {
    this.pool = pool;
    const quotedTable = quoteMssqlIdentifier(tableName);
    this.tableName = options.schema
      ? `${quoteMssqlIdentifier(options.schema)}.${quotedTable}`
      : quotedTable;
    this.idField = options.idField ?? 'id';
    this.idGenerator = options.idGenerator ?? (() => crypto.randomUUID());
  }

  private buildWhere(filter: FilterAST, request: sql.Request): string {
    const clauses: string[] = [];
    let paramIdx = 0;
    const nextParam = (value: unknown): string => {
      const name = `f_${paramIdx++}`;
      request.input(name, value);
      return `@${name}`;
    };

    const addCondition = (cond: FilterCondition): string => {
      const col = quoteMssqlIdentifier(cond.field);
      const val = cond.value;

      switch (cond.op) {
        case 'eq':
          return `${col} = ${nextParam(val)}`;
        case 'ne':
          return `${col} <> ${nextParam(val)}`;
        case 'gt':
          return `${col} > ${nextParam(val)}`;
        case 'gte':
          return `${col} >= ${nextParam(val)}`;
        case 'lt':
          return `${col} < ${nextParam(val)}`;
        case 'lte':
          return `${col} <= ${nextParam(val)}`;
        case 'in': {
          const list = Array.isArray(val) ? val : [val];
          if (list.length === 0) return '1 = 0';
          return `${col} IN (${list.map((v) => nextParam(v)).join(', ')})`;
        }
        case 'nin': {
          const list = Array.isArray(val) ? val : [val];
          if (list.length === 0) return '1 = 1';
          return `${col} NOT IN (${list.map((v) => nextParam(v)).join(', ')})`;
        }
        case 'contains':
          return `LOWER(${col}) LIKE LOWER(${nextParam(`%${String(val)}%`)})`;
        case 'startsWith':
          return `LOWER(${col}) LIKE LOWER(${nextParam(`${String(val)}%`)})`;
        case 'endsWith':
          return `LOWER(${col}) LIKE LOWER(${nextParam(`%${String(val)}`)})`;
        case 'isNull':
          return val ? `${col} IS NULL` : `${col} IS NOT NULL`;
      }
    };

    for (const cond of filter.conditions) {
      clauses.push(addCondition(cond));
    }

    if (filter.search && filter.search.term.trim() !== '' && filter.search.fields.length > 0) {
      const termParam = nextParam(`%${filter.search.term}%`);
      const orParts = filter.search.fields.map(
        (field) => `LOWER(${quoteMssqlIdentifier(field)}) LIKE LOWER(${termParam})`,
      );
      clauses.push(`(${orParts.join(' OR ')})`);
    }

    return clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  }

  public async findMany(query: CompiledQuery): Promise<FindManyResult<T>> {
    const total = await this.count(query.filter);
    const req = this.pool.request();
    const whereSql = this.buildWhere(query.filter, req);

    const selectCols =
      query.select && query.select.length > 0
        ? query.select.map(quoteMssqlIdentifier).join(', ')
        : '*';

    const orderBySql =
      query.sort.length > 0
        ? `ORDER BY ${query.sort.map((s) => `${quoteMssqlIdentifier(s.field)} ${s.dir.toUpperCase()}`).join(', ')}`
        : `ORDER BY ${quoteMssqlIdentifier(this.idField)} ASC`;

    if (query.pagination.cursor) {
      const decoded = decodeCursor(query.pagination.cursor);
      const res = await req.query<T>(
        `SELECT ${selectCols} FROM ${this.tableName} ${whereSql} ${orderBySql}`,
      );
      const allRows = res.recordset;
      const idx = allRows.findIndex((r) => String(r[this.idField]) === String(decoded.id));
      if (idx === -1) return { items: [], total, nextCursor: null };

      const slice = allRows.slice(idx + 1, idx + 1 + query.pagination.limit + 1);
      const hasMore = slice.length > query.pagination.limit;
      const items = hasMore ? slice.slice(0, query.pagination.limit) : slice;
      const last = items[items.length - 1];
      const nextCursor =
        hasMore && last ? encodeCursor({ id: last[this.idField] as string | number }) : null;
      return { items, total, nextCursor };
    }

    req.input('fc_offset', query.pagination.skip);
    req.input('fc_fetch', query.pagination.limit + 1);

    const res = await req.query<T>(
      `SELECT ${selectCols} FROM ${this.tableName} ${whereSql} ${orderBySql} OFFSET @fc_offset ROWS FETCH NEXT @fc_fetch ROWS ONLY`,
    );

    const rows = res.recordset;
    const hasMore = rows.length > query.pagination.limit;
    const items = hasMore ? rows.slice(0, query.pagination.limit) : rows;
    const last = items[items.length - 1];
    const nextCursor =
      hasMore && last ? encodeCursor({ id: last[this.idField] as string | number }) : null;

    return { items, total, nextCursor };
  }

  public async findById(id: ID, options?: ReadOptions): Promise<T | null> {
    const req = this.pool.request();
    req.input('fc_id', id);
    const cols =
      options?.select && options.select.length > 0
        ? options.select.map(quoteMssqlIdentifier).join(', ')
        : '*';
    const res = await req.query<T>(
      `SELECT TOP 1 ${cols} FROM ${this.tableName} WHERE ${quoteMssqlIdentifier(this.idField)} = @fc_id`,
    );
    return res.recordset[0] ?? null;
  }

  public async create(data: Partial<T>): Promise<T> {
    const payload: Record<string, unknown> = {
      [this.idField]: this.idGenerator(),
      ...data,
    };
    const keys = Object.keys(payload);
    const req = this.pool.request();
    const cols = keys.map(quoteMssqlIdentifier).join(', ');
    const vals = keys
      .map((k, i) => {
        req.input(`v_${i}`, payload[k] ?? null);
        return `@v_${i}`;
      })
      .join(', ');

    const res = await req.query<T>(
      `INSERT INTO ${this.tableName} (${cols}) OUTPUT INSERTED.* VALUES (${vals})`,
    );
    return res.recordset[0]!;
  }

  public async update(id: ID, data: Partial<T>): Promise<T | null> {
    const keys = Object.keys(data).filter((k) => k !== this.idField);
    if (keys.length === 0) return this.findById(id);

    const req = this.pool.request();
    req.input('fc_id', id);
    const sets = keys
      .map((k, i) => {
        req.input(`u_${i}`, (data as Record<string, unknown>)[k] ?? null);
        return `${quoteMssqlIdentifier(k)} = @u_${i}`;
      })
      .join(', ');

    const res = await req.query<T>(
      `UPDATE ${this.tableName} SET ${sets} OUTPUT INSERTED.* WHERE ${quoteMssqlIdentifier(this.idField)} = @fc_id`,
    );
    return res.recordset[0] ?? null;
  }

  public async delete(id: ID): Promise<T | null> {
    const req = this.pool.request();
    req.input('fc_id', id);
    const res = await req.query<T>(
      `DELETE FROM ${this.tableName} OUTPUT DELETED.* WHERE ${quoteMssqlIdentifier(this.idField)} = @fc_id`,
    );
    return res.recordset[0] ?? null;
  }

  public async count(filter: FilterAST): Promise<number> {
    const req = this.pool.request();
    const whereSql = this.buildWhere(filter, req);
    const res = await req.query<{ total: number }>(
      `SELECT COUNT(*) AS total FROM ${this.tableName} ${whereSql}`,
    );
    return Number(res.recordset[0]?.total ?? 0);
  }

  public async createMany(data: Partial<T>[]): Promise<T[]> {
    const created: T[] = [];
    for (const item of data) {
      created.push(await this.create(item));
    }
    return created;
  }

  public async deleteMany(filter: FilterAST): Promise<number> {
    const req = this.pool.request();
    const whereSql = this.buildWhere(filter, req);
    const res = await req.query(`DELETE FROM ${this.tableName} ${whereSql}`);
    return res.rowsAffected[0] ?? 0;
  }

  public async softDelete(id: ID, field: string): Promise<T | null> {
    return this.update(id, { [field]: new Date() } as Partial<T>);
  }

  public async restore(id: ID, field: string): Promise<T | null> {
    return this.update(id, { [field]: null } as Partial<T>);
  }

  public mapError(error: unknown): CrudError | null {
    return mapMssqlError(error);
  }
}

export function mssqlAdapter<
  T extends Record<string, unknown> = Record<string, unknown>,
  ID = string,
>(
  pool: sql.ConnectionPool,
  tableName: string,
  options?: MssqlAdapterOptions,
): MssqlAdapter<T, ID> {
  return new MssqlAdapter<T, ID>(pool, tableName, options);
}
