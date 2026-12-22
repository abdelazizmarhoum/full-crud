import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter, defineResource, memoryAdapter } from '../src/index.js';

interface User extends Record<string, unknown> {
  id: string;
  name: string;
  email: string;
  age: number;
  role: string;
  passwordHash: string;
  bio?: string | null;
}

describe('Query AST Parser & Security Hardening', () => {
  let adapter: MemoryAdapter<User>;

  beforeEach(() => {
    adapter = memoryAdapter<User>({
      initialData: [
        { id: '1', name: 'Alice', email: 'alice@dev.io', age: 25, role: 'admin', passwordHash: 'h1', bio: 'Lead' },
        { id: '2', name: 'Bob', email: 'bob@dev.io', age: 35, role: 'user', passwordHash: 'h2', bio: null },
        { id: '3', name: 'Charlie', email: 'charlie@dev.io', age: 19, role: 'editor', passwordHash: 'h3', bio: 'Writer' },
      ],
    });
  });

  it('supports bracket-key and nested-object operators, search, sort, and select', async () => {
    const users = defineResource<User>({
      name: 'users',
      adapter,
      filterableFields: ['age', 'role', 'bio'],
      sortableFields: ['age', 'name'],
      selectableFields: ['id', 'name', 'age', 'role'],
      searchableFields: ['name', 'email'],
      hiddenFields: ['passwordHash'],
    });

    // Flat bracket syntax (Hono / URLSearchParams style)
    const bracketRes = await users.list({
      query: { 'age[gte]': '20', sort: '-age', fields: 'id,name,age' },
    });
    expect(bracketRes.status).toBe(200);
    if (bracketRes.body.success) {
      expect(bracketRes.body.data).toEqual([
        { id: '2', name: 'Bob', age: 35 },
        { id: '1', name: 'Alice', age: 25 },
      ]);
    }

    // Nested object syntax (Express / qs style)
    const nestedRes = await users.list({
      query: { role: { in: 'admin,editor' }, sort: 'name' },
    });
    expect(nestedRes.status).toBe(200);
    if (nestedRes.body.success) {
      expect(nestedRes.body.data.map((u) => u.name)).toEqual(['Alice', 'Charlie']);
      expect(nestedRes.body.data[0]?.passwordHash).toBeUndefined();
    }

    // Search + isNull
    const searchRes = await users.list({
      query: { search: 'charlie' },
    });
    expect(searchRes.status).toBe(200);
    if (searchRes.body.success) {
      expect(searchRes.body.data.map((u) => u.name)).toEqual(['Charlie']);
    }

    const nullRes = await users.list({
      query: { 'bio[isNull]': 'true' },
    });
    expect(nullRes.status).toBe(200);
    if (nullRes.body.success) {
      expect(nullRes.body.data.map((u) => u.name)).toEqual(['Bob']);
    }
  });

  it('blocks NoSQL operator injection, prototype pollution, and hidden field access in strict mode', async () => {
    const users = defineResource<User>({
      name: 'users',
      adapter,
      filterableFields: ['age', 'role'],
      sortableFields: ['age'],
      selectableFields: ['id', 'name'],
      hiddenFields: ['passwordHash'],
      queryMode: 'strict',
    });

    // MongoDB $ne operator injection
    const nosql1 = await users.list({ query: { age: { $ne: 0 } } });
    expect(nosql1.status).toBe(400);

    // Top-level $where injection
    const nosql2 = await users.list({ query: { $where: '1==1' } });
    expect(nosql2.status).toBe(400);

    // Prototype pollution key
    const proto = await users.list({ query: { constructor: 'pollute' } });
    expect(proto.status).toBe(400);

    // Filtering by hidden field
    const hiddenFilter = await users.list({ query: { passwordHash: 'h1' } });
    expect(hiddenFilter.status).toBe(400);

    // Force-selecting hidden field with Mongoose "+passwordHash" modifier
    const forceSelect = await users.list({ query: { fields: 'id,+passwordHash' } });
    expect(forceSelect.status).toBe(400);

    // Disallowed sort field
    const badSort = await users.list({ query: { sort: '-email' } });
    expect(badSort.status).toBe(400);

    // Disallowed relation include on get()
    const usersWithIncludes = defineResource<User>({
      name: 'users',
      adapter,
      includableRelations: ['posts'],
    });
    const badInclude = await usersWithIncludes.get({
      params: { id: '1' },
      query: { include: 'secrets' },
    });
    expect(badInclude.status).toBe(400);
  });

  it('silently ignores disallowed fields and operators in strip mode', async () => {
    const users = defineResource<User>({
      name: 'users',
      adapter,
      filterableFields: ['role'],
      selectableFields: ['id', 'name'],
      hiddenFields: ['passwordHash'],
      queryMode: 'strip',
    });

    const res = await users.list({
      query: {
        role: 'admin',
        $where: '1==1',
        passwordHash: 'h1',
        fields: 'id,name,passwordHash,+passwordHash',
      },
    });
    expect(res.status).toBe(200);
    if (res.body.success) {
      expect(res.body.data).toEqual([{ id: '1', name: 'Alice' }]);
    }
  });
});
