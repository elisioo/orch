import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('sidebar branding uses the orch name when expanded and the logo when collapsed', async () => {
  const source = await readFile(new URL('../dashboard/src/main.jsx', import.meta.url), 'utf8');
  const header = source.match(/<SidebarHeader>([\s\S]*?)<\/SidebarHeader>/)?.[1];
  assert.ok(header);
  const logo = header.match(/<img\s+src="\/logo\.png"[^>]*className="([^"]+)"/)?.[1].split(/\s+/);
  assert.ok(logo?.includes('hidden'));
  assert.ok(logo.includes('group-data-[collapsible=icon]:block'));
  assert.match(header, /<span className="[^"]*group-data-\[collapsible=icon\]:hidden[^"]*">\s*orch\s*<\/span>/);
});
