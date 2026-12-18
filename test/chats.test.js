import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { ADAPTERS, Session } from '../src/adapters.js';
import { Chats, progress } from '../src/chats.js';
import { stageOutcome } from '../src/loop.js';
import { dashboardServer } from '../src/commands/dashboard.js';
import { run } from '../src/proc.js';
import { addProject, pickFolder, savedProjects } from '../src/projects.js';

async function directory(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'orch-chats-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

// A stand-in for spawn: records what it was asked to start and lets the test write output and end the process.
function fakeSpawn() {
  const started = [];
  const start = (file, args, opts) => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.finish = async (code) => {
      child.stdout.end();
      child.stderr.end();
      await new Promise((r) => setImmediate(r));
      child.emit('close', code);
    };
    started.push({ file, args, opts, child });
    return child;
  };
  return { start, started };
}

const tick = () => new Promise((r) => setTimeout(r, 10));

test('a run started from a chat tags its usage with that chat turn', async (t) => {
  const dir = await directory(t);
  const repo = path.join(dir, 'shop');
  const home = path.join(dir, 'home');
  t.after(() => delete process.env.ORCH_CHAT_ID);
  process.env.ORCH_CHAT_ID = 'abc-t1';
  const session = new Session({ runDir: path.join(repo, '.orch', 'runs', 'run-1'), command: 'build', repo, home });
  t.mock.method(ADAPTERS.codex, 'run', async () => ({ text: '', usage: { input: 5, cached: 0, output: 1 }, cost: null }));
  await session.call('codex', { tag: 'build', prompt: '' });
  const shared = JSON.parse(await fs.readFile(path.join(home, 'usage', 'run-1.json'), 'utf8'));
  assert.equal(shared.chat, 'abc-t1');

  process.env.ORCH_CHAT_ID = '../../etc';
  assert.equal(new Session({ runDir: path.join(dir, 'r2'), command: 'build' }).chat, null);
});

test('a chat starts orch in the chosen project, keeps its progress and report, and saves the result', async (t) => {
  const dir = await directory(t);
  const home = path.join(dir, 'home');
  const shop = path.join(dir, 'shop');
  const { start, started } = fakeSpawn();
  const chats = new Chats({ home, projects: async () => [{ name: 'shop', path: shop }], orch: '/orch.js', start, kill: () => {} });

  await assert.rejects(chats.send({ project: path.join(dir, 'elsewhere'), command: 'build', prompt: 'x' }), /Choose a project/);
  await assert.rejects(chats.send({ project: shop, command: 'rm', prompt: 'x' }), /Choose one of/);
  await assert.rejects(chats.send({ project: shop, command: 'build', prompt: '  ' }), /needs a task/);
  await assert.rejects(chats.send({ project: shop, command: 'build', prompt: 'x', options: { verifier: 'codex' } }), /no "verifier" option/);
  await assert.rejects(chats.send({ project: shop, command: 'build', prompt: 'x', options: { files: ['../secret'] } }), /inside the project/);
  assert.equal(started.length, 0);

  const chat = await chats.send({ project: shop, command: 'build', prompt: 'Add a footer', options: { tier: 'light', files: ['a.js', 'b.js'] } });
  assert.equal(started.length, 1);
  const [{ file, args, opts, child }] = started;
  assert.equal(file, process.execPath);
  assert.deepEqual(args, ['/orch.js', 'build', 'Add a footer', '--tier', 'light', '--files', 'a.js,b.js']);
  assert.equal(opts.cwd, shop);
  assert.equal(opts.env.ORCH_CHAT_ID, `${chat.id}-t1`);
  assert.equal(chats.list()[0].running, true);
  await assert.rejects(chats.send({ project: shop, command: 'review' }), /already going in shop/);

  child.stderr.write('build round 1: codex writes\n   pass  npm test\n');
  child.stdout.write('Result: passed\n');
  await child.finish(0);
  const saved = await chats.view(chat.id, {});
  assert.equal(saved.running, false);
  assert.equal(saved.turns[0].status, 'passed');
  assert.equal(saved.turns[0].report, 'Result: passed');
  assert.deepEqual(saved.turns[0].log, ['build round 1: codex writes', '   pass  npm test']);
  assert.equal(saved.turns[0].at.length, 2, 'each line keeps when it arrived');
  assert.ok(saved.turns[0].at.every((ms) => Number.isFinite(ms) && ms >= 0));
  assert.equal(saved.turns[0].progress[0].steps[0].title, 'npm test');

  // The next prompt in the same chat is a second turn with its own tag; a stopped run is saved as stopped.
  await chats.send({ chatId: chat.id, project: shop, command: 'review' });
  assert.deepEqual(started[1].args, ['/orch.js', 'review']);
  assert.equal(started[1].opts.env.ORCH_CHAT_ID, `${chat.id}-t2`);
  chats.stop(chat.id);
  await started[1].child.finish(1);
  assert.equal((await chats.view(chat.id, {})).turns[1].status, 'stopped');
  assert.throws(() => chats.stop(chat.id), /Nothing is running/);
  await assert.rejects(chats.send({ chatId: chat.id, project: path.join(dir, 'other'), command: 'review' }), /Choose a project/);
  assert.throws(() => chats.read('../x'), /Unknown chat/);
});

