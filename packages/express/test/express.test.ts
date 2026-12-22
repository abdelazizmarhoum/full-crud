import express, { type NextFunction, type Request, type Response } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { defineResource, memoryAdapter } from '@full-crud/core';
import { autowireExpress, expressCrud } from '../src/index.js';

interface User extends Record<string, unknown> {
  id: string;
  name: string;
  age: number;
  passwordHash?: string;
}

function createTestResource() {
  const adapter = memoryAdapter<User>({
    initialData: [
      { id: '1', name: 'Alice', age: 30, passwordHash: 'secret1' },
      { id: '2', name: 'Bob', age: 20, passwordHash: 'secret2' },
    ],
  });

  return defineResource<User, string, { id: string; role: string }>({
    name: 'users',
    adapter,
    filterableFields: ['age', 'name'],
    sortableFields: ['age', 'name'],
    selectableFields: ['id', 'name', 'age'],
    hiddenFields: ['passwordHash'],
  });
}

describe('@full-crud/express', () => {
  it('handles full HTTP CRUD, query AST filters, and hiddenFields', async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/users', expressCrud(createTestResource()));

    // LIST with operator filter, sort, and field selection
    const listRes = await request(app).get('/api/users?age[gte]=25&sort=-age&fields=id,name');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toEqual([{ id: '1', name: 'Alice' }]);

    // Injection attempt blocked
    const badRes = await request(app).get('/api/users?$where=1==1');
    expect(badRes.status).toBe(400);

    // CREATE
    const createRes = await request(app)
      .post('/api/users')
      .send({ name: 'Charlie', age: 27, passwordHash: 'hidden' });
    expect(createRes.status).toBe(201);
    expect(createRes.body.data.name).toBe('Charlie');
    expect(createRes.body.data.passwordHash).toBeUndefined();
    const id = createRes.body.data.id as string;

    // GET BY ID
    const getRes = await request(app).get(`/api/users/${id}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.name).toBe('Charlie');

    // PATCH
    const patchRes = await request(app).patch(`/api/users/${id}`).send({ age: 28 });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.age).toBe(28);
    expect(patchRes.body.data.name).toBe('Charlie');

    // PUT
    const putRes = await request(app).put(`/api/users/${id}`).send({ name: 'Charles', age: 29 });
    expect(putRes.status).toBe(200);
    expect(putRes.body.data.name).toBe('Charles');

    // DELETE
    const delRes = await request(app).delete(`/api/users/${id}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.data).toBeNull();

    const missingRes = await request(app).get(`/api/users/${id}`);
    expect(missingRes.status).toBe(404);
  });

  it('respects middleware next(err) aborts and forwards user context', async () => {
    let seenUser: { id: string; role: string } | undefined;
    const resource = createTestResource().beforeCreate((data, ctx) => {
      seenUser = ctx.user;
      return data;
    });

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as Request & { user?: { id: string; role: string } }).user = { id: 'u1', role: 'admin' };
      next();
    });

    app.use(
      '/api/users',
      expressCrud(resource, {
        middleware: {
          delete: [
            (_req, _res, next) => {
              next(new Error('Blocked by middleware'));
            },
          ],
        },
      }),
    );

    // Express error handler catches middleware next(err)
    app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
      res.status(403).json({ success: false, error: err.message });
    });

    const createRes = await request(app).post('/api/users').send({ name: 'Dana', age: 31 });
    expect(createRes.status).toBe(201);
    expect(seenUser).toEqual({ id: 'u1', role: 'admin' });

    const blockedDelete = await request(app).delete('/api/users/1');
    expect(blockedDelete.status).toBe(403);
    expect(blockedDelete.body.error).toBe('Blocked by middleware');
  });

  it('mounts multiple resources via autowireExpress', async () => {
    const app = express();
    app.use(express.json());

    const routes = autowireExpress(app, [createTestResource().only(['list', 'get'])], {
      prefix: '/v2',
      logging: false,
    });

    expect(routes).toHaveLength(2);
    expect(routes[0]?.path).toBe('/v2/users');
    expect(routes[1]?.path).toBe('/v2/users/:id');

    const res = await request(app).get('/v2/users');
    expect(res.status).toBe(200);
    expect(res.body.count).toBe(2);

    const disabledPost = await request(app).post('/v2/users').send({ name: 'X', age: 10 });
    expect(disabledPost.status).toBe(404);
  });
});
