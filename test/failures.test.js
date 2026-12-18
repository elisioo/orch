import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ADAPTERS, Session } from '../src/adapters.js';
import { classify, explain } from '../src/failures.js';
import { git, ignoreOrchDir, snapshot } from '../src/git.js';
import { runLoop, stageOutcome } from '../src/loop.js';

test('agent errors are sorted into what orch can do about them', () => {
  const kind = (text) => classify('codex', text).kind;
  assert.equal(kind("codex exited with code 1: ERROR: You've hit your usage limit. Try again at 4:12 PM."), 'limit');
  assert.equal(kind('claude: Claude AI usage limit reached|1766160000'), 'limit');
  assert.equal(kind('agy exited with code 1: 429 RESOURCE_EXHAUSTED: quota exceeded'), 'limit');
  assert.equal(kind('claude: Invalid API key · Please run /login'), 'auth');
  assert.equal(kind('codex exited with code 1: Not logged in. Run codex login'), 'auth');
  assert.equal(kind('claude exited with code 1: API Error: 529 Overloaded'), 'busy');
  assert.equal(kind('codex exited with code 1: stream error: fetch failed'), 'busy');
  assert.equal(kind('codex timed out'), 'timeout');
  assert.equal(kind('codex exited with code 1: src/app.js:502: SyntaxError'), 'other');
  assert.equal(kind('codex exited with code 1: error: 429 Too Many Requests'), 'limit');
  assert.equal(kind('codex exited with code 1: unexpected argument --foo'), 'other');
  assert.equal(classify('codex', null), null);
});

