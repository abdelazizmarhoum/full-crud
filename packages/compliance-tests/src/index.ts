import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { CrudAdapter } from '@full-crud/core';

export interface ComplianceRecord extends Record<string, unknown> {
  id: string;
  name: string;
  email: string;
  age: number;
  role: string;
  bio?: string | null;
}

export interface ComplianceSuiteContext {
  adapter: CrudAdapter<ComplianceRecord, string>;
  reset?: () => Promise<void> | void;
  teardown?: () => Promise<void> | void;
}

export interface ComplianceSuiteOptions {
  /** Set to false if the adapter does not support cursor pagination yet. Default: true. */
  supportsCursor?: boolean;
  /** Factory that sets up a fresh adapter (and optional DB) for the suite. */
  setup: () => Promise<ComplianceSuiteContext> | ComplianceSuiteContext;
}

const SEED_RECORDS: Array<Omit<ComplianceRecord, 'id'>> = [
  { name: 'Alice', email: 'alice@example.com', age: 25, role: 'admin', bio: 'Team lead' },
  { name: 'Bob', email: 'bob@example.com', age: 35, role: 'user', bio: null },
  { name: 'Charlie', email: 'charlie@example.com', age: 19, role: 'editor', bio: 'Content writer' },
  { name: 'Diana', email: 'diana@example.com', age: 30, role: 'user', bio: 'Engineer' },
];

