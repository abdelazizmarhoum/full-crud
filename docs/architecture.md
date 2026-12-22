# System Architecture

## The 3-Layer Adapter Pattern

`full-crud` v2 separates concerns into three independent layers so that adding a new HTTP framework or database never requires rewriting core CRUD logic.

```text
┌─────────────────────────────────────────────────────────────────┐
│                     Layer 1: HTTP Adapters                      │
│   Express (v4/v5)  │  Fastify  │  Hono (Node / Bun / Edge)      │
│   Converts framework req/res ↔ Standard CrudContext / Result    │
└───────────────────────────────┬─────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────┐
│                   Layer 2: Core CRUD Engine                     │
│  • Query AST Parser & Field Allowlists (Filter / Sort / Select) │
│  • Pagination (Offset & Cursor)                                 │
│  • Input Validation (Standard Schema: Zod / Valibot / TypeBox)  │
│  • Auth Policies & Row-Level Scoping                            │
│  • Lifecycle Hooks (before/after Read, Create, Update, Delete)  │
│  • Soft Deletes, Bulk Operations, Field Masking                 │
│  • OpenAPI 3.1 Metadata Generation & Standardized Errors        │
└───────────────────────────────┬─────────────────────────────────┘
                                │
                                ▼
┌─────────────────────────────────────────────────────────────────┐
│                   Layer 3: Database Adapters                    │
│     Memory  │  Mongoose  │  Prisma  │  Drizzle  │  TypeORM      │
│     Translates Query AST & CRUD calls into ORM/DB operations    │
└─────────────────────────────────────────────────────────────────┘
```

---

## Request Lifecycle

Every incoming API request flows through the same predictable pipeline regardless of framework or database:

```text
Incoming HTTP Request
  1. HTTP Adapter extracts params, query, body, headers, and user context
  2. Route-level / Operation-level Middleware executes
  3. Authorization & Policy Check (RBAC + row-level scope injection)
  4. Input Validation (query params, path params, request body)
  5. Query AST Compilation (allowlist enforcement + operator parsing)
  6. `before*` Lifecycle Hook (transform input or abort with CrudError)
  7. Database Adapter Execution (findMany, findById, create, update, delete)
  8. `after*` Lifecycle Hook (side effects, audit logs, webhooks, events)
  9. Output Serialization & Field Masking (strip hidden/sensitive fields)
 10. HTTP Adapter formats and sends standardized JSON response (or error)
```

---

## Package & Workspace Structure

To keep install sizes minimal while preserving a clean developer experience, `full-crud` v2 can be structured as a **monorepo** (using `pnpm workspaces`) or a single package with **subpath exports**.

### Recommended Monorepo Layout

```text
full-crud/
├── packages/
│   ├── core/                 # @full-crud/core — Engine, Query AST, Hooks, Errors, MemoryAdapter
│   ├── express/              # @full-crud/express — Express v4 & v5 adapter
│   ├── fastify/              # @full-crud/fastify — Fastify plugin adapter
│   ├── hono/                 # @full-crud/hono — Hono adapter (Node, Bun, Deno, Workers)
│   ├── adapter-mongoose/     # @full-crud/adapter-mongoose — Mongoose ODM adapter
│   ├── adapter-prisma/       # @full-crud/adapter-prisma — Prisma ORM adapter
│   ├── adapter-drizzle/      # @full-crud/adapter-drizzle — Drizzle ORM adapter
│   ├── openapi/              # @full-crud/openapi — OpenAPI 3.1 spec & Scalar/Swagger UI
│   └── compliance-tests/     # Shared test suite every DB adapter must pass
├── docs/                     # Project documentation & phase plans
├── examples/                 # Working starter apps (Express+Prisma, Hono+Drizzle, etc.)
└── docker-compose.yml        # Local database containers for integration testing
```

> **Note:** A root meta-package `full-crud` can re-export `@full-crud/core` and common helpers to maintain a smooth upgrade path from v1.

---

## Node.js & Runtime Compatibility

- **Node.js Support**: Active LTS and Current versions (**Node 18, 20, 22+**).
- **Module Format**: Dual **ESM** (`import`) and **CommonJS** (`require`) builds generated via `tsup`, with strict `exports` maps in `package.json`.
- **Edge & Multi-Runtime Ready**: `@full-crud/core` and `@full-crud/hono` avoid Node-only APIs (`fs`, `path`) in the runtime path so they can run on **Bun**, **Deno**, and **Cloudflare Workers**. Filesystem-based `autowire` lives in a Node-specific helper.
