import fs from 'node:fs';
import path from 'node:path';
import { Session } from '../adapters.js';
import { loadConfig } from '../config.js';
import { diff, headTree, ignoreOrchDir, repoRoot, resolveTree, snapshot } from '../git.js';
import { describeChange, formatIssues, parseVerdict, reviewPrompt } from '../prompts.js';
import { lensTier } from '../routing.js';
import { log, stamp } from '../util.js';

export async function review(flags) {
  const root = await repoRoot(process.cwd());
  const cfg = loadConfig(root, flags);
  await ignoreOrchDir(root);

  const from = flags.base ? await resolveTree(root, flags.base) : await headTree(root);
  const before = await snapshot(root);
  const change = await diff(root, from, before);
  if (!change.files.length) {
    console.log(`Nothing to review: no changes against ${flags.base || 'the last commit'}.`);
    return 0;
  }

  const runDir = path.join(root, '.orch', 'runs', `${stamp()}-review`);
  const session = new Session({ runDir, timeoutMs: cfg.timeoutMs, models: cfg.models, effort: cfg.effort, tier: cfg.tier, lean: cfg.lean });
  const patchFile = path.join(runDir, 'change.diff');
  fs.writeFileSync(patchFile, change.patch);
  const described = describeChange(change, patchFile, cfg.inlineDiffChars);

  log(`reviewing ${change.files.length} file(s) against ${flags.base || 'the last commit'}`);
  for (const r of cfg.reviewers) log(`   ${r.lens}: ${session.label(r.agent, lensTier(r.lens, change))}`);

  const results = await Promise.all(
    cfg.reviewers.map(async (r) => {
      const res = await session.call(r.agent, { tag: `review-${r.lens}`, prompt: reviewPrompt(r.lens, described), cwd: root, tier: lensTier(r.lens, change) });
      const verdict = res.error ? null : parseVerdict(res.text);
      log(`   ${r.lens} done (${res.seconds}s)`);
      return { ...r, error: res.error || (verdict ? null : 'no readable verdict'), verdict };
    }),
  );

  const out = [];
  let blockers = 0;
  for (const level of ['blocker', 'minor']) {
    const section = [];
    for (const r of results) {
      if (!r.verdict) continue;
      const picked = level === 'blocker' ? r.verdict.blockers : r.verdict.issues.filter((i) => !r.verdict.blockers.includes(i));
      if (!picked.length) continue;
      if (level === 'blocker') blockers += picked.length;
      section.push(`[${r.lens}, by ${r.agent}]\n${formatIssues(picked)}`);
    }
    if (section.length) out.push(level === 'blocker' ? 'BLOCKING' : 'WORTH A LOOK', '', section.join('\n\n'), '');
  }
  if (!out.length) out.push('No problems found.', '');
  const failed = results.filter((r) => r.error);
  const touched = (await snapshot(root)) !== before;
  if (touched) out.push('WARNING: a reviewer edited files, which it must not do. Check "git diff".', '');
  if (failed.length) out.push(`Reviewers that did not finish: ${failed.map((r) => `${r.lens} (${r.agent}: ${r.error})`).join('; ')}`, '');
  out.push('Usage:', session.usageTable(), '', `Full prompts and replies: ${path.relative(root, runDir)}`);

  const report = out.join('\n');
  fs.writeFileSync(path.join(runDir, 'result.txt'), report);
  console.log(`\n${report}`);
  return blockers || failed.length || touched ? 1 : 0;
}