export function runAdapterComplianceSuite(name: string, options: ComplianceSuiteOptions): void {
  describe(`Adapter Compliance Suite: ${name}`, () => {
    let ctx: ComplianceSuiteContext;

    beforeEach(async () => {
      if (!ctx) {
        ctx = await options.setup();
      } else if (ctx.reset) {
        await ctx.reset();
      } else {
        ctx = await options.setup();
      }
    });

    afterAll(async () => {
      if (ctx?.teardown) {
        await ctx.teardown();
      }
    });

    async function seedAll(): Promise<ComplianceRecord[]> {
      const created: ComplianceRecord[] = [];
      for (const item of SEED_RECORDS) {
        created.push(await ctx.adapter.create(item));
      }
      return created;
    }

    it('creates, reads, updates, deletes, and counts records', async () => {
      const created = await ctx.adapter.create({
        name: 'Zara',
        email: 'zara@example.com',
        age: 28,
        role: 'admin',
        bio: 'Architect',
      });

      expect(created.id).toBeDefined();
      expect(created.name).toBe('Zara');

      const found = await ctx.adapter.findById(created.id);
      expect(found?.email).toBe('zara@example.com');

      const updated = await ctx.adapter.update(created.id, { age: 29, bio: 'Principal' });
      expect(updated?.age).toBe(29);
      expect(updated?.bio).toBe('Principal');

      expect(await ctx.adapter.count({ conditions: [] })).toBe(1);

      const deleted = await ctx.adapter.delete(created.id);
      expect(deleted?.id).toBe(created.id);

      expect(await ctx.adapter.findById(created.id)).toBeNull();
      expect(await ctx.adapter.update(created.id, { age: 30 })).toBeNull();
      expect(await ctx.adapter.delete(created.id)).toBeNull();
    });

    it('evaluates comparison, list, string, and null filter operators', async () => {
      await seedAll();

      const eqRes = await ctx.adapter.findMany({
        filter: { conditions: [{ field: 'role', op: 'eq', value: 'admin' }] },
        sort: [],
        pagination: { page: 1, limit: 10, skip: 0 },
      });
      expect(eqRes.items.map((r) => r.name)).toEqual(['Alice']);

      const neRes = await ctx.adapter.findMany({
        filter: { conditions: [{ field: 'role', op: 'ne', value: 'user' }] },
        sort: [{ field: 'name', dir: 'asc' }],
        pagination: { page: 1, limit: 10, skip: 0 },
      });
      expect(neRes.items.map((r) => r.name)).toEqual(['Alice', 'Charlie']);

      const rangeRes = await ctx.adapter.findMany({
        filter: {
          conditions: [
            { field: 'age', op: 'gte', value: 25 },
            { field: 'age', op: 'lt', value: 35 },
          ],
        },
        sort: [{ field: 'age', dir: 'asc' }],
        pagination: { page: 1, limit: 10, skip: 0 },
      });
      expect(rangeRes.items.map((r) => r.name)).toEqual(['Alice', 'Diana']);

      const inRes = await ctx.adapter.findMany({
        filter: { conditions: [{ field: 'role', op: 'in', value: ['admin', 'editor'] }] },
        sort: [{ field: 'name', dir: 'asc' }],
        pagination: { page: 1, limit: 10, skip: 0 },
      });
      expect(inRes.items.map((r) => r.name)).toEqual(['Alice', 'Charlie']);

      const ninRes = await ctx.adapter.findMany({
        filter: { conditions: [{ field: 'role', op: 'nin', value: ['user'] }] },
        sort: [{ field: 'name', dir: 'asc' }],
        pagination: { page: 1, limit: 10, skip: 0 },
      });
      expect(ninRes.items.map((r) => r.name)).toEqual(['Alice', 'Charlie']);

      const containsRes = await ctx.adapter.findMany({
        filter: { conditions: [{ field: 'name', op: 'contains', value: 'li' }] },
        sort: [{ field: 'name', dir: 'asc' }],
        pagination: { page: 1, limit: 10, skip: 0 },
      });
      expect(containsRes.items.map((r) => r.name)).toEqual(['Alice', 'Charlie']);

      const startsRes = await ctx.adapter.findMany({
        filter: { conditions: [{ field: 'name', op: 'startsWith', value: 'Di' }] },
        sort: [],
        pagination: { page: 1, limit: 10, skip: 0 },
      });
      expect(startsRes.items.map((r) => r.name)).toEqual(['Diana']);

      const endsRes = await ctx.adapter.findMany({
        filter: { conditions: [{ field: 'name', op: 'endsWith', value: 'ob' }] },
        sort: [],
        pagination: { page: 1, limit: 10, skip: 0 },
      });
      expect(endsRes.items.map((r) => r.name)).toEqual(['Bob']);

      const isNullRes = await ctx.adapter.findMany({
        filter: { conditions: [{ field: 'bio', op: 'isNull', value: true }] },
        sort: [],
        pagination: { page: 1, limit: 10, skip: 0 },
      });
      expect(isNullRes.items.map((r) => r.name)).toEqual(['Bob']);
    });

    it('supports multi-field search, sorting, field selection, and offset pagination', async () => {
      await seedAll();

      const searchRes = await ctx.adapter.findMany({
        filter: { conditions: [], search: { term: 'diana', fields: ['name', 'email'] } },
        sort: [],
        select: ['id', 'name'],
        pagination: { page: 1, limit: 10, skip: 0 },
      });
      expect(searchRes.items).toHaveLength(1);
      expect(searchRes.items[0]?.name).toBe('Diana');
      expect(searchRes.items[0]?.email).toBeUndefined();

      const page2 = await ctx.adapter.findMany({
        filter: { conditions: [] },
        sort: [{ field: 'age', dir: 'asc' }],
        pagination: { page: 2, limit: 2, skip: 2 },
      });
      expect(page2.items.map((r) => r.name)).toEqual(['Diana', 'Bob']);
    });

    if (options.supportsCursor !== false) {
      it('supports cursor pagination', async () => {
        await seedAll();

        const p1 = await ctx.adapter.findMany({
          filter: { conditions: [] },
          sort: [{ field: 'age', dir: 'asc' }],
          pagination: { page: 1, limit: 2, skip: 0 },
        });
        expect(p1.items.map((r) => r.name)).toEqual(['Charlie', 'Alice']);
        expect(p1.nextCursor).toBeTruthy();

        const p2 = await ctx.adapter.findMany({
          filter: { conditions: [] },
          sort: [{ field: 'age', dir: 'asc' }],
          pagination: { page: 1, limit: 2, skip: 0, cursor: p1.nextCursor! },
        });
        expect(p2.items.map((r) => r.name)).toEqual(['Diana', 'Bob']);
        expect(p2.nextCursor ?? null).toBeNull();
      });
    }

    it('supports createMany and deleteMany when implemented', async () => {
      if (!ctx.adapter.createMany || !ctx.adapter.deleteMany) return;

      const created = await ctx.adapter.createMany([
        { name: 'Bulk1', email: 'b1@example.com', age: 21, role: 'bulk', bio: null },
        { name: 'Bulk2', email: 'b2@example.com', age: 22, role: 'bulk', bio: null },
      ]);
      expect(created).toHaveLength(2);

      const deletedCount = await ctx.adapter.deleteMany({
        conditions: [{ field: 'role', op: 'eq', value: 'bulk' }],
      });
      expect(deletedCount).toBe(2);
    });
  });
}
