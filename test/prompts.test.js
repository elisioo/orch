import assert from 'node:assert/strict';
import test from 'node:test';
import { isUiFile, loadGuide } from '../src/design.js';
import { skipVerifyReason } from '../src/commands/build.js';
import { termsOf } from '../src/context.js';
import { isSensitivePath, scanText } from '../src/guard.js';

test('agent review is skipped only for small, tested, low-risk changes', () => {
  const cfg = { verify: 'auto', checks: ['npm test'], verifyOverLines: 120 };
  const patch = '+++ b/src/cart.js\n+a\n-b\n context';
  const small = { patch, files: ['src/cart.js', 'src/cart.test.js'] };
  assert.match(skipVerifyReason(cfg, small), /2 changed lines/);
  assert.equal(skipVerifyReason({ ...cfg, verify: 'always' }, small), null);
  assert.equal(skipVerifyReason({ ...cfg, checks: [] }, small), null);
  assert.equal(skipVerifyReason(cfg, { patch, files: ['src/cart.js'] }), null, 'no test touched');
  assert.equal(skipVerifyReason(cfg, { patch, files: ['src/auth/login.js', 'src/auth/login.test.js'] }), null, 'risky path');
  assert.equal(skipVerifyReason(cfg, { patch: '+x\n'.repeat(200), files: small.files }), null, 'too large');
});

test('task terms prefer identifiers and drop filler words', () => {
  const terms = termsOf('Add an optional discount code to cartTotal and update the README');
  assert.equal(terms[0], 'cartTotal');
  assert.ok(terms.includes('discount'));
  assert.ok(!terms.includes('optional') && !terms.includes('update'));
});
import { buildPrompt, describeChange, parseVerdict } from '../src/prompts.js';

test('builder prompt preserves the user request verbatim', () => {
  const task = 'test this is a test';
  assert.ok(buildPrompt(task, []).includes(`\n<<<\n${task}\n>>>\n`));
});

test('sensitive paths are recognised, examples are not', () => {
  for (const f of ['.env', 'apps/web/.env.local', 'certs/server.pem', 'id_rsa', 'config/service-account-prod.json', 'infra/terraform.tfstate']) assert.equal(isSensitivePath(f), true, f);
  for (const f of ['.env.example', 'src/env.js', 'docs/keys.md', 'package.json']) assert.equal(isSensitivePath(f), false, f);
});

test('secret scan finds keys, skips placeholders and allowed lines', () => {
  // Values are assembled here so this file never contains a key-shaped string itself.
  const aws = `AKIA${'B'.repeat(16)}`;
  const quoted = (v) => `const apiKey = "${v}";`;
  assert.deepEqual(scanText(`a\nconst k = "${aws}";`), [{ line: 2, kind: 'AWS access key' }]);
  assert.equal(scanText(quoted('q8Zt3LmN0pRs7VwX')).length, 1);
  assert.equal(scanText(quoted('your-api-key-here')).length, 0);
  assert.equal(scanText('const apiKey = process.env.API_KEY;').length, 0);
  assert.equal(scanText(`const k = "${aws}"; // orch:allow-secret`).length, 0);
});

test('interface files are recognised, tests and logic are not', () => {
  for (const f of ['app/page.tsx', 'src/Button.jsx', 'styles/main.css', 'index.html', 'App.vue']) assert.equal(isUiFile(f), true, f);
  for (const f of ['src/cart.js', 'api/route.ts', 'src/Button.test.tsx', 'README.md']) assert.equal(isUiFile(f), false, f);
});

test('the design guide includes shadcn, the references, and no shortened links', () => {
  const guide = loadGuide(import.meta.dirname);
  assert.match(guide, /ui\.shadcn\.com/);
  assert.match(guide, /EvilCharts/);
  assert.doesNotMatch(guide, /lnkd\.in/);
});

const fence = (obj) => `Looked at it.\n\`\`\`json\n${JSON.stringify(obj)}\n\`\`\``;

test('pass with only minor issues has no blockers', () => {
  const v = parseVerdict(fence({ verdict: 'pass', issues: [{ severity: 'minor', problem: 'naming' }] }));
  assert.equal(v.blockers.length, 0);
  assert.equal(v.issues.length, 1);
});

test('blocker issues are separated from minor ones', () => {
  const v = parseVerdict(fence({ verdict: 'fail', issues: [{ severity: 'blocker', problem: 'bug' }, { severity: 'minor', problem: 'nit' }] }));
  assert.deepEqual(v.blockers.map((i) => i.problem), ['bug']);
});

test('fail without a named blocker still blocks', () => {
  assert.equal(parseVerdict(fence({ verdict: 'fail', issues: [] })).blockers.length, 1);
  assert.equal(parseVerdict(fence({ verdict: 'fail', issues: [{ severity: 'minor', problem: 'x' }] })).blockers.length, 1);
});

test('the last verdict wins and unfenced JSON is accepted', () => {
  const text = `${fence({ verdict: 'fail', issues: [{ problem: 'old' }] })}\nOn reflection:\n{"verdict":"pass","issues":[]}`;
  assert.equal(parseVerdict(text).blockers.length, 0);
});

test('no verdict gives null', () => {
  assert.equal(parseVerdict('Looks fine to me.'), null);
  assert.equal(parseVerdict('```json\n{"verdict":"maybe"}\n```'), null);
});

test('large diffs are passed by path, small ones inline', () => {
  const d = { stat: 'a.js | 2 +-', patch: 'x'.repeat(50) };
  assert.match(describeChange(d, 'p.diff', 100), /```diff/);
  assert.match(describeChange(d, 'p.diff', 10), /Read it from p\.diff/);
});
