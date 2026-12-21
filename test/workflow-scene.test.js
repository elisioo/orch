import assert from 'node:assert/strict';
import test from 'node:test';
import { workflow } from '../src/chats.js';
import { sceneOf } from '../dashboard/src/workflow-scene.js';

const scenes = (command, log, status) => Object.fromEntries(workflow(command, log, status).nodes.map((n) => [n.id, sceneOf(n, command)]));

test('each build step gets a picture of what it is doing, from the lines it printed', () => {
  const s = scenes('build', [
    'context: handed the builder 4 file(s) up front: a.js  b.js  c.js  d.js',
    'build round 1: codex builds',
    '   2 file(s) changed in total',
    '   checks:',
    '   FAIL  npm test',
    'build round 2: codex fixes',
    '   1 file(s) changed in total',
    '   checks:',
    '   pass  npm test',
    '   pass  npm run lint',
    '   claude (sonnet) reviews',
    '   1 blocking issue(s) found',
  ], 'running');
  assert.deepEqual(s.task, { type: 'prompt', text: 'orch build' });
  assert.deepEqual(s.files, { type: 'files', files: ['a.js', 'b.js'], more: 2, count: 4 });
  assert.deepEqual(s.write, { type: 'code', caption: '1 file changed' }, 'the latest round, not the first');
  assert.deepEqual(s.checks.items, [{ name: 'npm test', ok: true }, { name: 'npm run lint', ok: true }], 'a fixed check is no longer shown failed');
  assert.equal(s.read.type, 'review');
  assert.equal(s.read.issues, 1);
  assert.equal(s.read.caption, '1 issue');
  assert.equal(s.result.type, 'result');
});

test('the designer draws on a canvas and its critic reviews the canvas', () => {
  const s = scenes('design', ['build round 1: claude designs'], 'running');
  assert.equal(s.write.type, 'canvas');
  assert.equal(s.read.over, 'canvas');
  assert.equal(s.write.caption, null);
});

test('secure shows a shield, packages, and an audit with its exploitable count', () => {
  const s = scenes('secure', ['guard: checking', '   clean', 'dependencies: npm audit', '   nothing reported', 'audit: claude (opus) looks for loopholes', '   0 exploitable, 2 hardening'], 'passed');
  assert.equal(s.guard.type, 'shield');
  assert.equal(s.deps.type, 'packages');
  assert.equal(s.audit.issues, 0);
  assert.equal(s.audit.caption, 'no issues');
});
