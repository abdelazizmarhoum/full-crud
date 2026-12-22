# Testing Strategy

Testing a multi-database, multi-framework library should be **fast locally** and **exhaustive in CI**, without requiring developers to install PostgreSQL, MySQL, MongoDB, SQL Server, and Oracle on their personal laptops.

---

## The 3-Layer Testing Pyramid

```text
          ┌──────────────────────────────────────────┐
          │   Layer 3: Real DB & Node CI Matrix      │  ← GitHub Actions (Docker services)
          │   Postgres, MySQL, MongoDB, MSSQL        │    Node 18, 20, 22
          ├──────────────────────────────────────────┤
          │   Layer 2: Local Embedded Integration    │  ← Fast local dev (< 5s, no Docker)
          │   SQLite (:memory:), PGlite, mongo-mem   │
          ├──────────────────────────────────────────┤
          │   Layer 1: Core & HTTP Unit Tests        │  ← Instant (< 1s, zero external deps)
          │   MemoryAdapter + Vitest + Supertest     │
          └──────────────────────────────────────────┘
```

---

## Layer 1: Core & HTTP Unit Tests (Instant)

- **Tooling**: **Vitest** (fast TypeScript test runner with coverage).
- **Database**: Built-in `MemoryAdapter` (no database server needed).
- **What's tested**:
  - Query AST parsing, operator validation, allowlist/denylist security, injection attempts.
  - Offset and cursor pagination edge cases (`page <= 0`, `limit > maxLimit`, `NaN`).
  - Validation schemas (Zod / Standard Schema).
  - Lifecycle hooks (`before*` / `after*`) and error propagation.
  - RBAC policies and row-level scoping.
  - Soft deletes, restore, and bulk operations.
  - HTTP adapters (Express via `supertest`, Fastify via `app.inject()`, Hono via `app.request()`).

---

## Layer 2: Shared Adapter Compliance Suite (Local Embedded DBs)

Instead of writing separate tests for every database adapter, we maintain **one shared compliance suite**:

```ts
import { runAdapterComplianceSuite } from '@full-crud/compliance-tests';

runAdapterComplianceSuite('Drizzle (SQLite)', {
  setup: async () => createDrizzleSqliteAdapter(),
  cleanup: async (ctx) => ctx.clearTables(),
  teardown: async (ctx) => ctx.close(),
});
```

Every adapter must pass the exact same behavioral tests:
- CRUD operations (`create`, `findById`, `findMany`, `update`, `delete`, `count`)
- All filter operators (`eq`, `ne`, `gt`, `gte`, `lt`, `lte`, `in`, `contains`, `isNull`)
- Multi-field sorting (`asc` / `desc`)
- Offset & cursor pagination
- Relation loading (`include`)
- Soft delete & restore
- Error mapping (duplicate key → `ConflictError`, invalid ID → `BadRequestError`)

### Zero-Docker Local DBs
- **SQLite (`:memory:`)** for Prisma / Drizzle SQL testing.
- **PGlite (`@electric-sql/pglite`)** for real PostgreSQL inside Node.js (WASM) with zero setup.
- **`mongodb-memory-server`** for Mongoose / Prisma MongoDB testing.

---

## Layer 3: Real Database & Node Version Matrix (Docker + CI)

### Local On-Demand (Optional)
A root `docker-compose.yml` lets contributors spin up any real database with one command:
- `postgres:16`
- `mysql:8`
- `mongo:7`
- `mcr.microsoft.com/mssql/server:2022-latest`
- `gvenzl/oracle-free:slim` (when testing Oracle adapters)

For automated isolated runs, **Testcontainers** (`testcontainers`) can spin up throwaway containers per test file and destroy them automatically.

### GitHub Actions CI Matrix (Free Cloud Runners)
Every Pull Request runs in parallel across:
- **Node.js versions**: `18.x`, `20.x`, `22.x`
- **Databases**: PostgreSQL, MySQL, MongoDB, SQLite (and SQL Server on nightly/adapter PRs)
- **Frameworks**: Express 4, Express 5, Fastify 5, Hono 4

This guarantees cross-version and cross-database reliability even if your local machine only has Node.js installed.
