/**
 * Fastify + @full-crud/core + @full-crud/fastify + @full-crud/openapi starter
 * Run (after `pnpm build`): node examples/fastify-starter/server.mjs
 */
import Fastify from 'fastify';
import { defineResource, memoryAdapter } from '../../packages/core/dist/index.js';
import { fastifyCrud } from '../../packages/fastify/dist/index.js';
import { createScalarHtml, generateOpenApiSpec } from '../../packages/openapi/dist/index.js';

const app = Fastify({ logger: true });

const productsResource = defineResource({
  name: 'products',
  adapter: memoryAdapter({
    initialData: [
      { id: '1', name: 'Mechanical Keyboard', price: 129, category: 'hardware' },
      { id: '2', name: 'Ergonomic Mouse', price: 79, category: 'hardware' },
    ],
  }),
  filterableFields: ['category', 'price'],
  sortableFields: ['price', 'name'],
  searchableFields: ['name'],
});

await app.register(fastifyCrud, { prefix: '/api/products', resource: productsResource });

const spec = generateOpenApiSpec([productsResource], {
  title: 'full-crud Fastify Starter API',
  version: '2.0.0',
  prefix: '/api',
});

app.get('/openapi.json', async () => spec);
app.get('/docs', async (_req, reply) => reply.type('text/html').send(createScalarHtml('/openapi.json')));

const PORT = Number(process.env.PORT || 3001);
await app.listen({ port: PORT });