test('a failure reads as what happened, what was tried, the agent\'s words and what to do', () => {
  const failure = classify('claude', 'claude: Claude AI usage limit reached');
  const line = explain(failure, [{ ...classify('codex', 'usage limit'), to: 'claude' }]);
  assert.equal(line, 'claude has reached its usage limit (codex has reached its usage limit, so claude took over). The agent said: claude: Claude AI usage limit reached');
  assert.match(failure.advice, /Wait for claude's limit to reset/);

  const outcome = stageOutcome([{ name: 'Build', outcome: { passed: false, reason: line, failure } }]);
  assert.match(outcome.done, /^Build did not pass: claude has reached its usage limit/);
  assert.match(outcome.next, /^Wait for claude's limit to reset.*still in your working tree\.$/);
});

// A fake agent CLI per bin: codex answers with its JSON lines, claude with its JSON object.
function fakeAgents(behaviour, calls) {
  return async (bin, args) => {
    calls.push(bin);
    const next = behaviour[bin].shift();
    if (next === 'ok' && bin === 'codex') {
      return { code: 0, stderr: '', stdout: ['{"type":"thread.started","thread_id":"t1"}', '{"type":"item.completed","item":{"type":"agent_message","text":"done by codex"}}', '{"type":"turn.completed","usage":{"input_tokens":10,"output_tokens":2}}'].join('\n') };
    }
    if (next === 'ok') return { code: 0, stderr: '', stdout: JSON.stringify({ result: `done by ${bin}`, session_id: 's1', usage: { input_tokens: 5, output_tokens: 1 } }) };
    return { code: 1, stderr: next, stdout: '' };
  };
}

async function session(t, behaviour, calls, extra = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'orch-failures-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return new Session({ runDir: path.join(dir, 'run'), command: 'build', agents: ['codex', 'claude'], exec: fakeAgents(behaviour, calls), pause: async () => {}, ...extra });
}

test('an agent at its usage limit hands the job, and the rest of the run, to the next installed agent', async (t) => {
  const calls = [];
  const s = await session(t, { codex: ["ERROR: You've hit your usage limit. Try again at 4:12 PM."], claude: ['ok', 'ok'] }, calls);
  const first = await s.call('codex', { tag: 'build1-write', prompt: 'p', cwd: '.', write: true });
  assert.equal(first.error, null);
  assert.equal(first.agent, 'claude');
  assert.equal(first.text, 'done by claude');
  assert.deepEqual(s.handoffs, [{ tag: 'build1-write', from: 'codex', to: 'claude', kind: 'limit', message: 'codex has reached its usage limit' }]);

  // Later jobs meant for codex go straight to claude instead of hitting the limit again.
  const second = await s.call('codex', { tag: 'build2-write', prompt: 'p', cwd: '.', write: true });
  assert.equal(second.agent, 'claude');
  assert.deepEqual(calls, ['codex', 'claude', 'claude']);
  assert.deepEqual(s.calls.map((c) => c.agent), ['codex', 'claude', 'claude']);
});

test('a session started by one agent is not resumed by the agent that took over; it gets the fresh prompt', async (t) => {
  const calls = [];
  const seen = [];
  const s = await session(t, { codex: ['usage limit reached'], claude: ['ok'] }, calls, {});
  const exec = s.exec;
  s.exec = async (bin, args, opts) => { seen.push({ bin, args, input: opts.input }); return exec(bin, args, opts); };
  await s.call('codex', { tag: 'build2-write', prompt: 'continue', freshPrompt: 'everything from the start', sessionId: 'thread-1', sessionAgent: 'codex', cwd: '.', write: true });
  assert.ok(seen[0].args.includes('resume'));
  assert.equal(seen[1].bin, 'claude');
  assert.ok(!seen[1].args.includes('--resume'));
  assert.equal(seen[1].input, 'everything from the start');
});

test('a busy service is tried once more before the job moves on', async (t) => {
  const calls = [];
  const s = await session(t, { codex: ['API Error: 503 Service Unavailable', 'ok'], claude: [] }, calls);
  const res = await s.call('codex', { tag: 'review', prompt: 'p', cwd: '.' });
  assert.equal(res.error, null);
  assert.equal(res.agent, 'codex');
  assert.deepEqual(calls, ['codex', 'codex']);
  assert.deepEqual(s.handoffs, []);
});

test('when no other agent can take over, the result carries the failure and its advice', async (t) => {
  const calls = [];
  const s = await session(t, { codex: ['Not logged in. Run codex login'], claude: ['usage limit reached'] }, calls);
  const res = await s.call('codex', { tag: 'build1-write', prompt: 'p', cwd: '.', write: true });
  assert.equal(res.agent, 'claude');
  assert.equal(res.failure.kind, 'limit');
  assert.equal(res.handoffs[0].message, 'codex is not signed in');
  assert.match(explain(res.failure, res.handoffs), /^claude has reached its usage limit \(codex is not signed in, so claude took over\)/);

  // Both are out now: the next job fails at once, without calling either.
  const next = await s.call('codex', { tag: 'build2-write', prompt: 'p', cwd: '.', write: true });
  assert.equal(next.failure.kind, 'auth');
  assert.deepEqual(calls, ['codex', 'claude']);
});

test('an ordinary error is reported as it is, without a hand-over', async (t) => {
  const calls = [];
  const s = await session(t, { codex: ['unexpected argument --foo'], claude: ['ok'] }, calls);
  const res = await s.call('codex', { tag: 'build1-write', prompt: 'p', cwd: '.', write: true });
  assert.equal(res.failure.kind, 'other');
  assert.deepEqual(calls, ['codex']);
});

test('codex out of credits, reported only in its JSON events, hands the job over', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'orch-credits-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const calls = [];
  const exec = async (bin) => {
    calls.push(bin);
    if (bin === 'codex') {
      const message = 'Your workspace is out of credits. Ask your workspace owner to refill in order to continue.';
      return { code: 1, stderr: '', stdout: [`{"type":"thread.started","thread_id":"t"}`, JSON.stringify({ type: 'error', message }), JSON.stringify({ type: 'turn.failed', error: { message } })].join('\n') };
    }
    return { code: 0, stderr: '', stdout: JSON.stringify({ result: 'done by claude', session_id: 's', usage: {} }) };
  };
  const s = new Session({ runDir: path.join(dir, 'run'), command: 'build', agents: ['codex', 'claude'], exec, pause: async () => {} });
  const res = await s.call('codex', { tag: 'build1-write', prompt: 'p', cwd: '.', write: true });
  assert.equal(res.agent, 'claude');
  assert.equal(res.error, null);
  assert.equal(res.handoffs[0].kind, 'limit');
  assert.match(res.handoffs[0].detail, /out of credits/);
});

test('claude\'s own error in its JSON wins over the bare exit code', async () => {
  const exec = async () => ({ code: 1, stderr: '', stdout: JSON.stringify({ is_error: true, result: 'Claude AI usage limit reached' }) });
  const res = await ADAPTERS.claude.run({ prompt: 'p', cwd: '.', exec });
  assert.equal(res.error, 'claude: Claude AI usage limit reached');
});

test('credit and billing exhaustion phrasings classify as limit', () => {
  for (const msg of [
    'codex: Your workspace is out of credits',
    'claude: no credits left on this account',
    'agy: insufficient credits to complete request',
    'codex: credits exhausted',
    'codex: credit balance is too low',
    'codex: billing hard limit has been reached',
    'claude: out of extra usage',
    'agy: capacity exhausted',
  ]) {
    assert.equal(classify('codex', msg).kind, 'limit', msg);
  }
});

test('agy out of credits in JSON output hands the job over to the next agent', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'orch-agy-credits-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const exec = async (bin) => {
    if (bin === 'agy') {
      return { code: 1, stderr: '', stdout: JSON.stringify({ status: 'ERROR', error: 'Out of credits for this account' }) };
    }
    return { code: 0, stderr: '', stdout: JSON.stringify({ result: 'done by claude', session_id: 's', usage: {} }) };
  };
  const s = new Session({ runDir: path.join(dir, 'run'), command: 'build', agents: ['agy', 'claude'], exec, pause: async () => {} });
  const res = await s.call('agy', { tag: 'design1-write', prompt: 'p', cwd: '.', write: true });
  assert.equal(res.agent, 'claude');
  assert.equal(res.error, null);
  assert.equal(res.handoffs[0].kind, 'limit');
  assert.match(res.handoffs[0].detail, /Out of credits/);
});

