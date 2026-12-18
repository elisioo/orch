import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { chatOptions, hasUnfilledSuggestion, suggestionDraft, suggestions } from '../dashboard/src/chat-suggestions.js';
import { contextPack } from '../src/context.js';

test('suggestions need a file and task details before sending', () => {
  for (const [command, choices] of Object.entries(suggestions)) {
    for (const [, instruction] of choices) {
      const draft = suggestionDraft(instruction);
      assert.ok(hasUnfilledSuggestion(draft));
      const withPath = draft.replace('[project-relative path]', 'src/chat.js');
      assert.ok(hasUnfilledSuggestion(withPath));
      const filled = withPath.replaceAll(/\[[^\]]+\]/g, 'chat layout');
      assert.equal(hasUnfilledSuggestion(filled), false);
      assert.deepEqual(chatOptions(command, filled, 'light'),
        command === 'build' ? { tier: 'light', files: ['src/chat.js'] } : { tier: 'light' });
    }
  }
  assert.deepEqual(chatOptions('build', 'Fix the chat layout', ''), {});
});

test('a named build file packs its paired test and omits unrelated matches and paths', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'orch-suggestion-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  execFileSync('git', ['init', '--quiet'], { cwd: root });
  for (const file of ['chat.js', 'chat.test.js', 'unrelated.js']) {
    await fs.writeFile(path.join(root, file), 'export const layout = true;');
  }
  const pack = await contextPack(root, 'Fix layout in chat.js', { explicit: ['./chat.js'] });
  assert.deepEqual(pack.files, ['chat.js', 'chat.test.js']);
  assert.ok(!pack.text.includes('unrelated.js'));
});
