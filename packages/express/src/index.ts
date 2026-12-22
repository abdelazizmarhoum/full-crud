import { Router, type IRouter, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import type { CrudOperation, Resource } from '@full-crud/core';

export interface ExpressCrudOptions<TUser = unknown> {
  /** Per-operation Express middleware executed before the CRUD handler. */
  middleware?: Partial<Record<CrudOperation, RequestHandler[]>>;
  /** Custom user extractor. Defaults to `(req as any).user`. */
  getUser?: (req: Request) => TUser | undefined;
}

export interface ExpressAutowireOptions<TUser = unknown> extends ExpressCrudOptions<TUser> {
  /** Base URL prefix (default: '/api'). */
  prefix?: string;
  /** Log mounted routes as a table (default: true). */
  logging?: boolean;
}

export interface MountedRouteInfo {
  method: string;
  path: string;
  resource: string;
  operation: CrudOperation;
}

const ROUTE_DEFINITIONS: ReadonlyArray<{
  operation: CrudOperation;
  method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  path: string;
}> = [
  { operation: 'list', method: 'get', path: '/' },
  { operation: 'bulkCreate', method: 'post', path: '/bulk' },
  { operation: 'bulkDelete', method: 'delete', path: '/bulk' },
  { operation: 'create', method: 'post', path: '/' },
  { operation: 'restore', method: 'post', path: '/:id/restore' },
  { operation: 'get', method: 'get', path: '/:id' },
  { operation: 'update', method: 'put', path: '/:id' },
  { operation: 'patch', method: 'patch', path: '/:id' },
  { operation: 'delete', method: 'delete', path: '/:id' },
];

function createExpressHandler<
  T extends Record<string, unknown>,
  ID,
  TUser,
>(
  resource: Resource<T, ID, TUser>,
  operation: CrudOperation,
  options: ExpressCrudOptions<TUser>,
): RequestHandler {
  const getUser = options.getUser ?? ((req: Request) => (req as Request & { user?: TUser }).user);

  return (req: Request, res: Response, next: NextFunction) => {
    void resource
      .execute({
        operation,
        params: req.params as Record<string, string>,
        query: req.query as Record<string, unknown>,
        body: req.body,
        headers: req.headers,
        user: getUser(req),
        raw: { req, res },
      })
      .then((result) => {
        if (result.headers) {
          for (const [key, value] of Object.entries(result.headers)) {
            res.setHeader(key, value);
          }
        }
        res.status(result.status).json(result.body);
      })
      .catch(next);
  };
}

/**
 * Creates an Express Router wired to a full-crud Resource.
 * Compatible with Express v4 and v5.
 */
export function expressCrud<
  T extends Record<string, unknown> = Record<string, unknown>,
  ID = string,
  TUser = unknown,
>(resource: Resource<T, ID, TUser>, options: ExpressCrudOptions<TUser> = {}): Router {
  const router = Router();

  for (const def of ROUTE_DEFINITIONS) {
    if (!resource.isOperationEnabled(def.operation)) continue;
    const mws = options.middleware?.[def.operation] ?? [];
    const handler = createExpressHandler(resource, def.operation, options);
    router[def.method](def.path, ...mws, handler);
  }

  return router;
}

/**
 * Mounts multiple full-crud Resources onto an Express app or Router under a common prefix.
 */
export function autowireExpress<TUser = unknown>(
  app: Pick<IRouter, 'use'>,
  resources: ReadonlyArray<Resource<any, any, TUser>>,
  options: ExpressAutowireOptions<TUser> = {},
): MountedRouteInfo[] {
  const prefix = (options.prefix ?? '/api').replace(/\/+$/, '');
  const logging = options.logging ?? true;
  const routes: MountedRouteInfo[] = [];

  for (const resource of resources) {
    const resourceName = resource.config.name.replace(/^\/+|\/+$/g, '');
    const basePath = `${prefix}/${resourceName}`;
    app.use(basePath, expressCrud(resource, options));

    for (const def of ROUTE_DEFINITIONS) {
      if (!resource.isOperationEnabled(def.operation)) continue;
      const fullPath = def.path === '/' ? basePath : `${basePath}${def.path}`;
      routes.push({
        method: def.method.toUpperCase(),
        path: fullPath,
        resource: resource.config.name,
        operation: def.operation,
      });
    }
  }

  if (logging && routes.length > 0) {
    console.table(routes);
  }

  return routes;
}
