import type { Resource } from '@full-crud/core';

export interface OpenApiServer {
  url: string;
  description?: string;
}

export interface OpenApiGeneratorOptions {
  title?: string;
  version?: string;
  description?: string;
  /** Route prefix used when mounting resources (default: '/api'). */
  prefix?: string;
  servers?: OpenApiServer[];
  /** Optional JSON Schema definitions keyed by resource name. */
  resourceSchemas?: Record<string, Record<string, unknown>>;
}

export interface OpenApiDocument {
  openapi: '3.1.0';
  info: {
    title: string;
    version: string;
    description?: string;
  };
  servers?: OpenApiServer[];
  tags: Array<{ name: string; description: string }>;
  paths: Record<string, Record<string, unknown>>;
  components: {
    schemas: Record<string, Record<string, unknown>>;
  };
}

function capitalize(str: string): string {
  return str.length > 0 ? str[0]!.toUpperCase() + str.slice(1) : str;
}

function buildListParameters(resource: Resource<any, any, any>): Array<Record<string, unknown>> {
  const cfg = resource.config;
  const params: Array<Record<string, unknown>> = [];

  if (cfg.pagination.mode === 'offset' || cfg.pagination.mode === 'both') {
    params.push({
      name: 'page',
      in: 'query',
      schema: { type: 'integer', minimum: 1, default: 1 },
      description: 'Page number (1-indexed)',
    });
  }

  if (cfg.pagination.mode === 'cursor' || cfg.pagination.mode === 'both') {
    params.push({
      name: 'cursor',
      in: 'query',
      schema: { type: 'string' },
      description: 'Opaque pagination cursor returned by the previous page',
    });
  }

  params.push({
    name: 'limit',
    in: 'query',
    schema: {
      type: 'integer',
      minimum: 1,
      maximum: cfg.pagination.maxLimit,
      default: cfg.pagination.defaultLimit,
    },
    description: `Items per page (max ${cfg.pagination.maxLimit})`,
  });

  params.push({
    name: 'sort',
    in: 'query',
    schema: { type: 'string' },
    description: cfg.sortableFields
      ? `Comma-separated sort fields (prefix with '-' for desc). Allowed: ${cfg.sortableFields.join(', ')}`
      : `Comma-separated sort fields (prefix with '-' for desc)`,
  });

  params.push({
    name: 'fields',
    in: 'query',
    schema: { type: 'string' },
    description: cfg.selectableFields
      ? `Comma-separated fields to return. Allowed: ${cfg.selectableFields.join(', ')}`
      : 'Comma-separated fields to return',
  });

  if (cfg.searchableFields && cfg.searchableFields.length > 0) {
    params.push({
      name: 'search',
      in: 'query',
      schema: { type: 'string' },
      description: `Search term matched across: ${cfg.searchableFields.join(', ')}`,
    });
  }

  if (cfg.includableRelations && cfg.includableRelations.length > 0) {
    params.push({
      name: 'include',
      in: 'query',
      schema: { type: 'string' },
      description: `Comma-separated relations to include. Allowed: ${cfg.includableRelations.join(', ')}`,
    });
  }

  if (cfg.softDelete.enabled) {
    params.push({
      name: 'includeDeleted',
      in: 'query',
      schema: { type: 'boolean', default: false },
      description: 'Include soft-deleted records',
    });
  }

  if (cfg.filterableFields) {
    for (const field of cfg.filterableFields) {
      params.push({
        name: field,
        in: 'query',
        schema: { type: 'string' },
        description: `Filter by ${field} (supports operators like ${field}[gte], ${field}[in], ${field}[contains])`,
      });
    }
  }

  return params;
}

const ID_PARAM = {
  name: 'id',
  in: 'path',
  required: true,
  schema: { type: 'string' },
  description: 'Resource identifier',
};

const ERROR_RESPONSE = {
  description: 'Error response',
  content: {
    'application/json': {
      schema: { $ref: '#/components/schemas/CrudErrorResponse' },
    },
  },
};

/**
 * Generates an OpenAPI 3.1.0 specification from one or more full-crud Resources.
 */
