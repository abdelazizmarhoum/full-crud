/**
 * Express + @full-crud/core + @full-crud/express + @full-crud/openapi starter
 * Run (after `pnpm build`): node examples/express-memory-openapi/server.mjs
 */
import express from 'express';
import { EXTENDED_OPERATIONS, defineResource, memoryAdapter } from '../../packages/core/dist/index.js';
import { autowireExpress } from '../../packages/express/dist/index.js';
import { createScalarHtml, generateOpenApiSpec } from '../../packages/openapi/dist/index.js';

const app = express();
app.use(express.json());

const usersResource = defineResource({
  name: 'users',
  adapter: memoryAdapter({
    initialData: [
      { id: '1', name: 'Alice', email: 'alice@example.com', role: 'admin', deletedAt: null },
      { id: '2', name: 'Bob', email: 'bob@example.com', role: 'member', deletedAt: null },
    ],
  }),
  operations: [...EXTENDED_OPERATIONS],
  filterableFields: ['role', 'name', 'email'],
  sortableFields: ['name', 'createdAt'],
  searchableFields: ['name', 'email'],
  hiddenFields: ['passwordHash'],
  softDelete: { enabled: true },
  pagination: { mode: 'both', defaultLimit: 20, maxLimit: 100 },
});

autowireExpress(app, [usersResource], { prefix: '/api' });

const openApiSpec = generateOpenApiSpec([usersResource], {
  title: 'full-crud Express Starter API',
  version: '2.0.0',
  prefix: '/api',
});

app.get('/openapi.json', (_req, res) => res.json(openApiSpec));
app.get('/docs', (_req, res) => res.type('html').send(createScalarHtml('/openapi.json')));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Express API running at http://localhost:${PORT}/api/users`);
  console.log(`Interactive Docs at   http://localhost:${PORT}/docs`);
});
