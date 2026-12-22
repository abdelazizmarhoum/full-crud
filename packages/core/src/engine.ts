import {
  BadRequestError,
  ForbiddenError,
  MethodNotAllowedError,
  NotFoundError,
  formatErrorResponse,
} from './errors.js';
import { compileQuery, parseIncludeParam, parseSelectParam } from './query-parser.js';
import {
  ALL_OPERATIONS,
  type BulkOptions,
  type CrudContext,
  type CrudOperation,
  type CrudResponse,
  type CursorPaginationMeta,
  type FilterCondition,
  type OffsetPaginationMeta,
  type PaginationMeta,
  type PaginationOptions,
  type PartialCrudContext,
  type QueryMode,
  type ResolvedResourceConfig,
  type ResourceConfig,
  type ResourceHooks,
  type ResourcePolicies,
  type SoftDeleteOptions,
} from './types.js';
import { validateWithSchema, type ResourceSchemas } from './validation.js';

const DEFAULT_PAGINATION = {
  mode: 'offset',
  defaultLimit: 20,
  maxLimit: 100,
} as const;

const DEFAULT_SOFT_DELETE = {
  enabled: false,
  field: 'deletedAt',
} as const;

const DEFAULT_BULK = {
  maxBulkSize: 100,
} as const;

function stripHiddenFields<T extends Record<string, unknown>>(
  record: T,
  hiddenFields: string[],
): T {
  if (hiddenFields.length === 0) return record;
  const result: Record<string, unknown> = { ...record };
  for (const field of hiddenFields) {
    delete result[field];
  }
  return result as T;
}

function matchesScope(
  record: Record<string, unknown>,
  scope: Record<string, unknown> | undefined,
): boolean {
  if (!scope) return true;
  for (const [key, expected] of Object.entries(scope)) {
    if (record[key] !== expected) {
      return false;
    }
  }
  return true;
}

function scopeToConditions(scope: Record<string, unknown> | undefined): FilterCondition[] {
  if (!scope) return [];
  return Object.entries(scope).map(([field, value]) => ({
    field,
    op: 'eq',
    value,
  }));
}

export class Resource<
  T extends Record<string, unknown> = Record<string, unknown>,
  ID = string,
  TUser = unknown,
