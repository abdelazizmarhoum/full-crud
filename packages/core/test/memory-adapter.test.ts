import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryAdapter, memoryAdapter } from '../src/index.js';

interface User extends Record<string, unknown> {
  id: string;
  name: string;
  email: string;
  age: number;
  role: string;
  bio?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

describe('MemoryAdapter', () => {
  let adapter: MemoryAdapter<User>;

  beforeEach(() => {
    adapter = memoryAdapter<User>({
      initialData: [
        { id: '1', name: 'Alice', email: 'alice@test.com', age: 25, role: 'admin', bio: 'Lead' },
        { id: '2', name: 'Bob', email: 'bob@test.com', age: 32, role: 'user', bio: null },
        { id: '3', name: 'Charlie', email: 'charlie@test.com', age: 19, role: 'user', bio: 'Dev' },
      ],
    });
  });

  it('creates, reads, updates, and deletes records without mutating internal state', async () => {
    const created = await adapter.create({ name: 'Dana', email: 'dana@test.com', age: 28, role: 'editor' });
    expect(created.id).toBeDefined();
    expect(created.createdAt).toBeDefined();

    // Mutate returned copy and verify store is unaffected
    created.name = 'HACKED';
    const fetched = await adapter.findById(created.id);
    expect(fetched?.name).toBe('Dana');

    const updated = await adapter.update(created.id, { age: 29 });
    expect(updated?.age).toBe(29);
    expect(updated?.name).toBe('Dana');

    const deleted = await adapter.delete(created.id);
    expect(deleted?.id).toBe(created.id);
    expect(await adapter.findById(created.id)).toBeNull();
  });

  it('evaluates filter operators accurately', async () => {
    const gte = await adapter.findMany({
      filter: { conditions: [{ field: 'age', op: 'gte', value: 25 }] },
      sort: [{ field: 'age', dir: 'asc' }],
      pagination: { page: 1, limit: 10, skip: 0 },
    });
    expect(gte.items.map((u) => u.name)).toEqual(['Alice', 'Bob']);

    const inRole = await adapter.findMany({
      filter: { conditions: [{ field: 'role', op: 'in', value: ['admin'] }] },
      sort: [],
      pagination: { page: 1, limit: 10, skip: 0 },
    });
    expect(inRole.items).toHaveLength(1);
    expect(inRole.items[0]?.name).toBe('Alice');

    const contains = await adapter.findMany({
      filter: { conditions: [{ field: 'name', op: 'contains', value: 'li' }] },
      sort: [{ field: 'name', dir: 'asc' }],
      pagination: { page: 1, limit: 10, skip: 0 },
    });
    expect(contains.items.map((u) => u.name)).toEqual(['Alice', 'Charlie']);

    const isNull = await adapter.findMany({
      filter: { conditions: [{ field: 'bio', op: 'isNull', value: true }] },
      sort: [],
      pagination: { page: 1, limit: 10, skip: 0 },
    });
    expect(isNull.items.map((u) => u.name)).toEqual(['Bob']);
  });

  it('supports search, select, createMany, and deleteMany', async () => {
    const searchRes = await adapter.findMany({
      filter: { conditions: [], search: { term: 'bob', fields: ['name', 'email'] } },
      sort: [],
      select: ['id', 'name'],
      pagination: { page: 1, limit: 10, skip: 0 },
    });
    expect(searchRes.items).toEqual([{ id: '2', name: 'Bob' }]);

    await adapter.createMany([
      { name: 'Eve', email: 'eve@test.com', age: 22, role: 'guest' },
      { name: 'Frank', email: 'frank@test.com', age: 40, role: 'guest' },
    ]);
    expect(await adapter.count({ conditions: [{ field: 'role', op: 'eq', value: 'guest' }] })).toBe(2);

    const removed = await adapter.deleteMany({
      conditions: [{ field: 'role', op: 'eq', value: 'guest' }],
    });
    expect(removed).toBe(2);
  });
});
