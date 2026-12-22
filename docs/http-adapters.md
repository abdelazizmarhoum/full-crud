# HTTP Framework Adapters

## Framework Strategy

Rather than locking `full-crud` to a single framework, each HTTP adapter is a thin translation layer (~100–200 lines) that maps framework-specific requests/responses to the Core Engine's `CrudRequest` and `CrudResponse`.

### Target Frameworks

| Framework | Package | Why Include It |
| :--- | :--- | :--- |
| **Express (v4 & v5)** | `@full-crud/express` | Largest Node.js ecosystem; seamless v1 upgrade path |
| **Fastify** | `@full-crud/fastify` | High-performance Node.js standard with native plugin & schema support |
| **Hono** | `@full-crud/hono` | Modern, ultra-fast, Web Standards based — works on Node, Bun, Deno, and Cloudflare Workers |

> **Why not NestJS initially?** NestJS relies heavily on decorators, Dependency Injection, and class-based controllers, which is a different paradigm with mature dedicated CRUD libraries. Focusing on Express, Fastify, and Hono covers the vast majority of lightweight/modular JS & TS backends cleanly.

---

## Standard HTTP Contract

Every HTTP adapter normalizes incoming requests into a shared `CrudContext`:

```ts
export interface CrudContext<TUser = unknown> {
  operation: CrudOperation;
  params: Record<string, string>;
  query: Record<string, unknown>;
  body: unknown;
  headers: Record<string, string | string[] | undefined>;
  user?: TUser;
  raw: {
    req: unknown;
    res?: unknown;
  };
}
```

And receives a standard `CrudResponse` back from the Core Engine:

```ts
export interface CrudResponse<T = unknown> {
  status: number;
  body: {
    success: boolean;
    data?: T;
    pagination?: PaginationMeta;
    message?: string;
    error?: {
      code: string;
      message: string;
      details?: unknown;
    };
  };
  headers?: Record<string, string>;
}
```

---

## Route Mapping

Mounting a resource at `/api/users` registers the enabled operations:

| Operation | HTTP Method | Path | Default Status |
| :--- | :--- | :--- | :---: |
| `list` | `GET` | `/api/users` | `200` |
| `get` | `GET` | `/api/users/:id` | `200` |
| `create` | `POST` | `/api/users` | `201` |
| `update` | `PUT` | `/api/users/:id` | `200` |
| `patch` | `PATCH` | `/api/users/:id` | `200` |
| `delete` | `DELETE` | `/api/users/:id` | `200` |
| `restore` | `POST` | `/api/users/:id/restore` | `200` |
| `bulkCreate` | `POST` | `/api/users/bulk` | `201` |
| `bulkDelete` | `DELETE` | `/api/users/bulk` | `200` |

---

## Usage Examples Across Frameworks

### Express
```ts
import express from 'express';
import { expressCrud } from '@full-crud/express';

const app = express();
app.use(express.json());
app.use('/api/users', expressCrud(userResource));
```

### Fastify
```ts
import Fastify from 'fastify';
import { fastifyCrud } from '@full-crud/fastify';

const app = Fastify();
app.register(fastifyCrud, { prefix: '/api/users', resource: userResource });
```

### Hono
```ts
import { Hono } from 'hono';
import { honoCrud } from '@full-crud/hono';

const app = new Hono();
app.route('/api/users', honoCrud(userResource));
```

---

## Error & Middleware Handling

- **Express**: Properly forwards errors via `next(err)` when custom error middleware is used, or formats `CrudError` directly; handles both Express 4 (sync/async wrapper) and Express 5 (native async rejection handling).
- **Fastify**: Integrates with Fastify `preHandler` hooks and Fastify's native error handler.
- **Hono**: Integrates cleanly with Hono middleware (`c.get('user')`) and `app.onError`.
