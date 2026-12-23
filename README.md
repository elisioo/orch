<p align="center">
  <img src="docs/images/logo.png" alt="orch logo" width="128" height="128">
</p>

<h1 align="center">orch</h1>

<p align="center">
  One agent writes the code, your tests check it, a different agent reviews it.<br>
  orch does the free steps itself, so the agents spend fewer tokens.

  -eliooo
</p>

<p align="center">
  <a href="LICENSE"><img alt="license: MIT" src="https://img.shields.io/badge/license-MIT-blue"></a>
  <img alt="node 22 or later" src="https://img.shields.io/badge/node-%E2%89%A522-339933">
  <img alt="works with Codex, Claude Code and Antigravity" src="https://img.shields.io/badge/works%20with-Codex%20%C2%B7%20Claude%20Code%20%C2%B7%20Antigravity-555">
  <img alt="no dependencies" src="https://img.shields.io/badge/dependencies-none-brightgreen">
</p>

---

## Does it save tokens?

Yes, on the tasks we measured. [bench/compare.js](bench/compare.js) runs the same task twice, on fresh copies of a small shop project: once with plain `codex exec`, once with `orch build`. Both use Codex's default model (`gpt-6.2-astra` here). The plain run is told to run the tests, as you would. Every run in both modes ended with all tests passing.

| Task | Plain Codex | orch build | Fewer tokens |
|---|---:|---:|---:|
| Add discount codes, with tests | 138,780 | 43,066 | **69%** |
| Fix price formatting, with tests | 124,435 | 41,161 | **67%** |
| Rename a function everywhere | 102,569 | 54,341 | **47%** |
| **All three** | **365,784** | **138,568** | **62%** |

Counting only the tokens that were not read from the agent's cache, the total went from 40,097 to 18,799 (53% fewer). Raw numbers are in [bench/results/2026-12-19.json](bench/results/2026-12-19.json).

**Why it uses fewer:** an agent re-sends its whole conversation on every step it takes, so cost follows the number of steps. orch takes the free steps itself. It finds and hands over the files the task most likely touches, so the agent doesn't have to search. It also runs your tests itself, so the agent doesn't spend steps running them and reading the output.

**When it uses more:** if checks can't vouch for a change (it is large, touches auth or payments, or has no test), a second agent reviews it, and that costs extra. None of the three tasks above needed a review. `orch review`, `orch secure` and `--design` are extra agent work by design. You pay for them with tokens and get more checking in return.

This is one run per task on one small project, so expect the numbers to vary. To measure on your own machine, run `node bench/compare.js`. It spends real agent tokens, about 500,000 for the three tasks.

## How it works

```mermaid
flowchart LR
  A["You: orch build &quot;task&quot;"] --> B["orch picks the likely files<br>(free)"]
  B --> C["Builder agent<br>writes the change"]
  C --> D{"Your checks<br>npm test, lint (free)"}
  D -- fail --> C
  D -- pass --> E{"Small, tested,<br>not sensitive?"}
  E -- yes --> F["Done: review skipped"]
  E -- no --> G["A different agent<br>reviews the diff"]
  G -- blocking issues --> C
  G -- approved --> H["Done"]
```

1. **Files up front.** orch finds the files your request most likely touches and hands them to the builder with your words, unchanged.
2. **Build.** The builder agent makes the change. It is told not to run the checks, because orch runs them for free.
3. **Checks.** Your tests, lint and typecheck run. A failure goes straight back to the builder, with no review tokens spent.
4. **Review only when needed.** A different agent reviews the diff only when checks can't vouch for it: over 120 changed lines, a sensitive path, no test, or no checks.
5. **Rounds.** Blocking issues go back to the same builder session. It stops when the change passes or after 3 rounds. Nothing is ever committed for you.
6. **Right-sized models.** Each call gets the smallest model that fits the job (light, standard or heavy), and moves up only when a round fails.

## The dashboard

`orch dashboard` opens a local page that shows every run's tokens, lets you start runs from a chat, and lets you change models and settings.

<p align="center">
  <img src="docs/images/overview.png" alt="Overview: total tokens, runs and agent calls, and how much input came from the agents' cache" width="900">
</p>

**Chat** runs orch from the browser. Pick a project and a command, type the task, and watch each round. When the run ends, a short reply says what was done and what to do next.

