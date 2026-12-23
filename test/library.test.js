import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import { LIBRARY, MAX_FILES } from '../dashboard/src/library.js';

const links = LIBRARY.flatMap((folder) => folder.links);

test('every library link has its own https address, a cover and a logo', async () => {
  const images = await readdir(new URL('../dashboard/src/library-images/', import.meta.url));
  assert.equal(new Set(links.map((l) => l.id)).size, links.length);
  assert.equal(new Set(links.map((l) => l.href)).size, links.length);
  for (const l of links) assert.equal(new URL(l.href).protocol, 'https:', l.id);
  assert.deepEqual(images.sort(), links.flatMap((l) => [`${l.id}-cover.webp`, `${l.id}-logo.webp`]).sort());
});

test('no library folder holds more files than it can fan out', () => {
  for (const folder of LIBRARY) assert.ok(folder.links.length > 0 && folder.links.length <= MAX_FILES, folder.id);
});

test('the dashboard sidebar has a Library view', async () => {
  const source = await readFile(new URL('../dashboard/src/main.jsx', import.meta.url), 'utf8');
  assert.match(source, /\{ id: "library", label: "Library"/);
  assert.match(source, /activeView === "library"\) return <LibraryView /);
});