test('a chat adds up the tokens its own runs used and saved, and shows what each run did and what to do next', async (t) => {
  const home = await directory(t);
  const { start, started } = fakeSpawn();
  const shop = path.join(home, 'shop');
  const chats = new Chats({ home, projects: async () => [{ name: 'shop', path: shop }], orch: '/orch.js', start, kill: () => {} });
  const chat = await chats.send({ project: shop, command: 'build', prompt: 'x' });
  await fs.mkdir(path.join(home, 'usage'), { recursive: true });
  const call = { agent: 'codex', model: 'default', tag: 'build', seconds: 1, input: 72_000, cached: 64_800, output: 300, cost: null };
  const outcome = { done: 'Build passed in 1 round, changing 1 file.', next: 'Look over the changes with "git diff", try them out, then commit.' };
  const record = (chatTag, extra) => JSON.stringify({ command: 'build', startedAt: new Date().toISOString(), repo: { name: 'shop', path: shop }, chat: chatTag, calls: [call], ...extra });
  await fs.writeFile(path.join(home, 'usage', 'mine.json'), record(`${chat.id}-t1`, { outcome }));
  await fs.writeFile(path.join(home, 'usage', 'other.json'), record('someone-else-t1'));

  // While it runs: tokens so far, and no outcome yet.
  let view = await chats.view(chat.id);
  assert.deepEqual(view.usage, { calls: 1, input: 72_000, cached: 64_800, output: 300, tokens: 72_300, saved: 64_800, fresh: 7_500 });
  assert.equal(view.turns[0].outcome, undefined);

  await started[0].child.finish(0);
  view = await chats.view(chat.id);
  assert.deepEqual(view.turns[0].outcome, outcome);

  // A run that saved no outcome still gets one from how it ended.
  await chats.send({ chatId: chat.id, project: shop, command: 'review' });
  started[1].child.stderr.write('reviewing 2 file(s)\n   codex failed: timed out\n');
  await started[1].child.finish(2);
  view = await chats.view(chat.id);
  assert.match(view.turns[1].outcome.done, /ended with an error: codex failed: timed out/);
  assert.match(view.turns[1].outcome.next, /run it again/);
});

test('a finished run names what it did and the next step, from its stages', () => {
  const pass = { passed: true, round: 1, summary: 'Added a footer.', files: ['a.js'], minor: [] };
  assert.deepEqual(stageOutcome([{ name: 'Build', outcome: pass }]), {
    done: 'Build passed in 1 round, changing 1 file. Added a footer.',
    next: 'Look over the changes with "git diff", try them out, then commit.',
  });
  const notes = { ...pass, round: 2, files: ['a.js', 'b.css'], minor: ['spacing'] };
  const both = stageOutcome([{ name: 'Build', outcome: pass }, { name: 'Design', outcome: notes }], 'Earlier.');
  assert.match(both.done, /^Earlier\. Build passed in 1 round, Design passed in 2 rounds, changing 2 files\./);
  assert.match(both.next, /non-blocking notes/);
  const failed = stageOutcome([{ name: 'Build', outcome: { passed: false, reason: 'checks still fail after 3 rounds' } }]);
  assert.equal(failed.done, 'Build did not pass: checks still fail after 3 rounds');
  assert.match(failed.next, /still in your working tree/);
  const none = { done: 'Nothing found.', next: 'Nothing to do.' };
  assert.equal(stageOutcome([], 'x', none), none);
});

test('a session saves its outcome with its usage, where the chat finds it', async (t) => {
  const runDir = await directory(t);
  const session = new Session({ runDir, command: 'review' });
  session.finishWith({ done: 'Reviewed 2 changed files: no blocking problems.', next: 'Commit when you are happy with the change.' });
  const saved = JSON.parse(await fs.readFile(path.join(runDir, 'usage.json'), 'utf8'));
  assert.equal(saved.outcome.next, 'Commit when you are happy with the change.');
});

test('progress lines become groups of steps, with failed checks and the running step marked', () => {
  const groups = progress(['builder: codex', '', 'build round 1: codex writes', '   checks:', '   pass  npm test', '   FAIL  npm run lint', '   2 blocking issue(s) found', 'build round 2: codex fixes', '   claude reviews'], true);
  assert.deepEqual(groups.map((g) => [g.title, g.status]), [['builder: codex', 'done'], ['build round 1: codex writes', 'error'], ['build round 2: codex fixes', 'running']]);
  assert.deepEqual(groups[1].steps.map((s) => [s.title, s.status]), [['npm test', 'done'], ['npm run lint', 'error'], ['2 blocking issue(s) found', 'error']]);
  assert.equal(groups[2].steps[0].status, 'running');
  assert.equal(progress(['build round 1: codex writes', '   0 blocking issue(s) found'], false)[0].status, 'done');
});

