import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('the Agents warning dismisses only the current repository and notes', async () => {
  const source = await readFile(new URL('../dashboard/src/main.jsx', import.meta.url), 'utf8');
  assert.match(source, /const warningKey = JSON\.stringify\(\[setup\.repo\?\.path, setup\.notes\]\)/);
  assert.match(source, /setup\.notes\?\.length > 0 && dismissedWarning !== warningKey/);
  assert.match(source, /aria-label="Dismiss job reassignment warning"[^>]*onClick=\{\(\) => setDismissedWarning\(warningKey\)\}/);
});
