import { describe, expect, it } from 'vitest';
import { BadRequestError, ConflictError, NotFoundError } from '@full-crud/core';
import { runAdapterComplianceSuite, type ComplianceRecord } from '@full-crud/compliance-tests';
import {
  buildPrismaWhere,
  mapPrismaError,
  prismaAdapter,
  type PrismaDelegateLike,
} from '../src/index.js';

function matchPrismaWhere(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
  for (const [key, val] of Object.entries(where)) {
    if (key === 'AND' && Array.isArray(val)) {
      if (!val.every((c) => matchPrismaWhere(row, c as Record<string, unknown>))) return false;
      continue;
    }
    if (key === 'OR' && Array.isArray(val)) {
      if (!val.some((c) => matchPrismaWhere(row, c as Record<string, unknown>))) return false;
      continue;
    }

    const actual = row[key];
    if (val === null) {
      if (actual !== null && actual !== undefined) return false;
      continue;
    }
    if (typeof val === 'object' && !Array.isArray(val)) {
      const f = val as Record<string, unknown>;
      if ('not' in f && actual === f.not) return false;
      if ('gt' in f && !(typeof actual === 'number' && actual > (f.gt as number))) return false;
      if ('gte' in f && !(typeof actual === 'number' && actual >= (f.gte as number))) return false;
      if ('lt' in f && !(typeof actual === 'number' && actual < (f.lt as number))) return false;
      if ('lte' in f && !(typeof actual === 'number' && actual <= (f.lte as number))) return false;
      if ('in' in f && !(Array.isArray(f.in) && f.in.includes(actual))) return false;
      if ('notIn' in f && !(Array.isArray(f.notIn) && !f.notIn.includes(actual))) return false;
      if ('contains' in f) {
        if (typeof actual !== 'string' || !actual.toLowerCase().includes(String(f.contains).toLowerCase())) return false;
      }
      if ('startsWith' in f) {
        if (typeof actual !== 'string' || !actual.toLowerCase().startsWith(String(f.startsWith).toLowerCase())) return false;
      }
      if ('endsWith' in f) {
        if (typeof actual !== 'string' || !actual.toLowerCase().endsWith(String(f.endsWith).toLowerCase())) return false;
      }
      continue;
    }
    if (actual !== val) return false;
  }
  return true;
}

function createFakePrismaDelegate() {
  let rows: ComplianceRecord[] = [];
  let seq = 1;

  const pick = (row: ComplianceRecord, select?: Record<string, true>): ComplianceRecord => {
    if (!select) return { ...row };
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(select)) {
      if (key in row) out[key] = row[key];
    }
    return out as ComplianceRecord;
  };

  const delegate: PrismaDelegateLike<ComplianceRecord> & { clear(): void } = {
    clear() { rows = []; seq = 1; },
    async findMany(args = {}) {
      const where = (args.where ?? {}) as Record<string, unknown>;
      let matched = rows.filter((r) => matchPrismaWhere(r, where));

      const orderBy = args.orderBy as Array<Record<string, 'asc' | 'desc'>> | undefined;
      if (orderBy && orderBy.length > 0) {
        matched = [...matched].sort((a, b) => {
          for (const clause of orderBy) {
            const [field, dir] = Object.entries(clause)[0]!;
            const av = a[field] as string | number;
            const bv = b[field] as string | number;
            if (av === bv) continue;
            return (av > bv ? 1 : -1) * (dir === 'desc' ? -1 : 1);
          }
          return 0;
        });
      }

      let start = 0;
      const cursor = args.cursor as Record<string, unknown> | undefined;
      if (cursor) {
        const cursorIdx = matched.findIndex((r) => r.id === cursor.id);
        if (cursorIdx === -1) return [];
        start = cursorIdx + ((args.skip as number) ?? 0);
      } else if (typeof args.skip === 'number') {
        start = args.skip;
      }

      const take = args.take as number | undefined;
      const sliced = take !== undefined ? matched.slice(start, start + take) : matched.slice(start);
      const select = args.select as Record<string, true> | undefined;
      return sliced.map((r) => pick(r, select));
    },
    async findUnique(args) {
      const where = args.where as { id: string };
      const found = rows.find((r) => r.id === where.id);
      if (!found) return null;
      return pick(found, args.select as Record<string, true> | undefined);
    },
    async create(args) {
      const created = { id: String(seq++), ...(args.data as Omit<ComplianceRecord, 'id'>) } as ComplianceRecord;
      rows.push(created);
      return { ...created };
    },
    async createManyAndReturn(args) {
      const items = args.data as Array<Omit<ComplianceRecord, 'id'>>;
      return Promise.all(items.map((data) => delegate.create({ data })));
    },
    async update(args) {
      const where = args.where as { id: string };
      const idx = rows.findIndex((r) => r.id === where.id);
      if (idx === -1) throw { code: 'P2025' };
      rows[idx] = { ...rows[idx]!, ...(args.data as Partial<ComplianceRecord>) };
      return { ...rows[idx]! };
    },
    async delete(args) {
      const where = args.where as { id: string };
      const idx = rows.findIndex((r) => r.id === where.id);
      if (idx === -1) throw { code: 'P2025' };
      const [removed] = rows.splice(idx, 1);
      return { ...removed! };
    },
    async deleteMany(args = {}) {
      const where = (args.where ?? {}) as Record<string, unknown>;
      const before = rows.length;
      rows = rows.filter((r) => !matchPrismaWhere(r, where));
      return { count: before - rows.length };
    },
    async count(args = {}) {
      const where = (args.where ?? {}) as Record<string, unknown>;
      return rows.filter((r) => matchPrismaWhere(r, where)).length;
    },
  };

  return delegate;
}

runAdapterComplianceSuite('PrismaAdapter', {
  setup: () => {
    const delegate = createFakePrismaDelegate();
    return {
      adapter: prismaAdapter<ComplianceRecord>(delegate, { caseInsensitive: true }),
      reset: () => delegate.clear(),
    };
  },
});

describe('@full-crud/adapter-prisma specifics', () => {
  it('builds case-insensitive Prisma where clauses when configured', () => {
    const where = buildPrismaWhere(
      { conditions: [{ field: 'email', op: 'contains', value: 'test' }] },
      { caseInsensitive: true },
    );
    expect(where).toEqual({
      email: { contains: 'test', mode: 'insensitive' },
    });
  });

  it('maps Prisma error codes to standard CrudErrors', () => {
    expect(mapPrismaError({ code: 'P2002' })).toBeInstanceOf(ConflictError);
    expect(mapPrismaError({ code: 'P2025' })).toBeInstanceOf(NotFoundError);
    expect(mapPrismaError({ code: 'P2003' })).toBeInstanceOf(BadRequestError);
    expect(mapPrismaError({ code: 'P2023' })).toBeInstanceOf(BadRequestError);
    expect(mapPrismaError(new Error('other'))).toBeNull();
  });
});
