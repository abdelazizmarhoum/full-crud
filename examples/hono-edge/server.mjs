/**
 * Hono (Edge / Node / Bun / Deno) + @full-crud/core + @full-crud/hono + @full-crud/openapi starter
 * Export `app` for Cloudflare Workers / Deno / Bun, or wire to `@hono/node-server` in Node.js.
 */
import { Hono } from 'hono';
import { defineResource, memoryAdapter } from '../../packages/core/dist/index.js';
import { honoCrud } from '../../packages/hono/dist/index.js';
import { createScalarHtml, generateOpenApiSpec } from '../../packages/openapi/dist/index.js';

const app = new Hono();

const postsResource = defineResource({
  name: 'posts',
  adapter: memoryAdapter({
    initialData: [
      { id: '1', title: 'Hello full-crud v2', status: 'published' },
      { id: '2', title: 'Draft post', status: 'draft' },
    ],
  }),
  filterableFields: ['status'],
  searchableFields: ['title'],
  pagination: { mode: 'cursor', defaultLimit: 10 },
});

app.route('/api/posts', honoCrud(postsResource));

const spec = generateOpenApiSpec([postsResource], {
  title: 'full-crud Hono Edge API',
  version: '2.0.0',
  prefix: '/api',
});

app.get('/openapi.json', (c) => c.json(spec));
app.get('/docs', (c) => c.html(createScalarHtml('/openapi.json')));

export default app;
