import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const metrics = ['input', 'cached', 'output', 'seconds'];

// The shared store: every run also copies its usage here, tagged with its repository, so one dashboard can show all projects.
export function orchHome() {
  return process.env.ORCH_HOME || path.join(os.homedir(), '.orch');
}

function totals() {
  return { calls: 0, input: 0, cached: 0, output: 0, seconds: 0, cost: null, tokens: 0 };
}

function add(row, call) {
  row.calls++;
  for (const key of metrics) row[key] += call[key];
  row.tokens += call.input + call.output;
  if (call.cost != null) row.cost = (row.cost ?? 0) + call.cost;
}

function group(map, key, fields) {
  if (!map.has(key)) map.set(key, { ...fields, ...totals() });
  return map.get(key);
}

const validNumber = (n) => Number.isFinite(n) && n >= 0;
const validRepo = (r) => r && typeof r.name === 'string' && typeof r.path === 'string';
function validRun(data, needRepo) {
  return ['build', 'design', 'review', 'secure'].includes(data?.command)
    && typeof data.startedAt === 'string' && Number.isFinite(Date.parse(data.startedAt))
    && (needRepo ? validRepo(data.repo) : data.repo == null || validRepo(data.repo))
    && Array.isArray(data.calls) && data.calls.every(c => c && ['codex', 'claude', 'agy'].includes(c.agent)
      && typeof c.model === 'string' && metrics.every(key => validNumber(c[key]))
      && (c.cost === null || validNumber(c.cost)));
}

async function entries(dir) {
  try {
    return await fs.readdir(dir, { withFileTypes: true });
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    return [];
  }
}

// Reads each { id, file } into a run record; a missing file is skipped quietly, an unreadable one is counted.
async function load(files, needRepo, fallbackRepo) {
  const records = [];
  let skipped = 0;
  for (const { id, file } of files) {
    let data;
    try {
      data = JSON.parse(await fs.readFile(file, 'utf8'));
    } catch (e) {
      if (e.code === 'ENOENT') continue;
      if (!(e instanceof SyntaxError)) throw e;
    }
    if (!validRun(data, needRepo)) {
      skipped++;
      continue;
    }
    records.push({ id, ...data, repo: data.repo || fallbackRepo });
  }
  return aggregate(records, skipped);
}

function aggregate(records, skipped) {
  const total = totals();
  const agents = new Map();
  const models = new Map();
  const days = new Map();
  const projects = new Map();
  const runs = [];
  for (const { id, command, startedAt, repo, calls } of records) {
    const run = { id, command, startedAt, project: repo.name, projectPath: repo.path, ...totals() };
    const day = group(days, new Date(startedAt).toISOString().slice(0, 10), { name: new Date(startedAt).toISOString().slice(0, 10) });
    const project = group(projects, repo.path, { name: repo.name, path: repo.path, runs: 0, lastRun: startedAt });
    project.runs++;
    if (Date.parse(startedAt) > Date.parse(project.lastRun)) project.lastRun = startedAt;
    for (const call of calls) {
      const model = call.model === 'default' ? call.agent + ' default' : call.model;
      const rows = [run, total, day, project, group(agents, call.agent, { name: call.agent }), group(models, model, { name: model })];
      for (const row of rows) add(row, call);
    }
    runs.push(run);
  }
  const ranked = map => [...map.values()].sort((a, b) => b.tokens - a.tokens || a.name.localeCompare(b.name));
  return {
    total, agents: ranked(agents), models: ranked(models), projects: ranked(projects), skipped,
    days: [...days.values()].sort((a, b) => a.name.localeCompare(b.name)),
    runs: runs.sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt) || b.id.localeCompare(a.id)),
  };
}

// One repository: the runs in its .orch/runs. Runs saved before usage carried a repository are credited to this one.
export async function readUsage(runsDir) {
  const root = path.resolve(runsDir, '..', '..');
  const files = (await entries(runsDir)).filter(e => e.isDirectory())
    .map(e => ({ id: e.name, file: path.join(runsDir, e.name, 'usage.json') }));
  return load(files, false, { name: path.basename(root), path: root });
}

// Every repository orch has run in, from the shared store.
export async function readSharedUsage(home = orchHome()) {
  const dir = path.join(home, 'usage');
  const files = (await entries(dir)).filter(e => e.isFile() && e.name.endsWith('.json'))
    .map(e => ({ id: e.name.slice(0, -'.json'.length), file: path.join(dir, e.name) }));
  return load(files, true, null);
}