test('only the dashboard page can start or stop a run, and only in a known project', async (t) => {
  const dir = await directory(t);
  const shop = path.join(dir, 'shop');
  const { start, started } = fakeSpawn();
  const chats = new Chats({ home: dir, projects: async () => [{ name: 'shop', path: shop }], orch: '/orch.js', start, kill: () => {} });
  const server = dashboardServer({ root: shop, home: dir, assets: dir, setup: () => ({}), chats });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port;
  const post = (p, headers, body) => fetch(url + p, { method: 'POST', headers, body: JSON.stringify(body) });
  const page = { Origin: url, 'Content-Type': 'application/json' };

  assert.equal((await post('/api/chats', { Origin: 'https://evil.example', 'Content-Type': 'application/json' }, { project: shop, command: 'secure' })).status, 403);
  assert.equal((await post('/api/chats', { 'Content-Type': 'application/json' }, { project: shop, command: 'secure' })).status, 403);
  assert.equal((await post('/api/chats', page, { project: '/etc', command: 'secure' })).status, 400);
  assert.equal(started.length, 0);

  const made = await post('/api/chats', page, { project: shop, command: 'secure' });
  assert.equal(made.status, 201);
  const { id } = await made.json();
  const list = await (await fetch(url + '/api/chats')).json();
  assert.deepEqual(list.projects, [{ name: 'shop', path: shop }]);
  assert.equal(list.chats[0].id, id);
  assert.equal((await post(`/api/chats/${id}/stop`, { Origin: 'https://evil.example', 'Content-Type': 'application/json' }, {})).status, 403);
  assert.equal((await post(`/api/chats/${id}/stop`, page, {})).status, 200);
  await started[0].child.finish(1);
  assert.equal((await (await fetch(`${url}/api/chats/${id}`)).json()).turns[0].status, 'stopped');
  assert.equal((await fetch(`${url}/api/chats/nope`)).status, 404);
  assert.equal((await fetch(`${url}/api/chats`, { method: 'DELETE' })).status, 405);
});

test('a folder chosen in the dialog adds its repository as a project; a folder outside git is refused', async (t) => {
  const dir = await directory(t);
  const home = path.join(dir, 'home');
  const shop = path.join(dir, 'shop');
  await fs.mkdir(path.join(shop, 'src'), { recursive: true });
  assert.equal((await run('git', ['init', '-q'], { cwd: shop })).code, 0);
  const plain = path.join(dir, 'plain');
  await fs.mkdir(plain);

  // Choosing a folder inside the repository adds the repository itself, once.
  const added = await addProject(path.join(shop, 'src'), home);
  assert.equal(added.name, 'shop');
  await addProject(shop, home);
  assert.equal(savedProjects(home).length, 1);
  await assert.rejects(addProject(plain, home), /not inside a git repository/);

  assert.equal(await pickFolder('win32', async () => ({ code: 0, stdout: '', stderr: '' })), null);
  // Windows: the Explorer-style picker, owned by the browser window so it opens on top of it.
  // The old Browse For Folder tree opened slowly and could land behind the browser.
  let script = '';
  assert.equal(await pickFolder('win32', async (cmd, args) => ((script = args.at(-1)), { code: 0, stdout: 'D:\\shop\\', stderr: '' })), 'D:\\shop');
  assert.match(script, /IFileOpenDialog/);
  assert.match(script, /Show\(GetForegroundWindow\(\)\)/);
  assert.doesNotMatch(script, /FolderBrowserDialog/);
  assert.equal(await pickFolder('darwin', async () => ({ code: 0, stdout: '/Users/me/shop/\n', stderr: '' })), '/Users/me/shop');
  await assert.rejects(pickFolder('linux', async () => ({ code: 127, stdout: '', stderr: '' })), /zenity is not available/);
  await assert.rejects(pickFolder('aix'), /no folder dialog/);

  const picks = [plain, shop, null];
  const server = dashboardServer({ root: null, home, assets: dir, setup: () => ({}), pick: async () => picks.shift() });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port;
  const post = (headers) => fetch(url + '/api/projects/pick', { method: 'POST', headers, body: '{}' });
  assert.equal((await post({ Origin: 'https://evil.example', 'Content-Type': 'application/json' })).status, 403);
  const page = { Origin: url, 'Content-Type': 'application/json' };
  assert.equal((await post(page)).status, 400);
  const ok = await (await post(page)).json();
  assert.equal(ok.project.name, 'shop');
  assert.ok(ok.projects.some((p) => p.name === 'shop'));
  assert.deepEqual(await (await post(page)).json(), { project: null });
  assert.ok((await (await fetch(url + '/api/chats')).json()).projects.some((p) => p.name === 'shop'));
});
