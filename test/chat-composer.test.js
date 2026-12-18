import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('the round chat action uses icon sizing in both send and stop states', async () => {
  const chat = await readFile(new URL('../dashboard/src/chat.jsx', import.meta.url), 'utf8');
  const group = await readFile(new URL('../dashboard/src/components/ui/input-group.tsx', import.meta.url), 'utf8');
  assert.match(group, /size=\{size\.startsWith\("icon-"\) \? "icon" : "default"\}/);
  for (const label of ['Start the run', 'Stop the run']) {
    const button = chat.match(new RegExp(`<InputGroupButton[^>]*aria-label="${label}"[^>]*>`))?.[0];
    assert.match(button, /size="icon-sm"/);
    assert.match(button, /\brounded-full\b/);
  }
});

test('the composer centers and caps its width only on wide screens', async () => {
  const source = await readFile(new URL('../dashboard/src/chat.jsx', import.meta.url), 'utf8');
  const group = source.match(/<InputGroup className="([^"]+)"/)[1].split(/\s+/);
  assert.ok(group.includes('xl:mx-auto'));
  assert.ok(group.includes('xl:max-w-3xl'));
  assert.ok(!group.some((token) => /^(mx-auto|max-w-)/.test(token)));
});

test('chat keeps long drafts inside the composer and leaves page scrolling to the reader', async () => {
  const source = await readFile(new URL('../dashboard/src/chat.jsx', import.meta.url), 'utf8');
  const textarea = source.match(/<InputGroupTextarea[\s\S]*?className="([^"]+)"/)?.[1];
  assert.match(textarea, /\bfield-sizing-fixed\b/);
  assert.match(textarea, /\boverflow-y-auto\b/);
  assert.doesNotMatch(source.slice(source.indexOf('export function ChatView')), /\.scrollIntoView\(/);
});

test('an open chat locks its project but offers a way to another project and the folder picker', async () => {
  const source = await readFile(new URL('../dashboard/src/chat.jsx', import.meta.url), 'utf8');
  const locked = source.match(/\{lockedProject \? \(([\s\S]*?)\) : \(/)?.[1];
  assert.ok(locked, 'the composer has a locked-project branch');
  assert.match(locked, /onClick=\{onNewChat\}/);
  assert.match(locked, /Use another project/);
  assert.match(source, /onNewChat=\{\(\) => setSelected\(null\)\}/);
  assert.match(source, /Choose a folder…/);
});

test('every request has its own View workflow button, and the workflow fills the page with a way back', async () => {
  const chat = await readFile(new URL('../dashboard/src/chat.jsx', import.meta.url), 'utf8');
  const turn = chat.match(/function Turn\(([\s\S]*?)\r?\n}\r?\n/)?.[1];
  assert.ok(turn, 'chat.jsx has a Turn component');
  assert.match(turn, /onClick=\{\(\) => onWorkflow\(turn\)\}[\s\S]*?View workflow/);
  assert.match(chat, /onWorkflow=\{\(turn\) => setViewing\(turn\.tag\)\}/);
  assert.match(chat, /<WorkflowView turn=\{chat\.turns\[shown\]\}[^>]*onBack=\{\(\) => setViewing\(null\)\}/);

  const view = await readFile(new URL('../dashboard/src/workflow.jsx', import.meta.url), 'utf8');
  assert.match(view, /className="fixed inset-0 z-50/, 'the workflow covers the whole page, not a card');
  assert.match(view, /onPointerDown=\{onPointerDown\}/, 'the canvas can be dragged');
  assert.match(view, /addEventListener\("wheel"/, 'the canvas can be zoomed');
  assert.match(view, /<animateMotion/, 'a dot travels along the live line');
  assert.match(view, /live && <Feed lines=\{node\.lines/, 'the working step streams its latest lines under its card');
  assert.match(view, /<StepLog node=\{opened\}/, 'clicking a step opens everything it said');
  assert.match(view, /<Pill state=\{node\.state\} \/>/, 'each card shows its status');
});

test('chat shows a scroll-down arrow above the composer when scrolled above recent messages', async () => {
  const source = await readFile(new URL('../dashboard/src/chat.jsx', import.meta.url), 'utf8');
  assert.match(source, /\{showScrollDown && \(\s*<Button[\s\S]*?aria-label="Scroll to latest messages"[\s\S]*?<ArrowDown/);
  assert.match(source, /window\.addEventListener\("scroll", updateScrollDown/);
  assert.match(source, /window\.scrollTo\(\{ top: document\.documentElement\.scrollHeight, behavior \}\)/);
});
