import fs from 'node:fs';
import path from 'node:path';
import { ADAPTERS, installed } from '../adapters.js';
import { CONFIG_FILE, defaultModels, detectChecks, loadConfig } from '../config.js';
import { looksLikeFrontend } from '../design.js';
import { ignoreOrchDir, repoRoot } from '../git.js';
import { resolve, TIERS } from '../routing.js';

const AGENTS_MD = `# Agent rules

Every coding agent working in this repository reads this file.

## How to work here
- Fix root causes. Do not patch around a problem, and do not leave a comment explaining why a shortcut was acceptable.
- Copy the patterns already in this codebase. If a pattern looks wrong, say so instead of spreading it.
- Behaviour changes come with a test that would fail without the change.
- Never weaken or delete a test, lint rule, or type to get a green run.

## Commands
<!-- List the exact commands: install, test, lint, typecheck, run. -->

## Corrections become checks
When an agent gets something wrong here, prefer adding a lint rule, a type, or a test over adding a line to this file.
A check is enforced every time; a sentence in this file is only read.
`;

const DESIGN_MD = `# Design rules for this project

The designer agent and the design critic both read this file. Anything here wins over the orchestrator's general design guide.

## Brand
<!-- Product name, who uses it, the feeling it should give (calm, playful, dense and professional...). -->

## Look
<!-- Fonts. Accent colour. Corner radius. Light, dark, or both. Sites whose look you want to be close to. -->

## Components
<!-- Base library (shadcn/ui by default). Any extra libraries that are allowed, with their links. Any paid licences the project holds. -->

## Never
<!-- Things you do not want: e.g. gradients, glass effects, sound, animation on page load. -->
`;

export async function init() {
  const root = await repoRoot(process.cwd());
  await ignoreOrchDir(root);
  const wrote = [];
  const frontend = looksLikeFrontend(root);

  const cfgFile = path.join(root, CONFIG_FILE);
  if (!fs.existsSync(cfgFile)) {
    const cfg = loadConfig(root);
    const content = {
      builder: cfg.builder,
      verifier: cfg.verifier,
      checks: detectChecks(root),
      designer: cfg.designer,
      critic: cfg.critic,
      design: false,
      maxRounds: 3,
      reviewers: frontend ? ['correctness', 'security', 'design'] : ['correctness', 'security', 'simplicity'],
      models: {},
    };
    fs.writeFileSync(cfgFile, `${JSON.stringify(content, null, 2)}\n`);
    wrote.push(`${CONFIG_FILE} (checks found: ${content.checks.length ? content.checks.join(', ') : 'none, add yours'})`);
  }

  const agentsFile = path.join(root, 'AGENTS.md');
  if (!fs.existsSync(agentsFile)) {
    fs.writeFileSync(agentsFile, AGENTS_MD);
    wrote.push('AGENTS.md');
  }
  const claudeFile = path.join(root, 'CLAUDE.md');
  if (!fs.existsSync(claudeFile)) {
    fs.writeFileSync(claudeFile, '@AGENTS.md\n');
    wrote.push('CLAUDE.md (points Claude at AGENTS.md)');
  }

  const designFile = path.join(root, 'DESIGN.md');
  if (frontend && !fs.existsSync(designFile)) {
    fs.writeFileSync(designFile, DESIGN_MD);
    wrote.push('DESIGN.md (fill in your brand and look; the designer agent follows it)');
  }

  console.log(wrote.length ?`Created:\n${wrote.map((w) => `  ${w}`).join('\n')}` : 'Already set up; nothing changed.');
  return 0;
}

const ROLES = {
  builder: 'Writes the code in orch build',
  verifier: "Reviews the builder's change when it is large, risky or untested",
  designer: 'Polishes the interface in orch design and build --design',
  critic: "Critiques the designer's work",
  auditor: 'Audits the application in orch secure',
};

// Which job size (and so which of the agent's models) each job gets; routing.js makes these choices per call.
const SIZES = {
  builder: 'light or standard; one size up after a failed round',
  verifier: 'standard, heavy for risky or large changes',
  designer: 'standard; one size up after a failed round',
  critic: 'standard, heavy for risky or large changes',
  auditor: 'heavy',
};
const SAME_AGENT = 'one size above the writer, since it is the same agent';
const lensSize = (lens) => (lens === 'simplicity' ? 'light' : lens === 'security' || lens === 'correctness' ? 'standard, heavy for risky or large changes' : 'standard');
// The verifier and critic read work their own agent wrote when there is one agent: they get a bigger model.
function sizeOf(role, cfg) {
  const writer = { verifier: cfg.builder, critic: cfg.designer }[role];
  return writer && cfg[role] === writer ? `${SIZES[role]}; ${SAME_AGENT}` : SIZES[role];
}

