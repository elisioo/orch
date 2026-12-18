#!/usr/bin/env node
import { build, design } from '../src/commands/build.js';
import { dashboard } from '../src/commands/dashboard.js';
import { review } from '../src/commands/review.js';
import { doctor, init } from '../src/commands/setup.js';
import { guard, secure } from '../src/commands/secure.js';
import { setStyle, styles } from '../src/commands/style.js';
import { INSIDE } from '../src/proc.js';
import { parseArgs } from '../src/util.js';

const HELP = `orch: agents write, checks and a different agent verify, you read the result.

  orch build "<task>"     Build-verify loop: agent writes, checks run, another agent verifies, issues go back.
                            --builder <agent>  --verifier <agent>  --rounds <n>
                            --files a.js,b.js   hand these files to the builder up front (it finds likely ones itself otherwise)
                            --verify            always run the agent review, even on a small tested change
                            --tier light|standard|heavy   pin the model size for this run (any command); normally each
                                                call gets the smallest model that fits the job, moving up when a round fails
                            --design      then a designer agent polishes the interface and a critic reviews it
                            --no-design   skip that for one run when it is on in orch.config.json
  orch design "<task>"    Design loop only: designer agent works on the interface, a different agent critiques it.
                            --designer <agent>  --critic <agent>  --rounds <n>
                            --style <name>   also works on build; without it you are shown the list to pick from
  orch secure             Security agent: audits the application for loopholes, then a second agent fixes
                          what is exploitable and the auditor re-checks each fix.
                            --no-fix   report only    --auditor <agent>
  orch guard              No agents, instant: adds sensitive files to .gitignore, and finds secrets and
                          key files that git would commit.
                            --untrack        stop tracking sensitive files already in git (kept on disk)
                            --install-hook   run the guard before every commit in this repository
  orch styles             List the design styles.
  orch style [name]       Choose this repository's default style (shows the list if you give no name).
  orch review            Team of reviewers, one area each, over your uncommitted changes.
                            --base <ref>   review everything since a branch or commit instead
  orch init               Create orch.config.json and AGENTS.md in this repository.
  orch dashboard          Open a local token-usage dashboard for this repository and print its URL.
                            --all   open on every project orch has run in (works outside a repository too)
  orch doctor             Show which agents are installed and who does what here.

Agents: codex, agy (Antigravity), claude. Run it from inside the repository you are working on.`;

const [command, ...argv] = process.argv.slice(2);

try {
  const { flags, rest } = parseArgs(argv, ['builder', 'verifier', 'designer', 'critic', 'auditor', 'style', 'rounds', 'base', 'files', 'tier']);
  if (process.env[INSIDE] && ['build', 'design', 'secure', 'review'].includes(command)) {
    throw new Error('You are an agent already working inside an orch run. Do the task yourself, directly; do not start orch again.');
  }
  let code;
  if (command === 'build') code = await build(rest.join(' '), flags);
  else if (command === 'design') code = await design(rest.join(' '), flags);
  else if (command === 'secure') code = await secure(flags);
  else if (command === 'guard') code = await guard(flags);
  else if (command === 'styles') code = await styles();
  else if (command === 'style') code = await setStyle(rest[0]);
  else if (command === 'review') code = await review(flags);
  else if (command === 'init') code = await init();
  else if (command === 'dashboard') code = await dashboard(flags);
  else if (command === 'doctor') code = await doctor();
  else {
    console.log(HELP);
    code = command && command !== 'help' && command !== '--help' ? 2 : 0;
  }
  process.exitCode = code;
} catch (e) {
  console.error(`orch: ${e.message}`);
  process.exitCode = 2;
}
