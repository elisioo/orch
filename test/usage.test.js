import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { ADAPTERS, agyModelFromLog, Session } from '../src/adapters.js';
import { dashboardServer } from '../src/commands/dashboard.js';
import { defaultModels, saveConfig } from '../src/config.js';
import { readSharedUsage, readUsage } from '../src/usage.js';

async function directory(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'orch-usage-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

test('session checkpoints parallel calls and preserves them after an adapter failure', async t => {
  const runDir = await directory(t);
  const session = new Session({ runDir, command: 'review', models: { codex: 'test-model' } });
  const read = async () => JSON.parse(await fs.readFile(path.join(runDir, 'usage.json'), 'utf8'));
  assert.deepEqual((await read()).calls, []);
  t.mock.method(ADAPTERS.codex, 'run', async () => ({
    text: 'private reply', usage: { input: 11, cached: 4, output: 3 }, cost: 0.04,
  }));
  await Promise.all(['first', 'second'].map(tag => session.call('codex', { tag, prompt: 'private prompt' })));
  t.mock.method(ADAPTERS.agy, 'run', async () => { throw new Error('interrupted'); });
  await assert.rejects(session.call('agy', { tag: 'last', prompt: '' }), /interrupted/);
  const data = await read();
  assert.equal(data.command, 'review');
  assert.ok(Number.isFinite(Date.parse(data.startedAt)));
  assert.deepEqual(data.calls.map(c => c.tag), ['first', 'second', 'last']);
  assert.deepEqual(data.calls[0], {
    tag: 'first', agent: 'codex', model: 'test-model', seconds: data.calls[0].seconds,
    input: 11, cached: 4, output: 3, cost: 0.04,
  });
  assert.ok(data.calls[0].seconds >= 0);
  assert.equal(data.calls[2].cost, null);
  assert.ok(!JSON.stringify(data).includes('private'));
});

test('aggregates agents, models, runs and UTC days, counting cached input once', async t => {
  const dir = await directory(t);
  const call = { agent: 'codex', tag: 'build', model: 'a', seconds: 2, input: 10, cached: 5, output: 4, cost: null };
  for (const [id, day, calls] of [
    ['older', '01', [call, { ...call, agent: 'claude', model: 'b', cost: 0.25 }]],
    ['same-day', '01', []],
    ['newer', '02', [{ ...call, agent: 'agy', model: 'default' }, call]],
  ]) {
    await fs.mkdir(path.join(dir, id));
    await fs.writeFile(path.join(dir, id, 'usage.json'), JSON.stringify({
      command: 'build', startedAt: '2026-12-' + day + 'T03:04:05.000Z', calls,
    }));
  }
  await fs.mkdir(path.join(dir, 'legacy'));
  await fs.mkdir(path.join(dir, 'broken'));
  await fs.writeFile(path.join(dir, 'broken', 'usage.json'), '{');
  const result = await readUsage(dir);
  assert.equal(result.skipped, 1);
  assert.deepEqual(result.total, { calls: 4, tokens: 56, seconds: 8, input: 40, output: 16, cached: 20, cost: 0.25 });
  assert.deepEqual(result.agents.map(r => [r.name, r.tokens]), [['codex', 28], ['agy', 14], ['claude', 14]]);
  assert.deepEqual(result.models.map(r => [r.name, r.calls]), [['a', 2], ['agy default', 1], ['b', 1]]);
  assert.deepEqual(result.days.map(r => [r.name, r.cost]), [['2026-12-01', 0.25], ['2026-12-02', null]]);
  assert.deepEqual(result.runs.map(r => [r.id, r.tokens]), [['newer', 28], ['same-day', 0], ['older', 28]]);
});

test('loopback dashboard serves assets and empty data while keeping run files private', async t => {
  const dir = await directory(t);
  await fs.writeFile(path.join(dir, 'index.html'), '<title>Token usage</title>');
  const server = dashboardServer({ root: path.join(dir, 'missing'), home: path.join(dir, 'home'), assets: dir, setup: () => null });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port;
  assert.match(await (await fetch(url)).text(), /Token usage/);
  const data = await (await fetch(url + '/api/usage')).json();
  assert.deepEqual(data.runs, []);
  assert.equal(data.total.tokens, 0);
  assert.equal((await fetch(url + '/.orch/runs/test/reply.md')).status, 404);
  // The logo and tab icons are PNG files beside index.html; other paths stay closed.
  await fs.writeFile(path.join(dir, 'logo.png'), 'png');
  const logo = await fetch(url + '/logo.png');
  assert.equal(logo.status, 200);
  assert.equal(logo.headers.get('content-type'), 'image/png');
  assert.equal((await fetch(url + '/..%2Fsecret.png')).status, 404);
  // The Library page's pictures are bundled into assets/.
  await fs.mkdir(path.join(dir, 'assets'));
  await fs.writeFile(path.join(dir, 'assets', 'bencho-cover-a1.webp'), 'webp');
  const cover = await fetch(url + '/assets/bencho-cover-a1.webp');
  assert.equal(cover.status, 200);
  assert.equal(cover.headers.get('content-type'), 'image/webp');
});

const usageFile = (repo, calls, command = 'build') => JSON.stringify({
  command, startedAt: '2026-12-03T10:00:00.000Z', repo, calls,
});
const call = { agent: 'codex', tag: 'build', model: 'a', seconds: 2, input: 10, cached: 5, output: 4, cost: null };

test('a session with a repository also saves its usage to the shared store, tagged with that repository', async t => {
  const dir = await directory(t);
  const repo = path.join(dir, 'shop');
  const home = path.join(dir, 'home');
  const runDir = path.join(repo, '.orch', 'runs', 'run-1');
  const session = new Session({ runDir, command: 'build', repo, home });
  t.mock.method(ADAPTERS.codex, 'run', async () => ({ text: '', usage: { input: 7, cached: 2, output: 1 }, cost: null }));
  await session.call('codex', { tag: 'build', prompt: '' });
  const shared = JSON.parse(await fs.readFile(path.join(home, 'usage', 'run-1.json'), 'utf8'));
  assert.deepEqual(shared.repo, { name: 'shop', path: repo });
  assert.deepEqual(shared, JSON.parse(await fs.readFile(path.join(runDir, 'usage.json'), 'utf8')));
  assert.equal(shared.calls[0].input, 7);

  const alone = new Session({ runDir: path.join(dir, 'no-repo'), command: 'build', home: path.join(dir, 'other-home') });
  assert.equal(alone.sharedFile, null);
  await assert.rejects(fs.access(path.join(dir, 'other-home')));
});

test('the shared store adds up every project and skips records without a repository', async t => {
  const home = await directory(t);
  const usage = path.join(home, 'usage');
  await fs.mkdir(usage);
  const shop = { name: 'shop', path: '/code/shop' };
  const blog = { name: 'blog', path: '/code/blog' };
  await fs.writeFile(path.join(usage, 'a.json'), usageFile(shop, [call, call]));
  await fs.writeFile(path.join(usage, 'b.json'), usageFile(shop, [call], 'review'));
  await fs.writeFile(path.join(usage, 'c.json'), usageFile(blog, [{ ...call, agent: 'claude', cost: 0.5 }]));
  await fs.writeFile(path.join(usage, 'no-repo.json'), usageFile(undefined, [call]));
  await fs.writeFile(path.join(usage, 'notes.txt'), 'ignored');
  const result = await readSharedUsage(home);
  assert.equal(result.skipped, 1);
  assert.equal(result.total.calls, 4);
  assert.deepEqual(result.projects.map(p => [p.name, p.runs, p.calls, p.tokens, p.cost]), [
    ['shop', 2, 3, 42, null],
    ['blog', 1, 1, 14, 0.5],
  ]);
  assert.deepEqual(result.runs.map(r => r.project).sort(), ['blog', 'shop', 'shop']);
});

test('a repository view credits runs saved before usage carried a repository to that repository', async t => {
  const dir = await directory(t);
  const runs = path.join(dir, 'shop', '.orch', 'runs');
  await fs.mkdir(path.join(runs, 'old'), { recursive: true });
  await fs.writeFile(path.join(runs, 'old', 'usage.json'), usageFile(undefined, [call]));
  const result = await readUsage(runs);
  assert.deepEqual(result.projects.map(p => [p.name, p.path]), [['shop', path.join(dir, 'shop')]]);
});

test('an agy retry after a denied action is saved as two calls with their own tokens', async t => {
  const runDir = await directory(t);
  const replies = [
    { response: '', denied_actions: [{ action: 'read .env' }], conversation_id: 'c1', usage: { input_tokens: 10, cache_read_tokens: 4, output_tokens: 2 } },
    { response: 'done', conversation_id: 'c1', usage: { input_tokens: 20, cache_read_tokens: 8, output_tokens: 3 } },
  ];
  const exec = async () => ({ code: 0, stdout: JSON.stringify(replies.shift()), stderr: '' });
  const session = new Session({ runDir, command: 'design', exec });
  const result = await session.call('agy', { tag: 'design1-write', prompt: 'polish', write: true });
  assert.equal(result.text, 'done');
  const { calls } = JSON.parse(await fs.readFile(path.join(runDir, 'usage.json'), 'utf8'));
  assert.deepEqual(calls.map(c => [c.tag, c.input, c.cached, c.output]), [
    ['design1-write', 10, 4, 2],
    ['design1-write-retry', 20, 8, 3],
  ]);
});

test('the dashboard serves this repository or every project, and the agent setup', async t => {
  const dir = await directory(t);
  const root = path.join(dir, 'shop');
  const home = path.join(dir, 'home');
  await fs.mkdir(path.join(root, '.orch', 'runs', 'r1'), { recursive: true });
  await fs.writeFile(path.join(root, '.orch', 'runs', 'r1', 'usage.json'), usageFile(undefined, [call]));
  await fs.mkdir(path.join(home, 'usage'), { recursive: true });
  await fs.writeFile(path.join(home, 'usage', 'x.json'), usageFile({ name: 'blog', path: '/code/blog' }, [call, call]));
  const server = dashboardServer({ root, home, assets: dir, setup: r => ({ repo: r }) });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port;
  const get = async p => (await fetch(url + p)).json();
  assert.equal((await get('/api/usage')).total.calls, 1);
  assert.equal((await get('/api/usage?scope=all')).total.calls, 2);
  assert.equal((await fetch(url + '/api/usage?scope=../etc')).status, 400);
  const info = await get('/api/info');
  assert.equal(info.scope, 'repo');
  assert.deepEqual(info.repo, { name: 'shop', path: root });
  assert.equal(info.setup.repo, root);
});

test('dashboard settings change only what was sent and keep the rest of orch.config.json', async t => {
  const root = await directory(t);
  const file = path.join(root, 'orch.config.json');
  await fs.writeFile(file, JSON.stringify({ builder: 'codex', checks: ['npm test'], models: { agy: 'keep-me' } }));
  const result = saveConfig(root, {
    design: true, verify: true, lean: false, style: 'COSS',
    models: { codex: { light: 'small', standard: ' mid ', heavy: '' }, claude: { light: '', standard: '', heavy: '' } },
  });
  const saved = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.deepEqual(saved, {
    builder: 'codex', checks: ['npm test'], design: true, verify: 'always', lean: false, style: 'coss',
    models: { agy: 'keep-me', codex: { light: 'small', standard: 'mid' } },
  });
  assert.deepEqual(result.models.agy, { light: 'keep-me', standard: 'keep-me', heavy: 'keep-me' });
  assert.equal(result.verify, true);
  saveConfig(root, { verify: false, style: null });
  const after = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.equal(after.verify, 'auto');
  assert.equal('style' in after, false);

  for (const bad of [{ builder: 'agy' }, { design: 'yes' }, { style: 'nope' }, { models: { codex: { light: 'rm -rf' } } }, { models: { gpt: {} } }]) {
    assert.throws(() => saveConfig(root, bad), e => e.invalid === true, JSON.stringify(bad));
  }
  assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')), after);
});

test('only the dashboard page itself can write settings', async t => {
  const root = await directory(t);
  const server = dashboardServer({ root, home: root, assets: root, setup: () => ({}) });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port;
  const put = (headers, body = '{"design":true}') => fetch(url + '/api/config', { method: 'PUT', headers, body });
  assert.equal((await put({ Origin: 'https://evil.example', 'Content-Type': 'application/json' })).status, 403);
  assert.equal((await put({ Origin: url, 'Content-Type': 'text/plain' })).status, 403);
  assert.equal((await put({ 'Content-Type': 'application/json' })).status, 403);
  assert.equal((await put({ Origin: url, 'Content-Type': 'application/json' }, '{"builder":"x"}')).status, 400);
  await assert.rejects(fs.access(path.join(root, 'orch.config.json')));
  const ok = await put({ Origin: url, 'Content-Type': 'application/json' });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).config.design, true);
  const read = await (await fetch(url + '/api/config')).json();
  assert.equal(read.available, true);
  assert.equal(read.config.design, true);
  assert.ok(read.styles.some(s => s.name === 'coss'));
  assert.equal((await fetch(url + '/api/usage', { method: 'PUT' })).status, 405);

  const loose = dashboardServer({ root: null, home: root, assets: root, setup: () => ({}) });
  await new Promise(resolve => loose.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => loose.close(resolve)));
  const looseUrl = 'http://127.0.0.1:' + loose.address().port;
  const r = await fetch(looseUrl + '/api/config', { method: 'PUT', headers: { Origin: looseUrl, 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 409);
});

