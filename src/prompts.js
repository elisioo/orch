const VERDICT_FORMAT = `End your reply with exactly one fenced json block in this shape and nothing after it:
\`\`\`json
{"verdict": "pass" | "fail", "issues": [{"severity": "blocker" | "minor", "file": "path", "line": 0, "problem": "what is wrong", "fix": "what to do"}]}
\`\`\`
"blocker" means the change is wrong, unsafe, or does not do what was asked. "minor" means it works but could be better.
Use "fail" only when there is at least one blocker. An empty issues list with "pass" is a good answer when the work is sound.`;

function quote(task) {
  return `The user's request, verbatim:\n<<<\n${task}\n>>>`;
}

// The orchestrator runs the checks for free, so an agent that runs them too pays for the same answer twice.
function checkRule(checks) {
  return checks.length
    ? `- Do NOT run tests, linters, builds or any other command to check your work. The orchestrator runs these the moment you finish and sends you any failure:\n${checks.map((c) => `    ${c}`).join('\n')}\n- Work in as few steps as you can: do not explore beyond the files you need.`
    : '- No automated checks are configured, so be your own first reviewer.';
}

export function buildPrompt(task, checks, context = '') {
  return `You are the builder in a build-then-verify loop. Automated checks run when you finish, then a different agent reviews your change with fresh eyes.

${quote(task)}

Rules:
- Make the change in this repository. Follow AGENTS.md if the repository has one.
- Fix root causes. Do not add workarounds, and do not write comments that justify a shortcut.
- Add or update tests when behaviour changes.
- Do not commit, push, or switch branches.
${checkRule(checks)}
${context ? `\n${context}\n` : ''}
When you are done, reply with a short summary: what you changed, and anything you could not do.`;
}

export function fixPrompt(task, issuesText, source, resumed) {
  const head = resumed
    ? 'Your change did not pass.'
    : `You are the builder in a build-then-verify loop. An earlier attempt at the request below is already in the working tree and did not pass.\n\n${quote(task)}`;
  return `${head}

${source === 'checks' ? 'Automated checks failed:' : 'The reviewing agent found these blocking problems:'}

${issuesText}

Fix each one at its root cause in this repository. Do not weaken or delete a check or test to make it pass. Do not commit.
Do not run the checks yourself; the orchestrator runs them again when you finish.
Reply with a short summary of what you changed.`;
}

export function verifyPrompt(task, change, checks) {
  return `You are the verifier in a build-then-verify loop. A different agent made the change below. You have not seen its reasoning; judge only the result.

${quote(task)}

${change}

${checks.length ? `These commands were already run on this change and passed, so do not run them again: ${checks.join(' ; ')}` : 'No automated checks exist for this repository, so read with extra care.'}

The diff above is the whole change. Open other files only where you must to judge it. Check:
- Does the change do what the request asks, completely?
- Is there a bug, a broken edge case, or an unsafe operation?
- Do the tests really exercise the new behaviour, or only pass trivially?
- Did it weaken a test, lint rule, or type to get green?

Do not edit any file. Do not report style preferences.

${VERDICT_FORMAT}`;
}

export function designPrompt(task, guide, checks, builtFiles) {
  const job = builtFiles
    ? `The functionality for this request is already built, tested and verified by other agents. Do not change what it does.
Your job is the interface: how it looks, how it feels to use, and whether every state is designed. Interface files changed so far:
${builtFiles.map((f) => `    ${f}`).join('\n')}`
    : 'Build what the request asks. The interface is the point: a user should find it clear, pleasant and modern, not merely working.';
  return `You are the interface designer in a design-then-critique loop. Automated checks run when you finish, then a different agent critiques the interface.

${quote(task)}

${job}

Design guide:
<<<
${guide}
>>>

Rules:
- Read the existing interface code and theme tokens before you change anything.
- Follow AGENTS.md if the repository has one.
- Keep existing behaviour and tests intact.
- Do not commit, push, or switch branches.
${checks.length ? checkRule(checks) : ''}

When you are done, reply with: the design decisions you made and why, and a list of every component or package you installed and where it came from (or "installed nothing").`;
}

