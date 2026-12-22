import type {
  FastifyInstance,
  FastifyPluginAsync,
  FastifyReply,
  FastifyRequest,
  preHandlerHookHandler,
} from 'fastify';
import type { CrudOperation, Resource } from '@full-crud/core';

export interface FastifyCrudOptions<
  T extends Record<string, unknown> = Record<string, unknown>,
  ID = string,
  TUser = unknown,
> {
  /** The full-crud Resource to expose. */
  resource: Resource<T, ID, TUser>;
  /** Optional per-operation Fastify preHandler hooks. */
  preHandler?: Partial<Record<CrudOperation, preHandlerHookHandler | preHandlerHookHandler[]>>;
  /** Custom user extractor. Defaults to `(request as any).user`. */
  getUser?: (request: FastifyRequest) => TUser | undefined;
}

const ROUTE_DEFINITIONS: ReadonlyArray<{
  operation: CrudOperation;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
}> = [
  { operation: 'list', method: 'GET', url: '/' },
  { operation: 'bulkCreate', method: 'POST', url: '/bulk' },
  { operation: 'bulkDelete', method: 'DELETE', url: '/bulk' },
  { operation: 'create', method: 'POST', url: '/' },
  { operation: 'restore', method: 'POST', url: '/:id/restore' },
  { operation: 'get', method: 'GET', url: '/:id' },
  { operation: 'update', method: 'PUT', url: '/:id' },
  { operation: 'patch', method: 'PATCH', url: '/:id' },
  { operation: 'delete', method: 'DELETE', url: '/:id' },
];

/**
 * Fastify plugin that registers CRUD routes for a full-crud Resource.
 *
 * @example
 * fastify.register(fastifyCrud, { prefix: '/api/users', resource: userResource });
 */
export const fastifyCrud: FastifyPluginAsync<FastifyCrudOptions<any, any, any>> = async (
  fastify: FastifyInstance,
  options: FastifyCrudOptions<any, any, any>,
) => {
  const { resource, preHandler } = options;
  const getUser =
    options.getUser ?? ((req: FastifyRequest) => (req as FastifyRequest & { user?: unknown }).user);

  for (const def of ROUTE_DEFINITIONS) {
    if (!resource.isOperationEnabled(def.operation)) continue;

    const hooks = preHandler?.[def.operation];

    fastify.route({
      method: def.method,
      url: def.url,
      ...(hooks ? { preHandler: hooks } : {}),
      handler: async (request: FastifyRequest, reply: FastifyReply) => {
        const result = await resource.execute({
          operation: def.operation,
          params: (request.params ?? {}) as Record<string, string>,
          query: (request.query ?? {}) as Record<string, unknown>,
          body: request.body,
          headers: request.headers as Record<string, string | string[] | undefined>,
          user: getUser(request),
          raw: { req: request, res: reply },
        });

        if (result.headers) {
          reply.headers(result.headers);
        }

        return reply.code(result.status).send(result.body);
      },
    });
  }
};
