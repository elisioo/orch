import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const isWin = process.platform === 'win32';

export function which(name) {
  const exts = isWin ? (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';') : [''];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const full = path.join(dir, name + ext.toLowerCase());
      if (fs.existsSync(full) && fs.statSync(full).isFile()) return full;
    }
  }
  return null;
}

const SAFE_SHELL_ARG = /^[\w.\-:=]+$/;

export function killTree(child) {
  if (isWin) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
  else child.kill('SIGKILL');
}

function collect(child, { input, timeoutMs }) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          killTree(child);
        }, timeoutMs)
      : null;
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (err) => {
      if (timer) clearTimeout(timer);
      resolve({ code: 127, stdout, stderr: stderr + String(err), timedOut });
    });
    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      resolve({ code: code ?? 1, stdout, stderr, timedOut });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? '');
  });
}

export function run(file, args, { cwd, input, timeoutMs, env } = {}) {
  const child = spawn(file, args, { cwd, env: env || process.env, windowsHide: true });
  return collect(child, { input, timeoutMs });
}

// Agents started by orch carry this mark, so an agent that is told to "use orch" cannot start a second orch inside the first.
export const INSIDE = 'ORCH_INSIDE_RUN';

export function runAgentBin(name, args, opts = {}) {
  opts = { ...opts, env: { ...process.env, [INSIDE]: '1' } };
  const full = which(name);
  if (!full) return Promise.resolve({ code: 127, stdout: '', stderr: `${name} is not installed`, timedOut: false });
  if (!/\.(cmd|bat)$/i.test(full)) return run(full, args, opts);
  for (const a of args) {
    if (!SAFE_SHELL_ARG.test(a)) throw new Error(`Refusing to pass "${a}" to ${name} through the shell`);
  }
  const child = spawn([name, ...args].join(' '), { cwd: opts.cwd, env: opts.env, shell: true, windowsHide: true });
  return collect(child, opts);
}

export function runShell(commandLine, opts = {}) {
  const child = spawn(commandLine, { cwd: opts.cwd, shell: true, windowsHide: true });
  return collect(child, opts);
}
