import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ADAPTERS, agyModelFromLog, installed, MODEL } from './adapters.js';
import { findStyle } from './design.js';
import { resolve, TIERS } from './routing.js';

export const CONFIG_FILE = 'orch.config.json';

export function readSaved(root) {
  const file = path.join(root, CONFIG_FILE);
  if (!fs.existsSync(file)) return {};
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${CONFIG_FILE} is not valid JSON: ${e.message}`);
  }
}

export function loadConfig(root, flags = {}) {
  const saved = readSaved(root);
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

// The settings the dashboard can change, as saved in orch.config.json. A model left empty means the agent's own default.
export function editableConfig(root) {
  const saved = readSaved(root);
  const models = {};
  for (const agent of Object.keys(ADAPTERS)) {
    const setting = saved.models?.[agent];
    models[agent] = Object.fromEntries(TIERS.map((t) => [t, (typeof setting === 'string' ? setting : setting?.[t]) || '']));
  }
  return { design: Boolean(saved.design), verify: saved.verify === 'always', lean: saved.lean !== false, style: saved.style || null, models };
}

class ConfigError extends Error {
  invalid = true;
}

const SWITCHES = ['design', 'verify', 'lean'];

// Applies a partial change from the dashboard and writes orch.config.json, keeping every other setting as it was.
export function saveConfig(root, changes) {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) throw new ConfigError('Send an object of settings.');
  const saved = readSaved(root);
  for (const [key, value] of Object.entries(changes)) {
    if (SWITCHES.includes(key)) {
      if (typeof value !== 'boolean') throw new ConfigError(`${key} must be true or false.`);
      saved[key] = key === 'verify' ? (value ? 'always' : 'auto') : value;
    } else if (key === 'style') {
      if (value === null) delete saved.style;
      else {
        try {
          saved.style = findStyle(value).name;
        } catch (e) {
          throw new ConfigError(e.message);
        }
      }
    } else if (key === 'models') {
      if (!value || typeof value !== 'object') throw new ConfigError('models must be an object.');
      saved.models = saved.models || {};
      for (const [agent, tiers] of Object.entries(value)) {
        if (!ADAPTERS[agent]) throw new ConfigError(`Unknown agent "${agent}".`);
        const chosen = {};
        for (const t of TIERS) {
          const name = String(tiers?.[t] ?? '').trim();
          if (name && !MODEL.test(name)) throw new ConfigError(`"${name}" is not a valid model name.`);
          if (name) chosen[t] = name;
        }
        if (Object.keys(chosen).length) saved.models[agent] = chosen;
        else delete saved.models[agent];
      }
    } else {
      throw new ConfigError(`"${key}" cannot be changed from the dashboard.`);
    }
  }
  fs.writeFileSync(path.join(root, CONFIG_FILE), `${JSON.stringify(saved, null, 2)}\n`);
  return editableConfig(root);
}

// What each agent runs when no model is set: orch's built-in choice for claude, codex's own config.toml, otherwise unknown.
// The model agy last used, from its newest log; agy picks it in its own app and keeps no readable setting.
function agyDefault(logDir) {
  try {
    const newest = fs.readdirSync(logDir).filter((n) => n.endsWith('.log')).sort().reverse();
    for (const name of newest.slice(0, 5)) {
      const model = agyModelFromLog(fs.readFileSync(path.join(logDir, name), 'utf8'));
      if (model) return model;
    }
  } catch {}
  return null;
}

export function defaultModels(
  codexHome = process.env.CODEX_HOME || path.join(os.homedir(), '.codex'),
  agyLogDir = path.join(os.homedir(), '.gemini', 'antigravity-cli', 'log'),
) {
  let codex = null;
  try {
    const top = fs.readFileSync(path.join(codexHome, 'config.toml'), 'utf8').split(/^\s*\[/m)[0];
    codex = top.match(/^\s*model\s*=\s*"([^"]+)"/m)?.[1] || null;
  } catch {}
  const agy = agyDefault(agyLogDir);
  const out = {};
  for (const agent of Object.keys(ADAPTERS)) {
    out[agent] = Object.fromEntries(TIERS.map((t) => [t, resolve('models', agent, t) || (agent === 'codex' ? codex : agent === 'agy' ? agy : null)]));
  }
  return out;
}
