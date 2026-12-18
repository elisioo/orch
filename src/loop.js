import fs from 'node:fs';
import path from 'node:path';
import { diff, snapshot } from './git.js';
import { runShell } from './proc.js';
import { describeChange, formatIssues, parseVerdict } from './prompts.js';
import { escalate, readTier } from './routing.js';
import { log } from './util.js';

async function runChecks(root, checks, timeoutMs) {
  const failures = [];
  for (const cmd of checks) {
    const res = await runShell(cmd, { cwd: root, timeoutMs });
    const ok = res.code === 0;
    log(`   ${ok ? 'pass' : 'FAIL'}  ${cmd}`);
    if (!ok) {
      const output = `${res.stdout}\n${res.stderr}`.trim();
      failures.push(`Command: ${cmd}\nExit code: ${res.timedOut ? 'timed out' : res.code}\nOutput (last part):\n${output.slice(-4000)}`);
    }
  }
  return failures;
}

// One writer, free checks, one different reader; problems go back to the writer.
// prompts: { first(), fix(issuesText, source, resumed), verify(changeDescription) }
// skipRead(change) may return a reason to accept green checks without paying for an agent review.
// tiers: { write, read(change) } choose how much model each side gets; the writer moves up a tier when a round fails.
export async function runLoop({ root, cfg, session, base, writer, reader, tag, verbs, prompts, skipRead = null, tiers = {} }) {
  let writeTier = tiers.write || 'standard';
  let checkFailures = 0;
  let writerSession = null;
  let issuesText = null;
  let source = null;
  const summaries = [];
  let outcome = { passed: false, reason: 'ran out of rounds' };

  for (let round = 1; round <= cfg.maxRounds; round++) {
    if (round > 1) writeTier = escalate(writeTier, source, checkFailures);
    log(`\n${tag} round ${round}: ${session.label(writer, writeTier)} ${round === 1 ? verbs.first : 'fixes'}`);
    const prompt = round === 1 ? prompts.first() : prompts.fix(issuesText, source, Boolean(writerSession));
    let written = await session.call(writer, { tag: `${tag}${round}-write`, prompt, cwd: root, write: true, sessionId: writerSession, tier: writeTier });
    if (written.error && writerSession) {
      log(`   could not resume the session (${written.error}); starting fresh`);
      written = await session.call(writer, { tag: `${tag}${round}-write-retry`, prompt: prompts.fix(issuesText, source, false), cwd: root, write: true, tier: writeTier });
    }
    if (written.error) return { passed: false, reason: `${writer} failed: ${written.error}` };
    writerSession = written.sessionId;
    summaries.push(cfg.maxRounds > 1 && round > 1 ? `Round ${round} fixes:\n${written.text.trim()}` : written.text.trim());

    const writtenTree = await snapshot(root);
    const change = await diff(root, base, writtenTree);
    if (!change.files.length) return { passed: false, reason: `${writer} changed no files. Its reply:\n${written.text.trim()}` };
    log(`   ${change.files.length} file(s) changed in total`);

    if (cfg.checks.length) {
      log('   checks:');
      const failures = await runChecks(root, cfg.checks, cfg.timeoutMs);
      if (failures.length) {
        issuesText = failures.join('\n\n');
        source = 'checks';
        checkFailures++;
        outcome = { passed: false, reason: `checks still failing after round ${round}:\n${issuesText}` };
        continue;
      }
    }

    const skipped = skipRead ? skipRead(change) : null;
    if (skipped) {
      log(`   agent review skipped: ${skipped}`);
      return { passed: true, round, summary: summaries.join('\n\n'), stat: change.stat, files: change.files, minor: [], skipped };
    }

    const readerTier = (tiers.read || readTier)(change);
    log(`   ${session.label(reader, readerTier)} ${verbs.read}`);
    const patchFile = path.join(session.runDir, `${tag}${round}.diff`);
    fs.writeFileSync(patchFile, change.patch);
    const read = await session.call(reader, {
      tag: `${tag}${round}-read`,
      prompt: prompts.verify(describeChange(change, patchFile, cfg.inlineDiffChars)),
      cwd: root,
      tier: readerTier,
    });
    if (read.error) return { passed: false, reason: `${reader} failed: ${read.error}` };
    if ((await snapshot(root)) !== writtenTree) {
      return { passed: false, reason: `${reader} edited files, which a reviewing agent must not do. Check "git diff" before trusting this change.` };
    }
    const verdict = parseVerdict(read.text);
    if (!verdict) return { passed: false, reason: `${reader} gave no readable verdict. Its reply:\n${read.text.trim()}` };

    if (!verdict.blockers.length) {
      return {
        passed: true,
        round,
        summary: summaries.join('\n\n'),
        stat: change.stat,
        files: change.files,
        minor: verdict.issues.filter((i) => !verdict.blockers.includes(i)),
      };
    }
    log(`   ${verdict.blockers.length} blocking issue(s) found`);
    issuesText = formatIssues(verdict.blockers);
    source = 'reader';
    outcome = { passed: false, reason: `blocking issues remain after round ${round}:\n${issuesText}` };
  }
  return outcome;
}

