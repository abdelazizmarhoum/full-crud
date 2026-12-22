import { beforeEach, describe, expect, it } from 'vitest';
import {
  ConflictError,
  MemoryAdapter,
  defineResource,
  memoryAdapter,
  type CrudAdapter,
} from '../src/index.js';

interface Item extends Record<string, unknown> {
  id: string;
  name: string;
  category: string;
  secret?: string;
  createdAt?: string;
}

describe('Core CRUD Engine (defineResource)', () => {
  let adapter: MemoryAdapter<Item>;

  beforeEach(() => {
    adapter = memoryAdapter<Item>();
  });

  it('handles full CRUD lifecycle (create, get, list, update, patch, delete)', async () => {
    const resource = defineResource<Item>({
      name: 'items',
      adapter,
    });

    const created = await resource.create({
      body: { name: 'Laptop', category: 'electronics' },
    });
    expect(created.status).toBe(201);
    expect(created.body.success).toBe(true);
    if (!created.body.success) return;
    const id = created.body.data.id;

    const fetched = await resource.get({ params: { id } });
    expect(fetched.status).toBe(200);
    if (fetched.body.success) {
      expect(fetched.body.data.name).toBe('Laptop');
    }

    const updated = await resource.update({
      params: { id },
      body: { name: 'Pro Laptop', category: 'electronics' },
    });
    expect(updated.status).toBe(200);
    if (updated.body.success) {
      expect(updated.body.data.name).toBe('Pro Laptop');
    }

    const patched = await resource.patch({
      params: { id },
      body: { category: 'computers' },
    });
    expect(patched.status).toBe(200);
    if (patched.body.success) {
      expect(patched.body.data.category).toBe('computers');
      expect(patched.body.data.name).toBe('Pro Laptop');
    }

    const listed = await resource.list();
    expect(listed.status).toBe(200);
    if (listed.body.success) {
      expect(listed.body.count).toBe(1);
      expect(listed.body.pagination?.totalItems).toBe(1);
    }

    const deleted = await resource.delete({ params: { id } });
    expect(deleted.status).toBe(200);
    if (deleted.body.success) {
      expect(deleted.body.data).toBeNull();
    }

    const notFound = await resource.get({ params: { id } });
    expect(notFound.status).toBe(404);
  });

  it('deep-merges partial pagination options and clamps invalid page/limit safely', async () => {
    for (let i = 1; i <= 15; i++) {
      await adapter.create({ name: `Item ${i}`, category: i % 2 === 0 ? 'even' : 'odd' });
    }

    // Partial pagination option (only defaultLimit set) should keep maxLimit = 100, never NaN
    const resource = defineResource<Item>({
      name: 'items',
      adapter,
      pagination: { defaultLimit: 5 },
    });

    const page1 = await resource.list();
    expect(page1.status).toBe(200);
    if (page1.body.success) {
      expect(page1.body.data).toHaveLength(5);
      expect(page1.body.pagination).toEqual({
        page: 1,
        limit: 5,
        totalItems: 15,
        totalPages: 3,
        hasNext: true,
        hasPrev: false,
      });
    }

    // Negative page/limit & over-max limit are safely clamped
    const clamped = await resource.list({
      query: { page: '-5', limit: '999' },
    });
    expect(clamped.status).toBe(200);
    if (clamped.body.success) {
      expect(clamped.body.pagination?.page).toBe(1);
      expect(clamped.body.pagination?.limit).toBe(100);
    }
  });

  it('enforces only() operations and returns 405 for disabled operations', async () => {
    const resource = defineResource<Item>({ name: 'items', adapter }).only(['list', 'get']);

    const createRes = await resource.create({ body: { name: 'Blocked', category: 'x' } });
    expect(createRes.status).toBe(405);
    expect(createRes.body.success).toBe(false);
    if (!createRes.body.success) {
      expect(createRes.body.error.code).toBe('METHOD_NOT_ALLOWED');
    }
  });

  it('strips hiddenFields across all responses', async () => {
    const resource = defineResource<Item>({
      name: 'items',
      adapter,
      hiddenFields: ['secret'],
    });

    const created = await resource.create({
      body: { name: 'Safe', category: 'sec', secret: 'top-secret' },
    });
    expect(created.status).toBe(201);
    if (created.body.success) {
      expect(created.body.data.secret).toBeUndefined();
    }

    const listed = await resource.list();
    if (listed.body.success) {
      expect(listed.body.data[0]?.secret).toBeUndefined();
    }
  });

  it('runs lifecycle hooks safely even when before* mutates in place and returns void', async () => {
    const events: string[] = [];

    const resource = defineResource<Item>({ name: 'items', adapter })
      .beforeCreate((data) => {
        data.name = `${data.name} (hooked)`;
        // intentionally returning void
      })
      .afterCreate((record) => {
        events.push(`created:${record.id}`);
      })
      .beforeUpdate((_id, data) => ({ ...data, category: 'updated-cat' }))
      .afterDelete((record) => {
        events.push(`deleted:${record.id}`);
      });

    const created = await resource.create({ body: { name: 'Book', category: 'media' } });
    expect(created.status).toBe(201);
    if (!created.body.success) return;
    expect(created.body.data.name).toBe('Book (hooked)');

    const updated = await resource.update({
      params: { id: created.body.data.id },
      body: { name: 'Book 2' },
    });
    expect(updated.status).toBe(200);
    if (updated.body.success) {
      expect(updated.body.data.category).toBe('updated-cat');
    }

    await resource.delete({ params: { id: created.body.data.id } });
    expect(events).toEqual([`created:${created.body.data.id}`, `deleted:${created.body.data.id}`]);
  });

  it('maps adapter-specific errors via adapter.mapError', async () => {
    const duplicateAdapter: CrudAdapter<Item> = {
      name: 'mock-dup',
      findMany: async () => ({ items: [], total: 0 }),
      findById: async () => null,
      create: async () => {
        throw { code: 'P2002', message: 'Unique constraint failed' };
      },
      update: async () => null,
      delete: async () => null,
      count: async () => 0,
      mapError: (err) => {
        if (typeof err === 'object' && err !== null && 'code' in err && err.code === 'P2002') {
          return new ConflictError('Duplicate entry');
        }
        return null;
      },
    };

    const resource = defineResource<Item>({ name: 'items', adapter: duplicateAdapter });
    const res = await resource.create({ body: { name: 'Dup', category: 'x' } });

    expect(res.status).toBe(409);
    expect(res.body.success).toBe(false);
    if (!res.body.success) {
      expect(res.body.error.code).toBe('CONFLICT');
      expect(res.body.error.message).toBe('Duplicate entry');
    }
  });

  it('returns 400 BadRequestError for missing ID or invalid body', async () => {
    const resource = defineResource<Item>({ name: 'items', adapter });

    const missingId = await resource.get({ params: {} });
    expect(missingId.status).toBe(400);

    const invalidBody = await resource.create({ body: 'not-an-object' });
    expect(invalidBody.status).toBe(400);
  });
});