test('an agy call without a model is saved with the model agy says it used, read from its own log', async t => {
  const runDir = await directory(t);
  const seen = [];
  const exec = async (bin, args) => {
    seen.push(args);
    const log = args[args.indexOf('--log-file') + 1];
    await fs.writeFile(log, 'printmode.go:213] Print mode: starting (model="")\nmodel_config_manager.go:379] Propagating selected model override to backend: label="Gemini 4 Neon (Extra High)"\n');
    return { code: 0, stdout: JSON.stringify({ status: 'SUCCESS', response: 'done', usage: { input_tokens: 5, output_tokens: 1 } }), stderr: '' };
  };
  const session = new Session({ runDir, command: 'design', exec });
  await session.call('agy', { tag: 'design1-write', prompt: 'polish', write: true });
  assert.ok(seen[0].includes('--log-file'));
  assert.ok(!seen[0].includes('--model'));
  const { calls } = JSON.parse(await fs.readFile(path.join(runDir, 'usage.json'), 'utf8'));
  assert.equal(calls[0].model, 'gemini-4-neon-xhigh');

  // A model orch chose is passed to agy and saved as is, with no log needed.
  const chosen = new Session({ runDir: path.join(runDir, 'chosen'), command: 'design', models: { agy: 'gemini-4-carbon-low' }, exec: async (bin, args) => {
    seen.push(args);
    return { code: 0, stdout: JSON.stringify({ status: 'SUCCESS', response: 'ok' }), stderr: '' };
  } });
  await chosen.call('agy', { tag: 'x', prompt: 'p' });
  assert.ok(!seen[1].includes('--log-file'));
  assert.equal(chosen.calls[0].model, 'gemini-4-carbon-low');
});

