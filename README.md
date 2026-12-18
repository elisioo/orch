# orch

A small orchestrator for coding agents. It runs the loop where one agent writes, free automated checks run, and a *different* agent verifies, with problems sent back to the writer until the change passes.

Works with **Codex** (`codex`), **Antigravity** (`agy`) and **Claude Code** (`claude`). It calls the CLIs you already have installed and logged in; it has no API keys and no dependencies of its own.

## Install

```powershell
cd D:\orchestrator
npm link
```

That puts `orch` on your PATH. Check what it found:

```powershell
orch doctor
```

## Use it in a project

Run these from inside the repository you are working on.

```powershell
orch init
```

Creates `orch.config.json` (it picks up `typecheck`, `lint` and `test` scripts from `package.json`), an `AGENTS.md` that all agents read, and a `CLAUDE.md` that points Claude at it.

```powershell
orch build "add a password reset endpoint with rate limiting"
```

1. The orchestrator finds the files your request most likely touches and reads them itself, for free, then hands them to the builder with your words verbatim.
2. The builder makes the change. It is told not to run the checks, because step 3 does that for nothing.
3. Your checks run. If one fails, the output goes straight back to the builder. No reviewer tokens are spent.
4. The verifier agent reviews the diff **only when checks cannot vouch for the change**: it is over 120 changed lines, touches a sensitive path (auth, payments, migrations, uploads...), came with no test, or you have no checks. `--verify` forces a review; `"verify": "always"` makes that permanent.
5. Blocking issues go back to the builder (same session, so it keeps its context). Minor notes are shown to you at the end and do not cause another round.
6. It stops when the change passes or after `maxRounds` (default 3). Nothing is ever committed.

```powershell
orch build --design "add a billing page that lists invoices"
orch design "make the settings page clearer and more modern"
```

The design loop. A **designer** agent works on the interface with a design guide in its prompt, your checks run, then a different agent acts as **design critic** and blocks on missing states (loading, empty, error, focus), accessibility failures, breaking at phone width, ignoring the project's theme tokens, machine-made styling, or paid components. Blocking problems go back to the designer.

- `orch build --design` runs the normal build-verify loop first, then the design loop, and only when interface files (`.tsx`, `.jsx`, `.vue`, `.css`, `.html`...) were changed. The designer is told the behaviour is finished and must not change.
- `orch design` runs the design loop on its own, for polishing or redesigning something that exists.
- Set `"design": true` in `orch.config.json` to make every `orch build` do this; `orch init` turns it on for React, Next, Vue, Svelte and Astro projects. `--no-design` skips it for one run.

### Choosing a style

```powershell
orch styles
orch design --style glass "redesign the pricing page"
orch style dashboard
```

`orch styles` lists the presets: `shadcn` (clean and neutral, the default), `coss` (coss ui on Base UI), `glass`, `motion`, `dashboard`, `minimal`, `bold`. `--style` picks one for a single run, on `orch design` or `orch build`. `orch style <name>` saves one as the project default; with no name it shows a numbered list to pick from. If a design run starts with no style chosen, you get that same list before any agent starts.

Each preset is a short file in [design/styles](design/styles). To add your own, drop in another `.md` file: the file name is the style name, the first line is its one-line description, and the rest are the rules.

The design guide has four layers, later ones winning:

1. [design/guide.md](design/guide.md): principles, shadcn/ui as the base, and the patterns to avoid.
2. [design/references.md](design/references.md): the reference libraries and when to reach for each. Add rows here as you collect more.
3. The chosen style preset.
4. `DESIGN.md` in your project: your brand, fonts, colours, allowed libraries, and things you never want.

The designer is told to use only free, open-source components, never to sign up or pay, and to list everything it installs. The critic reads code, not a screenshot: it reasons about what the code renders, so still look at the page yourself.

## Security

```powershell
orch guard
orch guard --untrack
orch guard --install-hook
```

The guard uses no agents and no tokens; it finishes in about a second.

- It adds the usual sensitive files to `.gitignore` if they are not already covered: `.env` and `.env.*` (keeping `.env.example`), key and certificate files, `credentials.json`, service-account files, `secrets/`, `.aws/`, `.vercel/`, Terraform state.
- It lists sensitive files git is **already tracking**. `.gitignore` does nothing for those; `--untrack` removes them from git while leaving them on your disk.
- It scans every file git would commit for key-shaped strings (AWS, GitHub, Stripe, Slack, Google, AI provider keys, private keys, hard-coded passwords) and reports file and line, never the value.
- `--install-hook` makes git run the guard before every commit in that repository and stop the commit if something sensitive is in it. That is the protection for pushing to GitHub: a secret that is never committed can never be pushed.

`orch build` and `orch design` run the `.gitignore` step when they start, and scan the files the agents changed when they finish.

The guard matches known shapes. It cannot recognise a secret with no recognisable shape, and it cannot remove one from history: if a secret was ever pushed, rotate it.

```powershell
orch secure
orch secure --no-fix
```

The security agent, for the loopholes a pattern scan cannot see.

1. The guard and `npm audit` run first, for free, and their findings go to the auditor.
2. The **auditor** agent reads the application from its entry points: access control on every route, database row-level rules, injection, XSS, secrets reaching the client, sessions and rate limits, webhook signatures and payment amounts, uploads, CORS and headers.
3. Exploitable findings go to a different agent to **fix**, your checks run, and the auditor re-checks every fix. Hardening suggestions are listed for you but not applied.

