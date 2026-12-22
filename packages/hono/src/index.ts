import { Hono, type Context, type MiddlewareHandler } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { CrudOperation, Resource } from '@full-crud/core';

export interface HonoCrudOptions<TUser = unknown> {
  /** Per-operation Hono middleware executed before the CRUD handler. */
  middleware?: Partial<Record<CrudOperation, MiddlewareHandler[]>>;
  /** Custom user extractor. Defaults to `c.get('user')`. */
  getUser?: (c: Context) => TUser | undefined;
}

const ROUTE_DEFINITIONS: ReadonlyArray<{
  operation: CrudOperation;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  hasBody: boolean;
}> = [
  { operation: 'list', method: 'GET', path: '/', hasBody: false },
  { operation: 'bulkCreate', method: 'POST', path: '/bulk', hasBody: true },
  { operation: 'bulkDelete', method: 'DELETE', path: '/bulk', hasBody: true },
  { operation: 'create', method: 'POST', path: '/', hasBody: true },
  { operation: 'restore', method: 'POST', path: '/:id/restore', hasBody: false },
  { operation: 'get', method: 'GET', path: '/:id', hasBody: false },
  { operation: 'update', method: 'PUT', path: '/:id', hasBody: true },
  { operation: 'patch', method: 'PATCH', path: '/:id', hasBody: true },
  { operation: 'delete', method: 'DELETE', path: '/:id', hasBody: false },
];

function extractQuery(c: Context): Record<string, unknown> {
  const url = new URL(c.req.url);
  const query: Record<string, unknown> = {};
  for (const [key, value] of url.searchParams.entries()) {
    if (key in query) {
      const existing = query[key];
      query[key] = Array.isArray(existing) ? [...existing, value] : [existing, value];
    } else {
      query[key] = value;
    }
  }
  return query;
}

function extractHeaders(c: Context): Record<string, string> {
  const headers: Record<string, string> = {};
  c.req.raw.headers.forEach((value, key) => {
    headers[key] = value;
  });
  return headers;
}

async function parseJsonBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    return undefined;
  }
}

/**
 * Creates a Hono sub-app wired to a full-crud Resource.
 * Pure Web Standards — compatible with Node.js, Bun, Deno, and Cloudflare Workers.
 *
 * @example
 * app.route('/api/users', honoCrud(userResource));
 */
export function honoCrud<
  T extends Record<string, unknown> = Record<string, unknown>,
  ID = string,
  TUser = unknown,
>(resource: Resource<T, ID, TUser>, options: HonoCrudOptions<TUser> = {}): Hono {
  const app = new Hono();
  const getUser = options.getUser ?? ((c: Context) => c.get('user') as TUser | undefined);

  for (const def of ROUTE_DEFINITIONS) {
    if (!resource.isOperationEnabled(def.operation)) continue;

    const mws = options.middleware?.[def.operation] ?? [];
    const handler = async (c: Context) => {
      const body = def.hasBody ? await parseJsonBody(c) : undefined;
      const result = await resource.execute({
        operation: def.operation,
        params: c.req.param() as Record<string, string>,
        query: extractQuery(c),
        body,
        headers: extractHeaders(c),
        user: getUser(c),
        raw: { req: c.req, res: c },
      });

      if (result.headers) {
        for (const [key, value] of Object.entries(result.headers)) {
          c.header(key, value);
        }
      }

      return c.json(result.body, result.status as ContentfulStatusCode);
    };

    for (const mw of mws) {
      app.on(def.method, def.path, mw);
    }
    app.on(def.method, def.path, handler);
  }

  return app;
}
