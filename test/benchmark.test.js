import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { latestBenchmark } from '../src/benchmark.js';

const side = (input, cached, output, testsPass = true) => ({ usage: { calls: 1, input, cached, output }, testsPass });

test("the dashboard reads orch's measured saving from the newest benchmark run", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orch-bench-'));
  assert.equal(latestBenchmark(dir), null, 'no runs yet');
  fs.writeFileSync(path.join(dir, '2026-01-01.json'), JSON.stringify({ ranAt: 'old', results: [{ task: 'a', orch: side(10, 0, 0), plain: side(10, 0, 0) }] }));
  fs.writeFileSync(
    path.join(dir, '2026-02-01.json'),
    JSON.stringify({ ranAt: '2026-02-01T00:00:00Z', results: [{ task: 'a', orch: side(900, 600, 100), plain: side(1900, 1500, 100) }, { task: 'b', orch: side(500, 300, 0), plain: side(1000, 600, 0, false) }] }),
  );
  const b = latestBenchmark(dir);
  assert.equal(b.ranAt, '2026-02-01T00:00:00Z');
  assert.equal(b.tasks, 2);
  assert.equal(b.testsPass, false, 'one plain run failed its tests');
  assert.deepEqual(b.plain, { tokens: 3000, fresh: 900 });
  assert.deepEqual(b.orch, { tokens: 1500, fresh: 600 });
  assert.deepEqual(b.fewer, { tokens: 50, fresh: 33 });
});

test("orch's own benchmark result matches what the README reports", () => {
  const b = latestBenchmark();
  assert.equal(b.tasks, 3);
  assert.deepEqual(b.plain, { tokens: 365784, fresh: 40097 });
  assert.deepEqual(b.orch, { tokens: 138568, fresh: 18799 });
  assert.deepEqual(b.fewer, { tokens: 62, fresh: 53 });
});
