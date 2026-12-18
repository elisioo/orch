#!/usr/bin/env node
// Runs the same tasks twice on fresh copies of bench/fixture: once with plain `codex exec`, once with `orch build`,
// and compares the tokens each used and whether the tests pass afterwards. It spends real agent tokens.
//
//   node bench/compare.js [workDir]
//
// Both sides use Codex's own default model, and the plain run is asked to run the tests, as a person would.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { git } from '../src/git.js';
import { run, runAgentBin, runShell } from '../src/proc.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const orch = path.join(here, '..', 'bin', 'orch.js');
const TIMEOUT = 20 * 60_000;

export const TASKS = [
  {
    id: 'discount',
    prompt: 'Add discount codes: applyDiscount(cart, code) in src/pricing.js. SAVE10 takes 10% off the subtotal, FREESHIP makes shipping free, and an unknown code throws. total(cart) must include the discount. Add tests.',
  },
  {
    id: 'price-format',
    prompt: 'formatPrice in src/format.js is wrong: 4.5 shows as "$4.5" instead of "$4.50", 0.1 + 0.2 shows many decimals, and negative amounts lose their minus sign (it should be "-$3.00"). Fix it and add tests.',
  },
  {
    id: 'rename',
    prompt: 'Rename getUser to findUser everywhere, including the tests.',
  },
];

async function copyFixture(dir) {
  fs.cpSync(path.join(here, 'fixture'), dir, { recursive: true });
  await git(dir, ['init', '-q']);
  await git(dir, ['add', '-A']);
  await git(dir, ['-c', 'user.name=bench', '-c', 'user.email=bench@localhost', 'commit', '-qm', 'fixture']);
}

const empty = () => ({ calls: 0, input: 0, cached: 0, output: 0 });
const add = (t, u) => {
  t.calls++;
  t.input += u.input;
  t.cached += u.cached;
  t.output += u.output;
};

async function plain(dir, task) {
  const res = await runAgentBin('codex', ['exec', '-s', 'workspace-write', '--json', '--skip-git-repo-check', '-'], {
    cwd: dir,
    input: `${task.prompt}\n\nRun npm test and make sure it passes.`,
    timeoutMs: TIMEOUT,
  });
  const usage = empty();
  usage.calls = 1;
  for (const line of res.stdout.split('\n')) {
    try {
      const e = JSON.parse(line);
      if (e.type !== 'turn.completed' || !e.usage) continue;
      usage.input += e.usage.input_tokens || 0;
      usage.cached += e.usage.cached_input_tokens || 0;
      usage.output += e.usage.output_tokens || 0;
    } catch {}
  }
  return { usage, byAgent: { codex: { ...usage } }, exit: res.code };
}

async function withOrch(dir, task, home) {
  fs.writeFileSync(
    path.join(dir, 'orch.config.json'),
    JSON.stringify({ builder: 'codex', verifier: 'claude', checks: ['npm test'], design: false, maxRounds: 3, models: {} }, null, 2),
  );
  await git(dir, ['add', '-A']);
  await git(dir, ['-c', 'user.name=bench', '-c', 'user.email=bench@localhost', 'commit', '-qm', 'orch config']);
  const res = await run(process.execPath, [orch, 'build', task.prompt], { cwd: dir, timeoutMs: TIMEOUT, env: { ...process.env, ORCH_HOME: home } });
  const usage = empty();
  const byAgent = {};
  const runs = path.join(dir, '.orch', 'runs');
  for (const name of fs.existsSync(runs) ? fs.readdirSync(runs) : []) {
    const file = path.join(runs, name, 'usage.json');
    if (!fs.existsSync(file)) continue;
    for (const call of JSON.parse(fs.readFileSync(file, 'utf8')).calls) {
      add(usage, call);
      add((byAgent[call.agent] ||= empty()), call);
    }
  }
  return { usage, byAgent, exit: res.code };
}

async function outcome(dir) {
  const tests = await runShell('npm test', { cwd: dir, timeoutMs: 120_000 });
  const changed = (await git(dir, ['status', '--porcelain'])).split('\n').filter((l) => l.trim() && !l.includes('.orch'));
  return { testsPass: tests.code === 0, changedFiles: changed.length };
}

async function main() {
  const work = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'orch-bench-')));
  const home = path.join(work, 'orch-home');
  const results = [];
  for (const task of TASKS) {
    const sides = {};
    await Promise.all(
      [
        ['plain', plain],
        ['orch', (dir, t) => withOrch(dir, t, home)],
      ].map(async ([side, fn]) => {
        const dir = path.join(work, `${task.id}-${side}`);
        await copyFixture(dir);
        const started = Date.now();
        const r = await fn(dir, task);
        sides[side] = { ...r, seconds: Math.round((Date.now() - started) / 1000), ...(await outcome(dir)) };
        console.error(`${task.id} ${side}: ${r.usage.input + r.usage.output} tokens, exit ${r.exit}`);
      }),
    );
    results.push({ task: task.id, prompt: task.prompt, ...sides });
  }
  const out = { ranAt: new Date().toISOString(), results };
  fs.writeFileSync(path.join(work, 'results.json'), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
