# Database & ORM Adapters

## Why ORM Adapters Instead of Raw SQL Drivers?

Supporting PostgreSQL, MySQL, MariaDB, SQLite, SQL Server, Oracle, and MongoDB via raw drivers would require writing and maintaining 7+ different SQL/NoSQL dialect generators, type mappers, and connection pools.

By targeting **ORMs/ODMs** as adapters:
- **Prisma Adapter** immediately unlocks PostgreSQL, MySQL, SQLite, SQL Server, CockroachDB, and MongoDB.
- **Drizzle Adapter** unlocks PostgreSQL, MySQL, and SQLite with modern edge-ready TypeScript performance.
- **Mongoose Adapter** preserves full MongoDB + v1 compatibility.
- **TypeORM / Sequelize / Kysely Adapters** (community or later phases) unlock Oracle, MSSQL, and legacy enterprise stacks.

---

## Standard `CrudAdapter` Interface

Every database adapter implements one minimal, well-typed contract:

```ts
export interface CrudAdapter<T = Record<string, any>, ID = string | number> {
  readonly name: string;

  findMany(query: CompiledQuery): Promise<{
    items: T[];
    total?: number;
    nextCursor?: string | null;
  }>;

  findById(id: ID, options?: ReadOptions): Promise<T | null>;

  create(data: Partial<T>): Promise<T>;

  update(id: ID, data: Partial<T>): Promise<T | null>;

  delete(id: ID): Promise<T | null>;

  count(filter: FilterAST): Promise<number>;

  // Optional capabilities (gracefully checked by Core Engine)
  createMany?(data: Partial<T>[]): Promise<T[]>;
  deleteMany?(filter: FilterAST): Promise<number>;
  softDelete?(id: ID, field: string): Promise<T | null>;
  restore?(id: ID, field: string): Promise<T | null>;

  // Maps ORM/driver-specific errors to standard CrudError subclasses
  mapError?(error: unknown): CrudError | null;
}
```

---

## Planned Adapters

### 1. `MemoryAdapter` (Built into `@full-crud/core`)
- Zero-dependency in-memory store.
- Used for instant unit tests, local prototyping, demos, and documentation sandboxes.

### 2. `@full-crud/adapter-mongoose`
- Translates `FilterAST` into safe MongoDB filter objects (`$gte`, `$in`, `$regex` with escaped input).
- Supports `populate` for `include` relations.
- Maps Mongoose `ValidationError`, `CastError`, and duplicate key `11000` errors.

### 3. `@full-crud/adapter-prisma`
- Translates `FilterAST` into Prisma `where`, `orderBy`, `select`, and `include`.
- Supports both offset (`skip`/`take`) and cursor (`cursor`/`take`) pagination.
- Maps Prisma error codes (`P2002` → `ConflictError`, `P2025` → `NotFoundError`, `P2003` → `BadRequestError`).

### 4. `@full-crud/adapter-drizzle`
- Accepts a Drizzle `db` instance + table schema (`pgTable`, `mysqlTable`, `sqliteTable`).
- Translates `FilterAST` into Drizzle `eq`, `gte`, `inArray`, `ilike`/`like`, `and`, `or` expressions.
- Works on Node.js, Bun, Deno, and Edge runtimes (Cloudflare D1, Neon, Turso).

### 5. Future / Community Adapters
- `@full-crud/adapter-typeorm` (covers Oracle, SQL Server, Postgres, MySQL)
- `@full-crud/adapter-kysely` (type-safe SQL query builder)
- Custom user adapters: anyone can connect a REST API, Redis, or proprietary database by implementing the 6 core methods of `CrudAdapter`.
