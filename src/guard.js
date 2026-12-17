import fs from 'node:fs';
import path from 'node:path';
import { git } from './git.js';
import { run } from './proc.js';

// [pattern to add, a path that the pattern should cover]
const IGNORE = [
  ['.env', '.env'],
  ['.env.*', '.env.local'],
  ['*.pem', 'server.pem'],
  ['*.key', 'private.key'],
  ['*.p12', 'cert.p12'],
  ['*.pfx', 'cert.pfx'],
  ['*.jks', 'release.jks'],
  ['*.keystore', 'release.keystore'],
  ['id_rsa*', 'id_rsa'],
  ['id_ed25519*', 'id_ed25519'],
  ['credentials.json', 'credentials.json'],
  ['service-account*.json', 'service-account.json'],
  ['secrets/', 'secrets/x'],
  ['.aws/', '.aws/credentials'],
  ['.vercel/', '.vercel/project.json'],
  ['*.tfstate', 'terraform.tfstate'],
  ['*.tfstate.*', 'terraform.tfstate.backup'],
  ['*.tfvars', 'prod.tfvars'],
  ['.orch/', '.orch/x'],
];
const KEEP_AFTER_ENV = ['!.env.example', '!.env.sample', '!.env.template'];

const SENSITIVE_PATH = [
  /(^|\/)\.env(\.(?!example$|sample$|template$)[^/]*)?$/i,
  /\.(pem|key|p12|pfx|jks|keystore)$/i,
  /(^|\/)id_(rsa|ed25519|ecdsa|dsa)$/,
  /(^|\/)credentials\.json$/i,
  /(^|\/)service-?account[^/]*\.json$/i,
  /\.tfstate(\.[^/]*)?$/,
  /\.tfvars$/,
  /(^|\/)secrets\//,
  /(^|\/)\.aws\//,
];

const SECRET = [
  ['private key', /-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})\b/],
  ['Stripe live key', /\b[sr]k_live_[A-Za-z0-9]{20,}\b/],
  ['Stripe webhook secret', /\bwhsec_[A-Za-z0-9]{24,}\b/],
  ['Slack token', /\bxox[baprs]-[A-Za-z0-9-]{10,}/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['AI provider API key', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}\b/],
  ['hard-coded credential', /\b(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)\b["']?\s*[:=]\s*["'`]([^"'`\s]{12,})["'`]/i],
];
const PLACEHOLDER = /example|sample|placeholder|changeme|your[_-]|xxxx|<|\$\{|process\.env|test[_-]?(key|secret|token)|dummy|fake/i;
const SKIP_FILE = /(^|\/)(node_modules|\.git|\.orch|dist|build|\.next)\/|(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$|\.(png|jpe?g|gif|webp|ico|pdf|zip|woff2?|ttf|mp4|lock)$/i;
const ALLOW = 'orch:allow-secret';

export function isSensitivePath(file) {
  return SENSITIVE_PATH.some((p) => p.test(file));
}

export function scanText(text) {
  const found = [];
  if (text.includes('\0')) return found;
  text.split('\n').forEach((line, i) => {
    if (line.includes(ALLOW)) return;
    for (const [kind, pattern] of SECRET) {
      const m = line.match(pattern);
      if (!m) continue;
      if (kind === 'hard-coded credential' && PLACEHOLDER.test(m[1])) continue;
      found.push({ line: i + 1, kind });
      break;
    }
  });
  return found;
}

async function list(root, args) {
  return (await git(root, args)).split('\0').filter(Boolean);
}

export async function ensureIgnored(root) {
  const res = await run('git', ['check-ignore', '--no-index', '-n', '-v', '-z', '--stdin'], { cwd: root, input: IGNORE.map((i) => i[1]).join('\0') });
  // -z output repeats: source, line number, pattern, path. Pattern is empty when nothing matched.
  const fields = res.stdout.split('\0');
  const covered = new Set();
  for (let i = 0; i + 3 < fields.length; i += 4) {
    const rule = fields[i + 2];
    if (rule && !rule.startsWith('!')) covered.add(fields[i + 3]);
  }
  const missing = IGNORE.filter(([, sample]) => !covered.has(sample)).map(([pattern]) => pattern);
  if (!missing.length) return [];
  if (missing.includes('.env.*')) missing.splice(missing.indexOf('.env.*') + 1, 0, ...KEEP_AFTER_ENV);
  const file = path.join(root, '.gitignore');
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const gap = current && !current.endsWith('\n') ? '\n' : '';
  fs.writeFileSync(file, `${current}${gap}${current ? '\n' : ''}# Sensitive files (added by orch guard)\n${missing.join('\n')}\n`);
  return missing;
}

// staged: look only at what is about to be committed, reading the staged content.
export async function scan(root, { staged = false, only = null } = {}) {
  const tracked = staged
    ? await list(root, ['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR'])
    : await list(root, ['ls-files', '-z']);
  let candidates = staged ? tracked : await list(root, ['ls-files', '-z', '-co', '--exclude-standard']);
  if (only) candidates = candidates.filter((f) => only.includes(f));

  const sensitiveTracked = (only ? tracked.filter((f) => only.includes(f)) : tracked).filter(isSensitivePath);
  const secrets = [];
  for (const file of candidates) {
    if (SKIP_FILE.test(file) || isSensitivePath(file)) continue;
    let text;
    try {
      if (staged) text = await git(root, ['show', `:${file}`]);
      else {
        const full = path.join(root, file);
        if (fs.statSync(full).size > 1_000_000) continue;
        text = fs.readFileSync(full, 'utf8');
      }
    } catch {
      continue;
    }
    for (const hit of scanText(text)) secrets.push({ file, ...hit });
  }
  return { sensitiveTracked, secrets };
}

export function describe(result, { staged = false } = {}) {
  const out = [];
  if (result.sensitiveTracked.length) {
    out.push(
      staged ? 'Sensitive files are staged for commit:' : 'Sensitive files are tracked by git, so .gitignore does not protect them:',
      ...result.sensitiveTracked.map((f) => `  ${f}`),
      staged
        ? 'Unstage them with: git restore --staged <file>'
        : 'Stop tracking them (the files stay on your disk) with: orch guard --untrack\nIf they were ever pushed, the secrets inside are exposed: rotate them.',
      '',
    );
  }
  if (result.secrets.length) {
    out.push(
      'Possible secrets in files that git would commit:',
      ...result.secrets.map((s) => `  ${s.file}:${s.line}  ${s.kind}`),
      `Move each one to an environment variable. If one is a false alarm, put the comment ${ALLOW} on that line.`,
      '',
    );
  }
  return out.join('\n');
}

export function clean(result) {
  return !result.sensitiveTracked.length && !result.secrets.length;
}
