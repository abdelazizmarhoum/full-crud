import { describe, expect, it } from 'vitest';
import {
  defineResource,
  memoryAdapter,
  type StandardSchemaV1,
} from '../src/index.js';

interface Product extends Record<string, unknown> {
  id: string;
  name: string;
  price: number;
}

// Helper to build a Standard Schema v1 compliant validator (same contract as Zod / Valibot / ArkType)
function createProductSchema(options: { partial?: boolean; async?: boolean } = {}): StandardSchemaV1<unknown, Partial<Product>> {
  return {
    '~standard': {
      version: 1,
      vendor: 'test-schema',
      validate(value: unknown) {
        const run = () => {
          const obj = (value ?? {}) as Record<string, unknown>;
          const issues: Array<{ message: string; path: PropertyKey[] }> = [];

          if (!options.partial || obj.name !== undefined) {
            if (typeof obj.name !== 'string' || obj.name.trim().length < 2) {
              issues.push({ path: ['name'], message: 'Name must be at least 2 characters' });
            }
          }

          if (!options.partial || obj.price !== undefined) {
            if (typeof obj.price !== 'number' || obj.price <= 0) {
              issues.push({ path: ['price'], message: 'Price must be a positive number' });
            }
          }

          if (issues.length > 0) {
            return { issues };
          }

          const transformed: Partial<Product> = {};
          if (typeof obj.name === 'string') transformed.name = obj.name.trim();
          if (typeof obj.price === 'number') transformed.price = obj.price;
          return { value: transformed };
        };

        return options.async ? Promise.resolve(run()) : run();
      },
    },
  };
}

describe('Standard Schema Validation', () => {
  it('validates and transforms create, update, and patch payloads', async () => {
    const adapter = memoryAdapter<Product>();
    const products = defineResource<Product>({
      name: 'products',
      adapter,
      schemas: {
        create: createProductSchema(),
        update: createProductSchema({ async: true }),
        patch: createProductSchema({ partial: true }),
      },
    });

    // Invalid create
    const badCreate = await products.create({ body: { name: 'A', price: -5 } });
    expect(badCreate.status).toBe(400);
    expect(badCreate.body.success).toBe(false);
    if (!badCreate.body.success) {
      expect(badCreate.body.error.code).toBe('VALIDATION_ERROR');
      expect(badCreate.body.error.details).toEqual([
        { path: 'name', message: 'Name must be at least 2 characters' },
        { path: 'price', message: 'Price must be a positive number' },
      ]);
    }

    // Valid create with whitespace trimming transformation
    const goodCreate = await products.create({ body: { name: '  Keyboard  ', price: 99 } });
    expect(goodCreate.status).toBe(201);
    if (!goodCreate.body.success) return;
    expect(goodCreate.body.data.name).toBe('Keyboard');

    const id = goodCreate.body.data.id;

    // Async update validation failure
    const badUpdate = await products.update({ params: { id }, body: { name: 'Mouse' } });
    expect(badUpdate.status).toBe(400);

    // Valid partial patch
    const goodPatch = await products.patch({ params: { id }, body: { price: 79 } });
    expect(goodPatch.status).toBe(200);
    if (goodPatch.body.success) {
      expect(goodPatch.body.data.name).toBe('Keyboard');
      expect(goodPatch.body.data.price).toBe(79);
    }
  });
});
