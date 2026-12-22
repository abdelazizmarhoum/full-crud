# full-crud v2

**TypeScript-first, framework-agnostic, and database-agnostic CRUD engine for Node.js (18/20/22+) and Edge runtimes.**

Define your resource rules once — filtering, pagination, validation, hooks, RBAC, multi-tenant row-level scoping, soft deletes, bulk operations, and OpenAPI 3.1 docs — and run them on **Express**, **Fastify**, or **Hono** backed by **Prisma**, **Drizzle**, **Mongoose**, or **Memory**.

---

## Architecture

```text
[ Express / Fastify / Hono ]  →  [ @full-crud/core ]  →  [ Prisma / Drizzle / Mongoose / Memory ]
```

## Packages

| Package | Description |
| :--- | :--- |
| [`@full-crud/core`](./packages/core) | Core CRUD engine, safe Query AST, offset & cursor pagination, Standard Schema validation, hooks, RBAC/scoping, soft deletes, bulk ops, `MemoryAdapter` |
| [`@full-crud/express`](./packages/express) | Express v4 & v5 router adapter + `autowireExpress` |
| [`@full-crud/fastify`](./packages/fastify) | Native Fastify plugin adapter |
| [`@full-crud/hono`](./packages/hono) | Pure Web Standards Hono adapter (Node, Bun, Deno, Cloudflare Workers) |
| [`@full-crud/adapter-prisma`](./packages/adapter-prisma) | Prisma ORM adapter (PostgreSQL, MySQL, SQLite, SQL Server, MongoDB) |
| [`@full-crud/adapter-drizzle`](./packages/adapter-drizzle) | Drizzle ORM adapter (PostgreSQL, MySQL, SQLite, Edge DBs) |
| [`@full-crud/adapter-mongoose`](./packages/adapter-mongoose) | Mongoose ODM adapter (MongoDB) |
| [`@full-crud/openapi`](./packages/openapi) | OpenAPI 3.1 spec generator + Scalar & Swagger UI HTML helpers |
| [`@full-crud/compliance-tests`](./packages/compliance-tests) | Shared Vitest compliance suite for validating any database adapter |

---

## Quick Start

### 1. Define a Resource (Framework & DB Agnostic)

```ts
import { defineResource, EXTENDED_OPERATIONS } from '@full-crud/core';
import { prismaAdapter } from '@full-crud/adapter-prisma'; // or drizzleAdapter / mongooseAdapter / memoryAdapter

export const usersResource = defineResource({
  name: 'users',
  adapter: prismaAdapter(prisma.user),
  operations: [...EXTENDED_OPERATIONS],
  filterableFields: ['role', 'status', 'age'],
  sortableFields: ['createdAt', 'name', 'age'],
  selectableFields: ['id', 'name', 'email', 'role'],
  searchableFields: ['name', 'email'],
  hiddenFields: ['passwordHash'],
  pagination: { mode: 'both', defaultLimit: 20, maxLimit: 100 },
  softDelete: { enabled: true, field: 'deletedAt' },
  policies: {
    authorize: (op, ctx) => op !== 'delete' || ctx.user?.role === 'admin',
    scope: (_op, ctx) => ({ orgId: ctx.user.orgId }),
  },
});
```

### 2. Mount in Express, Fastify, or Hono

```ts
// Express (v4 & v5)
import { expressCrud } from '@full-crud/express';
app.use('/api/users', expressCrud(usersResource));

// Fastify
import { fastifyCrud } from '@full-crud/fastify';
app.register(fastifyCrud, { prefix: '/api/users', resource: usersResource });

// Hono (Node / Bun / Deno / Cloudflare Workers)
import { honoCrud } from '@full-crud/hono';
app.route('/api/users', honoCrud(usersResource));
```

### 3. Auto-Generate OpenAPI 3.1 Docs

```ts
import { generateOpenApiSpec, createScalarHtml } from '@full-crud/openapi';

const spec = generateOpenApiSpec([usersResource], { title: 'My API', version: '2.0.0' });
app.get('/openapi.json', (_req, res) => res.json(spec));
app.get('/docs', (_req, res) => res.type('html').send(createScalarHtml('/openapi.json')));
```

---

## Built-In Query Capabilities

- **Operators**: `?age[gte]=18&age[lt]=65&role[in]=admin,editor&name[contains]=ali&bio[isNull]=true`
- **Search**: `?search=alice`
- **Sorting**: `?sort=-createdAt,name`
- **Field Selection**: `?fields=id,name,email` (strictly enforces `selectableFields` & strips `hiddenFields`)
- **Pagination**: Offset (`?page=2&limit=20`) and Cursor (`?cursor=...&limit=20`)
- **Soft Deletes**: `?includeDeleted=true` and `POST /:id/restore`
- **Bulk Operations**: `POST /bulk` and `DELETE /bulk`

---

## Development & Testing

```bash
pnpm install        # Install workspace dependencies
pnpm build          # Build ESM + CJS + .d.ts for all packages
pnpm typecheck      # Strict TypeScript check across all packages
pnpm test           # Run all unit, HTTP, and DB compliance tests
pnpm bench          # Run @full-crud/core micro-benchmark
```

For real database integration testing locally:
```bash
docker compose up -d                    # Postgres 16, MySQL 8, MongoDB 7
docker compose --profile mssql up -d    # Include SQL Server 2022
docker compose --profile oracle up -d   # Include Oracle Free
```

---

## Documentation

- [Documentation Index](./docs/README.md)
- [Architecture Overview](./docs/architecture.md)
- [Core CRUD Engine](./docs/core-engine.md)
- [Database Adapters](./docs/database-adapters.md)
- [HTTP Adapters](./docs/http-adapters.md)
- [Testing Strategy](./docs/testing-strategy.md)
- [v1 → v2 Migration Guide](./docs/migration-v1-to-v2.md)
- [Project Phases Roadmap](./docs/phases/README.md)

## License

MIT © [MARHOUM Abdelaziz](https://github.com/abdelazizmarhoum)
