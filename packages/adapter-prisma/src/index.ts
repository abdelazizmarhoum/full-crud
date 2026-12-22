import {
  BadRequestError,
  ConflictError,
  NotFoundError,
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

export interface PrismaDelegateLike<T = Record<string, unknown>> {
  findMany(args?: Record<string, unknown>): Promise<T[]>;
  findUnique(args: Record<string, unknown>): Promise<T | null>;
  create(args: Record<string, unknown>): Promise<T>;
  createManyAndReturn?(args: Record<string, unknown>): Promise<T[]>;
  update(args: Record<string, unknown>): Promise<T>;
  delete(args: Record<string, unknown>): Promise<T>;
  deleteMany?(args?: Record<string, unknown>): Promise<{ count: number }>;
  count(args?: Record<string, unknown>): Promise<number>;
}

export interface PrismaAdapterOptions {
  /** Primary key field name (default: 'id'). */
  idField?: string;
  /** Pass `mode: 'insensitive'` for string filters (PostgreSQL/MongoDB). Default: false for SQLite/MySQL compatibility. */
  caseInsensitive?: boolean;
  /** Optional ID parser (e.g., `Number` for integer auto-increment primary keys). */
  parseId?: (id: string) => unknown;
}

export function buildPrismaWhere(
  filter: FilterAST,
  options: Pick<PrismaAdapterOptions, 'caseInsensitive'> = {},
): Record<string, unknown> {
  const andClauses: Record<string, unknown>[] = [];

  for (const cond of filter.conditions) {
    andClauses.push(buildPrismaCondition(cond, options.caseInsensitive ?? false));
  }

  if (filter.search && filter.search.term.trim() !== '' && filter.search.fields.length > 0) {
    const stringFilter: Record<string, unknown> = { contains: filter.search.term };
    if (options.caseInsensitive) {
      stringFilter.mode = 'insensitive';
    }
    andClauses.push({
      OR: filter.search.fields.map((field) => ({ [field]: stringFilter })),
    });
  }

  if (andClauses.length === 0) return {};
  if (andClauses.length === 1) return andClauses[0]!;
  return { AND: andClauses };
}

function buildPrismaCondition(
  cond: FilterCondition,
  caseInsensitive: boolean,
): Record<string, unknown> {
  const { field, op, value } = cond;

  switch (op) {
    case 'eq':
      return { [field]: value };
    case 'ne':
      return { [field]: { not: value } };
    case 'gt':
      return { [field]: { gt: value } };
    case 'gte':
      return { [field]: { gte: value } };
    case 'lt':
      return { [field]: { lt: value } };
    case 'lte':
      return { [field]: { lte: value } };
    case 'in':
      return { [field]: { in: Array.isArray(value) ? value : [value] } };
    case 'nin':
      return { [field]: { notIn: Array.isArray(value) ? value : [value] } };
    case 'contains':
      return {
        [field]: caseInsensitive
          ? { contains: String(value), mode: 'insensitive' }
          : { contains: String(value) },
      };
    case 'startsWith':
      return {
        [field]: caseInsensitive
          ? { startsWith: String(value), mode: 'insensitive' }
          : { startsWith: String(value) },
      };
    case 'endsWith':
      return {
        [field]: caseInsensitive
          ? { endsWith: String(value), mode: 'insensitive' }
          : { endsWith: String(value) },
      };
    case 'isNull':
      return value ? { [field]: null } : { [field]: { not: null } };
  }
}

function buildSelectMap(fields?: string[]): Record<string, true> | undefined {
  if (!fields || fields.length === 0) return undefined;
  const map: Record<string, true> = {};
  for (const field of fields) {
    map[field] = true;
  }
  return map;
}

function buildIncludeMap(relations?: string[]): Record<string, true> | undefined {
  if (!relations || relations.length === 0) return undefined;
  const map: Record<string, true> = {};
  for (const rel of relations) {
    map[rel] = true;
  }
  return map;
}

export function mapPrismaError(error: unknown): CrudError | null {
  if (!error || typeof error !== 'object') return null;
  const err = error as { code?: string; meta?: unknown; message?: string };

  switch (err.code) {
    case 'P2002':
      return new ConflictError('Unique constraint violation', err.meta);
    case 'P2025':
      return new NotFoundError('Resource not found');
    case 'P2003':
      return new BadRequestError('Foreign key constraint failed', err.meta);
    case 'P2023':
      return new BadRequestError('Invalid ID format');
    default:
      return null;
  }
}

export class PrismaAdapter<
  T extends Record<string, unknown> = Record<string, unknown>,
  ID = string,
> implements CrudAdapter<T, ID>
{
  public readonly name = 'prisma';
  private readonly delegate: PrismaDelegateLike<T>;
  private readonly idField: string;
  private readonly caseInsensitive: boolean;
  private readonly parseId: (id: unknown) => unknown;

  constructor(delegate: PrismaDelegateLike<T>, options: PrismaAdapterOptions = {}) {
    this.delegate = delegate;
    this.idField = options.idField ?? 'id';
    this.caseInsensitive = options.caseInsensitive ?? false;
    this.parseId = options.parseId
      ? (id) => options.parseId!(String(id))
      : (id) => id;
  }

  public async findMany(query: CompiledQuery): Promise<FindManyResult<T>> {
    const where = buildPrismaWhere(query.filter, { caseInsensitive: this.caseInsensitive });
    const orderBy = query.sort.map((s) => ({ [s.field]: s.dir }));
    const select = buildSelectMap(query.select);
    const include = !select ? buildIncludeMap(query.include) : undefined;

    const total = await this.delegate.count({ where });

    const args: Record<string, unknown> = {
      where,
      ...(orderBy.length > 0 ? { orderBy } : {}),
      ...(select ? { select } : {}),
      ...(include ? { include } : {}),
      take: query.pagination.limit + 1,
    };

    if (query.pagination.cursor) {
      const decoded = decodeCursor(query.pagination.cursor);
      args.cursor = { [this.idField]: this.parseId(decoded.id) };
      args.skip = 1;
    } else {
      args.skip = query.pagination.skip;
    }

    const rows = await this.delegate.findMany(args);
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
    const select = buildSelectMap(options?.select);
    const include = !select ? buildIncludeMap(options?.include) : undefined;
    return this.delegate.findUnique({
      where: { [this.idField]: this.parseId(id) },
      ...(select ? { select } : {}),
      ...(include ? { include } : {}),
    });
  }

  public async create(data: Partial<T>): Promise<T> {
    return this.delegate.create({ data });
  }

  public async update(id: ID, data: Partial<T>): Promise<T | null> {
    try {
      return await this.delegate.update({
        where: { [this.idField]: this.parseId(id) },
        data,
      });
    } catch (err) {
      if (typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2025') {
        return null;
      }
      throw err;
    }
  }

  public async delete(id: ID): Promise<T | null> {
    try {
      return await this.delegate.delete({
        where: { [this.idField]: this.parseId(id) },
      });
    } catch (err) {
      if (typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2025') {
        return null;
      }
      throw err;
    }
  }

  public async count(filter: FilterAST): Promise<number> {
    const where = buildPrismaWhere(filter, { caseInsensitive: this.caseInsensitive });
    return this.delegate.count({ where });
  }

  public async createMany(data: Partial<T>[]): Promise<T[]> {
    if (this.delegate.createManyAndReturn) {
      return this.delegate.createManyAndReturn({ data });
    }
    const created: T[] = [];
    for (const item of data) {
      created.push(await this.create(item));
    }
    return created;
  }

  public async deleteMany(filter: FilterAST): Promise<number> {
    if (!this.delegate.deleteMany) return 0;
    const where = buildPrismaWhere(filter, { caseInsensitive: this.caseInsensitive });
    const res = await this.delegate.deleteMany({ where });
    return res.count;
  }

  public async softDelete(id: ID, field: string): Promise<T | null> {
    return this.update(id, { [field]: new Date() } as Partial<T>);
  }

  public async restore(id: ID, field: string): Promise<T | null> {
    return this.update(id, { [field]: null } as Partial<T>);
  }

  public mapError(error: unknown): CrudError | null {
    return mapPrismaError(error);
  }
}

export function prismaAdapter<
  T extends Record<string, unknown> = Record<string, unknown>,
  ID = string,
>(delegate: PrismaDelegateLike<T>, options?: PrismaAdapterOptions): PrismaAdapter<T, ID> {
  return new PrismaAdapter<T, ID>(delegate, options);
}
