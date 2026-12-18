import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADAPTERS } from './adapters.js';
import { killTree } from './proc.js';
import { TIERS } from './routing.js';
import { orchHome } from './usage.js';

const ORCH = fileURLToPath(new URL('../bin/orch.js', import.meta.url));
const ID = /^[\w-]{1,64}$/;
const COMMANDS = {
  build: { prompt: true, flags: ['builder', 'tier', 'files'] },
  design: { prompt: true, flags: ['designer', 'tier'] },
  review: { prompt: false, flags: ['tier'] },
  secure: { prompt: false, flags: ['tier'] },
};
const MAX_LOG = 2000;

const invalid = (message) => Object.assign(new Error(message), { invalid: true });

// A chat is a saved thread of orch runs in one project. Each prompt starts one run; its progress lines, report,
// exit code and the usage it recorded (tagged with "<chat>-t<turn>") are kept in ~/.orch/chats/<id>.json.
export class Chats {
  constructor({ home = orchHome(), projects, orch = ORCH, start = spawn, kill = killTree }) {
    this.dir = path.join(home, 'chats');
    this.home = home;
    this.projects = projects;
    this.orch = orch;
    this.start = start;
    this.kill = kill;
    this.running = new Map();
  }

  file(id) {
    if (!ID.test(id)) throw invalid('Unknown chat.');
    return path.join(this.dir, `${id}.json`);
  }

  read(id) {
    try {
      return JSON.parse(fs.readFileSync(this.file(id), 'utf8'));
    } catch (e) {
      if (e.code === 'ENOENT') throw Object.assign(new Error('Unknown chat.'), { missing: true });
      throw e;
    }
  }

  write(chat) {
    fs.mkdirSync(this.dir, { recursive: true });
    const file = this.file(chat.id);
    fs.writeFileSync(file + '.tmp', JSON.stringify(chat, null, 2));
    fs.renameSync(file + '.tmp', file);
  }