`--no-fix` gives the report only. The auditor defaults to your verifier agent; set `"auditor"` in `orch.config.json` to change it. This audits the whole application, so it costs more tokens than a build; run it before a release or after touching auth, payments or data access, not on every change. An agent audit lowers risk; it is not a penetration test and will not find everything.

## Review

```powershell
orch review
orch review --base main
```

A team of reviewers, one area each (correctness, security, simplicity), run in parallel across your agents and produce one merged report. The first form reviews uncommitted work; the second reviews everything since `main`.

Exit code is `0` for passed, `1` for not passed, `2` for a usage or setup error, so it can be chained or used in a hook.

## Token use

An agent re-sends its whole conversation on every step it takes, so cost follows the number of steps, not the size of the change. The orchestrator saves tokens by doing the free steps itself. Measured on one small task (add discount codes to a cart function, 2 files, tests passing each time), Codex as builder:

| How | Tokens |
|---|---|
| Codex on its own, default prompt | about 126,000 |
| The same with reasoning effort set to low | about 126,000 |
| Told not to run the tests itself | about 82,000 |
| Also handed the two relevant files up front | about 41,000 |
| Agent review on top (Antigravity) | add about 26,000 |

So `orch build` on this task went from about 152,000 tokens (build plus review) to about 42,000. This is one task on one small repository; expect the ratio to vary, and less benefit when the orchestrator guesses the wrong files. Use `--files` to name them when you know.

What does not save tokens, from the same measurements: a lower effort setting, or a cheaper model. Those lower the price per token (and how fast a subscription limit is used up), not the count. That is what model routing, below, is for.

### Model routing

Every agent call is given a size, and the size picks the model. For Claude:

| Size | Model / effort | Used for |
|---|---|---|
| `light` | `haiku` / low | Builds that are short, low-risk wording jobs (typo, rename, docs, comments, formatting); the simplicity reviewer |
| `standard` | `sonnet` / medium | Every other build and fix, design and critique, reviews of ordinary changes |
| `heavy` | `opus` / high | Reviews of sensitive paths (auth, payments, migrations...) or of more than 400 changed lines; the security audit |

The builder starts cheap and moves up one size when a round fails: on a reviewer's blocker, or when the checks fail a second time. So the big model writes code only after a smaller one has shown it was not enough, and reads code where a missed bug costs most. Each round's log line and the usage table name the model that ran.

- `--tier light|standard|heavy` pins one size for a whole run.
- `"models": { "claude": { "heavy": "sonnet" } }` changes one size (for example when your plan has no Opus); `"models": { "claude": "sonnet" }` uses one model for everything. `effort` takes the same two forms.
- Codex and Antigravity keep their own default model unless you give them sizes the same way, for example `"effort": { "codex": { "light": "low", "heavy": "high" } }`.

### Lean Claude calls

Claude describes every tool, MCP server and skill it has loaded in the prompt of every step, whether the job uses them or not. The orchestrator starts Claude with only the file tools the role needs (`Read`, `Glob`, `Grep`, plus `Edit`, `Write`, `Bash` for a role that writes), and with no MCP servers and no skills. The more connectors your Claude has, the more this saves. Set `"lean": false` in `orch.config.json` if your agents need an MCP server or a skill to do the work.

Design (`--design`) and `orch secure` are extra agent loops and always add cost. Use them on purpose.

## orch.config.json

```json
{
  "builder": "codex",
  "verifier": "agy",
  "checks": ["npm run lint", "npm test"],
  "maxRounds": 3,
  "reviewers": ["correctness", "security", "simplicity"],
  "models": { "agy": "gemini-3.8-flash-medium" }
}
```

- `checks`: any shell commands. These are the cheapest quality you can buy; every rule you move from `AGENTS.md` into a lint rule or test is enforced for free on every run.
- `models`, `effort`: per-agent model and reasoning effort, for example `"effort": { "codex": "low" }`, or one per job size (see Model routing). These change price and speed, not token count.
- `lean`: set `false` to give Claude all its tools, MCP servers and skills back.
- `verify`: `"auto"` (default) or `"always"`. `verifyOverLines` (default 120) is the size above which a review always runs.
- `context`: set `false` to stop handing files to the builder up front. `contextChars` (default 20000) caps how much is handed over.
- `style`: the default design style for this project (see `orch styles`).
- `designer`, `critic`, `design`: who designs, who critiques, and whether `orch build` runs the design loop. The designer defaults to Antigravity when it is installed.
- `reviewers`: lens names (`correctness`, `security`, `simplicity`, `tests`, `design`) or `{ "lens": "security", "agent": "codex" }` to pin one.
- Also: `timeoutMinutes` (default 30, per agent call) and `inlineDiffChars` (default 40000; larger diffs are handed over as a file path).

`--builder`, `--verifier`, `--rounds` and `--tier` override the file for one run.

## Where things go

Each run writes its prompts, replies, diff and result to `.orch/runs/<time>/` in the repository. `.orch/` is added to `.git/info/exclude`, so it never shows up in `git status`.

## Notes per agent

- **Codex** builds in the `workspace-write` sandbox and verifies in `read-only`.
- **Antigravity** runs in `auto` mode; for read-only roles it adds `--sandbox`. Its headless plan mode refuses file reads, so it cannot be used for reviewing.
- **Claude** builds with `acceptEdits` and verifies in `plan` mode, with the model chosen per call and a trimmed tool set (see Token use). The flags are checked against `claude --help` for version 2.1.351, but no full run has been made with it yet, and the token saving of the lean flags has not been measured.
- Whatever the agent's own mode, the orchestrator compares the files before and after every read-only role and fails the run if a verifier or reviewer changed anything.

## Tests

```powershell
npm test
```
