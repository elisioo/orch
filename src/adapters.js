import fs from 'node:fs';
import path from 'node:path';
import { runAgentBin, which } from './proc.js';
import { resolve, TIERS } from './routing.js';
import { orchHome } from './usage.js';

const ID = /^[\w-]+$/;
export const MODEL = /^[\w.\-:]+$/;
const LONG_PROMPT = 6000;

function checked(value, pattern, what) {
  if (!pattern.test(value)) throw new Error(`Invalid ${what}: ${value}`);
  return value;
}

function failure(res, name) {
  if (res.timedOut) return `${name} timed out`;
  if (res.code !== 0) return `${name} exited with code ${res.code}: ${res.stderr.trim().split('\n').slice(-5).join('\n')}`;
  return null;
}

function parseJsonLines(stdout) {
  const events = [];
  for (const line of stdout.split('\n')) {
    const t = line.trim();
    if (!t.startsWith('{')) continue;
    try {
      events.push(JSON.parse(t));
    } catch {}
  }
  return events;
}

const codex = {
  name: 'codex',
  bin: 'codex',
  async run({ prompt, cwd, write, model, effort, sessionId, timeoutMs, exec = runAgentBin }) {
    const sandbox = write ? 'workspace-write' : 'read-only';
    const args = ['exec'];
    if (sessionId) args.push('resume', checked(sessionId, ID, 'session id'), '-c', `sandbox_mode=${sandbox}`);
    else args.push('-s', sandbox);
    args.push('--json', '--skip-git-repo-check');
    if (model) args.push('-m', checked(model, MODEL, 'model'));
    if (effort) args.push('-c', `model_reasoning_effort=${checked(effort, MODEL, 'effort')}`);
    args.push('-');
    const res = await exec('codex', args, { cwd, input: prompt, timeoutMs });
    const events = parseJsonLines(res.stdout);
    const messages = events.filter((e) => e.type === 'item.completed' && e.item?.type === 'agent_message');
    const usage = { input: 0, cached: 0, output: 0 };
    for (const e of events) {
      if (e.type !== 'turn.completed' || !e.usage) continue;
      usage.input += e.usage.input_tokens || 0;
      usage.cached += e.usage.cached_input_tokens || 0;
      usage.output += e.usage.output_tokens || 0;
    }
    const failed = events.find((e) => e.type === 'turn.failed' || e.type === 'error');
    return {
      error: failure(res, 'codex') || (failed ? `codex: ${JSON.stringify(failed).slice(0, 500)}` : null),
      text: messages.length ? messages[messages.length - 1].item.text : '',
      sessionId: events.find((e) => e.type === 'thread.started')?.thread_id || sessionId || null,
      usage,
    };
  },
};

// agy keeps the model chosen in its app as an internal id, but its log names the model each call used,
// as a label like "Gemini 4 Carbon (Medium)". This turns the last one into the id "agy models" lists: gemini-4-carbon-medium.
export function agyModelFromLog(text) {
  const labels = [...String(text).matchAll(/selected model override to backend: label="([^"]+)"/g)];
  const label = labels.at(-1)?.[1];
  if (!label) return null;
  const id = label
    .toLowerCase()
    .replace(/\(extra high\)/, '(xhigh)')
    .replace(/[()]/g, '')
    .trim()
    .replace(/\s+/g, '-');
  return MODEL.test(id) ? id : null;
}

