import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { CONFIG_FILE } from '../config.js';
import { DEFAULT_STYLE, findStyle, listStyles } from '../design.js';
import { repoRoot } from '../git.js';

function table(styles, numbered) {
  const width = Math.max(...styles.map((s) => s.name.length));
  return styles.map((s, i) => `  ${numbered ? `${i + 1}. ` : ''}${s.name.padEnd(width)}  ${s.summary}`).join('\n');
}

export function canAsk() {
  return Boolean(process.stdin.isTTY && process.stderr.isTTY);
}

export async function pickStyle() {
  const styles = listStyles();
  process.stderr.write(`\nWhich style should the designer use?\n${table(styles, true)}\n`);
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
  const ask = `Number or name [Enter = ${DEFAULT_STYLE}]: `;
  try {
    process.stderr.write(ask);
    for await (const line of rl) {
      const answer = line.trim().toLowerCase();
      if (!answer) return DEFAULT_STYLE;
      const chosen = styles[Number(answer) - 1] || styles.find((s) => s.name === answer);
      if (chosen) return chosen.name;
      process.stderr.write(`"${answer}" is not on the list.\n${ask}`);
    }
    return DEFAULT_STYLE;
  } finally {
    rl.close();
  }
}

// Order: --style flag, then orch.config.json, then ask, then the default when nobody can be asked.
export async function resolveStyle(cfg) {
  if (cfg.style) return findStyle(cfg.style).name;
  return canAsk() ? pickStyle() : DEFAULT_STYLE;
}

export async function styles() {
  console.log(`Styles the designer agent can work in:\n\n${table(listStyles(), false)}`);
  console.log('\nUse one for a single run:      orch design --style glass "..."');
  console.log('Make one this project\'s default: orch style glass');
  return 0;
}

export async function setStyle(name) {
  const root = await repoRoot(process.cwd());
  const chosen = name ? findStyle(name).name : canAsk() ? await pickStyle() : null;
  if (!chosen) throw new Error('Name a style: orch style <name>. See the list with: orch styles');
  const file = path.join(root, CONFIG_FILE);
  const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  saved.style = chosen;
  fs.writeFileSync(file, `${JSON.stringify(saved, null, 2)}\n`);
  console.log(`This project's design style is now "${chosen}" (saved in ${CONFIG_FILE}).`);
  return 0;
}