// What doctor prints, as data for the dashboard: each agent, whether it is installed, its jobs and its models per tier.
// root is null outside a repository: then only installation is known.
export function agentSetup(root) {
  const have = installed();
  const setup = { repo: root ? { name: path.basename(root), path: root } : null, error: null, agents: [], style: null, design: false, checks: [], lean: true };
  let cfg = null;
  if (root) {
    try {
      cfg = loadConfig(root);
    } catch (e) {
      setup.error = e.message;
    }
  }
  if (cfg) Object.assign(setup, { style: cfg.style, design: cfg.design, checks: cfg.checks, lean: cfg.lean, notes: cfg.notes, single: cfg.installed.length === 1 });
  const fallbacks = defaultModels();
  for (const name of Object.keys(ADAPTERS)) {
    const roles = [];
    if (cfg) {
      for (const role of Object.keys(ROLES)) if (cfg[role] === name) roles.push({ role, detail: ROLES[role], size: sizeOf(role, cfg) });
      for (const r of cfg.reviewers) if (r.agent === name) roles.push({ role: `${r.lens} reviewer`, detail: `Reviews changes for ${r.lens} in orch review`, size: lensSize(r.lens) });
    }
    const tiers = TIERS.map((tier) => ({
      tier,
      model: resolve('models', name, tier, cfg?.models[name]),
      fallback: fallbacks[name][tier],
      effort: resolve('effort', name, tier, cfg?.effort[name]),
    }));
    setup.agents.push({ name, installed: have.includes(name), roles, tiers });
  }
  return setup;
}

export async function doctor() {
  const have = installed();
  for (const name of Object.keys(ADAPTERS)) console.log(`${name.padEnd(8)} ${have.includes(name) ? 'installed' : 'not found'}`);
  try {
    const root = await repoRoot(process.cwd());
    const cfg = loadConfig(root);
    console.log(`\nIn this repository:\n  builder   ${cfg.builder}\n  verifier  ${cfg.verifier}${cfg.sameModel ? '  (same agent as builder)' : ''}`);
    console.log(`  designer  ${cfg.designer}\n  critic    ${cfg.critic}\n  style     ${cfg.style || 'not chosen: you will be asked (set one with "orch style")'}\n  design pass after build: ${cfg.design ? 'on, when interface files change' : 'off (use --design, or set "design": true)'}`);
    console.log(`  checks    ${cfg.checks.length ? cfg.checks.join(' | ') : 'none configured'}`);
    console.log(`  reviewers ${cfg.reviewers.map((r) => `${r.lens}:${r.agent}`).join('  ')}`);
    for (const note of cfg.notes) console.log(`  note      ${note}`);
    if (cfg.installed.length === 1) console.log(`\n  One agent installed: ${cfg.installed[0]} does every job, and each job gets the model its size calls for.`);
    console.log('\n  job sizes:');
    for (const role of Object.keys(ROLES)) console.log(`    ${role.padEnd(12)} ${sizeOf(role, cfg)}`);
    for (const r of cfg.reviewers) console.log(`    ${r.lens.padEnd(12)} ${lensSize(r.lens)}`);
    const used = [...new Set([cfg.builder, cfg.verifier, cfg.designer, cfg.critic, cfg.auditor, ...cfg.reviewers.map((r) => r.agent)])];
    console.log('\n  model/effort by job size (light = small low-risk edits, standard = most work, heavy = risky code, audits, failed rounds):');
    for (const a of used) {
      if (!TIERS.some((t) => resolve('models', a, t, cfg.models[a]) || resolve('effort', a, t, cfg.effort[a]))) continue;
      const row = TIERS.map((t) => `${t} ${resolve('models', a, t, cfg.models[a]) || 'its default'}${resolve('effort', a, t, cfg.effort[a]) ? `/${resolve('effort', a, t, cfg.effort[a])}` : ''}`);
      console.log(`    ${a.padEnd(7)} ${row.join('   ')}`);
    }
    if (used.includes('claude')) console.log(`  claude runs ${cfg.lean ? 'lean: file tools only, no MCP servers or skills' : 'with all its tools, MCP servers and skills ("lean": false)'}`);
  } catch (e) {
    console.log(`\n${e.message}`);
  }
  return 0;
}