> {
  public readonly config: ResolvedResourceConfig<T, ID, TUser>;

  constructor(config: ResourceConfig<T, ID, TUser>) {
    this.config = {
      name: config.name,
      adapter: config.adapter,
      idField: config.idField ?? 'id',
      operations: config.operations ? [...config.operations] : [...ALL_OPERATIONS],
      pagination: {
        mode: config.pagination?.mode ?? DEFAULT_PAGINATION.mode,
        defaultLimit: config.pagination?.defaultLimit ?? DEFAULT_PAGINATION.defaultLimit,
        maxLimit: config.pagination?.maxLimit ?? DEFAULT_PAGINATION.maxLimit,
      },
      softDelete: {
        enabled: config.softDelete?.enabled ?? DEFAULT_SOFT_DELETE.enabled,
        field: config.softDelete?.field ?? DEFAULT_SOFT_DELETE.field,
      },
      bulk: {
        maxBulkSize: config.bulk?.maxBulkSize ?? DEFAULT_BULK.maxBulkSize,
      },
      defaultSort: config.defaultSort
        ? [...config.defaultSort]
        : [{ field: 'createdAt', dir: 'desc' }],
      filterableFields: config.filterableFields ? [...config.filterableFields] : undefined,
      sortableFields: config.sortableFields ? [...config.sortableFields] : undefined,
      selectableFields: config.selectableFields ? [...config.selectableFields] : undefined,
      searchableFields: config.searchableFields ? [...config.searchableFields] : undefined,
      includableRelations: config.includableRelations ? [...config.includableRelations] : undefined,
      hiddenFields: config.hiddenFields ? [...config.hiddenFields] : [],
      queryMode: config.queryMode ?? 'strict',
      schemas: { ...config.schemas },
      policies: { ...config.policies },
      hooks: { ...config.hooks },
      isProduction: config.isProduction,
    };
  }

  // Fluent builder helpers
  public only(operations: CrudOperation[]): this {
    this.config.operations = [...operations];
    return this;
  }

  public pagination(opts: PaginationOptions): this {
    this.config.pagination = {
      mode: opts.mode ?? this.config.pagination.mode,
      defaultLimit: opts.defaultLimit ?? this.config.pagination.defaultLimit,
      maxLimit: opts.maxLimit ?? this.config.pagination.maxLimit,
    };
    return this;
  }

  public softDelete(opts: SoftDeleteOptions): this {
    this.config.softDelete = {
      enabled: opts.enabled,
      field: opts.field ?? this.config.softDelete.field,
    };
    return this;
  }

  public bulk(opts: BulkOptions): this {
    this.config.bulk = {
      maxBulkSize: opts.maxBulkSize ?? this.config.bulk.maxBulkSize,
    };
    return this;
  }

  public filterableFields(fields: string[]): this {
    this.config.filterableFields = [...fields];
    return this;
  }

  public sortableFields(fields: string[]): this {
    this.config.sortableFields = [...fields];
    return this;
  }

  public selectableFields(fields: string[]): this {
    this.config.selectableFields = [...fields];
    return this;
  }

  public searchableFields(fields: string[]): this {
    this.config.searchableFields = [...fields];
    return this;
  }

  public includableRelations(relations: string[]): this {
    this.config.includableRelations = [...relations];
    return this;
  }

  public hiddenFields(fields: string[]): this {
    this.config.hiddenFields = [...fields];
    return this;
  }

  public queryMode(mode: QueryMode): this {
    this.config.queryMode = mode;
    return this;
  }

  public schemas(schemas: ResourceSchemas<T>): this {
    this.config.schemas = { ...this.config.schemas, ...schemas };
    return this;
  }

  public policies(policies: ResourcePolicies<TUser>): this {
    this.config.policies = { ...this.config.policies, ...policies };
    return this;
  }

  public hooks(hooks: Partial<ResourceHooks<T, ID, TUser>>): this {
    this.config.hooks = { ...this.config.hooks, ...hooks };
    return this;
  }

  public beforeCreate(fn: NonNullable<ResourceHooks<T, ID, TUser>['beforeCreate']>): this {
    this.config.hooks.beforeCreate = fn;
    return this;
  }

  public afterCreate(fn: NonNullable<ResourceHooks<T, ID, TUser>['afterCreate']>): this {
    this.config.hooks.afterCreate = fn;
    return this;
  }

  public beforeUpdate(fn: NonNullable<ResourceHooks<T, ID, TUser>['beforeUpdate']>): this {
    this.config.hooks.beforeUpdate = fn;
    return this;
  }

  public afterUpdate(fn: NonNullable<ResourceHooks<T, ID, TUser>['afterUpdate']>): this {
    this.config.hooks.afterUpdate = fn;
    return this;
  }

  public beforePatch(fn: NonNullable<ResourceHooks<T, ID, TUser>['beforePatch']>): this {
    this.config.hooks.beforePatch = fn;
    return this;
  }

  public afterPatch(fn: NonNullable<ResourceHooks<T, ID, TUser>['afterPatch']>): this {
    this.config.hooks.afterPatch = fn;
    return this;
  }

  public beforeDelete(fn: NonNullable<ResourceHooks<T, ID, TUser>['beforeDelete']>): this {
    this.config.hooks.beforeDelete = fn;
    return this;
  }

  public afterDelete(fn: NonNullable<ResourceHooks<T, ID, TUser>['afterDelete']>): this {
    this.config.hooks.afterDelete = fn;
    return this;
  }

  public isOperationEnabled(operation: CrudOperation): boolean {
    return this.config.operations.includes(operation);
  }

  // Unified entrypoint for HTTP adapters and programmatic callers
  public async execute(ctx: CrudContext<TUser>): Promise<CrudResponse> {
    try {
      if (!this.isOperationEnabled(ctx.operation)) {
        throw new MethodNotAllowedError(
          `Operation '${ctx.operation}' is not enabled on resource '${this.config.name}'`,
        );
      }

      await this.runAuthorization(ctx);

      switch (ctx.operation) {
        case 'list':
          return await this.handleList(ctx);
        case 'get':
          return await this.handleGet(ctx);
        case 'create':
          return await this.handleCreate(ctx);
        case 'update':
        case 'patch':
          return await this.handleUpdate(ctx);
        case 'delete':
          return await this.handleDelete(ctx);
        case 'restore':
          return await this.handleRestore(ctx);
        case 'bulkCreate':
          return await this.handleBulkCreate(ctx);
        case 'bulkDelete':
          return await this.handleBulkDelete(ctx);
      }
    } catch (err) {
      const mapped = this.config.adapter.mapError?.(err) ?? err;
      return formatErrorResponse(mapped, { isProduction: this.config.isProduction });
    }
  }

  // Convenience operation methods
  public list(ctx: PartialCrudContext<TUser> = {}): Promise<CrudResponse<T[]>> {
    return this.execute({ ...ctx, operation: 'list' }) as Promise<CrudResponse<T[]>>;
  }

  public get(ctx: PartialCrudContext<TUser>): Promise<CrudResponse<T>> {
    return this.execute({ ...ctx, operation: 'get' }) as Promise<CrudResponse<T>>;
  }

  public create(ctx: PartialCrudContext<TUser>): Promise<CrudResponse<T>> {
    return this.execute({ ...ctx, operation: 'create' }) as Promise<CrudResponse<T>>;
  }

  public update(ctx: PartialCrudContext<TUser>): Promise<CrudResponse<T>> {
    return this.execute({ ...ctx, operation: 'update' }) as Promise<CrudResponse<T>>;
  }

  public patch(ctx: PartialCrudContext<TUser>): Promise<CrudResponse<T>> {
    return this.execute({ ...ctx, operation: 'patch' }) as Promise<CrudResponse<T>>;
  }

  public delete(ctx: PartialCrudContext<TUser>): Promise<CrudResponse<null>> {
    return this.execute({ ...ctx, operation: 'delete' }) as Promise<CrudResponse<null>>;
  }

  public restore(ctx: PartialCrudContext<TUser>): Promise<CrudResponse<T>> {
    return this.execute({ ...ctx, operation: 'restore' }) as Promise<CrudResponse<T>>;
  }

  public bulkCreate(ctx: PartialCrudContext<TUser>): Promise<CrudResponse<T[]>> {
    return this.execute({ ...ctx, operation: 'bulkCreate' }) as Promise<CrudResponse<T[]>>;
  }

  public bulkDelete(
    ctx: PartialCrudContext<TUser>,
  ): Promise<CrudResponse<{ deletedCount: number }>> {
    return this.execute({ ...ctx, operation: 'bulkDelete' }) as Promise<
      CrudResponse<{ deletedCount: number }>
    >;
  }

  private async runAuthorization(ctx: CrudContext<TUser>): Promise<void> {
    if (!this.config.policies.authorize) return;
    const allowed = await this.config.policies.authorize(ctx.operation, ctx);
    if (allowed === false) {
      throw new ForbiddenError(`Not authorized to perform '${ctx.operation}' on '${this.config.name}'`);
    }
  }

  private async resolveScope(ctx: CrudContext<TUser>): Promise<Record<string, unknown> | undefined> {
    if (!this.config.policies.scope) return undefined;
    const scope = await this.config.policies.scope(ctx.operation, ctx);
    return scope ?? undefined;
  }

  private isSoftDeleted(record: Record<string, unknown>): boolean {
    if (!this.config.softDelete.enabled) return false;
    const val = record[this.config.softDelete.field];
    return val !== null && val !== undefined;
  }

  private extractId(ctx: CrudContext<TUser>): ID {
    const id = ctx.params?.id;
    if (id === undefined || id === '') {
      throw new BadRequestError('Missing resource ID parameter');
    }
    return id as unknown as ID;
  }

  private extractBody(ctx: CrudContext<TUser>): Partial<T> {
    if (!ctx.body || typeof ctx.body !== 'object' || Array.isArray(ctx.body)) {
      throw new BadRequestError('Request body must be a JSON object');
    }
    return { ...(ctx.body as Partial<T>) };
  }

  private async handleList(ctx: CrudContext<TUser>): Promise<CrudResponse<T[]>> {
    let rawQuery = ctx.query ?? {};
    if (this.config.schemas.query) {
      rawQuery = await validateWithSchema(
        this.config.schemas.query,
        rawQuery,
        'Query validation failed',
      );
    }

    let query = compileQuery(rawQuery, this.config);

    // Inject row-level scope
    const scope = await this.resolveScope(ctx);
    if (scope) {
      query.filter.conditions.push(...scopeToConditions(scope));
    }

    // Exclude soft-deleted records by default
    const includeDeleted =
      rawQuery.includeDeleted === true || rawQuery.includeDeleted === 'true';
    if (this.config.softDelete.enabled && !includeDeleted) {
      query.filter.conditions.push({
        field: this.config.softDelete.field,
        op: 'isNull',
        value: true,
      });
    }

    if (this.config.hooks.beforeList) {
      const modified = await this.config.hooks.beforeList(query, ctx);
      if (modified !== undefined) {
        query = modified;
      }
    }

    const result = await this.config.adapter.findMany(query);
    const useCursorMeta =
      this.config.pagination.mode === 'cursor' || Boolean(query.pagination.cursor);

    let pagination: PaginationMeta;
    if (useCursorMeta) {
      const nextCursor = result.nextCursor ?? null;
      const cursorMeta: CursorPaginationMeta = {
        limit: query.pagination.limit,
        nextCursor,
        hasNext: nextCursor !== null,
      };
      pagination = cursorMeta;
    } else {
      const totalItems =
        result.total !== undefined
          ? result.total
          : await this.config.adapter.count(query.filter);

      const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / query.pagination.limit);
      const offsetMeta: OffsetPaginationMeta = {
        page: query.pagination.page,
        limit: query.pagination.limit,
        totalItems,
        totalPages,
        hasNext: query.pagination.page < totalPages,
        hasPrev: query.pagination.page > 1,
      };
      pagination = offsetMeta;
    }

    const items = result.items.map((item) => stripHiddenFields(item, this.config.hiddenFields));

    if (this.config.hooks.afterList) {
      await this.config.hooks.afterList({ items, pagination }, ctx);
    }

    return {
      status: 200,
      body: {
        success: true,
        count: items.length,
        pagination,
        data: items,
      },
    };
  }

  private async handleGet(ctx: CrudContext<TUser>): Promise<CrudResponse<T>> {
    let id = this.extractId(ctx);
    const scope = await this.resolveScope(ctx);

    if (this.config.hooks.beforeGet) {
      const modified = await this.config.hooks.beforeGet(id, ctx);
      if (modified !== undefined) {
        id = modified;
      }
    }

    const select = parseSelectParam(ctx.query?.fields, this.config);
    const include = parseIncludeParam(ctx.query?.include, this.config);

    // Fetch full record when scope or softDelete check is needed
    const needsFullRecord = Boolean(scope) || this.config.softDelete.enabled;
    const record = await this.config.adapter.findById(id, {
      ...(!needsFullRecord && select ? { select } : {}),
      ...(include ? { include } : {}),
    });

    const includeDeleted =
      ctx.query?.includeDeleted === true || ctx.query?.includeDeleted === 'true';

    if (!record || !matchesScope(record, scope) || (!includeDeleted && this.isSoftDeleted(record))) {
      throw new NotFoundError();
    }

    let output = record;
    if (needsFullRecord && select && select.length > 0) {
      const picked: Record<string, unknown> = {};
      for (const field of select) {
        if (field in record) picked[field] = record[field];
      }
      output = picked as T;
    }

    const sanitized = stripHiddenFields(output, this.config.hiddenFields);

    if (this.config.hooks.afterGet) {
      await this.config.hooks.afterGet(sanitized, ctx);
    }

    return {
      status: 200,
      body: {
        success: true,
        data: sanitized,
      },
    };
  }

  private async handleCreate(ctx: CrudContext<TUser>): Promise<CrudResponse<T>> {
    let data = this.extractBody(ctx);
    const scope = await this.resolveScope(ctx);

    if (this.config.schemas.create) {
      data = await validateWithSchema(this.config.schemas.create, data, 'Validation Error');
    }

    if (scope) {
      data = { ...data, ...(scope as Partial<T>) };
    }

    if (this.config.hooks.beforeCreate) {
      const modified = await this.config.hooks.beforeCreate(data, ctx);
      if (modified !== undefined) {
        data = modified;
      }
    }

    const created = await this.config.adapter.create(data);
    const sanitized = stripHiddenFields(created, this.config.hiddenFields);

    if (this.config.hooks.afterCreate) {
      await this.config.hooks.afterCreate(sanitized, ctx);
    }

    return {
      status: 201,
      body: {
        success: true,
        message: 'Resource created successfully',
        data: sanitized,
      },
    };
  }

  private async handleUpdate(ctx: CrudContext<TUser>): Promise<CrudResponse<T>> {
    const id = this.extractId(ctx);
    let data = this.extractBody(ctx);
    const scope = await this.resolveScope(ctx);

    if (scope || this.config.softDelete.enabled) {
      const existing = await this.config.adapter.findById(id);
      if (!existing || !matchesScope(existing, scope) || this.isSoftDeleted(existing)) {
        throw new NotFoundError();
      }
    }

    const isPatch = ctx.operation === 'patch';
    const schema = isPatch ? this.config.schemas.patch : this.config.schemas.update;
    if (schema) {
      data = await validateWithSchema(schema, data, 'Validation Error');
    }

    // Prevent scope fields from being overwritten to another tenant
    if (scope) {
      data = { ...data, ...(scope as Partial<T>) };
    }

    const beforeHook = isPatch
      ? (this.config.hooks.beforePatch ?? this.config.hooks.beforeUpdate)
      : this.config.hooks.beforeUpdate;
    if (beforeHook) {
      const modified = await beforeHook(id, data, ctx);
      if (modified !== undefined) {
        data = modified;
      }
    }

    const updated = await this.config.adapter.update(id, data);
    if (!updated) {
      throw new NotFoundError();
    }

    const sanitized = stripHiddenFields(updated, this.config.hiddenFields);

    const afterHook = isPatch
      ? (this.config.hooks.afterPatch ?? this.config.hooks.afterUpdate)
      : this.config.hooks.afterUpdate;
    if (afterHook) {
      await afterHook(sanitized, ctx);
    }

    return {
      status: 200,
      body: {
        success: true,
        message: 'Resource updated successfully',
        data: sanitized,
      },
    };
  }

  private async handleDelete(ctx: CrudContext<TUser>): Promise<CrudResponse<null>> {
    const id = this.extractId(ctx);
    const scope = await this.resolveScope(ctx);

    if (scope || this.config.softDelete.enabled) {
      const existing = await this.config.adapter.findById(id);
      if (!existing || !matchesScope(existing, scope) || this.isSoftDeleted(existing)) {
        throw new NotFoundError();
      }
    }

    if (this.config.hooks.beforeDelete) {
      await this.config.hooks.beforeDelete(id, ctx);
    }

    let deleted: T | null;
    if (this.config.softDelete.enabled) {
      const field = this.config.softDelete.field;
      deleted = this.config.adapter.softDelete
        ? await this.config.adapter.softDelete(id, field)
        : await this.config.adapter.update(id, { [field]: new Date().toISOString() } as Partial<T>);
    } else {
      deleted = await this.config.adapter.delete(id);
    }

    if (!deleted) {
      throw new NotFoundError();
    }

    if (this.config.hooks.afterDelete) {
      await this.config.hooks.afterDelete(
        stripHiddenFields(deleted, this.config.hiddenFields),
        ctx,
      );
    }

    return {
      status: 200,
      body: {
        success: true,
        message: 'Resource deleted successfully',
        data: null,
      },
    };
  }

  private async handleRestore(ctx: CrudContext<TUser>): Promise<CrudResponse<T>> {
    if (!this.config.softDelete.enabled) {
      throw new BadRequestError('Soft delete is not enabled on this resource');
    }

    const id = this.extractId(ctx);
    const scope = await this.resolveScope(ctx);

    const existing = await this.config.adapter.findById(id);
    if (!existing || !matchesScope(existing, scope)) {
      throw new NotFoundError();
    }

    const field = this.config.softDelete.field;
    const restored = this.config.adapter.restore
      ? await this.config.adapter.restore(id, field)
      : await this.config.adapter.update(id, { [field]: null } as Partial<T>);

    if (!restored) {
      throw new NotFoundError();
    }

    return {
      status: 200,
      body: {
        success: true,
        message: 'Resource restored successfully',
        data: stripHiddenFields(restored, this.config.hiddenFields),
      },
    };
  }

  private async handleBulkCreate(ctx: CrudContext<TUser>): Promise<CrudResponse<T[]>> {
    const rawItems = Array.isArray(ctx.body)
      ? ctx.body
      : ctx.body && typeof ctx.body === 'object' && 'items' in ctx.body && Array.isArray((ctx.body as { items: unknown }).items)
        ? (ctx.body as { items: unknown[] }).items
        : null;

    if (!rawItems) {
      throw new BadRequestError('Bulk create expects an array of items or { items: [...] }');
    }

    if (rawItems.length === 0) {
      return { status: 201, body: { success: true, count: 0, data: [] } };
    }

    if (rawItems.length > this.config.bulk.maxBulkSize) {
      throw new BadRequestError(
        `Bulk create exceeds maximum batch size of ${this.config.bulk.maxBulkSize}`,
      );
    }

    const scope = await this.resolveScope(ctx);
    const prepared: Partial<T>[] = [];

    for (const rawItem of rawItems) {
      if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
        throw new BadRequestError('Each item in bulk create must be a JSON object');
      }
      let item = { ...(rawItem as Partial<T>) };

      if (this.config.schemas.create) {
        item = await validateWithSchema(this.config.schemas.create, item, 'Validation Error');
      }

      if (scope) {
        item = { ...item, ...(scope as Partial<T>) };
      }

      if (this.config.hooks.beforeCreate) {
        const modified = await this.config.hooks.beforeCreate(item, ctx);
        if (modified !== undefined) {
          item = modified;
        }
      }

      prepared.push(item);
    }

    let created: T[];
    if (this.config.adapter.createMany) {
      created = await this.config.adapter.createMany(prepared);
    } else {
      created = [];
      for (const item of prepared) {
        created.push(await this.config.adapter.create(item));
      }
    }

    const sanitized = created.map((rec) => stripHiddenFields(rec, this.config.hiddenFields));

    if (this.config.hooks.afterCreate) {
      for (const rec of sanitized) {
        await this.config.hooks.afterCreate(rec, ctx);
      }
    }

    return {
      status: 201,
      body: {
        success: true,
        count: sanitized.length,
        message: 'Resources created successfully',
        data: sanitized,
      },
    };
  }

  private async handleBulkDelete(
    ctx: CrudContext<TUser>,
  ): Promise<CrudResponse<{ deletedCount: number }>> {
    const body = ctx.body as { ids?: unknown } | null | undefined;
    const ids = Array.isArray(body?.ids) ? body.ids : null;

    if (!ids) {
      throw new BadRequestError('Bulk delete expects { ids: [...] }');
    }

    if (ids.length === 0) {
      return { status: 200, body: { success: true, data: { deletedCount: 0 } } };
    }

    if (ids.length > this.config.bulk.maxBulkSize) {
      throw new BadRequestError(
        `Bulk delete exceeds maximum batch size of ${this.config.bulk.maxBulkSize}`,
      );
    }

    const scope = await this.resolveScope(ctx);

    if (this.config.softDelete.enabled) {
      let deletedCount = 0;
      const field = this.config.softDelete.field;
      for (const rawId of ids) {
        const id = rawId as ID;
        const existing = await this.config.adapter.findById(id);
        if (!existing || !matchesScope(existing, scope) || this.isSoftDeleted(existing)) {
          continue;
        }
        const res = this.config.adapter.softDelete
          ? await this.config.adapter.softDelete(id, field)
          : await this.config.adapter.update(id, { [field]: new Date().toISOString() } as Partial<T>);
        if (res) deletedCount++;
      }
      return {
        status: 200,
        body: {
          success: true,
          message: 'Resources deleted successfully',
          data: { deletedCount },
        },
      };
    }

    const conditions: FilterCondition[] = [
      { field: this.config.idField, op: 'in', value: ids },
      ...scopeToConditions(scope),
    ];

    let deletedCount = 0;
    if (this.config.adapter.deleteMany) {
      deletedCount = await this.config.adapter.deleteMany({ conditions });
    } else {
      for (const rawId of ids) {
        const id = rawId as ID;
        if (scope) {
          const existing = await this.config.adapter.findById(id);
          if (!existing || !matchesScope(existing, scope)) continue;
        }
        const removed = await this.config.adapter.delete(id);
        if (removed) deletedCount++;
      }
    }

    return {
      status: 200,
      body: {
        success: true,
        message: 'Resources deleted successfully',
        data: { deletedCount },
      },
    };
  }
}

export function defineResource<
  T extends Record<string, unknown> = Record<string, unknown>,
  ID = string,
  TUser = unknown,
>(config: ResourceConfig<T, ID, TUser>): Resource<T, ID, TUser> {
  return new Resource(config);
}