test('runLoop reports the takeover agent when the fallback agent changes no files', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'orch-loop-handover-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await git(dir, ['init']);
  await git(dir, ['config', 'user.email', 'test@example.com']);
  await git(dir, ['config', 'user.name', 'Test']);
  await fs.writeFile(path.join(dir, 'a.txt'), 'hello\n');
  await git(dir, ['add', 'a.txt']);
  await git(dir, ['commit', '-m', 'init']);
  await ignoreOrchDir(dir);

  const exec = async (bin) => {
    if (bin === 'codex') {
      const message = 'Your workspace is out of credits.';
      return { code: 1, stderr: '', stdout: [JSON.stringify({ type: 'error', message }), JSON.stringify({ type: 'turn.failed', error: { message } })].join('\n') };
    }
    return { code: 0, stderr: '', stdout: JSON.stringify({ result: 'No change described.', session_id: 's1', usage: {} }) };
  };
  const s = new Session({ runDir: path.join(dir, '.orch', 'run'), command: 'build', agents: ['codex', 'claude'], exec, pause: async () => {} });
  const base = await snapshot(dir);
  const outcome = await runLoop({
    root: dir,
    cfg: { maxRounds: 1, checks: [], timeoutMs: 10_000, inlineDiffChars: 10_000 },
    session: s,
    base,
    writer: 'codex',
    reader: 'claude',
    tag: 'build',
    verbs: { first: 'builds', read: 'verifies' },
    prompts: { first: () => 'test', fix: () => 'fix', verify: () => 'verify' },
  });
  assert.equal(outcome.passed, false);
  assert.match(outcome.reason, /^claude changed no files\./);
});
