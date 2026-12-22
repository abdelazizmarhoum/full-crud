# `full-crud` v2 — Project Phases Roadmap

This folder breaks down the evolution of `full-crud` from a single-stack Express + Mongoose utility (v1) into a full-featured, multi-database, multi-framework CRUD engine (v2).

Each phase has clear goals, deliverables, and exit criteria so progress stays modular and testable.

## Phase Overview

| Phase | Title | Core Focus |
| :---: | :--- | :--- |
| **1** | [Foundation, TypeScript & Core Engine](./phase-1-foundation.md) | Monorepo setup, TypeScript, dual ESM/CJS builds, `CrudAdapter` & `HttpAdapter` contracts, `MemoryAdapter`, standardized error system |
| **2** | [Query Engine, Security & Schema Validation](./phase-2-query-and-validation.md) | Safe Query AST, filter/sort/select allowlists, injection defense, offset & cursor pagination, Standard Schema (Zod/Valibot) validation, PATCH & field masking |
| **3** | [Multi-Framework HTTP Adapters](./phase-3-http-adapters.md) | Express (v4 & v5), Fastify, and Hono adapters, proper async middleware/error handling, auto-routing |
| **4** | [Database & ORM Adapters](./phase-4-database-adapters.md) | Shared Adapter Compliance Suite, Mongoose adapter (v1 migration), Prisma adapter, Drizzle adapter, relation loading |
| **5** | [Production & Enterprise Features](./phase-5-advanced-features.md) | Full lifecycle hooks, RBAC & row-level scoping, soft deletes & restore, bulk operations, OpenAPI 3.1 / Swagger generation |
| **6** | [Multi-DB CI Matrix, Benchmarks & v2 Release](./phase-6-testing-ci-release.md) | Docker Compose + Testcontainers, GitHub Actions matrix (Node 18/20/22 + real DBs), benchmarks, v1→v2 migration guide, npm publish |
