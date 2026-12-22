# Phase 5: Production & Enterprise Features

## Objective
Add the high-value features that turn `full-crud` from a convenience helper into a production-ready backend toolkit.

---

## Key Tasks

### 1. Complete Lifecycle Hooks
- Support async `before` and `after` hooks for every operation:
  - `beforeList` / `afterList`
  - `beforeGet` / `afterGet`
  - `beforeCreate` / `afterCreate`
  - `beforeUpdate` / `afterUpdate`
  - `beforePatch` / `afterPatch`
  - `beforeDelete` / `afterDelete`
- Safe return-value handling (if a `before*` hook mutates in-place and returns `undefined`, preserve the object).

### 2. Authorization Policies & Row-Level Scoping
- `authorize(operation, ctx)` hook for role-based / permission-based access control.
- `scope(operation, ctx)` hook that injects mandatory tenant/owner filters (e.g., `{ organizationId: ctx.user.orgId }`) into **every** read, update, and delete query so users cannot access or modify records belonging to other tenants.

### 3. Soft Deletes & Restore
- Configurable `softDelete: { enabled: true, field: 'deletedAt' }`.
- Automatically excludes soft-deleted records from `list`, `get`, `update`, and `patch`.
- Optional `?includeDeleted=true` (guarded by policy) and `POST /:id/restore` endpoint.

### 4. Bulk Operations
- `POST /bulk` (`bulkCreate`) with per-item schema validation and configurable `maxBulkSize`.
- `DELETE /bulk` (`bulkDelete`) scoped by policy and filter/ID list.

### 5. Auto-Generated OpenAPI 3.1 Documentation (`@full-crud/openapi`)
- Inspect registered resources, enabled operations, query parameters, pagination format, and Standard Schema / JSON Schema definitions.
- Generate a complete **OpenAPI 3.1** JSON document automatically.
- Provide one-line middleware to serve interactive API docs (Scalar or Swagger UI) in Express, Fastify, and Hono.

---

## Deliverables
- Full hook lifecycle, RBAC policies, row-level scoping, soft deletes, and bulk operations in `@full-crud/core`.
- `@full-crud/openapi` package with OpenAPI 3.1 generator and UI helpers.
- Complete unit and integration tests for every feature.

## Exit Criteria
- Multi-tenant scoping tests prove a user from Org A cannot read, update, patch, or delete Org B's records.
- Generated OpenAPI 3.1 spec validates cleanly against an OpenAPI validator and accurately reflects all mounted routes and schemas.
