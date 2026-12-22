# Core CRUD Engine

The Core CRUD Engine (`@full-crud/core`) is the brain of `full-crud`. It defines the resource configuration, executes the request pipeline, enforces security rules, and produces standardized responses without knowing anything about Express, Fastify, MongoDB, or PostgreSQL.

---

## 1. Resource Definition API

Resources are defined with a fluent, strongly-typed builder (or plain config object):

```ts
import { defineResource } from '@full-crud/core';
import { z } from 'zod';

export const userResource = defineResource({
  name: 'users',
  adapter: prismaAdapter(prisma.user),
  idField: 'id',

  // Operations to expose
  operations: ['list', 'get', 'create', 'update', 'patch', 'delete', 'bulkCreate'],

  // Security: explicit allowlists
  filterableFields: ['role', 'status', 'createdAt', 'age'],
  sortableFields: ['createdAt', 'name', 'age'],
  selectableFields: ['id', 'name', 'email', 'role', 'createdAt'],
  hiddenFields: ['passwordHash'],
  searchableFields: ['name', 'email'],

  // Validation (Standard Schema compatible: Zod, Valibot, TypeBox)
  schemas: {
    create: createUserSchema,
    update: updateUserSchema,
    patch: updateUserSchema.partial(),
  },

  // Pagination settings
  pagination: {
    mode: 'offset', // 'offset' | 'cursor' | 'both'
    defaultLimit: 20,
    maxLimit: 100,
  },

  // Soft delete support
  softDelete: {
    enabled: true,
    field: 'deletedAt',
  },
});
```

---

## 2. Safe Query AST (No Direct DB Pass-Through)

Instead of passing `req.query` directly to the database (which causes NoSQL/SQL injection), the core engine parses query strings into a typed **Query AST**:

### Supported Query Syntax

| Feature | Example Query | AST Representation |
| :--- | :--- | :--- |
| Exact match | `?status=active` | `{ field: 'status', op: 'eq', value: 'active' }` |
| Comparisons | `?age[gte]=18&age[lt]=65` | `gte`, `gt`, `lte`, `lt`, `ne` |
| Lists | `?role[in]=admin,editor` | `in`, `nin` |
| Pattern match | `?name[contains]=ali` | `contains`, `startsWith`, `endsWith` |
| Null checks | `?deletedAt[isNull]=true` | `isNull` |
| Full-text / search | `?search=marhoum` | `OR` across `searchableFields` |
| Sorting | `?sort=-createdAt,name` | `[{ field: 'createdAt', dir: 'desc' }, { field: 'name', dir: 'asc' }]` |
| Field selection | `?fields=id,name,email` | `['id', 'name', 'email']` |
| Relations | `?include=posts,profile` | `['posts', 'profile']` (checked against `includableRelations`) |

### Security Guarantees
- Any field not in `filterableFields`, `sortableFields`, or `selectableFields` is either rejected with `400 Bad Request` (strict mode) or silently stripped.
- MongoDB/SQL operator keys (e.g., `$ne`, `$where`) are never forwarded raw; only known AST operators are accepted.
- `hiddenFields` are always excluded from query projections and stripped from serialized responses.

---

## 3. Pagination Modes

1. **Offset Pagination** (`?page=2&limit=20`)
   - Clamps `page >= 1` and `1 <= limit <= maxLimit`.
   - Returns `{ page, limit, totalItems, totalPages, hasNext, hasPrev }`.
2. **Cursor Pagination** (`?cursor=eyJpZCI6MTAwfQ&limit=20`)
   - Ideal for large datasets and infinite scroll without slow `OFFSET` queries.
   - Returns `{ limit, nextCursor, prevCursor, hasNext }`.

---

## 4. Lifecycle Hooks

Every operation supports async `before` and `after` hooks with full access to `ctx` (request metadata, authenticated user, operation name):

- `beforeList(queryAst, ctx)` / `afterList(result, ctx)`
- `beforeGet(id, ctx)` / `afterGet(record, ctx)`
- `beforeCreate(data, ctx)` / `afterCreate(record, ctx)`
- `beforeUpdate(id, data, ctx)` / `afterUpdate(record, ctx)`
- `beforeDelete(id, ctx)` / `afterDelete(record, ctx)`

If a `before*` hook returns `undefined`, the original value is preserved safely (fixing a common v1 footgun).

---

## 5. Authorization & Row-Level Scoping

Policies run before database queries so multi-tenant or user-owned resources stay secure automatically:

```ts
policies: {
  // Block or allow an operation
  authorize: async (operation, ctx) => {
    if (operation === 'delete' && ctx.user?.role !== 'admin') {
      throw new ForbiddenError('Only admins can delete records');
    }
  },
  // Automatically inject tenant/owner filters into EVERY query (list, get, update, delete)
  scope: async (operation, ctx) => ({
    organizationId: ctx.user.orgId,
  }),
}
```

---

## 6. Standardized Error System

All errors extend a typed `CrudError` base class:

| Error Class | HTTP Status | Error Code |
| :--- | :---: | :--- |
| `BadRequestError` | `400` | `BAD_REQUEST` |
| `ValidationError` | `400` | `VALIDATION_ERROR` |
| `UnauthorizedError` | `401` | `UNAUTHORIZED` |
| `ForbiddenError` | `403` | `FORBIDDEN` |
| `NotFoundError` | `404` | `NOT_FOUND` |
| `ConflictError` | `409` | `CONFLICT` |
| `InternalServerError` | `500` | `INTERNAL_ERROR` |

Database adapters map driver-specific errors (e.g., Prisma `P2002`, Mongoose `11000`, Postgres `23505`) into `ConflictError` or `ValidationError`. In production mode (`NODE_ENV=production`), internal 500 error details are never leaked to clients.