export function designFixPrompt(task, guide, issuesText, source, resumed) {
  const head = resumed
    ? 'Your interface work did not pass.'
    : `You are the interface designer in a design-then-critique loop. An earlier attempt at the request below is already in the working tree and did not pass.\n\n${quote(task)}\n\nDesign guide:\n<<<\n${guide}\n>>>`;
  return `${head}

${source === 'checks' ? 'Automated checks failed:' : 'The design critic found these blocking problems:'}

${issuesText}

Fix each one properly. Do not change what the feature does, do not weaken a check or test, and do not commit.
Reply with what you changed and anything you installed.`;
}

export function critiquePrompt(task, guide, change, checks) {
  return `You are the design critic in a design-then-critique loop. A different agent designed the interface change below. Judge what a user will see and feel.

${quote(task)}

${change}

${checks.length ? `These commands were already run and passed, so do not run them again: ${checks.join(' ; ')}` : ''}

The design guide the designer was given:
<<<
${guide}
>>>

You are reading code, not a screenshot, so work out what it renders: read the changed interface files, the theme tokens, and the components they use.

A blocker is any of:
- A state a user will reach that is missing or broken: loading, empty, error, disabled, focus, hover.
- An accessibility failure: unlabelled input, no keyboard path, no visible focus, text contrast below 4.5:1.
- It breaks at phone width, or in dark mode when the project has dark mode.
- It ignores the project's existing design system: hard-coded colours where tokens exist, a second palette, font, radius or component library.
- It shows one of the machine-made patterns the guide lists.
- A paid, Pro or sign-up-only component was used, or something was installed that the change does not use.
- The designer changed what the feature does.
Everything else, including taste, is "minor".

Do not edit any file.

${VERDICT_FORMAT}`;
}

const SECURITY_CHECKLIST = `- Access control: every route, server action and API handler checks who is calling and whether they may touch that record. Look for IDs taken from the request and used without an ownership check.
- Database rules: row-level security policies (Supabase and similar) exist for every table and are not "true" for everyone.
- Injection: SQL or NoSQL built from strings, shell commands, file paths and URLs built from user input (path traversal, SSRF).
- Output: user content rendered as HTML without escaping (XSS), open redirects.
- Secrets: keys in source, in client-side code or bundles (for example a secret behind a NEXT_PUBLIC_ name), in logs or error messages.
- Sessions and auth: weak password hashing, tokens that never expire, missing CSRF protection on cookie-authenticated changes, no rate limit on login, sign-up or reset.
- Payments and webhooks: webhook signatures verified (Stripe and others), prices and amounts taken from the server, never from the client.
- Uploads: type and size checked, files not served from an executable location.
- Configuration: wildcard CORS with credentials, debug modes, missing security headers, verbose errors sent to users.`;

export function auditPrompt(guardText, deps) {
  return `You are the security auditor for this application. Find the loopholes an attacker would use.

Start from the entry points (routes, API handlers, server actions, webhooks, database policies, auth code, config) and follow user input from where it enters to where it is used. Check at least:
${SECURITY_CHECKLIST}

${guardText ? `An automated scan already found this. Confirm it and include it in your findings:\n${guardText}` : 'An automated scan found no committed secret files or key patterns, so spend your time on logic.'}
${deps ? `\nThe dependency audit reported:\n${deps}\nReport a package only if this application uses the vulnerable part.` : ''}

Report only what you can point to in the code, with the file and line, how it would be exploited, and the fix. Never print the value of a secret; name the file and line.
Do not open .env files or key files: you do not need the values, only how the code uses them.
"blocker" means exploitable now. "minor" means hardening that lowers risk.
Do not edit any file.

${VERDICT_FORMAT}`;
}

