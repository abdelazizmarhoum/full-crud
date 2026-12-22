import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { defineResource, memoryAdapter } from '@full-crud/core';
import { fastifyCrud } from '../src/index.js';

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

describe('@full-crud/fastify', () => {
  it('handles full HTTP CRUD, query AST filters, and hiddenFields via fastify.inject()', async () => {
    const app = Fastify();
    await app.register(fastifyCrud, {
      prefix: '/api/users',
      resource: createTestResource(),
    });

    // LIST with operator filter & field selection
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/users?age[gte]=25&sort=-age&fields=id,name',
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().data).toEqual([{ id: '1', name: 'Alice' }]);

    // Injection attempt blocked
    const badRes = await app.inject({ method: 'GET', url: '/api/users?$where=1==1' });
    expect(badRes.statusCode).toBe(400);

    // CREATE
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/users',
      payload: { name: 'Charlie', age: 27, passwordHash: 'hidden' },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json().data as User;
    expect(created.name).toBe('Charlie');
    expect(created.passwordHash).toBeUndefined();

    // GET BY ID
    const getRes = await app.inject({ method: 'GET', url: `/api/users/${created.id}` });
    expect(getRes.statusCode).toBe(200);
    expect(getRes.json().data.name).toBe('Charlie');

    // PATCH
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/users/${created.id}`,
      payload: { age: 28 },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().data.age).toBe(28);

    // PUT
    const putRes = await app.inject({
      method: 'PUT',
      url: `/api/users/${created.id}`,
      payload: { name: 'Charles', age: 29 },
    });
    expect(putRes.statusCode).toBe(200);
    expect(putRes.json().data.name).toBe('Charles');

    // DELETE
    const delRes = await app.inject({ method: 'DELETE', url: `/api/users/${created.id}` });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().data).toBeNull();

    const missing = await app.inject({ method: 'GET', url: `/api/users/${created.id}` });
    expect(missing.statusCode).toBe(404);

    await app.close();
  });

  it('supports preHandler hooks, custom getUser, and only() restrictions', async () => {
    let seenUser: { id: string; role: string } | undefined;
    const resource = createTestResource()
      .only(['list', 'create'])
      .beforeCreate((data, ctx) => {
        seenUser = ctx.user;
        return data;
      });

    const app = Fastify();
    await app.register(fastifyCrud, {
      prefix: '/api/users',
      resource,
      getUser: (req) => {
        const header = req.headers['x-user-id'];
        return typeof header === 'string' ? { id: header, role: 'editor' } : undefined;
      },
      preHandler: {
        create: async (req, reply) => {
          if (!req.headers['x-user-id']) {
            return reply.code(401).send({ success: false, error: 'Unauthorized' });
          }
        },
      },
    });

    const unauth = await app.inject({
      method: 'POST',
      url: '/api/users',
      payload: { name: 'NoAuth', age: 22 },
    });
    expect(unauth.statusCode).toBe(401);

    const auth = await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: { 'x-user-id': 'u42' },
      payload: { name: 'Authed', age: 22 },
    });
    expect(auth.statusCode).toBe(201);
    expect(seenUser).toEqual({ id: 'u42', role: 'editor' });

    const disabledDelete = await app.inject({ method: 'DELETE', url: '/api/users/1' });
    expect(disabledDelete.statusCode).toBe(404);

    await app.close();
  });
});