<p align="center">
  <img src="docs/images/chat.png" alt="Chat: a finished orch secure run with the steps it took, a one-line result and the next step" width="900">
</p>

**Agents** shows which agent CLIs are installed, the job each one does in this project, and the model it gets for each job size.

<p align="center">
  <img src="docs/images/agents.png" alt="Agents: Codex builds, Antigravity designs, Claude Code verifies, with the model each gets per job size" width="900">
</p>

## Quick start

orch drives the agent CLIs you already have installed and are signed in to: **Codex** (`codex`), **Antigravity** (`agy`) and **Claude Code** (`claude`). It has no API keys and no dependencies of its own. It needs Node 22 or later.

```sh
git clone https://github.com/elisioo/orch.git
cd orch
npm install --prefix dashboard && npm run build --prefix dashboard
npm link
orch doctor
```

Then, inside the project you work on:

```sh
orch init
orch build "add a password reset endpoint with rate limiting"
orch dashboard
```

---

# Reference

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

Run `orch dashboard` in the repository you want to inspect. Open the printed loopback URL and press Ctrl+C in the terminal to stop the server. Use Refresh in the sidebar to pick up new calls.

The sidebar switches between this repository and **All projects**, and between views: overview, chat, usage over time, agents, models, runs, configuration, a **Library** of design sites, a step-by-step **How to use orch** guide, and (for all projects) a per-project table. **Agents** shows what `orch doctor` prints: which agent CLIs are installed, the jobs each one does in this repository, and the model it gets for each job size. `orch dashboard --all` opens on all projects, and also works outside a repository.

**Configuration** (only when the dashboard is started inside a repository) changes that repository's `orch.config.json`, and each change saves at once:
- switches for the design pass after build, always verifying builds, and lean Claude
- the design library (style) the designer works in
- the model each agent gets for light, standard and heavy jobs; an empty field keeps the default, which the field shows (Claude's built-in choice, or the `model` in Codex's own `config.toml`)

Other settings in the file are kept as they are. Only the dashboard page itself can save, so another site open in your browser cannot change them.

**Library** keeps links to design sites in three folders. Open a folder to fan out its pages, or use the list under it; each link opens in a new tab. The links are in `dashboard/src/library.js`, and their pictures are in `dashboard/src/library-images/`; rebuild the dashboard after changing them.

**Chat** starts orch runs from the browser instead of the terminal. Pick a project, a command (build, design, review or secure) and optionally a job size, type the task and press Enter: the dashboard runs `orch <command> "<task>"` in that project, exactly as the terminal would, and shows each round, check and review as it happens, then the final report. Stop ends the run. Each chat is saved in `~/.orch/chats/`, and a later prompt in the same chat starts the next run in the same project. Only projects orch has already run in, the repository the dashboard was started in, and folders added with **Choose a folder…** in the project menu can be chosen. That item opens your system's folder dialog (from the orch server, since a web page cannot read a folder's path); the chosen folder must be inside a git repository, and is remembered in `~/.orch/projects.json`. Only one run per project goes at a time, since two runs would edit the same files. Like settings, only the dashboard page can start or stop a run.

Every request in a chat has a **View workflow** button. It fills the page with that run as a live workflow on a dot grid. Each step is a card: your task, files up front, builder, checks, review and result. A card shows what the step did, the agent doing it (Codex, Claude Code or Antigravity), how long it worked, and a status: Success, Failed, Running, Skipped or Idle. While the run goes, the working step glows, a dot travels along the line into it, and its newest lines stream in under its card as orch prints them. Click any step to read everything it printed, live while it works. A dashed line over the cards shows each time failed checks or a blocking review sent the run back to the builder. Drag to move the diagram or a single card, scroll to zoom, and press **Back to chat** or Escape to return.

When a run ends, the chat answers with what it did and the next step to take, for example "Build passed in 1 round, changing 1 file" and "Look over the changes with git diff, try them out, then commit." orch saves that outcome with the run's usage; the full report stays one click below it.

Above the chat, a tracker counts tokens while the run works:
- **All tokens**: every token the run's agents handled.
- **New tokens**: input and output not read from cache.
- **Read from cache**: input the agents read back from their own prompt cache.

Overview shows the same numbers for all runs, and the Runs table has a From cache column. Cache reads are not orch's saving: agents use their prompt cache with or without orch, and the reads are still charged at a reduced rate. orch's own saving can only be measured by running the same task with and without it, so Overview shows the latest result from `node bench/compare.js` (see "Does it save tokens?") next to these numbers.

