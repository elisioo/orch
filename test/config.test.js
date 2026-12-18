import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { editableConfig, loadConfig, saveConfig } from '../src/config.js';

function repoWith(config) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orch-config-'));
  if (config) fs.writeFileSync(path.join(root, 'orch.config.json'), JSON.stringify(config));
  return root;
}

test('with one agent installed, it does every job', () => {
  const cfg = loadConfig(repoWith(null), {}, ['codex']);
  for (const role of ['builder', 'verifier', 'designer', 'critic', 'auditor']) assert.equal(cfg[role], 'codex', role);
  assert.deepEqual(cfg.reviewers.map((r) => r.agent), ['codex', 'codex', 'codex']);
  assert.equal(cfg.sameModel, true);
  assert.deepEqual(cfg.notes, []);
});

test('a saved agent that is not installed hands its job to one that is, with a note', () => {
  const root = repoWith({ builder: 'codex', verifier: 'claude', designer: 'agy', critic: 'codex', reviewers: ['correctness', { lens: 'security', agent: 'claude' }] });
  const cfg = loadConfig(root, {}, ['codex']);
  assert.equal(cfg.builder, 'codex');
  assert.equal(cfg.verifier, 'codex');
  assert.equal(cfg.designer, 'codex');
  assert.deepEqual(cfg.reviewers.map((r) => r.agent), ['codex', 'codex']);
  assert.deepEqual(cfg.notes, [
    'verifier: claude is not installed here, so codex does this job',
    'designer: agy is not installed here, so codex does this job',
    'security reviewer: claude is not installed here, so codex does this job',
  ]);
});

test('an agent asked for by flag must be installed', () => {
  assert.throws(() => loadConfig(repoWith(null), { builder: 'claude' }, ['codex']), /Agent "claude" is not installed/);
  assert.throws(() => loadConfig(repoWith(null), {}, []), /No agent CLI found/);
});

test('a repository can select one agent for every role and later expand the pool', () => {
  const have = ['codex', 'claude', 'agy'];
  const root = repoWith({ builder: 'agy', reviewers: [{ lens: 'security', agent: 'agy' }, 'simplicity'] });
  assert.equal(editableConfig(root).agents, null);
  saveConfig(root, { agents: ['claude'] });
  assert.deepEqual(editableConfig(root).agents, ['claude']);
  const solo = loadConfig(root, {}, have);
  assert.deepEqual(solo.agents, ['claude']);
  for (const role of ['builder', 'verifier', 'designer', 'critic', 'auditor']) assert.equal(solo[role], 'claude');
  assert.deepEqual(solo.reviewers.map((r) => r.agent), ['claude', 'claude']);
  assert.throws(() => loadConfig(root, { builder: 'agy' }, have), /not selected/);
  assert.throws(() => loadConfig(root, {}, ['codex']), /No selected agent is installed/);
  for (const agents of [[], ['unknown']]) assert.throws(() => saveConfig(root, { agents }), /supported agent/);
  assert.deepEqual(editableConfig(root).agents, ['claude']);
  saveConfig(root, { agents: ['codex', 'agy'] });
  const team = loadConfig(root, {}, have);
  assert.deepEqual(team.agents, ['codex', 'agy']);
  assert.equal(team.builder, 'agy');
  assert.equal(team.verifier, 'codex');
  assert.deepEqual(team.reviewers.map((r) => r.agent), ['agy', 'agy']);
});
