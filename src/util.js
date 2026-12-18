import { randomUUID } from 'node:crypto';

export function log(msg) {
  process.stderr.write(`${msg}\n`);
}

export function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID().slice(0, 8);
}

export function parseArgs(argv, valueFlags) {
  const flags = {};
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const name = a.slice(2);
      if (valueFlags.includes(name)) {
        if (argv[i + 1] === undefined) throw new Error(`--${name} needs a value`);
        flags[name] = argv[++i];
      } else flags[name] = true;
    } else rest.push(a);
  }
  return { flags, rest };
}
