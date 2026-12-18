import fs from 'node:fs';
import path from 'node:path';
import { Session } from '../adapters.js';
import { loadConfig } from '../config.js';
import { git, ignoreOrchDir, repoRoot, snapshot } from '../git.js';
import { clean, describe, ensureIgnored, scan } from '../guard.js';
import { finish, runLoop } from '../loop.js';
import { runShell } from '../proc.js';
import { explain } from '../failures.js';
import { auditPrompt, formatIssues, parseVerdict, reauditPrompt, secureFixPrompt, fixPrompt } from '../prompts.js';
import { log, stamp } from '../util.js';

const HOOK_MARK = '# installed by orch guard';
const HOOK = `#!/bin/sh
${HOOK_MARK}
orch guard --staged || {
  echo ""
  echo "orch guard stopped this commit. Fix what is listed above and commit again."
  exit 1
}
`;

async function installHook(root) {
  const file = path.resolve(root, (await git(root, ['rev-parse', '--git-path', 'hooks/pre-commit'])).trim());
  if (fs.existsSync(file) && !fs.readFileSync(file, 'utf8').includes(HOOK_MARK)) {
    throw new Error(`A pre-commit hook already exists at ${file}. Add this line to it yourself: orch guard --staged || exit 1`);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, HOOK, { mode: 0o755 });
  console.log('Installed. Every "git commit" in this repository now runs the guard first, so a secret is stopped before it can be pushed.');
  return 0;
}

export async function guard(flags) {
  const root = await repoRoot(process.cwd());
  if (flags['install-hook']) return installHook(root);

  const added = await ensureIgnored(root);
  if (added.length) console.log(`Added to .gitignore:\n${added.map((p) => `  ${p}`).join('\n')}\n`);

  let result = await scan(root, { staged: Boolean(flags.staged) });
  if (flags.untrack && result.sensitiveTracked.length) {
    await git(root, ['rm', '--cached', '--quiet', '--', ...result.sensitiveTracked]);
    console.log(`Stopped tracking (files are still on your disk):\n${result.sensitiveTracked.map((f) => `  ${f}`).join('\n')}`);
    console.log('Commit this change. If these files were ever pushed, rotate the secrets inside them.\n');
    result = await scan(root);
  }
  if (clean(result)) {
    console.log(flags.staged ? 'orch guard: nothing sensitive in this commit.' : 'No sensitive files tracked and no secrets found in files git would commit.');
    return 0;
  }
  console.log(describe(result, { staged: Boolean(flags.staged) }));
  return 1;
}

async function dependencyAudit(root, timeoutMs) {
  if (!fs.existsSync(path.join(root, 'package-lock.json'))) return null;
  const res = await runShell('npm audit --omit=dev', { cwd: root, timeoutMs: Math.min(timeoutMs, 120_000) });
  return res.code === 0 ? null : `${res.stdout}\n${res.stderr}`.trim().slice(-3000);
}