const agy = {
  name: 'agy',
  bin: 'agy',
  async run({ prompt, cwd, write, model, effort, sessionId, timeoutMs, promptFile, onCall, exec = runAgentBin }) {
    const body =
      prompt.length > LONG_PROMPT && promptFile
        ? `Read the file ${promptFile} and follow the instructions in it exactly. Your reply must be the reply that file asks for.`
        : prompt;
    // Headless plan mode denies even file reads, so read-only roles run in sandboxed auto mode.
    // The orchestrator checks afterwards that a read-only agent left the files untouched.
    // Headless, a denied action (reading .env or another ignored secret file) ends the turn with an empty reply.
    const NO_SECRETS = 'Never open .env files, key or certificate files, or other files that .gitignore excludes: the attempt is denied and ends your turn with no reply. Variable names are in .env.example if you need them.';
    const sent = `${body}\n\n${NO_SECRETS}${write ? '' : '\nThis is a read-only job: do not create, edit, or delete any file.'}`;
    const toUsage = (u) => ({
      input: u?.input_tokens || 0,
      cached: u?.cache_read_tokens || 0,
      output: u?.output_tokens || 0,
    });
    const ask = async (text, resume, retry = false) => {
      const args = ['-p', text, '--output-format', 'json', '--mode', 'auto'];
      if (!write) args.push('--sandbox');
      if (model) args.push('--model', checked(model, MODEL, 'model'));
      if (effort) args.push('--effort', checked(effort, MODEL, 'effort'));
      if (resume) args.push('-r', checked(resume, ID, 'session id'));
      // Without --model, agy uses the model picked in its app; its log for this call says which one that was.
      // A .cmd shim would pass the path through the shell, which refuses it, so the log is only asked of agy.exe.
      const logFile = !model && promptFile && !/\.(cmd|bat)$/i.test(which('agy') || '') ? promptFile.replace(/\.prompt\.md$/, '') + `${retry ? '-retry' : ''}.agy.log` : null;
      if (logFile) args.push('--log-file', logFile);
      const started = Date.now();
      let parsed = null;
      try {
        const r = await exec('agy', args, { cwd, timeoutMs });
        try {
          const idx = r.stdout.indexOf('{');
          if (idx !== -1) parsed = JSON.parse(r.stdout.slice(idx));
        } catch {}
        return [r, parsed];
      } finally {
        const seconds = Math.round((Date.now() - started) / 1000);
        let used = model || null;
        if (logFile) {
          try {
            used = agyModelFromLog(fs.readFileSync(logFile, 'utf8'));
          } catch {}
        }
        onCall?.({ retry, seconds, usage: toUsage(parsed?.usage), cost: null, model: used });
      }
    };
    let [res, out] = await ask(sent, sessionId, false);
    let priorUsage;
    if (out && !out.response?.trim() && out.denied_actions?.length && out.conversation_id) {
      priorUsage = out.usage;
      const denied = out.denied_actions.map((d) => d.display_name || d.action).join(', ');
      [res, out] = await ask(`Your last turn was cut off because this was denied: ${denied}. Do not try it again. Finish the job without it and give the reply that was asked for.`, out.conversation_id, true);
    }
    const first = toUsage(priorUsage);
    const second = toUsage(out?.usage);
    return {
      error:
        failure(res, 'agy') ||
        (!out
          ? 'agy returned no JSON'
          : out.status !== 'SUCCESS'
            ? `agy status ${out.status}`
            : !out.response?.trim() && out.denied_actions?.length
              ? `agy stopped because it was denied: ${out.denied_actions.map((d) => d.display_name || d.action).join(', ')}`
              : null),
      text: out?.response || '',
      sessionId: out?.conversation_id || sessionId || null,
      usage: {
        input: first.input + second.input,
        cached: first.cached + second.cached,
        output: first.output + second.output,
      },
    };
  },
};

// Every tool, MCP server and skill Claude has loaded is described in the prompt of every step it takes.
// A lean call loads only the file tools the role needs, which is most of what a Claude call costs before it reads a line of code.
export function claudeArgs({ write, model, effort, sessionId, lean = true }) {
  const args = ['-p', '--output-format', 'json', '--permission-mode', write ? 'acceptEdits' : 'plan'];
  if (lean) args.push('--strict-mcp-config', '--disable-slash-commands', '--tools', write ? 'Read,Edit,Write,Glob,Grep,Bash' : 'Read,Glob,Grep');
  if (model) args.push('--model', checked(model, MODEL, 'model'));
  if (effort) args.push('--effort', checked(effort, MODEL, 'effort'));
  if (sessionId) args.push('--resume', checked(sessionId, ID, 'session id'));
  return args;
}

const claude = {
  name: 'claude',
  bin: 'claude',
  async run({ prompt, cwd, timeoutMs, exec = runAgentBin, ...opts }) {
    const res = await exec('claude', claudeArgs(opts), { cwd, input: prompt, timeoutMs });
    let out = null;
    try {
      out = JSON.parse(res.stdout.slice(res.stdout.indexOf('{')));
    } catch {}
    const u = out?.usage || {};
    return {
      error: failure(res, 'claude') || (!out ? 'claude returned no JSON' : out.is_error ? `claude: ${out.result}` : null),
      text: out?.result || '',
      sessionId: out?.session_id || opts.sessionId || null,
      cost: out?.total_cost_usd ?? null,
      usage: {
        input: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0),
        cached: u.cache_read_input_tokens || 0,
        output: u.output_tokens || 0,
      },
    };
  },
};

export const ADAPTERS = { codex, agy, claude };
export const PREFERENCE = ['codex', 'claude', 'agy'];

export function installed() {
  return PREFERENCE.filter((n) => which(ADAPTERS[n].bin));
}

