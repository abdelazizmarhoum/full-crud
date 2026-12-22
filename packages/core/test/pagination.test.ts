import { beforeEach, describe, expect, it } from 'vitest';
import {
  MemoryAdapter,
  decodeCursor,
  defineResource,
  encodeCursor,
  memoryAdapter,
  type CursorPaginationMeta,
} from '../src/index.js';

interface Post extends Record<string, unknown> {
  id: string;
  title: string;
  order: number;
}

describe('Cursor & Offset Pagination', () => {
  let adapter: MemoryAdapter<Post>;

  beforeEach(() => {
    adapter = memoryAdapter<Post>({
      initialData: [
        { id: 'p1', title: 'Post 1', order: 1 },
        { id: 'p2', title: 'Post 2', order: 2 },
        { id: 'p3', title: 'Post 3', order: 3 },
        { id: 'p4', title: 'Post 4', order: 4 },
        { id: 'p5', title: 'Post 5', order: 5 },
      ],
    });
  });

  it('encodes and decodes opaque cursors and rejects malformed cursors', () => {
    const token = encodeCursor({ id: 'p2' });
    expect(decodeCursor(token)).toEqual({ id: 'p2' });
    expect(() => decodeCursor('not-valid-base64!!!')).toThrow('Invalid pagination cursor');
  });

  it('rejects cursor queries when pagination mode is offset', async () => {
    const posts = defineResource<Post>({
      name: 'posts',
      adapter,
      pagination: { mode: 'offset', defaultLimit: 2 },
    });

    const res = await posts.list({ query: { cursor: encodeCursor({ id: 'p1' }) } });
    expect(res.status).toBe(400);
  });

  it('traverses all pages accurately in cursor mode', async () => {
    const posts = defineResource<Post>({
      name: 'posts',
      adapter,
      defaultSort: [{ field: 'order', dir: 'asc' }],
      pagination: { mode: 'cursor', defaultLimit: 2, maxLimit: 10 },
    });

    // Page 1
    const p1 = await posts.list();
    expect(p1.status).toBe(200);
    if (!p1.body.success) return;
    expect(p1.body.data.map((p) => p.id)).toEqual(['p1', 'p2']);
    const meta1 = p1.body.pagination as CursorPaginationMeta;
    expect(meta1.hasNext).toBe(true);
    expect(meta1.nextCursor).toBeTruthy();

    // Page 2
    const p2 = await posts.list({ query: { cursor: meta1.nextCursor! } });
    expect(p2.status).toBe(200);
    if (!p2.body.success) return;
    expect(p2.body.data.map((p) => p.id)).toEqual(['p3', 'p4']);
    const meta2 = p2.body.pagination as CursorPaginationMeta;
    expect(meta2.hasNext).toBe(true);

    // Page 3 (final page)
    const p3 = await posts.list({ query: { cursor: meta2.nextCursor! } });
    expect(p3.status).toBe(200);
    if (!p3.body.success) return;
    expect(p3.body.data.map((p) => p.id)).toEqual(['p5']);
    const meta3 = p3.body.pagination as CursorPaginationMeta;
    expect(meta3.hasNext).toBe(false);
    expect(meta3.nextCursor).toBeNull();
  });

  it('supports both offset and cursor modes when mode is "both"', async () => {
    const posts = defineResource<Post>({
      name: 'posts',
      adapter,
      defaultSort: [{ field: 'order', dir: 'asc' }],
      pagination: { mode: 'both', defaultLimit: 2 },
    });

    // Offset request
    const offsetRes = await posts.list({ query: { page: '2' } });
    expect(offsetRes.status).toBe(200);
    if (offsetRes.body.success) {
      expect(offsetRes.body.data.map((p) => p.id)).toEqual(['p3', 'p4']);
      expect(offsetRes.body.pagination).toMatchObject({ page: 2, totalItems: 5, totalPages: 3 });
    }

    // Cursor request
    const cursorRes = await posts.list({ query: { cursor: encodeCursor({ id: 'p2' }) } });
    expect(cursorRes.status).toBe(200);
    if (cursorRes.body.success) {
      expect(cursorRes.body.data.map((p) => p.id)).toEqual(['p3', 'p4']);
      expect(cursorRes.body.pagination).toMatchObject({ limit: 2, hasNext: true });
    }
  });
});