export function secureFixPrompt(findings, checks) {
  return `You are fixing security problems that an independent auditor found in this application. Automated checks run when you finish, then the auditor checks every fix.

Findings:
${findings}

Rules:
- Fix each finding at its root, in the place the check belongs (the server, the database policy), not by hiding it in the interface.
- Move any secret out of the code into an environment variable, add its name with an empty value to .env.example, and never write a real secret value anywhere.
- Do not change behaviour beyond what the fix needs. Add a test that would fail if the hole were reopened, where a test is possible.
- Do not weaken a check or test. Do not commit, push, or switch branches.
${checks.length ? checkRule(checks) : ''}

Reply with: what you did for each finding by number, and anything the owner must do by hand (rotate a key, set an environment variable, run a migration).`;
}

export function reauditPrompt(findings, change, checks) {
  return `You are the security auditor. Another agent has attempted to fix the findings below. Check each fix.

Original findings:
${findings}

${change}

${checks.length ? `These commands were already run and passed, so do not run them again: ${checks.join(' ; ')}` : ''}

For every finding: is the hole really closed, including by other routes to the same data? Did the fix open a new hole or break access for legitimate users? Was a secret value written anywhere?
A blocker is a finding that is still exploitable or a new exploitable problem. Do not edit any file.

${VERDICT_FORMAT}`;
}

export const LENSES = {
  design: 'Interface design: visual hierarchy, spacing and type consistency, use of the project\'s theme tokens and components, missing states (loading, empty, error, focus), responsiveness, accessibility, and generic machine-made styling.',
  correctness: 'Correctness and edge cases: logic errors, wrong conditions, unhandled empty/null/boundary inputs, race conditions, broken error paths.',
  security: 'Security: injection, missing authorisation or validation, secrets in code, unsafe file or network access, data exposure.',
  simplicity: 'Simplicity: duplicated logic, dead code, needless abstraction, things an existing helper in this repository already does.',
  tests: 'Tests: behaviour that changed without a test, tests that cannot fail, assertions that check the wrong thing.',
};

export function reviewPrompt(lensName, change) {
  return `You are one reviewer in a team. Each reviewer covers one area; yours is below. Stay inside it, because the others cover the rest.

Your area: ${LENSES[lensName] || lensName}

${change}

Read the changed files in this repository and whatever they touch. Report only problems you can point to in the code. Do not edit any file.

${VERDICT_FORMAT}`;
}

export function describeChange(d, patchFile, cap) {
  const head = `Changed files:\n${d.stat || '(none)'}`;
  if (d.patch.length <= cap) return `${head}\n\nDiff:\n\`\`\`diff\n${d.patch}\n\`\`\``;
  return `${head}\n\nThe diff is large. Read it from ${patchFile}`;
}

export function parseVerdict(text) {
  const candidates = [];
  for (const m of text.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)) candidates.push(m[1]);
  const lastBrace = text.lastIndexOf('{"verdict"');
  if (lastBrace !== -1) candidates.push(text.slice(lastBrace, text.lastIndexOf('}') + 1));
  for (const c of candidates.reverse()) {
    try {
      const v = JSON.parse(c.trim());
      if (v && (v.verdict === 'pass' || v.verdict === 'fail')) {
        const issues = Array.isArray(v.issues) ? v.issues.filter((i) => i && i.problem) : [];
        let blockers = issues.filter((i) => i.severity !== 'minor');
        if (v.verdict === 'fail' && !blockers.length) {
          blockers = issues.length ? issues : [{ problem: 'The verifier failed the change without naming a problem; read its reply in the run folder.' }];
        }
        return { issues, blockers };
      }
    } catch {}
  }
  return null;
}

export function formatIssues(issues) {
  return issues
    .map((i, n) => `${n + 1}. ${i.file ? `${i.file}${i.line ? `:${i.line}` : ''} - ` : ''}${i.problem}${i.fix ? `\n   Fix: ${i.fix}` : ''}`)
    .join('\n');
}