export function generateOpenApiSpec(
  resources: ReadonlyArray<Resource<any, any, any>>,
  options: OpenApiGeneratorOptions = {},
): OpenApiDocument {
  const prefix = (options.prefix ?? '/api').replace(/\/+$/, '');
  const tags: Array<{ name: string; description: string }> = [];
  const paths: Record<string, Record<string, unknown>> = {};
  const schemas: Record<string, Record<string, unknown>> = {
    CrudErrorResponse: {
      type: 'object',
      properties: {
        success: { type: 'boolean', const: false },
        error: {
          type: 'object',
          properties: {
            code: { type: 'string' },
            message: { type: 'string' },
            details: {},
          },
          required: ['code', 'message'],
        },
      },
      required: ['success', 'error'],
    },
  };

  for (const resource of resources) {
    const name = resource.config.name.replace(/^\/+|\/+$/g, '');
    const schemaName = capitalize(name);
    const basePath = `${prefix}/${name}`;
    const itemPath = `${basePath}/{id}`;
    const bulkPath = `${basePath}/bulk`;
    const restorePath = `${basePath}/{id}/restore`;

    tags.push({ name, description: `CRUD operations for ${name}` });

    schemas[schemaName] = options.resourceSchemas?.[name] ?? {
      type: 'object',
      additionalProperties: true,
    };

    const refSchema = { $ref: `#/components/schemas/${schemaName}` };

    const ensurePath = (p: string): Record<string, unknown> => {
      if (!paths[p]) paths[p] = {};
      return paths[p]!;
    };

    if (resource.isOperationEnabled('list')) {
      ensurePath(basePath).get = {
        tags: [name],
        operationId: `list_${name}`,
        summary: `List ${name}`,
        parameters: buildListParameters(resource),
        responses: {
          '200': {
            description: `Paginated list of ${name}`,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', const: true },
                    count: { type: 'integer' },
                    pagination: { type: 'object' },
                    data: { type: 'array', items: refSchema },
                  },
                },
              },
            },
          },
          '400': ERROR_RESPONSE,
        },
      };
    }

    if (resource.isOperationEnabled('create')) {
      ensurePath(basePath).post = {
        tags: [name],
        operationId: `create_${name}`,
        summary: `Create ${name}`,
        requestBody: {
          required: true,
          content: { 'application/json': { schema: refSchema } },
        },
        responses: {
          '201': {
            description: `Created ${name}`,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', const: true },
                    message: { type: 'string' },
                    data: refSchema,
                  },
                },
              },
            },
          },
          '400': ERROR_RESPONSE,
          '409': ERROR_RESPONSE,
        },
      };
    }

    if (resource.isOperationEnabled('bulkCreate')) {
      ensurePath(bulkPath).post = {
        tags: [name],
        operationId: `bulkCreate_${name}`,
        summary: `Bulk create ${name}`,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  items: { type: 'array', items: refSchema },
                },
                required: ['items'],
              },
            },
          },
        },
        responses: {
          '201': { description: `Bulk created ${name}` },
          '400': ERROR_RESPONSE,
        },
      };
    }

    if (resource.isOperationEnabled('bulkDelete')) {
      ensurePath(bulkPath).delete = {
        tags: [name],
        operationId: `bulkDelete_${name}`,
        summary: `Bulk delete ${name}`,
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  ids: { type: 'array', items: { type: 'string' } },
                },
                required: ['ids'],
              },
            },
          },
        },
        responses: {
          '200': { description: `Bulk deleted ${name}` },
          '400': ERROR_RESPONSE,
        },
      };
    }

    if (resource.isOperationEnabled('get')) {
      ensurePath(itemPath).get = {
        tags: [name],
        operationId: `get_${name}`,
        summary: `Get ${name} by ID`,
        parameters: [ID_PARAM],
        responses: {
          '200': {
            description: `Single ${name} record`,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', const: true },
                    data: refSchema,
                  },
                },
              },
            },
          },
          '404': ERROR_RESPONSE,
        },
      };
    }

    if (resource.isOperationEnabled('update')) {
      ensurePath(itemPath).put = {
        tags: [name],
        operationId: `update_${name}`,
        summary: `Replace ${name} by ID`,
        parameters: [ID_PARAM],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: refSchema } },
        },
        responses: {
          '200': { description: `Updated ${name}` },
          '400': ERROR_RESPONSE,
          '404': ERROR_RESPONSE,
        },
      };
    }

    if (resource.isOperationEnabled('patch')) {
      ensurePath(itemPath).patch = {
        tags: [name],
        operationId: `patch_${name}`,
        summary: `Partially update ${name} by ID`,
        parameters: [ID_PARAM],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: refSchema } },
        },
        responses: {
          '200': { description: `Patched ${name}` },
          '400': ERROR_RESPONSE,
          '404': ERROR_RESPONSE,
        },
      };
    }

    if (resource.isOperationEnabled('delete')) {
      ensurePath(itemPath).delete = {
        tags: [name],
        operationId: `delete_${name}`,
        summary: `Delete ${name} by ID`,
        parameters: [ID_PARAM],
        responses: {
          '200': { description: `Deleted ${name}` },
          '404': ERROR_RESPONSE,
        },
      };
    }

    if (resource.isOperationEnabled('restore')) {
      ensurePath(restorePath).post = {
        tags: [name],
        operationId: `restore_${name}`,
        summary: `Restore soft-deleted ${name} by ID`,
        parameters: [ID_PARAM],
        responses: {
          '200': { description: `Restored ${name}` },
          '404': ERROR_RESPONSE,
        },
      };
    }
  }

  return {
    openapi: '3.1.0',
    info: {
      title: options.title ?? 'full-crud API',
      version: options.version ?? '1.0.0',
      ...(options.description ? { description: options.description } : {}),
    },
    ...(options.servers ? { servers: options.servers } : {}),
    tags,
    paths,
    components: { schemas },
  };
}

/**
 * Returns an HTML page rendering interactive Scalar API documentation.
 */
export function createScalarHtml(specUrl = '/openapi.json', title = 'API Reference'): string {
  return `<!doctype html>
<html>
  <head>
    <title>${title}</title>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
  </head>
  <body>
    <script id="api-reference" data-url="${specUrl}"></script>
    <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>
  </body>
</html>`;
}

/**
 * Returns an HTML page rendering interactive Swagger UI documentation.
 */
export function createSwaggerHtml(specUrl = '/openapi.json', title = 'Swagger UI'): string {
  return `<!doctype html>
<html>
  <head>
    <title>${title}</title>
    <meta charset="utf-8" />
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui.css" />
  </head>
  <body>
    <div id="swagger-ui"></div>
    <script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
    <script>
      window.onload = () => {
        window.ui = SwaggerUIBundle({ url: '${specUrl}', dom_id: '#swagger-ui' });
      };
    </script>
  </body>
</html>`;
}
