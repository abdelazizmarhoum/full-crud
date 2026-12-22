# Phase 2: Query Engine, Security & Schema Validation

## Objective
Replace v1's raw `req.query` / `req.body` pass-through with a secure, expressive Query AST, strict field allowlists, robust pagination, and pluggable schema validation.

---

## Key Tasks

### 1. Safe Query AST Parser
- Parse URL query strings into a typed `CompiledQuery` AST:
  - Comparison operators: `eq`, `ne`, `gt`, `gte`, `lt`, `lte`
  - Array operators: `in`, `nin`
  - String operators: `contains`, `startsWith`, `endsWith`
  - Nullability: `isNull`
  - Multi-field search (`?search=...` across `searchableFields`)
  - Multi-field sorting (`?sort=-createdAt,name`)
  - Field projection (`?fields=id,name,email`)
  - Relation includes (`?include=author,tags`)

### 2. Security Hardening
- Enforce `filterableFields`, `sortableFields`, `selectableFields`, `includableRelations`, and `hiddenFields`.
- Block raw DB operator keys (`$where`, `$ne`, prototype pollution keys like `__proto__`, `constructor`).
- Configurable behavior for disallowed fields: `strict` (throw `400 BadRequestError`) or `strip` (ignore silently).
- Output field masking: guarantee `hiddenFields` (e.g., `passwordHash`) are stripped from every response (`list`, `get`, `create`, `update`, `patch`).

### 3. Pagination Engine
- **Offset pagination**: clamp `page >= 1`, `1 <= limit <= maxLimit`, handle `NaN` or negative inputs safely.
- **Cursor pagination**: opaque base64 cursor encoding/decoding with `nextCursor`, `prevCursor`, `hasNext`.
- Support `mode: 'offset' | 'cursor' | 'both'`.

### 4. Pluggable Schema Validation (Standard Schema)
- Support the **Standard Schema** specification (`~standard`) so **Zod**, **Valibot**, and **ArkType** work out of the box with zero hard dependencies.
- Validate `create`, `update`, `patch`, and custom query schemas before hitting the database.
- Format validation failures into structured `ValidationError` field-level error arrays.

---

## Deliverables
- Query AST compiler + security sanitizer inside `@full-crud/core`.
- Offset + cursor pagination module.
- Standard Schema validator integration + tests with Zod.

## Exit Criteria
- Security test suite verifies NoSQL/SQL operator injection attempts, prototype pollution, negative pagination values, and hidden field leaks are all blocked.
- Validation errors return clean `400` responses with field paths and messages.