  list() {
    let names = [];
    try {
      names = fs.readdirSync(this.dir).filter((n) => n.endsWith('.json'));
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    const chats = [];
    for (const n of names) {
      try {
        const c = JSON.parse(fs.readFileSync(path.join(this.dir, n), 'utf8'));
        chats.push({ id: c.id, title: c.title, project: c.project, updatedAt: c.updatedAt, running: this.running.has(c.id), turns: c.turns.length });
      } catch {}
    }
    return chats.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  // Starts a run. Only projects orch already knows can be chosen, and only one run per project at a time,
  // because two runs in one working tree would edit the same files.
  async send({ chatId, project, command, prompt = '', options = {} }) {
    const spec = COMMANDS[command];
    if (!spec) throw invalid(`Choose one of: ${Object.keys(COMMANDS).join(', ')}.`);
    prompt = String(prompt).trim();
    if (spec.prompt && !prompt) throw invalid(`orch ${command} needs a task.`);
    if (prompt.length > 20_000) throw invalid('The task is too long.');
    const known = (await this.projects()).find((p) => p.path === project);
    if (!known) throw invalid('Choose a project from the list.');
    for (const r of this.running.values()) if (r.project === project) throw invalid(`A run is already going in ${known.name}. Wait for it or stop it.`);

    const args = [command];
    if (spec.prompt) args.push(prompt);
    const used = {};
    for (const [key, value] of Object.entries(options || {})) {
      if (value === undefined || value === null || value === '') continue;
      if (!spec.flags.includes(key)) throw invalid(`orch ${command} has no "${key}" option.`);
      if ((key === 'builder' || key === 'designer') && !ADAPTERS[value]) throw invalid(`Unknown agent "${value}".`);
      if (key === 'tier' && !TIERS.includes(value)) throw invalid(`Size must be one of: ${TIERS.join(', ')}.`);
      if (key === 'files') {
        if (!Array.isArray(value) || value.some((f) => typeof f !== 'string' || !f || f.includes(',') || path.isAbsolute(f) || f.split(/[\\/]/).includes('..'))) throw invalid('Files must be paths inside the project.');
        if (!value.length) continue;
        args.push('--files', value.join(','));
      } else args.push(`--${key}`, value);
      used[key] = value;
    }

    const now = new Date().toISOString();
    let chat;
    if (chatId) {
      chat = this.read(chatId);
      if (chat.project !== project) throw invalid('This chat belongs to another project. Start a new chat.');
      if (this.running.has(chat.id)) throw invalid('This chat already has a run going.');
    } else {
      chat = { id: randomUUID(), title: (prompt || `orch ${command}`).slice(0, 80), project, projectName: known.name, createdAt: now, turns: [] };
    }
    const turn = { tag: `${chat.id}-t${chat.turns.length + 1}`, command, prompt, options: used, startedAt: now, endedAt: null, status: 'running', code: null, log: [], report: '' };
    chat.turns.push(turn);
    chat.updatedAt = now;
    this.write(chat);

    const child = this.start(process.execPath, [this.orch, ...args], {
      cwd: project,
      env: { ...process.env, ORCH_CHAT_ID: turn.tag },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const run = { project, child, chat, turn, stopped: false, timer: null };
    this.running.set(chat.id, run);
    const save = () => {
      clearTimeout(run.timer);
      run.timer = setTimeout(() => this.write(chat), 250);
    };
    const lines = (stream, onLine) => {
      let rest = '';
      stream.setEncoding('utf8');
      stream.on('data', (d) => {
        const parts = (rest + d).split(/\r?\n/);
        rest = parts.pop();
        parts.forEach(onLine);
      });
      stream.on('end', () => rest && onLine(rest));
    };
    lines(child.stderr, (line) => {
      if (turn.log.length < MAX_LOG) turn.log.push(line);
      save();
    });
    lines(child.stdout, (line) => {
      turn.report += `${line}\n`;
      save();
    });
    const finish = (code, failed) => {
      if (!this.running.has(chat.id)) return;
      this.running.delete(chat.id);
      clearTimeout(run.timer);
      turn.code = code;
      turn.endedAt = new Date().toISOString();
      turn.status = run.stopped ? 'stopped' : failed ? 'error' : code === 0 ? 'passed' : code === 1 ? 'not passed' : 'error';
      turn.report = turn.report.trim();
      chat.updatedAt = turn.endedAt;
      this.write(chat);
    };
    child.on('error', (e) => {
      turn.log.push(`Could not start orch: ${e.message}`);
      finish(127, true);
    });
    child.on('close', (code) => finish(code ?? 1, false));
    return chat;
  }

  stop(id) {
    const run = this.running.get(id);
    if (!run) throw invalid('Nothing is running in this chat.');
    run.stopped = true;
    this.kill(run.child);
  }

  // The chat with the tokens each turn used so far, read from the usage its runs record after every agent call.
  async view(id) {
    const chat = this.read(id);
    const runs = await usageByTag(this.home);
    const all = [];
    for (const turn of chat.turns) {
      const run = runs.get(turn.tag) || { calls: [], outcome: null };
      all.push(...run.calls);
      turn.usage = summary(run.calls);
      turn.progress = progress(turn.log, turn.status === 'running');
      if (turn.status !== 'running') turn.outcome = outcomeOf(turn, run.outcome);
    }
    chat.usage = summary(all);
    chat.running = this.running.has(id);
    return chat;
  }
}

// Tokens saved are input tokens the agent read back from its prompt cache instead of processing again:
// without the cache, every one of the run's tokens would have been fresh.
function summary(calls) {
  const t = { calls: calls.length, input: 0, cached: 0, output: 0, tokens: 0, saved: 0, fresh: 0 };
  for (const c of calls) {
    t.input += c.input;
    t.cached += Math.min(c.cached, c.input);
    t.output += c.output;
  }
  t.tokens = t.input + t.output;
  t.saved = t.cached;
  t.fresh = t.tokens - t.saved;
  return t;
}

// What the run did and what to do next: the outcome orch saved, or one from how the run ended when it saved none.
function outcomeOf(turn, saved) {
  if (saved && turn.status !== 'stopped') return saved;
  if (turn.status === 'stopped') return { done: 'Stopped before it finished.', next: 'Anything the agents changed so far is still in your working tree. Check "git diff", then run it again or discard the changes.' };
  const headline = turn.report.split('\n').find((l) => l.trim());
  if (turn.status === 'passed' || turn.status === 'not passed') return { done: headline || `orch ${turn.command} finished.`, next: 'Read the full report below for the details.' };
  const last = [...turn.log].reverse().find((l) => l.trim());
  return { done: `orch ${turn.command} ended with an error${last ? `: ${last.trim()}` : '.'}`, next: 'Read the full report below, fix what it points at, then run it again.' };
}

// Calls per chat turn, from the shared store.
async function usageByTag(home) {
  const dir = path.join(home, 'usage');
  const out = new Map();
  let names = [];
  try {
    names = await fs.promises.readdir(dir);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  for (const n of names) {
    if (!n.endsWith('.json')) continue;
    try {
      const data = JSON.parse(await fs.promises.readFile(path.join(dir, n), 'utf8'));
      if (typeof data.chat !== 'string' || !Array.isArray(data.calls)) continue;
      const run = out.get(data.chat) || { calls: [], outcome: null };
      run.calls.push(...data.calls);
      if (data.outcome) run.outcome = data.outcome;
      out.set(data.chat, run);
    } catch {}
  }
  return out;
}

// Turns orch's progress lines into groups for the page: a line at the left margin starts a group ("build round 1: …"),
// an indented line is a step in it. A failed check is an error; when the run is still going its last step is running.
export function progress(log, running) {
  const groups = [];
  for (const raw of log) {
    const line = raw.trimEnd();
    if (!line.trim()) continue;
    if (!/^\s/.test(line) || !groups.length) groups.push({ title: line.trim(), steps: [], status: 'done' });
    else {
      const text = line.trim();
      if (text === 'checks:') continue;
      const step = { title: text.replace(/^(pass|FAIL)\s+/, ''), status: /^FAIL\s/.test(text) ? 'error' : 'done' };
      if (/^pass\s/.test(text) || step.status === 'error') step.check = true;
      const blockers = text.match(/^(\d+) blocking issue/);
      if (blockers && Number(blockers[1]) > 0) step.status = 'error';
      groups.at(-1).steps.push(step);
    }
  }
  for (const g of groups) if (g.steps.some((s) => s.status === 'error')) g.status = 'error';
  if (running && groups.length) {
    const last = groups.at(-1);
    last.status = 'running';
    if (last.steps.length) last.steps.at(-1).status = 'running';
  }
  return groups;
}
