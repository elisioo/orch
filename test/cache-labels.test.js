import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (f) => readFile(new URL(`../dashboard/src/${f}`, import.meta.url), 'utf8');

// Cache reads happen with or without orch and are still charged, so the dashboard must not call them orch's saving.
test('cache reads are labelled as cache reads, not as tokens saved', async () => {
  for (const file of ['main.jsx', 'chat.jsx', 'savings-chart.jsx']) {
    const source = await read(file);
    assert.doesNotMatch(source, /Tokens saved|Without the cache|Actually processed|% less\b|PiggyBank/, file);
  }
  const main = await read('main.jsx');
  assert.match(main, /<CacheCard total=\{data\.total\} benchmark=\{info\?\.benchmark\} \/>/, "Overview shows orch's measured saving from the benchmark");
  assert.match(await read('chat.jsx'), /label: "Read from cache"/);
});
