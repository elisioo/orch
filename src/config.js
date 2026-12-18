import fs from 'node:fs';
import path from 'node:path';
import { installed } from './adapters.js';
import { TIERS } from './routing.js';

export const CONFIG_FILE = 'orch.config.json';

export function loadConfig(root, flags = {}) {
  const file = path.join(root, CONFIG_FILE);
  let saved = {};
  if (fs.existsSync(file)) {
    try {
      saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      throw new Error(`${CONFIG_FILE} is not valid JSON: ${e.message}`);
    }
  }
  const have = installed();
  if (!have.length) throw new Error('No agent CLI found. Install at least one of: codex, agy, claude.');

  const builder = flags.builder || saved.builder || have[0];
  const verifier = flags.verifier || saved.verifier || have.find((a) => a !== builder) || builder;
  const designer = flags.designer || saved.designer || (have.includes('agy') ? 'agy' : builder);
  const critic = flags.critic || saved.critic || have.find((a) => a !== designer) || designer;
  for (const a of [builder, verifier, designer, critic]) {
    if (!have.includes(a)) throw new Error(`Agent "${a}" is not installed. Installed: ${have.join(', ')}`);
  }

  if (flags.tier && !TIERS.includes(flags.tier)) throw new Error(`--tier must be one of: ${TIERS.join(', ')}`);

  const pool = have;
  const lenses = saved.reviewers || ['correctness', 'security', 'simplicity'];
  const reviewers = lenses.map((r, i) => (typeof r === 'string' ? { lens: r, agent: pool[i % pool.length] } : r));

  return {
    builder,
    verifier,
    sameModel: builder === verifier,
    auditor: flags.auditor || saved.auditor || verifier,
    designer,
    critic,
    style: flags.style || saved.style || null,
    design: flags['no-design'] ? false : Boolean(flags.design || saved.design),
    checks: saved.checks || [],
    verify: flags.verify ? 'always' : saved.verify || 'auto',
    verifyOverLines: Number(saved.verifyOverLines || 120),
    context: saved.context !== false,
    contextChars: Number(saved.contextChars || 20_000),
    files: flags.files ? String(flags.files).split(',').map((f) => f.trim()).filter(Boolean) : [],
    maxRounds: Number(flags.rounds || saved.maxRounds || 3),
    timeoutMs: Number(saved.timeoutMinutes || 30) * 60_000,
    inlineDiffChars: Number(saved.inlineDiffChars || 40_000),
    models: saved.models || {},
    tier: flags.tier || null,
    lean: saved.lean !== false,
    effort: saved.effort || {},
    reviewers,
    installed: have,
  };
}

export function detectChecks(root) {
  const pkgFile = path.join(root, 'package.json');
  if (!fs.existsSync(pkgFile)) return [];
  let scripts = {};
  try {
    scripts = JSON.parse(fs.readFileSync(pkgFile, 'utf8')).scripts || {};
  } catch {
    return [];
  }
  const runner = fs.existsSync(path.join(root, 'pnpm-lock.yaml')) ? 'pnpm' : fs.existsSync(path.join(root, 'yarn.lock')) ? 'yarn' : 'npm';
  return ['typecheck', 'lint', 'test']
    .filter((s) => scripts[s] && !/no test specified/.test(scripts[s]))
    .map((s) => (s === 'test' ? `${runner} test` : `${runner} run ${s}`));
}