agy has no setting file naming its model: it uses the one picked in the Antigravity app. When orch gives agy no model, it asks agy to write its log beside the prompt in `.orch/runs/` and saves the model that log names, so agy calls show as, for example, `gemini-4-carbon-medium` instead of `agy default`. Agents shows the model agy used last.

The sidebar collapses to icons with Ctrl+B (Cmd+B on a Mac), and opens as a drawer on phones.

Build, design, review and secure sessions write `usage.json` beside their prompts and replies in `.orch/runs/`, and a copy tagged with the repository to `~/.orch/usage/` (set `ORCH_HOME` to move it). The all-projects view reads that shared copy, so it only has runs made since it was added. The dashboard groups calls by agent, routed model, project and run start day (UTC), and lists runs newest first. Total tokens are input plus output, with cached tokens already included in input. Cost is the sum of API prices reported by agents. Older runs without a usage file are omitted.

Packaged releases include the compiled frontend. When running orch from a source checkout, run these commands once from the orch installation directory:

```sh
npm install --prefix dashboard
npm run build --prefix dashboard
```

The frontend uses [coss ui](https://coss.com/ui) components and the [shadcn/ui sidebar](https://ui.shadcn.com/docs/components/sidebar), plus a cut-down [folder component](https://21st.dev/@kedhareswer/components/glass-folder-cards) from 21st.dev, committed under `dashboard/src/components/ui/`, and bundles React, Base UI, Radix (for the sidebar) and Tailwind CSS v4 into `dashboard/dist/`. The build compiles those sources as they are; `npm run components --prefix dashboard` re-fetches them from the coss registry when you choose to update. Viewing the dashboard requires only Node and the built files.

Measured savings, and how to measure them yourself, are at the top of this file under "Does it save tokens?". Use `--files` to name the relevant files when you know them; savings are smaller when orch guesses the wrong ones.

What does not save tokens, from earlier measurements: a lower effort setting, or a cheaper model. Those lower the price per token (and how fast a subscription limit is used up), not the count. That is what model routing, below, is for.

### Model routing

Every agent call is given a size, and the size picks the model. For Claude:

| Size | Model / effort | Used for |
|---|---|---|
| `light` | `haiku` / low | Builds that are short, low-risk wording jobs (typo, rename, docs, comments, formatting); the simplicity reviewer |
| `standard` | `sonnet` / medium | Every other build and fix, design and critique, reviews of ordinary changes |
| `heavy` | `opus` / high | Reviews of sensitive paths (auth, payments, migrations...) or of more than 400 changed lines; the security audit |

The builder starts cheap and moves up one size when a round fails: on a reviewer's blocker, or when the checks fail a second time. So the big model writes code only after a smaller one has shown it was not enough, and reads code where a missed bug costs most. Each round's log line and the usage table name the model that ran.

**One agent is enough.** With only Codex, Claude Code or Antigravity installed, that agent does every job: building, reviewing, designing and auditing. Each job still gets the model its size calls for. When the agent reviews its own work, the review goes one size above the model that wrote the change, so it is not the same model agreeing with itself. If `orch.config.json` names an agent that is not installed on this machine, its jobs move to an installed one, and the run starts with a `note:` line saying so. `orch doctor` and the dashboard's Agents page show each job's size.

**When an agent fails.** orch reads why an agent call failed and acts on it:
- **Usage limit reached** or **not signed in**: the job, and the rest of that agent's jobs in the run, go to the next installed agent (Codex, then Claude Code, then Antigravity). The new agent starts fresh from the full instructions, since it cannot continue the first agent's conversation. The run shows `note: codex has reached its usage limit, so claude takes over this job`, the report lists every hand-over, and the dashboard's workflow card shows the agent that did the step.
- **Service busy or unreachable** (overloaded, 5xx, network errors): tried once more after 15 seconds, then handed over like a limit.
- **Timed out**: not handed over, since another agent would likely time out on the same task. Split the task or raise `timeoutMinutes`.
- **Anything else**: reported as it is.

When no agent can take the job, the run stops with one plain line (what happened, what was tried, the agent's own words) and what to do next, for example "Wait for codex's limit to reset, or install or sign in to another agent so orch can hand the job over." The chat shows the same advice as its next step. Anything the agents changed before that stays in your working tree.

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
