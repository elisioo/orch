import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// orch's own saving can only be measured by running the same task with and without it: bench/compare.js does,
// and saves each run in bench/results. This reads the newest one for the dashboard. The usage it records per call
// cannot show this saving, because it never sees the run that did not use orch.
const RESULTS = fileURLToPath(new URL('../bench/results/', import.meta.url));

const tokens = (u) => u.input + u.output;
const fresh = (u) => u.input - Math.min(u.cached, u.input) + u.output;

export function latestBenchmark(dir = RESULTS) {
  let files;
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  } catch {
    return null;
  }
  for (const file of files.reverse()) {
    let data;
    try {
      data = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    } catch {
      continue;
    }
    const runs = (data.results || []).filter((r) => r.orch?.usage && r.plain?.usage);
    if (!runs.length) continue;
    const sum = (side, count) => runs.reduce((n, r) => n + count(r[side].usage), 0);
    const plain = { tokens: sum('plain', tokens), fresh: sum('plain', fresh) };
    const orch = { tokens: sum('orch', tokens), fresh: sum('orch', fresh) };
    const fewer = (a, b) => (a ? Math.round(((a - b) / a) * 100) : 0);
    return {
      ranAt: data.ranAt || null,
      tasks: runs.length,
      testsPass: runs.every((r) => r.orch.testsPass && r.plain.testsPass),
      plain,
      orch,
      fewer: { tokens: fewer(plain.tokens, orch.tokens), fresh: fewer(plain.fresh, orch.fresh) },
    };
  }
  return null;
}
