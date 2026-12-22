import {
  BadRequestError,
  ConflictError,
  ValidationError,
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

export interface MongooseQueryLike<T> extends PromiseLike<T> {
  sort(sort: Record<string, 1 | -1>): MongooseQueryLike<T>;
  select(fields: string): MongooseQueryLike<T>;
  populate(path: string): MongooseQueryLike<T>;
  skip(n: number): MongooseQueryLike<T>;
  limit(n: number): MongooseQueryLike<T>;
  lean?(): MongooseQueryLike<T>;
}

export interface MongooseModelLike<T = Record<string, unknown>> {
  modelName?: string;
  find(filter: Record<string, unknown>): MongooseQueryLike<T[]>;
  findById(id: unknown): MongooseQueryLike<T | null>;
  create(data: unknown): Promise<T>;
  insertMany?(data: unknown[]): Promise<T[]>;
  findByIdAndUpdate(
    id: unknown,
    data: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): MongooseQueryLike<T | null>;
  findByIdAndDelete(id: unknown): MongooseQueryLike<T | null>;
  countDocuments(filter: Record<string, unknown>): Promise<number>;
  deleteMany?(filter: Record<string, unknown>): Promise<{ deletedCount?: number }>;
}

export interface MongooseAdapterOptions {
  /** ID field exposed on records (default: 'id'; maps to MongoDB '_id'). */
  idField?: string;
  /** Call `.lean()` on read queries for faster plain-object results (default: true). */
  lean?: boolean;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toMongoField(field: string, idField: string): string {
  return field === idField ? '_id' : field;
}

function normalizeDoc<T extends Record<string, unknown>>(doc: unknown, idField: string): T {
  const plain =
    doc && typeof doc === 'object' && 'toObject' in doc && typeof (doc as { toObject: unknown }).toObject === 'function'
      ? ((doc as { toObject: () => Record<string, unknown> }).toObject())
      : ({ ...(doc as Record<string, unknown>) });

  if (idField !== '_id' && '_id' in plain && plain[idField] === undefined) {
    plain[idField] = String(plain._id);
  }
  return plain as T;
}

export function buildMongoFilter(filter: FilterAST, idField = 'id'): Record<string, unknown> {
  const clauses: Record<string, unknown>[] = [];

  for (const cond of filter.conditions) {
    clauses.push(buildMongoCondition(cond, idField));
  }

  if (filter.search && filter.search.term.trim() !== '' && filter.search.fields.length > 0) {
    const regex = new RegExp(escapeRegex(filter.search.term), 'i');
    clauses.push({
      $or: filter.search.fields.map((field) => ({
        [toMongoField(field, idField)]: regex,
      })),
    });
  }

  if (clauses.length === 0) return {};
  if (clauses.length === 1) return clauses[0]!;
  return { $and: clauses };
}

function buildMongoCondition(cond: FilterCondition, idField: string): Record<string, unknown> {
  const field = toMongoField(cond.field, idField);
  const val = cond.value;

  switch (cond.op) {
    case 'eq':
      return { [field]: val };
    case 'ne':
      return { [field]: { $ne: val } };
    case 'gt':
      return { [field]: { $gt: val } };
    case 'gte':
      return { [field]: { $gte: val } };
    case 'lt':
      return { [field]: { $lt: val } };
    case 'lte':
      return { [field]: { $lte: val } };
    case 'in':
      return { [field]: { $in: Array.isArray(val) ? val : [val] } };
    case 'nin':
      return { [field]: { $nin: Array.isArray(val) ? val : [val] } };
    case 'contains':
      return { [field]: { $regex: escapeRegex(String(val)), $options: 'i' } };
    case 'startsWith':
      return { [field]: { $regex: `^${escapeRegex(String(val))}`, $options: 'i' } };
    case 'endsWith':
      return { [field]: { $regex: `${escapeRegex(String(val))}$`, $options: 'i' } };
    case 'isNull':
      return val ? { [field]: null } : { [field]: { $ne: null } };
  }
}

export function mapMongooseError(error: unknown): CrudError | null {
  if (!error || typeof error !== 'object') return null;
  const err = error as { name?: string; code?: number; message?: string; errors?: unknown };

  if (err.name === 'ValidationError') {
    return new ValidationError('Validation Error', err.message);
  }
  if (err.name === 'CastError') {
    return new BadRequestError('Invalid ID format');
  }
  if (err.code === 11000) {
    return new ConflictError('Duplicate entry found');
  }
  return null;
}

export class MongooseAdapter<
  T extends Record<string, unknown> = Record<string, unknown>,
  ID = string,
> implements CrudAdapter<T, ID>
{
  public readonly name = 'mongoose';
  private readonly model: MongooseModelLike<T>;
  private readonly idField: string;
  private readonly useLean: boolean;

  constructor(model: MongooseModelLike<T>, options: MongooseAdapterOptions = {}) {
    this.model = model;
    this.idField = options.idField ?? 'id';
    this.useLean = options.lean ?? true;
  }

  public async findMany(query: CompiledQuery): Promise<FindManyResult<T>> {
    const mongoFilter = buildMongoFilter(query.filter, this.idField);
    const total = await this.model.countDocuments(mongoFilter);

    let q = this.model.find(mongoFilter);

    if (query.sort.length > 0) {
      const sortObj: Record<string, 1 | -1> = {};
      for (const s of query.sort) {
        sortObj[toMongoField(s.field, this.idField)] = s.dir === 'desc' ? -1 : 1;
      }
      q = q.sort(sortObj);
    }

    if (query.select && query.select.length > 0) {
      const fields = query.select.map((f) => toMongoField(f, this.idField)).join(' ');
      q = q.select(fields);
    }

    if (query.include && query.include.length > 0) {
      for (const rel of query.include) {
        q = q.populate(rel);
      }
    }

    if (this.useLean && typeof q.lean === 'function') {
      q = q.lean();
    }

    if (query.pagination.cursor) {
      const decoded = decodeCursor(query.pagination.cursor);
      const allDocs = (await q).map((d) => normalizeDoc<T>(d, this.idField));
      const idx = allDocs.findIndex((d) => String(d[this.idField]) === String(decoded.id));
      if (idx === -1) {
        return { items: [], total, nextCursor: null };
      }
      const slice = allDocs.slice(idx + 1, idx + 1 + query.pagination.limit + 1);
      const hasMore = slice.length > query.pagination.limit;
      const items = hasMore ? slice.slice(0, query.pagination.limit) : slice;
      const last = items[items.length - 1];
      const nextCursor =
        hasMore && last ? encodeCursor({ id: last[this.idField] as string | number }) : null;
      return { items, total, nextCursor };
    }

    const docs = await q.skip(query.pagination.skip).limit(query.pagination.limit + 1);
    const hasMore = docs.length > query.pagination.limit;
    const sliced = hasMore ? docs.slice(0, query.pagination.limit) : docs;
    const items = sliced.map((d) => normalizeDoc<T>(d, this.idField));
    const last = items[items.length - 1];
    const nextCursor =
      hasMore && last ? encodeCursor({ id: last[this.idField] as string | number }) : null;

    return { items, total, nextCursor };
  }

  public async findById(id: ID, options?: ReadOptions): Promise<T | null> {
    let q = this.model.findById(id);
    if (options?.select && options.select.length > 0) {
      q = q.select(options.select.map((f) => toMongoField(f, this.idField)).join(' '));
    }
    if (options?.include && options.include.length > 0) {
      for (const rel of options.include) {
        q = q.populate(rel);
      }
    }
    if (this.useLean && typeof q.lean === 'function') {
      q = q.lean();
    }
    const doc = await q;
    return doc ? normalizeDoc<T>(doc, this.idField) : null;
  }

  public async create(data: Partial<T>): Promise<T> {
    const created = await this.model.create(data);
    return normalizeDoc<T>(created, this.idField);
  }

  public async update(id: ID, data: Partial<T>): Promise<T | null> {
    let q = this.model.findByIdAndUpdate(id, data as Record<string, unknown>, {
      returnDocument: 'after',
      runValidators: true,
    });
    if (this.useLean && typeof q.lean === 'function') {
      q = q.lean();
    }
    const updated = await q;
    return updated ? normalizeDoc<T>(updated, this.idField) : null;
  }

  public async delete(id: ID): Promise<T | null> {
    let q = this.model.findByIdAndDelete(id);
    if (this.useLean && typeof q.lean === 'function') {
      q = q.lean();
    }
    const deleted = await q;
    return deleted ? normalizeDoc<T>(deleted, this.idField) : null;
  }

  public async count(filter: FilterAST): Promise<number> {
    return this.model.countDocuments(buildMongoFilter(filter, this.idField));
  }

  public async createMany(data: Partial<T>[]): Promise<T[]> {
    if (this.model.insertMany) {
      const docs = await this.model.insertMany(data);
      return docs.map((d) => normalizeDoc<T>(d, this.idField));
    }
    const results: T[] = [];
    for (const item of data) {
      results.push(await this.create(item));
    }
    return results;
  }

  public async deleteMany(filter: FilterAST): Promise<number> {
    if (!this.model.deleteMany) return 0;
    const res = await this.model.deleteMany(buildMongoFilter(filter, this.idField));
    return res.deletedCount ?? 0;
  }

  public async softDelete(id: ID, field: string): Promise<T | null> {
    return this.update(id, { [field]: new Date() } as Partial<T>);
  }

  public async restore(id: ID, field: string): Promise<T | null> {
    return this.update(id, { [field]: null } as Partial<T>);
  }

  public mapError(error: unknown): CrudError | null {
    return mapMongooseError(error);
  }
}

export function mongooseAdapter<
  T extends Record<string, unknown> = Record<string, unknown>,
  ID = string,
>(model: MongooseModelLike<T>, options?: MongooseAdapterOptions): MongooseAdapter<T, ID> {
  return new MongooseAdapter<T, ID>(model, options);
}
