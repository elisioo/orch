import path from 'node:path';
import { Session } from '../adapters.js';
import { loadConfig } from '../config.js';
import { contextPack } from '../context.js';
import { isUiFile, loadGuide } from '../design.js';
import { diff, ignoreOrchDir, isDirty, repoRoot, snapshot } from '../git.js';
import { clean, describe, ensureIgnored, scan } from '../guard.js';
import { finish, runLoop } from '../loop.js';
import { buildPrompt, critiquePrompt, designFixPrompt, designPrompt, fixPrompt, verifyPrompt } from '../prompts.js';
import { changedLines, RISKY, writeTier } from '../routing.js';
import { log, stamp } from '../util.js';
import { resolveStyle } from './style.js';

async function setup(flags, designing) {
  const root = await repoRoot(process.cwd());
  const cfg = loadConfig(root, flags);
  // Ask before any agent starts, so the question never arrives minutes into a run.
  if (designing || cfg.design) cfg.style = await resolveStyle(cfg);
  await ignoreOrchDir(root);
  const session = new Session({ command: designing ? 'design' : 'build', repo: root, runDir: path.join(root, '.orch', 'runs', stamp()), timeoutMs: cfg.timeoutMs, models: cfg.models, effort: cfg.effort, tier: cfg.tier, lean: cfg.lean, agents: cfg.agents });
  if (!cfg.checks.length) log('note: no checks configured. Add test and lint commands to orch.config.json; they catch problems for free.');
  const dirty = await isDirty(root);
  const ignored = await ensureIgnored(root);
  if (ignored.length) log(`guard: added ${ignored.length} sensitive-file patterns to .gitignore`);
  if (dirty) log('note: you have uncommitted changes. Only what the agents change from here is reviewed.');
  return { root, cfg, session, base: await snapshot(root) };
}

const TEST_FILE = /\.(test|spec)\.|__tests__|(^|\/)tests?\//;

// An agent review is worth its tokens when checks cannot vouch for the change. Otherwise green checks are the verdict.
export function skipVerifyReason(cfg, change) {
  if (cfg.verify === 'always' || !cfg.checks.length) return null;
  const lines = changedLines(change.patch);
  if (lines > cfg.verifyOverLines) return null;
  if (change.files.some((f) => RISKY.test(f))) return null;
  if (!change.files.some((f) => TEST_FILE.test(f))) return null;
  return `${lines} changed lines, covered by tests, no sensitive paths`;
}

// Free check on whatever the agents touched: no secret or sensitive file may ride along.
async function wrapUp(ctx, stages) {
  const files = [...new Set(stages.flatMap((s) => s.outcome.files || []))];
  const result = files.length ? await scan(ctx.root, { only: files }) : null;
  const dirty = result && !clean(result);
  const code = finish({ ...ctx, stages, preface: dirty ? ['SECRETS WARNING: the agents\' change contains something that must not be committed.', '', describe(result)] : [] });
  return dirty ? 1 : code;
}

function designStage(ctx, task, builtFiles) {
  const { cfg } = ctx;
  const guide = loadGuide(ctx.root, cfg.style);
  log(`designer: ${cfg.designer}   critic: ${cfg.critic}   style: ${cfg.style}`);
  if (cfg.designer === cfg.critic) log('note: designer and critic are the same agent. A different one catches more.');
  return runLoop({
    ...ctx,
    writer: cfg.designer,
    reader: cfg.critic,
    tag: 'design',
    verbs: { first: 'designs', read: 'critiques' },
    prompts: {
      first: () => designPrompt(task, guide, cfg.checks, builtFiles),
      fix: (issues, source, resumed) => designFixPrompt(task, guide, issues, source, resumed),
      verify: (change) => critiquePrompt(task, guide, change, cfg.checks),
    },
  }).then((outcome) => ({ name: 'Design', writer: cfg.designer, reader: cfg.critic, outcome }));
}

export async function build(task, flags) {
  if (!task.trim()) throw new Error('Give the task in quotes: orch build "add a password reset endpoint"');
  const ctx = await setup(flags);
  const { cfg } = ctx;
  for (const note of cfg.notes) log(`note: ${note}`);
  log(`builder: ${cfg.builder}   verifier: ${cfg.verifier} (${cfg.verify === 'always' ? 'always' : 'only when the change is large, risky or untested'})   checks: ${cfg.checks.length}   max rounds: ${cfg.maxRounds}`);
  const pack = cfg.context ? await contextPack(ctx.root, task, { explicit: cfg.files, budget: cfg.contextChars }) : { text: '', files: [] };
  if (pack.files.length) log(`context: handed the builder ${pack.files.length} file(s) up front: ${pack.files.join('  ')}`);
  if (cfg.builder === cfg.verifier) log('note: builder and verifier are the same agent. A different one catches more.');

  const outcome = await runLoop({
    ...ctx,
    writer: cfg.builder,
    reader: cfg.verifier,
    tag: 'build',
    verbs: { first: 'builds', read: 'verifies' },
    skipRead: (change) => skipVerifyReason(cfg, change),
    tiers: { write: writeTier(task, pack.files) },
    prompts: {
      first: () => buildPrompt(task, cfg.checks, pack.text),
      fix: (issues, source, resumed) => fixPrompt(task, issues, source, resumed),
      verify: (change) => verifyPrompt(task, change, cfg.checks),
    },
  });
  const stages = [{ name: 'Build', writer: cfg.builder, reader: cfg.verifier, outcome }];

  if (outcome.passed && cfg.design) {
    const uiFiles = outcome.files.filter(isUiFile);
    if (uiFiles.length) stages.push(await designStage(ctx, task, uiFiles));
    else log('\ndesign pass skipped: no interface files were changed');
  }
  return wrapUp(ctx, stages);
}

export async function design(task, flags) {
  if (!task.trim()) throw new Error('Say what to design in quotes: orch design "make the settings page clearer and more modern"');
  const ctx = await setup(flags, true);
  log(`checks: ${ctx.cfg.checks.length}   max rounds: ${ctx.cfg.maxRounds}`);
  return wrapUp(ctx, [await designStage(ctx, task, null)]);
}
