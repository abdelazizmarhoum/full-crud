# Phase 3: Multi-Framework HTTP Adapters

## Objective
Build thin, idiomatic HTTP adapters for **Express (v4 & v5)**, **Fastify**, and **Hono**, allowing any `full-crud` resource to be mounted in any of these frameworks with identical behavior.

---

## Key Tasks

### 1. Express Adapter (`@full-crud/express`)
- Export `expressCrud(resource, options)` returning an Express `Router`.
- Compatible with both **Express 4** and **Express 5** (properly catches async rejections and forwards to `next(err)`).
- Fix v1 middleware runner bugs: respect `next(err)` aborts and async middleware errors.
- Provide `autowireExpress(app, resourcesOrDir, options)` with clean route table logging and proper pluralization.

### 2. Fastify Adapter (`@full-crud/fastify`)
- Export a native Fastify plugin `fastifyCrud` (`fastify.register(fastifyCrud, { prefix, resource })`).
- Integrate with Fastify `preHandler` hooks, request context (`request.user`), and Fastify's error handler.
- Support Fastify's native route registration and logging.

### 3. Hono Adapter (`@full-crud/hono`)
- Export `honoCrud(resource, options)` returning a `Hono` sub-app (`app.route('/api/users', honoCrud(userResource))`).
- Extract user context cleanly via `c.get('user')` or custom `getUser(c)` resolver.
- Keep zero Node.js built-in imports so it runs seamlessly on **Node.js, Bun, Deno, and Cloudflare Workers**.

### 4. Shared HTTP Adapter Test Suite
- Write a framework-agnostic HTTP test suite that verifies status codes, JSON envelopes, headers, query strings, `PATCH`/`PUT`/`POST`/`DELETE`, middleware error propagation, and 404/400/409/500 responses across:
  - Express 4 & Express 5 (`supertest`)
  - Fastify (`fastify.inject()`)
  - Hono (`app.request()`)

---

## Deliverables
- `@full-crud/express`
- `@full-crud/fastify`
- `@full-crud/hono`
- Passing shared HTTP contract tests across all three frameworks.

## Exit Criteria
- The exact same `userResource` (backed by `MemoryAdapter`) passes 100% of HTTP integration tests in Express, Fastify, and Hono without changing a single line of resource code.