export class Session {
  // repo is the repository root. With it, usage is also copied to the shared store in home, so one dashboard can show every project.
  constructor({ runDir, command, repo = null, home = orchHome(), timeoutMs, models = {}, effort = {}, tier = null, lean = true, exec = runAgentBin }) {
    this.effort = effort;
    this.tier = tier;
    this.lean = lean;
    this.exec = exec;
    this.runDir = runDir;
    this.timeoutMs = timeoutMs;
    this.models = models;
    this.command = command;
    this.repo = repo ? { name: path.basename(repo), path: repo } : null;
    // Set by the dashboard when it starts a run from a chat, so the chat can follow this run's tokens.
    this.chat = ID.test(process.env.ORCH_CHAT_ID || '') ? process.env.ORCH_CHAT_ID : null;
    this.sharedFile = repo ? path.join(home, 'usage', `${path.basename(runDir)}.json`) : null;
    this.startedAt = new Date().toISOString();
    this.calls = [];
    // What the run did and what the user should do next, in a sentence each; the dashboard's chat shows it.
    this.outcome = null;
    this.n = 0;
    fs.mkdirSync(runDir, { recursive: true });
    if (this.sharedFile) fs.mkdirSync(path.dirname(this.sharedFile), { recursive: true });
    this.saveUsage();
  }

  saveUsage() {
    const data = JSON.stringify({ command: this.command, startedAt: this.startedAt, repo: this.repo, chat: this.chat, outcome: this.outcome, calls: this.calls }, null, 2) + '\n';
    for (const file of [path.join(this.runDir, 'usage.json'), this.sharedFile]) {
      if (!file) continue;
      fs.writeFileSync(file + '.tmp', data);
      fs.renameSync(file + '.tmp', file);
    }
  }

  // tier is how much model the job deserves (see routing.js); --tier pins one for the whole run.
  async call(agentName, { tag, prompt, cwd, write = false, sessionId = null, tier = 'standard' }) {
    const adapter = ADAPTERS[agentName];
    if (!adapter) throw new Error(`Unknown agent "${agentName}". Known: ${Object.keys(ADAPTERS).join(', ')}`);
    tier = this.tier || tier;
    if (!TIERS.includes(tier)) throw new Error(`Unknown tier "${tier}". Use one of: ${TIERS.join(', ')}`);
    const model = resolve('models', agentName, tier, this.models[agentName]);
    const stem = path.join(this.runDir, `${String(++this.n).padStart(2, '0')}-${tag}-${agentName}`);
    const promptFile = `${stem}.prompt.md`;
    fs.writeFileSync(promptFile, prompt);
    const started = Date.now();
    let result;
    let recorded = 0;
    let totalSeconds = 0;
    const record = ({ retry = false, seconds, usage, cost = null, model: used = null }) => {
      recorded++;
      totalSeconds += seconds;
      this.calls.push({
        agent: agentName,
        tag: retry ? `${tag}-retry` : tag,
        model: used || model || 'default',
        seconds,
        input: 0,
        cached: 0,
        output: 0,
        ...usage,
        cost: cost ?? null,
      });
      this.saveUsage();
    };
    try {
      result = await adapter.run({
        prompt,
        cwd,
        write,
        sessionId,
        promptFile,
        model,
        effort: resolve('effort', agentName, tier, this.effort[agentName]),
        lean: this.lean,
        timeoutMs: this.timeoutMs,
        exec: this.exec,
        onCall: record,
      });
    } finally {
      const seconds = Math.round((Date.now() - started) / 1000);
      if (!recorded) {
        record({ seconds, usage: result?.usage, cost: result?.cost ?? null });
      }
      if (result) result.seconds = recorded ? totalSeconds : seconds;
    }
    fs.writeFileSync(`${stem}.reply.md`, result.error ? `ERROR: ${result.error}\n\n${result.text}` : result.text);
    return result;
  }

  // "claude (haiku)" when the tier picks a model, plain "claude" when the agent's own default is used.
  label(agentName, tier = 'standard') {
    const model = resolve('models', agentName, this.tier || tier, this.models[agentName]);
    return model ? `${agentName} (${model})` : agentName;
  }

  finishWith(outcome) {
    this.outcome = outcome;
    this.saveUsage();
  }

  usageTable() {
    const rows = this.calls.map(
      (c) =>
        `  ${c.tag.padEnd(22)} ${c.agent.padEnd(7)} ${(c.model || 'default').padEnd(8)} ${String(c.seconds + 's').padStart(6)}  in ${String(c.input).padStart(8)} (cached ${c.cached})  out ${c.output}`,
    );
    const total = this.calls.reduce((s, c) => s + c.input + c.output, 0);
    const cost = this.calls.reduce((s, c) => s + c.cost, 0);
    // Claude prices its own calls; on a subscription this is what the same work would cost through the API.
    return [...rows, `  total tokens: ${total}${cost ? `   Claude calls at API prices: $${cost.toFixed(2)}` : ''}`].join('\n');
  }
}
