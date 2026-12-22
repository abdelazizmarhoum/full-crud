# Phase 4: Database & ORM Adapters

## Objective
Make `full-crud` truly database-agnostic by building the **Shared Adapter Compliance Test Suite** and implementing production-ready ORM/ODM adapters for **Mongoose**, **Prisma**, and **Drizzle**.

---

## Key Tasks

### 1. Shared Adapter Compliance Suite (`@full-crud/compliance-tests`)
- Create a reusable test harness `runAdapterComplianceSuite(name, factory)` that validates:
  - Basic CRUD (`create`, `findById`, `findMany`, `update`, `delete`, `count`)
  - All Query AST filter operators (`eq`, `ne`, `gt`, `gte`, `lt`, `lte`, `in`, `nin`, `contains`, `startsWith`, `endsWith`, `isNull`, `search`)
  - Multi-field sorting, field selection, and relation loading (`include`)
  - Offset and cursor pagination
  - Soft delete & restore
  - Duplicate key & invalid ID error mapping
- Verify `MemoryAdapter` passes 100% of the compliance suite first.

### 2. Mongoose Adapter (`@full-crud/adapter-mongoose`)
- Full MongoDB support and smooth migration path for v1 users.
- Safe AST-to-Mongo filter translation (with regex escaping for `contains`/`startsWith`/`endsWith`).
- `populate` mapping for `include` relations.
- Error mapping (`ValidationError`, `CastError`, code `11000`).
- Test locally with `mongodb-memory-server`.

### 3. Prisma Adapter (`@full-crud/adapter-prisma`)
- Unlocks **PostgreSQL, MySQL, SQLite, SQL Server, CockroachDB, and MongoDB** through one adapter.
- Translate `FilterAST` → Prisma `where`, `orderBy`, `select`, `include`.
- Support both offset (`skip`/`take`) and cursor (`cursor`/`take`) pagination.
- Map Prisma known request errors (`P2002`, `P2025`, `P2003`).
- Test locally with Prisma + SQLite (`:memory:`) and PGlite.

### 4. Drizzle Adapter (`@full-crud/adapter-drizzle`)
- Unlocks **PostgreSQL, MySQL, and SQLite** (including Edge databases like Neon, Turso, Cloudflare D1).
- Translate `FilterAST` → Drizzle SQL operators (`eq`, `ne`, `gt`, `gte`, `lt`, `lte`, `inArray`, `ilike`/`like`, `isNull`, `and`, `or`).
- Map Postgres/MySQL/SQLite unique constraint and foreign key errors.
- Test locally with Drizzle + SQLite (`better-sqlite3` / `libsql`) and PGlite.

### 5. Custom Adapter Authoring Guide
- Document how developers can build their own adapter (e.g., TypeORM, Sequelize, Kysely, or Oracle) and validate it against `@full-crud/compliance-tests`.

---

## Deliverables
- `@full-crud/compliance-tests`
- `@full-crud/adapter-mongoose`
- `@full-crud/adapter-prisma`
- `@full-crud/adapter-drizzle`

## Exit Criteria
- `MemoryAdapter`, `MongooseAdapter`, `PrismaAdapter`, and `DrizzleAdapter` all pass 100% of the Adapter Compliance Suite locally without requiring manual DB installations.
