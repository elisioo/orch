import fs from 'node:fs';
import path from 'node:path';
import { isSensitivePath } from './guard.js';
import { run } from './proc.js';

// Every file an agent opens costs a step, and every step re-sends its whole conversation.
// So the orchestrator finds and reads the likely files itself, for free, and hands them over.

const STOP = new Set(
  'that this with from have will should must when then than them they their there which what where while into onto also only just make made need needs want wants like some such each every other more most less than very much many been being were does done doing cant dont wont isnt arent using used uses user users add adds added adding update updated change changed changes create created remove removed show shows shown take takes below above never always optional return returns throw throws unknown code codes file files function functions page pages test tests'.split(
    ' ',
  ),
);
const SKIP = /(^|\/)(node_modules|dist|build|\.next|coverage|vendor)\/|(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$|\.(png|jpe?g|gif|webp|ico|svg|pdf|zip|woff2?|ttf|mp4|map|min\.js|lock)$/i;
const MAX_TREE = 250;
const MAX_FILE_CHARS = 12_000;
const MAX_TERMS = 14;
const TOO_COMMON = 25;

export function termsOf(task) {
  const seen = new Set();
  const out = [];
  for (const raw of task.match(/[A-Za-z_][A-Za-z0-9_]{3,}/g) || []) {
    const key = raw.toLowerCase();
    if (STOP.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(raw);
  }
  // Identifier-looking words (camelCase, snake_case, capitals) are the strongest hints: try them first.
  const strong = (t) => /[a-z][A-Z]|_|^[A-Z]/.test(t);
  return out.sort((a, b) => Number(strong(b)) - Number(strong(a))).slice(0, MAX_TERMS);
}

function withTests(picked, all) {
  const out = [...picked];
  for (const file of picked) {
    const stem = file.replace(/\.[^./]+$/, '');
    for (const other of all) {
      if (!out.includes(other) && new RegExp(`^${stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.(test|spec)\\.`).test(other)) out.push(other);
    }
  }
  return out;
}

export async function contextPack(root, task, { explicit = [], budget = 20_000 } = {}) {
  const listed = await run('git', ['ls-files', '-co', '--exclude-standard'], { cwd: root });
  const all = listed.stdout.split('\n').map((f) => f.trim()).filter((f) => f && !SKIP.test(f) && !isSensitivePath(f));
  if (!all.length) return { text: '', files: [] };

  const named = explicit.map((file) => file.replace(/\\/g, '/').replace(/^\.\//, ''));
  if (named.length && named.every((file) => all.includes(file))) {
    const files = withTests([...new Set(named)], all);
    return packFiles(root, files, files, budget, 'Files selected for this task');
  }

  const score = new Map();
  const bump = (file, by) => all.includes(file) && score.set(file, (score.get(file) || 0) + by);
  for (const file of explicit) bump(file.replace(/\\/g, '/'), 100);
  for (const file of all) if (task.includes(file) || task.includes(path.basename(file))) bump(file, 50);

  for (const term of termsOf(task)) {
    const lower = term.toLowerCase();
    for (const file of all) if (path.basename(file).toLowerCase().includes(lower)) bump(file, 3);
    const res = await run('git', ['grep', '-l', '-i', '-F', '-w', '--untracked', '-e', term], { cwd: root });
    const hits = res.stdout.split('\n').map((f) => f.trim()).filter(Boolean);
    if (hits.length && hits.length <= TOO_COMMON) for (const file of hits) bump(file, 1);
  }

  const ranked = [...score.entries()].sort((a, b) => b[1] - a[1]).map(([file]) => file);
  return packFiles(root, withTests(ranked.slice(0, 8), all), all, budget, 'Files in this repository (already listed for you)');
}

function packFiles(root, candidates, listed, budget, heading) {
  const chosen = [];
  const blocks = [];
  let used = 0;
  for (const file of candidates) {
    let body;
    try {
      body = fs.readFileSync(path.join(root, file), 'utf8');
    } catch {
      continue;
    }
    if (body.includes('\0') || body.length > MAX_FILE_CHARS || used + body.length > budget) continue;
    used += body.length;
    chosen.push(file);
    blocks.push(`--- ${file}\n${body}`);
  }

  const tree = listed.length > MAX_TREE ? `${listed.slice(0, MAX_TREE).join('\n')}\n(${listed.length - MAX_TREE} more files not listed)` : listed.join('\n');
  const text = [
    `${heading}:\n${tree}`,
    blocks.length
      ? `Current contents of the files this request most likely touches. They are already read for you: do not open them again. Open another file only if you find you need it.\n${blocks.join('\n')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');
  return { text, files: chosen };
}
