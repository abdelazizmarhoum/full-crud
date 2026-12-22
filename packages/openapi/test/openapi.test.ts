import { describe, expect, it } from 'vitest';
import { EXTENDED_OPERATIONS, defineResource, memoryAdapter } from '@full-crud/core';
import { createScalarHtml, createSwaggerHtml, generateOpenApiSpec } from '../src/index.js';

describe('@full-crud/openapi', () => {
  it('generates a complete OpenAPI 3.1.0 spec reflecting enabled operations and options', () => {
    const users = defineResource({
      name: 'users',
      adapter: memoryAdapter(),
      operations: [...EXTENDED_OPERATIONS],
      pagination: { mode: 'both', defaultLimit: 25, maxLimit: 100 },
      filterableFields: ['role', 'status'],
      searchableFields: ['name', 'email'],
      softDelete: { enabled: true },
    });

    const spec = generateOpenApiSpec([users], {
      title: 'My Test API',
      version: '2.0.0',
      prefix: '/api/v2',
      servers: [{ url: 'https://api.example.com' }],
      resourceSchemas: {
        users: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            name: { type: 'string' },
          },
          required: ['name'],
        },
      },
    });

    expect(spec.openapi).toBe('3.1.0');
    expect(spec.info.title).toBe('My Test API');
    expect(spec.tags).toHaveLength(1);
    expect(spec.components.schemas.Users).toMatchObject({
      type: 'object',
      required: ['name'],
    });

    // Verify all expected paths exist
    expect(spec.paths['/api/v2/users']).toHaveProperty('get');
    expect(spec.paths['/api/v2/users']).toHaveProperty('post');
    expect(spec.paths['/api/v2/users/bulk']).toHaveProperty('post');
    expect(spec.paths['/api/v2/users/bulk']).toHaveProperty('delete');
    expect(spec.paths['/api/v2/users/{id}']).toHaveProperty('get');
    expect(spec.paths['/api/v2/users/{id}']).toHaveProperty('put');
    expect(spec.paths['/api/v2/users/{id}']).toHaveProperty('patch');
    expect(spec.paths['/api/v2/users/{id}']).toHaveProperty('delete');
    expect(spec.paths['/api/v2/users/{id}/restore']).toHaveProperty('post');

    // Verify list parameters include page, cursor, limit, search, includeDeleted, and filterable fields
    const listParams = (spec.paths['/api/v2/users']?.get as { parameters: Array<{ name: string }> }).parameters;
    const paramNames = listParams.map((p) => p.name);
    expect(paramNames).toContain('page');
    expect(paramNames).toContain('cursor');
    expect(paramNames).toContain('limit');
    expect(paramNames).toContain('search');
    expect(paramNames).toContain('includeDeleted');
    expect(paramNames).toContain('role');
    expect(paramNames).toContain('status');
  });

  it('renders Scalar and Swagger UI HTML pages', () => {
    const scalar = createScalarHtml('/api/openapi.json', 'Scalar Docs');
    expect(scalar).toContain('data-url="/api/openapi.json"');
    expect(scalar).toContain('Scalar Docs');

    const swagger = createSwaggerHtml('/api/openapi.json', 'Swagger Docs');
    expect(swagger).toContain("url: '/api/openapi.json'");
    expect(swagger).toContain('Swagger Docs');
  });
});
