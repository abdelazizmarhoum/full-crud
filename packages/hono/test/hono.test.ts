import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { defineResource, memoryAdapter } from '@full-crud/core';
import { honoCrud } from '../src/index.js';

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

describe('@full-crud/hono', () => {
  it('handles full HTTP CRUD, query AST filters, and hiddenFields via app.request()', async () => {
    const app = new Hono();
    app.route('/api/users', honoCrud(createTestResource()));

    // LIST with operator filter & field selection
    const listRes = await app.request('/api/users?age[gte]=25&sort=-age&fields=id,name');
    expect(listRes.status).toBe(200);
    expect((await listRes.json()).data).toEqual([{ id: '1', name: 'Alice' }]);

    // Injection attempt blocked
    const badRes = await app.request('/api/users?$where=1==1');
    expect(badRes.status).toBe(400);

    // CREATE
    const createRes = await app.request('/api/users', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Charlie', age: 27, passwordHash: 'hidden' }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).data as User;
    expect(created.name).toBe('Charlie');
    expect(created.passwordHash).toBeUndefined();

    // GET BY ID
    const getRes = await app.request(`/api/users/${created.id}`);
    expect(getRes.status).toBe(200);
    expect((await getRes.json()).data.name).toBe('Charlie');

    // PATCH
    const patchRes = await app.request(`/api/users/${created.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ age: 28 }),
    });
    expect(patchRes.status).toBe(200);
    expect((await patchRes.json()).data.age).toBe(28);

    // PUT
    const putRes = await app.request(`/api/users/${created.id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Charles', age: 29 }),
    });
    expect(putRes.status).toBe(200);
    expect((await putRes.json()).data.name).toBe('Charles');

    // DELETE
    const delRes = await app.request(`/api/users/${created.id}`, { method: 'DELETE' });
    expect(delRes.status).toBe(200);
    expect((await delRes.json()).data).toBeNull();

    const missing = await app.request(`/api/users/${created.id}`);
    expect(missing.status).toBe(404);
  });

  it('supports Hono middleware, user context via c.get("user"), and only() restrictions', async () => {
    let seenUser: { id: string; role: string } | undefined;
    const resource = createTestResource()
      .only(['list', 'create'])
      .beforeCreate((data, ctx) => {
        seenUser = ctx.user;
        return data;
      });

    const app = new Hono<{ Variables: { user?: { id: string; role: string } } }>();
    app.use('/api/users/*', async (c, next) => {
      const uid = c.req.header('x-user-id');
      if (uid) c.set('user', { id: uid, role: 'admin' });
      await next();
    });

    app.route(
      '/api/users',
      honoCrud(resource, {
        middleware: {
          create: [
            async (c, next) => {
              if (!c.get('user')) {
                return c.json({ success: false, error: 'Unauthorized' }, 401);
              }
              await next();
            },
          ],
        },
      }),
    );

    const unauth = await app.request('/api/users', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'NoAuth', age: 22 }),
    });
    expect(unauth.status).toBe(401);

    const auth = await app.request('/api/users', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-user-id': 'u99' },
      body: JSON.stringify({ name: 'Authed', age: 22 }),
    });
    expect(auth.status).toBe(201);
    expect(seenUser).toEqual({ id: 'u99', role: 'admin' });

    const disabledDelete = await app.request('/api/users/1', { method: 'DELETE' });
    expect(disabledDelete.status).toBe(404);
  });
});
