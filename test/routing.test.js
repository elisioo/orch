import assert from 'node:assert/strict';
import test from 'node:test';
import { claudeArgs } from '../src/adapters.js';
import { escalate, lensTier, readTier, resolve, reviewTier, writeTier } from '../src/routing.js';

test('claude gets a model and effort per tier unless the config says otherwise', () => {
  assert.equal(resolve('models', 'claude', 'light'), 'haiku');
  assert.equal(resolve('models', 'claude', 'standard'), 'sonnet');
  assert.equal(resolve('models', 'claude', 'heavy'), 'opus');
  assert.equal(resolve('effort', 'claude', 'light'), 'low');
  assert.equal(resolve('models', 'claude', 'light', 'sonnet'), 'sonnet', 'one name covers every tier');
  assert.equal(resolve('models', 'claude', 'heavy', { heavy: 'sonnet' }), 'sonnet');
  assert.equal(resolve('models', 'claude', 'light', { heavy: 'sonnet' }), 'haiku', 'unset tiers keep the default');
  assert.equal(resolve('models', 'codex', 'light'), null, 'other agents keep their own default');
  assert.equal(resolve('effort', 'codex', 'light', { light: 'low' }), 'low');
});

test('the writer starts on the small model only for small, low-risk wording jobs', () => {
  assert.equal(writeTier('fix the typo in the README', ['README.md']), 'light');
  assert.equal(writeTier('rename getUser to fetchUser', ['src/user.js']), 'light');
  assert.equal(writeTier('fix the typo on the login page', ['src/pages/login.tsx']), 'standard', 'risky path');
  assert.equal(writeTier('add discount codes to the cart', ['src/cart.js']), 'standard');
  assert.equal(writeTier(`update the docs ${'and more '.repeat(40)}`, []), 'standard', 'long task');
});

test('reviews use the big model for risky or very large changes', () => {
  const small = { patch: '+a\n-b', files: ['src/cart.js'] };
  const risky = { patch: '+a', files: ['src/auth/session.js'] };
  assert.equal(readTier(small), 'standard');
  assert.equal(readTier(risky), 'heavy');
  assert.equal(readTier({ patch: '+x\n'.repeat(401), files: ['src/cart.js'] }), 'heavy');
  assert.equal(lensTier('simplicity', risky), 'light');
  assert.equal(lensTier('security', risky), 'heavy');
  assert.equal(lensTier('correctness', small), 'standard');
});

test('the writer moves up a tier on a reviewer blocker or a second failed check run', () => {
  assert.equal(escalate('light', 'checks', 1), 'light');
  assert.equal(escalate('light', 'checks', 2), 'standard');
  assert.equal(escalate('standard', 'reader', 0), 'heavy');
  assert.equal(escalate('heavy', 'reader', 0), 'heavy');
});

test('lean claude calls load only the file tools the role needs', () => {
  const read = claudeArgs({ write: false, model: 'haiku', effort: 'low' });
  assert.deepEqual(read.slice(read.indexOf('--tools'), read.indexOf('--tools') + 2), ['--tools', 'Read,Glob,Grep']);
  assert.ok(read.includes('--strict-mcp-config') && read.includes('--disable-slash-commands'));
  assert.deepEqual(read.slice(-4), ['--model', 'haiku', '--effort', 'low']);
  assert.equal(read[read.indexOf('--permission-mode') + 1], 'plan');
  const write = claudeArgs({ write: true, sessionId: 'abc-123' });
  assert.ok(write[write.indexOf('--tools') + 1].includes('Edit'));
  assert.deepEqual(write.slice(-2), ['--resume', 'abc-123']);
  assert.ok(!claudeArgs({ write: true, lean: false }).includes('--tools'));
  assert.throws(() => claudeArgs({ write: true, model: 'x; rm -rf' }), /Invalid model/);
});

test('one agent reviewing its own work gets a bigger model than the one that wrote it', () => {
  assert.equal(reviewTier('standard', 'standard', true), 'heavy');
  assert.equal(reviewTier('standard', 'light', true), 'standard', 'already above the writer');
  assert.equal(reviewTier('heavy', 'heavy', true), 'heavy', 'nothing above heavy');
  assert.equal(reviewTier('standard', 'standard', false), 'standard', 'a different agent is already a second opinion');
});
