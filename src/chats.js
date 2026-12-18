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
    const turn = { tag: `${chat.id}-t${chat.turns.length + 1}`, command, prompt, options: used, startedAt: now, endedAt: null, status: 'running', code: null, log: [], at: [], report: '' };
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
      if (turn.log.length < MAX_LOG) {
        turn.log.push(line);
        turn.at.push(Date.now() - Date.parse(turn.startedAt)); // when it arrived, so each step can show how long it took
      }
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
      const elapsed = (turn.endedAt ? Date.parse(turn.endedAt) : Date.now()) - Date.parse(turn.startedAt);
      turn.workflow = workflow(turn.command, turn.log, turn.status, { at: turn.at, end: elapsed });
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

// The run as a diagram: the steps orch takes for this command, each idle, active, done, error or skipped, with a line
// on what it is doing. Built from the same progress lines as above, so it moves while the run works.
// Loop commands (build, design, and the fixes in secure) go: files up front, write, checks, review, and back to write
// when checks fail or the review blocks.
const AGENT = /^(codex|claude|agy)\b/;

export function workflow(command, log, status, timing = {}) {
  const running = status === 'running';
  const nodes = [];
  const node = (id, kind, title, detail = '') => {
    const n = { id, kind, title, detail, state: 'idle', lines: [], spent: 0, since: null };
    nodes.push(n);
    return n;
  };
  const byId = (id) => nodes.find((n) => n.id === id);
  let active = null;
  let last = null; // the step the latest line was about; lines nothing else claims go to it
  let now = 0; // when the line being read arrived, in ms from the start of the run
  // A step's time is only while it works: the builder's second round adds to its time, the gap between rounds does not.
  const stop = (n) => {
    if (n.since !== null) n.spent += now - n.since;
    n.since = null;
  };
  const activate = (n, detail) => {
    last = n;
    if (active && active !== n && active.state === 'active') stop(active);
    if (active && active !== n && active.state === 'active') active.state = 'done';
    if (n.state !== 'active') n.since = now;
    n.state = 'active';
    if (detail !== undefined) n.detail = detail;
    // Which agent does this step, so the diagram can show it: "codex (gpt-6.2-sol) builds" -> codex.
    const agent = n.detail.match(/\b(codex|claude|agy)\b/i);
    if (agent) n.agent = agent[1].toLowerCase();
    active = n;
  };
  const finish = (n, state = 'done', detail) => {
    last = n;
    stop(n);
    n.state = state;
    if (detail !== undefined) n.detail = detail;
    if (active === n) active = null;
  };
  let round = 0;
  let loops = 0;
  let failedRound = 0;
  const backFrom = new Set(); // the steps that sent the run back to the builder

  const task = node('task', 'task', 'Your task', `orch ${command}`);
  task.state = 'done';
  const loopNodes = (writeTitle, readTitle) => {
    if (!byId('write')) {
      node('write', 'write', writeTitle);
      node('checks', 'checks', 'Checks');
      node('read', 'read', readTitle);
    }
  };

  if (command === 'review') {
    node('diff', 'files', 'Changes');
  } else if (command === 'secure') {
    node('guard', 'guard', 'Secrets guard', 'no agent');
    node('deps', 'deps', 'Dependencies', 'npm audit, no agent');
    node('audit', 'read', 'Security audit');
  } else {
    node('files', 'files', 'Files up front', 'orch picks the likely files');
    loopNodes(command === 'design' ? 'Designer' : 'Builder', command === 'design' ? 'Critic' : 'Review');
  }

  for (const [i, raw] of log.entries()) {
    const text = raw.trim();
    if (!text) continue;
    now = timing.at?.[i] ?? 0;
    const owner = () => last || task;
    const indented = /^\s/.test(raw);
    let m;
    if (indented && (m = text.match(/^note: .+, so (codex|claude|agy) (?:takes over|does) this job/))) {
      const step = active || owner();
      step.agent = m[1];
      if (step.detail) step.detail = step.detail.replace(/\b(?:codex|claude|agy)(?:\s*\([^)]*\))?/i, m[1]);
    } else if (!indented && (m = text.match(/^context: handed the builder (\d+) file/))) {
      finish(byId('files'), 'done', `${m[1]} file${m[1] === '1' ? '' : 's'} handed to the builder`);
    } else if (!indented && (m = text.match(/^reviewing (\d+) file/))) {
      finish(byId('diff'), 'done', `${m[1]} changed file${m[1] === '1' ? '' : 's'}`);
    } else if (command === 'review' && indented && (m = text.match(/^(\w+): (.+)$/)) && !byId(`lens-${m[1]}`)) {
      activate(node(`lens-${m[1]}`, 'read', `${m[1][0].toUpperCase()}${m[1].slice(1)} reviewer`, m[2]));
      active = null;
    } else if (command === 'review' && indented && (m = text.match(/^(\w+) done/)) && byId(`lens-${m[1]}`)) {
      finish(byId(`lens-${m[1]}`), 'done', `${byId(`lens-${m[1]}`).detail}, done`);
    } else if (command === 'secure' && !indented && text.startsWith('guard:')) {
      activate(byId('guard'), 'checking .gitignore, tracked files and secrets');
    } else if (command === 'secure' && !indented && text.startsWith('dependencies:')) {
      activate(byId('deps'));
    } else if (indented && active && ['guard', 'deps'].includes(active.id)) {
      active.detail = text;
    } else if (command === 'secure' && !indented && (m = text.match(/^audit: (.+)$/))) {
      activate(byId('audit'), m[1]);
    } else if (indented && (m = text.match(/^(\d+) exploitable, (\d+) hardening/))) {
      finish(byId('audit'), Number(m[1]) ? 'error' : 'done', `${m[1]} exploitable, ${m[2]} hardening`);
    } else if (!indented && (m = text.match(/^(\S+) round (\d+): (.+)$/))) {
      if (m[1] === 'secure') loopNodes('Fixer', 'Re-audit');
      if (m[1] === 'design' && byId('write')?.title === 'Builder') byId('write').title = 'Designer';
      round = Number(m[2]);
      if (round > 1) loops++;
      const files = byId('files');
      if (files && files.state === 'idle') finish(files, 'done', 'none needed');
      for (const id of ['checks', 'read']) {
        if (round > 1 && byId(id).state === 'error') backFrom.add(id);
        if (round > 1) byId(id).state = 'idle';
      }
      activate(byId('write'), `Round ${round}: ${m[3]}`);
    } else if (indented && byId('write')) {
      if ((m = text.match(/^(\d+) file\(s\) changed/))) finish(byId('write'), 'done', `Round ${round}: ${m[1]} file${m[1] === '1' ? '' : 's'} changed`);
      else if (text === 'checks:') activate(byId('checks'), 'running your checks');
      else if ((m = text.match(/^(pass|FAIL)\s+(.+)$/))) {
        const checks = byId('checks');
        if (m[1] === 'FAIL') failedRound = round;
        if (failedRound === round) finish(checks, 'error', `failed: ${m[2]}, back to the ${byId('write').title.toLowerCase()}`);
        else activate(checks, `passed: ${m[2]}`);
      } else if ((m = text.match(/^agent review skipped: (.+)$/))) {
        if (byId('checks').state === 'active') finish(byId('checks'), 'done');
        finish(byId('read'), 'skipped', `skipped: ${m[1]}`);
      } else if (AGENT.test(text)) {
        if (byId('checks').state === 'active') finish(byId('checks'), 'done');
        activate(byId('read'), text);
      } else if ((m = text.match(/^(\d+) blocking issue/))) {
        finish(byId('read'), Number(m[1]) ? 'error' : 'done', Number(m[1]) ? `${m[1]} blocking issue${m[1] === '1' ? '' : 's'}, back to the ${byId('write').title.toLowerCase()}` : 'approved');
      }
    }
    owner().lines.push(text);
  }

  if (timing.end !== undefined) now = timing.end;
  const result = node('result', 'result', 'Result');
  if (running) {
    // Between steps: after a failed check or a blocking review the builder is next, otherwise the first step not yet run.
    if (!active && ['checks', 'read'].some((id) => byId(id)?.state === 'error')) activate(byId('write'), 'getting ready to fix it');
    if (!active) {
      const next = nodes.find((n) => n.state === 'idle' && n !== result);
      if (next) activate(next, next.detail || 'starting');
    }
    result.detail = 'waiting';
  } else {
    if (active) finish(active, status === 'passed' ? 'done' : 'error');
    if (status === 'passed') {
      finish(result, 'done', 'passed');
      const read = byId('read');
      if (read && read.state === 'active') read.state = 'done';
      if (read && read.state === 'idle' && byId('checks')?.state === 'done') finish(read, 'done', read.detail || 'approved');
    } else finish(result, status === 'stopped' ? 'skipped' : 'error', status === 'stopped' ? 'stopped' : status === 'not passed' ? 'not passed' : 'ended with an error');
  }
  const current = nodes.find((n) => n.state === 'active');
  return { nodes, loops, round, backFrom: [...backFrom], now: current ? `${current.title}: ${current.detail}` : null, timed: Boolean(timing.at?.length), elapsed: timing.end ?? null };
}