// One sentence on what the stages did and one on what to do next. about prefixes what came before the stages;
// otherwise is the outcome when there were no stages to run.
export function stageOutcome(stages, about = '', otherwise = null) {
  if (!stages.length) return otherwise;
  const failed = stages.find((s) => !s.outcome.passed);
  const lead = about ? `${about} ` : '';
  if (failed) {
    return {
      done: `${lead}${failed.name} did not pass: ${failed.outcome.reason}`,
      next: 'The agents\' changes are still in your working tree. Read the blocking issues in the report, then run it again with more detail, or fix them by hand.',
    };
  }
  const last = stages.at(-1).outcome;
  const files = last.files?.length || 0;
  const summary = stages.map((s) => s.outcome.summary?.trim()).filter(Boolean).join(' ');
  const how = stages.map((s) => `${s.name} passed in ${s.outcome.round} round${s.outcome.round === 1 ? '' : 's'}`).join(', ');
  const minor = stages.some((s) => s.outcome.minor.length);
  return {
    done: `${lead}${how}, changing ${files} file${files === 1 ? '' : 's'}.${summary ? ` ${summary}` : ''}`,
    next: `Look over the changes with "git diff"${minor ? ' and the non-blocking notes in the report' : ''}, try them out, then commit.`,
  };
}

export function finish({ root, session, stages, preface = [], about = '', otherwise = null }) {
  const out = [...preface];
  const failed = stages.find((s) => !s.outcome.passed);
  for (const s of stages) {
    const o = s.outcome;
    if (!o.passed) {
      out.push(`${s.name}: NOT PASSED: ${o.reason}`, '');
      continue;
    }
    const how = o.skipped ? `Checks green. Agent review skipped to save tokens (${o.skipped}); add --verify to force one.` : `Checks green and ${s.reader} approved.`;
    out.push(`${s.name}: PASSED in ${o.round} round(s). ${how}`, '', `${s.writer}'s summary:\n${o.summary}`);
    if (o.minor.length) out.push('', `Non-blocking notes from ${s.reader}:\n${formatIssues(o.minor)}`);
    out.push('');
  }
  const last = stages.filter((s) => s.outcome.passed).pop();
  if (last) out.push(last.outcome.stat, '');
  if (stages.length) {
    out.push(
      failed
        ? 'The agents\' changes are still in your working tree. Use "git diff" to see them.'
        : 'Nothing is committed. Look over "git diff", then commit.',
      '',
    );
  }
  out.push(
    'Usage:',
    session.usageTable(),
    '',
    `Full prompts and replies: ${path.relative(root, session.runDir)}`,
  );
  session.finishWith(stageOutcome(stages, about, otherwise));
  const report = out.join('\n');
  fs.writeFileSync(path.join(session.runDir, 'result.txt'), report);
  console.log(`\n${report}`);
  return failed ? 1 : 0;
}
