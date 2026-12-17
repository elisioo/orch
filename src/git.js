import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { run } from './proc.js';

const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

export async function git(cwd, args, env) {
  const res = await run('git', args, { cwd, env });
  if (res.code !== 0) throw new Error(`git ${args.join(' ')} failed: ${res.stderr.trim()}`);
  return res.stdout;
}

export async function repoRoot(cwd) {
  const res = await run('git', ['rev-parse', '--show-toplevel'], { cwd });
  if (res.code !== 0) throw new Error('Not inside a git repository. Run "git init" first: the loop needs git to see what the agent changed.');
  return path.resolve(res.stdout.trim());
}

async function gitPath(root, name) {
  return path.resolve(root, (await git(root, ['rev-parse', '--git-path', name])).trim());
}

export async function ignoreOrchDir(root) {
  const exclude = await gitPath(root, 'info/exclude');
  const current = fs.existsSync(exclude) ? fs.readFileSync(exclude, 'utf8') : '';
  if (current.split(/\r?\n/).includes('.orch/')) return;
  fs.mkdirSync(path.dirname(exclude), { recursive: true });
  fs.writeFileSync(exclude, `${current}${current && !current.endsWith('\n') ? '\n' : ''}.orch/\n`);
}

// Tree of the working directory as it is now, untracked files included,
// built in a throwaway index so the real index and files are never touched.
export async function snapshot(root) {
  const realIndex = await gitPath(root, 'index');
  const tmpIndex = path.join(os.tmpdir(), `orch-index-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  if (fs.existsSync(realIndex)) fs.copyFileSync(realIndex, tmpIndex);
  const env = { ...process.env, GIT_INDEX_FILE: tmpIndex };
  try {
    await git(root, ['add', '-A'], env);
    return (await git(root, ['write-tree'], env)).trim();
  } finally {
    fs.rmSync(tmpIndex, { force: true });
  }
}

export async function headTree(root) {
  const res = await run('git', ['rev-parse', '--verify', '--quiet', 'HEAD^{tree}'], { cwd: root });
  return res.code === 0 ? res.stdout.trim() : EMPTY_TREE;
}

export async function resolveTree(root, ref) {
  return (await git(root, ['rev-parse', '--verify', `${ref}^{tree}`])).trim();
}

export async function diff(root, from, to) {
  return {
    patch: await git(root, ['diff', '--no-color', from, to]),
    files: (await git(root, ['diff', '--name-only', from, to])).split('\n').filter(Boolean),
    stat: (await git(root, ['diff', '--stat', from, to])).trim(),
  };
}

export async function isDirty(root) {
  return (await git(root, ['status', '--porcelain'])).trim().length > 0;
}
