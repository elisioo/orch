// What the picture on a workflow card shows, worked out from the step and the lines it printed (src/chats.js
// workflow()). workflow.jsx draws it: a code editor for the builder, a canvas being laid out for the designer,
// a checklist for checks, a page under a magnifier for a review, and so on.

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// The checks of the latest round only: an earlier failed round should not stay red once the fix passes.
function checksOf(lines) {
  const start = lines.lastIndexOf('checks:');
  const items = [];
  for (const line of lines.slice(start + 1)) {
    const m = line.match(/^(pass|FAIL)\s+(.+)$/);
    if (m) items.push({ name: m[2], ok: m[1] === 'pass' });
  }
  return items;
}

function countIn(lines, re) {
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = lines[i].match(re);
    if (m) return Number(m[1]);
  }
  return null;
}

export function sceneOf(node, command) {
  const lines = node.lines || [];
  if (node.kind === 'task') return { type: 'prompt', text: `orch ${command}` };
  if (node.kind === 'result') return { type: 'result' };
  if (node.id === 'guard') return { type: 'shield' };
  if (node.id === 'deps') return { type: 'packages' };
  if (node.kind === 'files') {
    const handed = lines.map((l) => l.match(/^context: handed the builder \d+ file\(s\) up front: (.+)$/)?.[1]).find(Boolean);
    const files = handed ? handed.split(/\s+/).filter(Boolean) : [];
    const count = files.length || countIn(lines, /^reviewing (\d+) file/) || 0;
    return { type: 'files', files: files.slice(0, 2), more: Math.max(0, count - 2), count };
  }
  if (node.kind === 'write') {
    const changed = countIn(lines, /^(\d+) file\(s\) changed/);
    const caption = changed === null ? null : `${plural(changed, 'file')} changed`;
    return { type: command === 'design' ? 'canvas' : 'code', caption };
  }
  if (node.kind === 'checks') {
    const items = checksOf(lines);
    return { type: 'checks', items: items.slice(0, 3), more: Math.max(0, items.length - 3) };
  }
  // Every reviewer: the builder's review, the design critic, each review lens and the security audit.
  const blocking = countIn(lines, /^(\d+) blocking issue/);
  const exploitable = countIn(lines, /^(\d+) exploitable/);
  const issues = blocking ?? exploitable;
  return { type: 'review', over: command === 'design' ? 'canvas' : 'code', issues, caption: issues === null ? null : issues ? plural(issues, 'issue') : 'no issues' };
}
