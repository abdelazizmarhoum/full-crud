# Phase 1: Foundation, TypeScript & Core Engine

## Objective
Establish the modern TypeScript architecture, monorepo workspace, core interfaces (`CrudAdapter`, `HttpAdapter`, `CrudContext`, `CrudError`), and an in-memory adapter so the entire CRUD engine can be developed and tested with zero external dependencies.

---

## Key Tasks

### 1. Workspace & Tooling Setup
- Initialize a `pnpm` monorepo (`packages/core`, `packages/compliance-tests`, etc.).
- Configure strict **TypeScript** (`tsconfig.base.json`).
- Set up **`tsup`** for dual **ESM + CJS** builds with `.d.ts` declaration generation.
- Configure **Vitest** for unit testing and **Biome** or **ESLint + Prettier** for linting/formatting.
- Set `"engines": { "node": ">=18.0.0" }`.

### 2. Core Contracts & Types (`@full-crud/core`)
- Define `CrudAdapter<T, ID>` interface (`findMany`, `findById`, `create`, `update`, `delete`, `count`, plus optional bulk/softDelete/mapError).
- Define `CrudContext`, `CrudResponse`, `CrudOperation`, and `ResourceConfig` types.
- Fix v1 type/design gaps (proper deep-merge for `pagination` options, accurate return types).

### 3. Standardized Error System
- Implement `CrudError` base class and subclasses: `BadRequestError`, `ValidationError`, `UnauthorizedError`, `ForbiddenError`, `NotFoundError`, `ConflictError`, `InternalServerError`.
- Ensure production-safe error serialization (never leak stack traces or raw 500 messages in production).

### 4. Core Engine & `MemoryAdapter`
- Implement `defineResource()` fluent builder and config-based factory.
- Implement core execution pipeline for `list`, `get`, `create`, `update`, `patch`, `delete`.
- Implement built-in `MemoryAdapter` (in-memory store with full filtering, sorting, and pagination).

---

## Deliverables
- `@full-crud/core` compiling cleanly to ESM + CJS + `.d.ts`.
- Working `MemoryAdapter` and `defineResource()` API.
- Unit test suite in Vitest covering core CRUD flows and error handling (>90% coverage).

## Exit Criteria
- All core CRUD operations run end-to-end against `MemoryAdapter` with zero HTTP or database dependencies.
- `pnpm build` and `pnpm test` pass cleanly on Node 18, 20, and 22.