test('agy\'s model labels become the ids "agy models" lists, and the newest log gives the dashboard agy\'s current model', async t => {
  assert.equal(agyModelFromLog('label="Gemini 4 Carbon (Medium)"\n'), null);
  const line = (label) => `Propagating selected model override to backend: label="${label}"\n`;
  assert.equal(agyModelFromLog(line('Gemini 4 Carbon (Medium)')), 'gemini-4-carbon-medium');
  assert.equal(agyModelFromLog(line('Gemini Helium (Extra High)') + line('Gemini 3.8 Flash (Low)')), 'gemini-3.8-flash-low');
  assert.equal(agyModelFromLog('nothing here'), null);

  const dir = await directory(t);
  await fs.writeFile(path.join(dir, 'cli-20261218_010000.log'), line('Gemini 4 Hydrogen (High)'));
  await fs.writeFile(path.join(dir, 'cli-20261219_010000.log'), line('Gemini 4 Neon (Low)'));
  await fs.writeFile(path.join(dir, 'cli-20261219_020000.log'), 'no model chosen in this one');
  assert.deepEqual(defaultModels(path.join(dir, 'no-codex'), dir).agy, { light: 'gemini-4-neon-low', standard: 'gemini-4-neon-low', heavy: 'gemini-4-neon-low' });
  assert.equal(defaultModels(path.join(dir, 'no-codex'), path.join(dir, 'missing')).agy.light, null);
});
