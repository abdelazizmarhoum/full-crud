import { describe, expect, it } from 'vitest';
import { BadRequestError, ConflictError, ValidationError } from '@full-crud/core';
import { runAdapterComplianceSuite, type ComplianceRecord } from '@full-crud/compliance-tests';
import {
  buildMongoFilter,
  mapMongooseError,
  mongooseAdapter,
  type MongooseModelLike,
  type MongooseQueryLike,
} from '../src/index.js';

function matchMongoExpr(doc: Record<string, unknown>, filter: Record<string, unknown>): boolean {
  for (const [key, val] of Object.entries(filter)) {
    if (key === '$and' && Array.isArray(val)) {
      if (!val.every((clause) => matchMongoExpr(doc, clause as Record<string, unknown>))) return false;
      continue;
    }
    if (key === '$or' && Array.isArray(val)) {
      if (!val.some((clause) => matchMongoExpr(doc, clause as Record<string, unknown>))) return false;
      continue;
    }

    const actual = doc[key];
    if (val instanceof RegExp) {
      if (typeof actual !== 'string' || !val.test(actual)) return false;
      continue;
    }
    if (val !== null && typeof val === 'object' && !Array.isArray(val)) {
      const ops = val as Record<string, unknown>;
      if ('$ne' in ops && actual === ops.$ne) return false;
      if ('$gt' in ops && !(typeof actual === 'number' && actual > (ops.$gt as number))) return false;
      if ('$gte' in ops && !(typeof actual === 'number' && actual >= (ops.$gte as number))) return false;
      if ('$lt' in ops && !(typeof actual === 'number' && actual < (ops.$lt as number))) return false;
      if ('$lte' in ops && !(typeof actual === 'number' && actual <= (ops.$lte as number))) return false;
      if ('$in' in ops && !(Array.isArray(ops.$in) && ops.$in.includes(actual))) return false;
      if ('$nin' in ops && !(Array.isArray(ops.$nin) && !ops.$nin.includes(actual))) return false;
      if ('$regex' in ops) {
        const re = new RegExp(String(ops.$regex), String(ops.$options ?? ''));
        if (typeof actual !== 'string' || !re.test(actual)) return false;
      }
      continue;
    }
    if (val === null) {
      if (actual !== null && actual !== undefined) return false;
      continue;
    }
    if (actual !== val) return false;
  }
  return true;
}

function createFakeMongooseModel() {
  let docs: Array<Record<string, unknown>> = [];
  let seq = 1;

  const makeQuery = <R>(executor: (opts: { sort?: Record<string, 1 | -1>; select?: string; skip?: number; limit?: number }) => R): MongooseQueryLike<R> => {
    const opts: { sort?: Record<string, 1 | -1>; select?: string; skip?: number; limit?: number } = {};
    const q: MongooseQueryLike<R> = {
      sort(s) { opts.sort = s; return q; },
      select(f) { opts.select = f; return q; },
      populate() { return q; },
      skip(n) { opts.skip = n; return q; },
      limit(n) { opts.limit = n; return q; },
      lean() { return q; },
      then(resolve, reject) {
        return Promise.resolve().then(() => executor(opts)).then(resolve, reject);
      },
    };
    return q;
  };

  const applySelect = (doc: Record<string, unknown>, select?: string) => {
    if (!select) return { ...doc };
    const fields = select.split(' ').filter(Boolean);
    const out: Record<string, unknown> = {};
    for (const f of fields) {
      if (f in doc) out[f] = doc[f];
    }
    return out;
  };

  const model: MongooseModelLike<ComplianceRecord> & { clear(): void } = {
    modelName: 'User',
    clear() { docs = []; seq = 1; },
    find(filter) {
      return makeQuery((opts) => {
        let matched = docs.filter((d) => matchMongoExpr(d, filter));
        if (opts.sort) {
          const entries = Object.entries(opts.sort);
          matched = [...matched].sort((a, b) => {
            for (const [k, dir] of entries) {
              const av = a[k] as string | number;
              const bv = b[k] as string | number;
              if (av === bv) continue;
              return av > bv ? dir : -dir;
            }
            return 0;
          });
        }
        const start = opts.skip ?? 0;
        const end = opts.limit !== undefined ? start + opts.limit : undefined;
        return matched.slice(start, end).map((d) => applySelect(d, opts.select)) as ComplianceRecord[];
      });
    },
    findById(id) {
      return makeQuery((opts) => {
        const found = docs.find((d) => String(d._id) === String(id));
        return found ? (applySelect(found, opts.select) as ComplianceRecord) : null;
      });
    },
    async create(data) {
      const doc = { _id: String(seq++), ...(data as Record<string, unknown>) };
      docs.push(doc);
      return { ...doc } as ComplianceRecord;
    },
    async insertMany(items) {
      return Promise.all(items.map((item) => model.create(item)));
    },
    findByIdAndUpdate(id, data) {
      return makeQuery(() => {
        const idx = docs.findIndex((d) => String(d._id) === String(id));
        if (idx === -1) return null;
        docs[idx] = { ...docs[idx]!, ...data };
        return { ...docs[idx]! } as ComplianceRecord;
      });
    },
    findByIdAndDelete(id) {
      return makeQuery(() => {
        const idx = docs.findIndex((d) => String(d._id) === String(id));
        if (idx === -1) return null;
        const [removed] = docs.splice(idx, 1);
        return removed ? ({ ...removed } as ComplianceRecord) : null;
      });
    },
    async countDocuments(filter) {
      return docs.filter((d) => matchMongoExpr(d, filter)).length;
    },
    async deleteMany(filter) {
      const before = docs.length;
      docs = docs.filter((d) => !matchMongoExpr(d, filter));
      return { deletedCount: before - docs.length };
    },
  };

  return model;
}

runAdapterComplianceSuite('MongooseAdapter', {
  setup: () => {
    const model = createFakeMongooseModel();
    return {
      adapter: mongooseAdapter<ComplianceRecord>(model),
      reset: () => model.clear(),
    };
  },
});

describe('@full-crud/adapter-mongoose specifics', () => {
  it('escapes regex metacharacters safely in buildMongoFilter', () => {
    const filter = buildMongoFilter({
      conditions: [{ field: 'name', op: 'contains', value: 'a+b(c).*' }],
    });
    expect(filter).toEqual({
      name: { $regex: 'a\\+b\\(c\\)\\.\\*', $options: 'i' },
    });
  });

  it('maps Mongoose errors to standard CrudErrors', () => {
    expect(mapMongooseError({ name: 'ValidationError', message: 'bad' })).toBeInstanceOf(ValidationError);
    expect(mapMongooseError({ name: 'CastError' })).toBeInstanceOf(BadRequestError);
    expect(mapMongooseError({ code: 11000 })).toBeInstanceOf(ConflictError);
    expect(mapMongooseError(new Error('other'))).toBeNull();
  });
});
