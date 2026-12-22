import { beforeEach, describe, expect, it } from 'vitest';
import {
  EXTENDED_OPERATIONS,
  MemoryAdapter,
  defineResource,
  memoryAdapter,
} from '../src/index.js';

interface Task extends Record<string, unknown> {
  id: string;
  title: string;
  orgId: string;
  deletedAt?: string | null;
}

interface AuthUser {
  id: string;
  orgId: string;
  role: 'admin' | 'member';
}

describe('Phase 5: Policies, Multi-Tenant Scoping, Soft Deletes & Bulk Ops', () => {
  let adapter: MemoryAdapter<Task>;

  beforeEach(() => {
    adapter = memoryAdapter<Task>({
      initialData: [
        { id: 't1', title: 'Org A Task 1', orgId: 'org-a', deletedAt: null },
        { id: 't2', title: 'Org A Task 2', orgId: 'org-a', deletedAt: null },
        { id: 't3', title: 'Org B Secret', orgId: 'org-b', deletedAt: null },
      ],
    });
  });

  it('enforces RBAC authorize and multi-tenant row-level scoping across all operations', async () => {
    const tasks = defineResource<Task, string, AuthUser>({
      name: 'tasks',
      adapter,
      operations: [...EXTENDED_OPERATIONS],
      policies: {
        authorize: (op, ctx) => {
          if ((op === 'delete' || op === 'bulkDelete') && ctx.user?.role !== 'admin') {
            return false;
          }
          return true;
        },
        scope: (_op, ctx) => (ctx.user ? { orgId: ctx.user.orgId } : undefined),
      },
    });

    const orgAMember: AuthUser = { id: 'u1', orgId: 'org-a', role: 'member' };
    const orgAAdmin: AuthUser = { id: 'u2', orgId: 'org-a', role: 'admin' };

    // Org A member only sees Org A records
    const listRes = await tasks.list({ user: orgAMember });
    expect(listRes.status).toBe(200);
    if (listRes.body.success) {
      expect(listRes.body.data.map((t) => t.id)).toEqual(['t1', 't2']);
    }

    // Org A member cannot read, update, patch, or delete Org B's task
    expect((await tasks.get({ params: { id: 't3' }, user: orgAMember })).status).toBe(404);
    expect(
      (await tasks.patch({ params: { id: 't3' }, body: { title: 'Hacked' }, user: orgAMember })).status,
    ).toBe(404);

    // RBAC blocks member from deleting even their own org's task
    const forbiddenDel = await tasks.delete({ params: { id: 't1' }, user: orgAMember });
    expect(forbiddenDel.status).toBe(403);

    // Org A admin cannot delete Org B's task (404)
    expect((await tasks.delete({ params: { id: 't3' }, user: orgAAdmin })).status).toBe(404);

    // Create automatically injects orgId from scope even if caller tries to spoof org-b
    const created = await tasks.create({
      body: { title: 'Spoof attempt', orgId: 'org-b' },
      user: orgAMember,
    });
    expect(created.status).toBe(201);
    if (created.body.success) {
      expect(created.body.data.orgId).toBe('org-a');
    }

    // Bulk delete as Org A admin only deletes Org A's t1 and ignores Org B's t3
    const bulkDel = await tasks.bulkDelete({
      body: { ids: ['t1', 't3'] },
      user: orgAAdmin,
    });
    expect(bulkDel.status).toBe(200);
    if (bulkDel.body.success) {
      expect(bulkDel.body.data.deletedCount).toBe(1);
    }
    expect(await adapter.findById('t3')).not.toBeNull();
  });

  it('supports soft deletes, includeDeleted, and restore', async () => {
    const tasks = defineResource<Task>({
      name: 'tasks',
      adapter,
      operations: [...EXTENDED_OPERATIONS],
      softDelete: { enabled: true, field: 'deletedAt' },
    });

    // Soft delete t1
    const del = await tasks.delete({ params: { id: 't1' } });
    expect(del.status).toBe(200);

    // Hidden from normal list & get & patch
    const list = await tasks.list();
    if (list.body.success) {
      expect(list.body.data.map((t) => t.id)).not.toContain('t1');
    }
    expect((await tasks.get({ params: { id: 't1' } })).status).toBe(404);
    expect((await tasks.patch({ params: { id: 't1' }, body: { title: 'No' } })).status).toBe(404);

    // Visible with includeDeleted=true
    const withDeleted = await tasks.list({ query: { includeDeleted: 'true' } });
    if (withDeleted.body.success) {
      expect(withDeleted.body.data.map((t) => t.id)).toContain('t1');
    }

    // Restore t1
    const restored = await tasks.restore({ params: { id: 't1' } });
    expect(restored.status).toBe(200);
    if (restored.body.success) {
      expect(restored.body.data.deletedAt).toBeNull();
    }

    // Visible again on normal get
    expect((await tasks.get({ params: { id: 't1' } })).status).toBe(200);
  });

  it('supports bulkCreate with maxBulkSize enforcement and dedicated patch hooks', async () => {
    let patchHookCalled = false;

    const tasks = defineResource<Task>({
      name: 'tasks',
      adapter,
      operations: [...EXTENDED_OPERATIONS],
      bulk: { maxBulkSize: 2 },
    })
      .beforePatch((_id, data) => {
        patchHookCalled = true;
        return { ...data, title: `${data.title} [patched]` };
      });

    // Exceeding maxBulkSize rejected with 400
    const tooMany = await tasks.bulkCreate({
      body: {
        items: [
          { title: 'A', orgId: 'org-a' },
          { title: 'B', orgId: 'org-a' },
          { title: 'C', orgId: 'org-a' },
        ],
      },
    });
    expect(tooMany.status).toBe(400);

    // Valid bulkCreate
    const ok = await tasks.bulkCreate({
      body: {
        items: [
          { title: 'Bulk 1', orgId: 'org-a' },
          { title: 'Bulk 2', orgId: 'org-a' },
        ],
      },
    });
    expect(ok.status).toBe(201);
    if (ok.body.success) {
      expect(ok.body.count).toBe(2);
    }

    // Dedicated beforePatch hook
    const patched = await tasks.patch({ params: { id: 't1' }, body: { title: 'Updated' } });
    expect(patched.status).toBe(200);
    expect(patchHookCalled).toBe(true);
    if (patched.body.success) {
      expect(patched.body.data.title).toBe('Updated [patched]');
    }
  });
});