export async function secure(flags) {
  const root = await repoRoot(process.cwd());
  const cfg = loadConfig(root, flags);
  await ignoreOrchDir(root);
  for (const note of cfg.notes) log(`note: ${note}`);
  const session = new Session({ command: 'secure', repo: root, runDir: path.join(root, '.orch', 'runs', `${stamp()}-secure`), timeoutMs: cfg.timeoutMs, models: cfg.models, effort: cfg.effort, tier: cfg.tier, lean: cfg.lean, agents: cfg.agents });

  log('guard: checking .gitignore, tracked files and secrets (no agent)');
  const added = await ensureIgnored(root);
  if (added.length) log(`   added to .gitignore: ${added.join('  ')}`);
  const guardResult = await scan(root);
  const guardText = describe(guardResult);
  log(clean(guardResult) ? '   clean' : `   ${guardResult.sensitiveTracked.length} sensitive tracked file(s), ${guardResult.secrets.length} possible secret(s)`);

  log('dependencies: npm audit (no agent)');
  const deps = await dependencyAudit(root, cfg.timeoutMs);
  log(deps ? '   vulnerable packages reported' : '   nothing reported, or not an npm project');

  log(`\naudit: ${session.label(cfg.auditor, 'heavy')} looks for loopholes`);
  const base = await snapshot(root);
  const audit = await session.call(cfg.auditor, { tag: 'audit', prompt: auditPrompt(guardText, deps), cwd: root, tier: 'heavy' });
  if (audit.error) throw new Error(`The security audit did not run: ${explain(audit.failure, audit.handoffs)}\n${audit.failure.advice}`);
  if ((await snapshot(root)) !== base) throw new Error(`${audit.agent} edited files during a read-only audit. Check "git diff".`);
  const auditor = audit.agent;
  const verdict = parseVerdict(audit.text);
  if (!verdict) throw new Error(`${auditor} gave no readable verdict. Its reply is in ${path.relative(root, session.runDir)}`);
  const minor = verdict.issues.filter((i) => !verdict.blockers.includes(i));
  log(`   ${verdict.blockers.length} exploitable, ${minor.length} hardening`);

  const preface = ['SECURITY AUDIT', ''];
  if (guardText) preface.push(guardText);
  if (verdict.blockers.length) preface.push(`Exploitable problems found by ${auditor}:\n${formatIssues(verdict.blockers)}`, '');
  if (minor.length) preface.push(`Hardening suggestions (not fixed automatically):\n${formatIssues(minor)}`, '');
  if (!verdict.blockers.length && !guardText) preface.push(`${auditor} found nothing exploitable.`, '');

  const stages = [];
  if (verdict.blockers.length && !flags['no-fix']) {
    const findings = formatIssues(verdict.blockers);
    const outcome = await runLoop({
      root,
      cfg,
      session,
      base,
      writer: cfg.builder,
      reader: cfg.auditor,
      tag: 'secure',
      verbs: { first: 'fixes the findings', read: 're-audits' },
      prompts: {
        first: () => secureFixPrompt(findings, cfg.checks),
        fix: (issues, source, resumed) => fixPrompt(`Fix these security findings:\n${findings}`, issues, source, resumed),
        verify: (change) => reauditPrompt(findings, change, cfg.checks),
      },
    });
    stages.push({ name: 'Security fixes', writer: cfg.builder, reader: cfg.auditor, outcome });
  }
  // The guard result above is from before the fixes; judge the run on what is in the files now.
  const guardNow = stages.length ? await scan(root) : guardResult;
  if (!clean(guardResult)) {
    preface.push(
      clean(guardNow)
        ? 'After the fixes, the scan is clean. Anything listed above that was ever committed is still in git history: rotate it.'
        : `Still present after this run:\n${describe(guardNow)}`,
      '',
    );
  }
  const unresolved = (verdict.blockers.length && flags['no-fix']) || !clean(guardNow);
  const found = verdict.blockers.length;
  const about = `The security audit found ${found} exploitable problem${found === 1 ? '' : 's'}${minor.length ? ` and ${minor.length} hardening suggestion${minor.length === 1 ? '' : 's'}` : ''}.`;
  const otherwise = !clean(guardNow)
    ? { done: `${about} Sensitive files or possible secrets are still in the repository.`, next: 'Remove them from git as the report says, rotate any secret that was ever pushed, then commit the .gitignore change.' }
    : found
      ? { done: `${about} They were not fixed (--no-fix).`, next: 'Fix them by hand, or run orch secure without --no-fix.' }
      : { done: about, next: minor.length ? 'Nothing urgent. Read the hardening suggestions in the report and apply the ones that fit.' : 'Nothing to do. Run orch secure again after big changes.' };
  const code = finish({ root, session, stages, preface, about, otherwise });
  return code || (unresolved ? 1 : 0);
}
