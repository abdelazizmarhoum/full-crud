# Migrating from `full-crud` v1 to v2

`full-crud` v2 separates the CRUD engine from Express and Mongoose so you can use any supported HTTP framework (**Express**, **Fastify**, **Hono**) and any supported database/ORM (**Prisma**, **Drizzle**, **Mongoose**, **Memory**).

## 1. Package Changes

Instead of a single Express+Mongoose package, install the core engine plus the adapters you need:

```bash
# Express + Mongoose (closest to v1)
npm install @full-crud/core @full-crud/express @full-crud/adapter-mongoose

# Or Express + Prisma / Drizzle
npm install @full-crud/core @full-crud/express @full-crud/adapter-prisma
npm install @full-crud/core @full-crud/express @full-crud/adapter-drizzle

# Or Hono / Fastify
npm install @full-crud/core @full-crud/hono @full-crud/adapter-drizzle
npm install @full-crud/core @full-crud/fastify @full-crud/adapter-prisma
```

## 2. Before & After (Express + Mongoose)

### v1
```js
const { mountCrud } = require('full-crud');
const User = require('./models/User');

mountCrud(app, '/api/users', User, {
  pagination: { defaultLimit: 25, maxLimit: 100 },
  hooks: {
    beforeCreate: async (data) => {
      data.createdVia = 'api';
      return data;
    },
  },
});
```

### v2
```ts
import { defineResource } from '@full-crud/core';
import { expressCrud } from '@full-crud/express';
import { mongooseAdapter } from '@full-crud/adapter-mongoose';
import { User } from './models/User';

const userResource = defineResource({
  name: 'users',
  adapter: mongooseAdapter(User),
  pagination: { defaultLimit: 25, maxLimit: 100 },
  filterableFields: ['role', 'status'],
  sortableFields: ['createdAt', 'name'],
  hiddenFields: ['passwordHash'],
  hooks: {
    beforeCreate: async (data) => {
      data.createdVia = 'api';
    },
  },
});

app.use('/api/users', expressCrud(userResource));
```

## 3. Operation Name Changes

| v1 Operation | v2 Operation | HTTP Route |
| :--- | :--- | :--- |
| `getAll` | `list` | `GET /` |
| `getById` | `get` | `GET /:id` |
| `create` | `create` | `POST /` |
| `update` | `update` / `patch` | `PUT /:id` / `PATCH /:id` |
| `delete` | `delete` | `DELETE /:id` |
| *(new)* | `restore` | `POST /:id/restore` |
| *(new)* | `bulkCreate` | `POST /bulk` |
| *(new)* | `bulkDelete` | `DELETE /bulk` |

## 4. Security & Behavioral Improvements in v2

- **Safe Query AST**: Raw MongoDB operators (`$ne`, `$where`) in query strings are blocked by default. Use `filterableFields` and AST operators (`?age[gte]=18&role[in]=admin,editor`).
- **Hidden Fields**: Declare `hiddenFields: ['passwordHash']` to guarantee sensitive fields are never filterable, selectable (even via `+passwordHash`), or returned in JSON responses.
- **Standardized Errors**: Error responses now use `{ success: false, error: { code, message, details? } }`, and raw `500` error messages are automatically hidden when `NODE_ENV=production`.
- **Middleware**: Express middleware errors passed to `next(err)` now properly abort the request and reach your Express error handler.
