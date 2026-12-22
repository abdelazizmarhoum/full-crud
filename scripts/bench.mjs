/**
 * Micro-benchmark for @full-crud/core engine overhead.
 * Run after `pnpm build`: node scripts/bench.mjs
 */
import { performance } from 'node:perf_hooks';
import { defineResource, memoryAdapter } from '../packages/core/dist/index.js';

const ITERATIONS = 5_000;

async function bench(label, fn) {
  // Warmup
  for (let i = 0; i < 200; i++) await fn(i);

  const start = performance.now();
  for (let i = 0; i < ITERATIONS; i++) {
    await fn(i);
  }
  const elapsedMs = performance.now() - start;
  const opsPerSec = Math.round((ITERATIONS / elapsedMs) * 1000);
  console.log(`${label.padEnd(32)} ${opsPerSec.toLocaleString().padStart(10)} ops/sec  (${elapsedMs.toFixed(1)} ms for ${ITERATIONS})`);
}

const adapter = memoryAdapter({
  initialData: Array.from({ length: 50 }, (_, i) => ({
    id: String(i + 1),
    name: `User ${i + 1}`,
    age: 20 + (i % 40),
    role: i % 3 === 0 ? 'admin' : 'member',
    passwordHash: 'secret',
  })),
});

const resource = defineResource({
  name: 'users',
  adapter,
  filterableFields: ['age', 'role'],
  sortableFields: ['age', 'name'],
  selectableFields: ['id', 'name', 'age', 'role'],
  hiddenFields: ['passwordHash'],
});

console.log(`\nfull-crud v2 Core Benchmark (${ITERATIONS.toLocaleString()} iterations each)\n`);

await bench('list (filter + sort + page)', () =>
  resource.list({ query: { 'age[gte]': '25', sort: '-age', limit: '10', page: '1' } }),
);
await bench('get (by id + hiddenFields)', () =>
  resource.get({ params: { id: '1' } }),
);
await bench('patch (by id)', () =>
  resource.patch({ params: { id: '1' }, body: { age: 31 } }),
);
console.log('');
