# `full-crud` v2 Documentation

Welcome to the design and architecture documentation for **`full-crud` v2** — a modern, TypeScript-first, framework-agnostic, and database-agnostic CRUD engine for Node.js and JavaScript runtimes.

## Vision

`full-crud` v1 proved the value of eliminating repetitive CRUD boilerplate for Express + Mongoose. However, modern backend development spans multiple databases (PostgreSQL, MySQL, SQLite, MongoDB, SQL Server, Oracle), multiple ORMs (Prisma, Drizzle, Mongoose, TypeORM), and multiple HTTP frameworks (Express, Fastify, Hono).

**`full-crud` v2** decouples the CRUD engine from both the HTTP layer and the database layer so you can define your resource rules once and run them anywhere — with production-grade security, validation, pagination, hooks, row-level access control, and OpenAPI generation built in.

## Core Design Principles

1. **Decoupled by Default** — The core engine has zero dependency on any specific HTTP framework or database driver.
2. **Secure Out of the Box** — No raw query pass-through; all filtering, sorting, and field selection go through strict allowlists and a typed Query AST.
3. **TypeScript-First, JS-Friendly** — Full type inference for TypeScript users with dual ESM + CJS builds for Node.js 18, 20, 22+ and Edge runtimes.
4. **ORM-First Database Support** — Target major ORMs/ODMs (Prisma, Drizzle, Mongoose, TypeORM) instead of maintaining fragile raw SQL dialects.
5. **Testable Everywhere** — Every database adapter passes the exact same shared Adapter Compliance Test Suite.

---

## Documentation Index

| Document | Description |
| :--- | :--- |
| [Architecture Overview](./architecture.md) | 3-layer adapter pattern, package structure, request lifecycle, and runtime compatibility |
| [Core CRUD Engine](./core-engine.md) | Query AST, pagination, validation, hooks, RBAC/scoping, soft deletes, bulk ops, and error handling |
| [Database Adapters](./database-adapters.md) | `CrudAdapter` interface, ORM strategy, query translation, and writing custom adapters |
| [HTTP Adapters](./http-adapters.md) | `HttpAdapter` interface, Express v4/v5, Fastify, Hono, and auto-routing |
| [Testing Strategy](./testing-strategy.md) | 3-layer testing pyramid, Adapter Compliance Suite, local embedded DBs, Docker/Testcontainers, and CI matrix |

## Development Roadmap (Phases)

See the [Phases Overview](./phases/README.md) for the complete step-by-step build plan:

- [Phase 1: Foundation, TypeScript & Core Engine](./phases/phase-1-foundation.md)
- [Phase 2: Query Engine, Security & Schema Validation](./phases/phase-2-query-and-validation.md)
- [Phase 3: Multi-Framework HTTP Adapters](./phases/phase-3-http-adapters.md)
- [Phase 4: Database & ORM Adapters](./phases/phase-4-database-adapters.md)
- [Phase 5: Production & Enterprise Features](./phases/phase-5-advanced-features.md)
- [Phase 6: Multi-DB CI Matrix, Benchmarks & v2 Release](./phases/phase-6-testing-ci-release.md)
