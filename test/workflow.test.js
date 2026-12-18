import assert from 'node:assert/strict';
import test from 'node:test';
import { workflow } from '../src/chats.js';

const states = (w) => Object.fromEntries(w.nodes.map((n) => [n.id, n.state]));

test('a running build shows the step it is on, and a failed check sends the next round back to the builder', () => {
  const log = [
    'guard: added 3 sensitive-file patterns to .gitignore',
    'context: handed the builder 2 file(s) up front: a.js  b.js',
    'build round 1: codex (gpt-6.2-sol) builds',
    '   2 file(s) changed in total',
    '   checks:',
    '   FAIL  npm test',
  ];
  const failed = workflow('build', log, 'running');
  assert.deepEqual(states(failed), { task: 'done', files: 'done', write: 'active', checks: 'error', read: 'idle', result: 'idle' });
  assert.equal(failed.now, 'Builder: getting ready to fix it');
  assert.match(failed.nodes.find((n) => n.id === 'checks').detail, /failed: npm test, back to the builder/);

  const fixing = workflow('build', [...log, 'build round 2: codex (gpt-6.2-sol) fixes'], 'running');
  assert.equal(states(fixing).write, 'active');
  assert.equal(states(fixing).checks, 'idle');
  assert.equal(fixing.loops, 1);
  assert.deepEqual(fixing.backFrom, ['checks']);
  assert.equal(fixing.nodes.find((n) => n.id === 'write').agent, 'codex');
  assert.equal(fixing.now, 'Builder: Round 2: codex (gpt-6.2-sol) fixes');

  const reviewing = workflow('build', [...log, 'build round 2: codex (gpt-6.2-sol) fixes', '   1 file(s) changed in total', '   checks:', '   pass  npm test', '   claude (sonnet) reviews'], 'running');
  assert.equal(reviewing.nodes.find((n) => n.id === 'read').agent, 'claude');
  assert.deepEqual(states(reviewing), { task: 'done', files: 'done', write: 'done', checks: 'done', read: 'active', result: 'idle' });
});

test('a blocking review sends the build back to the builder before it can pass', () => {
  const log = [
    'build round 1: codex builds',
    '   1 file(s) changed in total',
    '   checks:',
    '   pass  npm test',
    '   claude (sonnet) reviews',
    '   1 blocking issue(s) found',
  ];
  const blocked = workflow('build', log, 'running');
  assert.deepEqual(states(blocked), { task: 'done', files: 'done', write: 'active', checks: 'done', read: 'error', result: 'idle' });

  const passed = workflow('build', [
    ...log,
    'build round 2: codex fixes',
    '   1 file(s) changed in total',
    '   checks:',
    '   pass  npm test',
    '   claude (sonnet) reviews',
  ], 'passed');
  assert.deepEqual(passed.backFrom, ['read']);
  assert.deepEqual(states(passed), { task: 'done', files: 'done', write: 'done', checks: 'done', read: 'done', result: 'done' });
});

test('a finished build marks a skipped review as skipped and the result by how the run ended', () => {
  const log = ['build round 1: codex builds', '   1 file(s) changed in total', '   checks:', '   pass  npm test', '   agent review skipped: 7 changed lines'];
  const passed = workflow('build', log, 'passed');
  assert.deepEqual(states(passed), { task: 'done', files: 'done', write: 'done', checks: 'done', read: 'skipped', result: 'done' });
  assert.equal(passed.nodes.find((n) => n.id === 'files').detail, 'none needed');
  assert.equal(states(workflow('build', log.slice(0, 1), 'stopped')).result, 'skipped');
  assert.equal(states(workflow('build', log.slice(0, 1), 'error')).write, 'error');
});

test('review shows one reviewer per area, and secure shows its guard, dependency and audit steps', () => {
  const review = workflow('review', ['reviewing 3 file(s) against the last commit', '   correctness: codex', '   security: claude (opus)', '   correctness done (20s)'], 'running');
  assert.deepEqual(states(review), { task: 'done', diff: 'done', 'lens-correctness': 'done', 'lens-security': 'active', result: 'idle' });

  const secure = workflow('secure', ['guard: checking .gitignore, tracked files and secrets (no agent)', '   clean', 'dependencies: npm audit (no agent)', '   nothing reported, or not an npm project', 'audit: claude (opus) looks for loopholes', '   1 exploitable, 0 hardening', 'secure round 1: codex fixes the findings'], 'running');
  assert.deepEqual(states(secure), { task: 'done', guard: 'done', deps: 'done', audit: 'error', write: 'active', checks: 'idle', read: 'idle', result: 'idle' });
  assert.equal(secure.nodes.find((n) => n.id === 'guard').detail, 'clean');
  assert.equal(secure.nodes.find((n) => n.id === 'read').title, 'Re-audit');
});

test('each step keeps its own lines and how long it took', () => {
  const log = ['builder: codex', 'build round 1: codex (gpt-6.2-sol) builds', '   1 file(s) changed in total', '   checks:', '   FAIL  npm test', 'build round 2: codex (gpt-6.2-sol) fixes', '   1 file(s) changed in total', '   checks:', '   pass  npm test'];
  const at = [0, 100, 4100, 4200, 6200, 6300, 9300, 9400, 10400];
  const wf = workflow('build', log, 'running', { at, end: 12000 });
  const step = (id) => wf.nodes.find((n) => n.id === id);
  assert.deepEqual(step('task').lines, ['builder: codex']);
  assert.deepEqual(step('write').lines, ['build round 1: codex (gpt-6.2-sol) builds', '1 file(s) changed in total', 'build round 2: codex (gpt-6.2-sol) fixes', '1 file(s) changed in total']);
  assert.deepEqual(step('checks').lines, ['checks:', 'FAIL  npm test', 'checks:', 'pass  npm test']);
  assert.equal(step('write').spent, 4000 + 3000, 'both rounds count, the time between them does not');
  assert.equal(step('write').since, null);
  assert.equal(step('checks').state, 'active');
  assert.equal(step('checks').spent, 2000, 'the failed check of round 1');
  assert.equal(step('checks').since, 9400, 'still working since round 2 began its checks');
  assert.equal(wf.elapsed, 12000);
  assert.equal(wf.timed, true);
  assert.equal(workflow('build', log, 'running').timed, false, 'old runs without times show no durations');
});

test('a step handed to another agent shows the agent that took it', () => {
  const flow = workflow('build', [
    'build round 1: codex (gpt-6.2-sol) builds',
    '   note: codex has reached its usage limit, so claude takes over this job',
  ], 'running');
  const write = flow.nodes.find((n) => n.id === 'write');
  assert.equal(write.agent, 'claude');
  assert.equal(write.detail, 'Round 1: claude builds');
  assert.equal(write.state, 'active');
  assert.match(write.lines.at(-1), /usage limit, so claude takes over/);
});

test('the build write step shows agy after codex reaches its usage limit', () => {
  const flow = workflow('build', [
    'build round 1: codex (gpt-6.2-sol) builds',
    '   note: codex has reached its usage limit, so agy takes over this job',
  ], 'running');
  const write = flow.nodes.find((n) => n.id === 'write');
  assert.equal(write.agent, 'agy');
  assert.equal(write.detail, 'Round 1: agy builds');
});
