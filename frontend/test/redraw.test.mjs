import test from 'node:test';
import assert from 'node:assert/strict';
import {readdir, readFile} from 'node:fs/promises';

// redraw() in src/views/battle-screen.js is the one function that draws the battle view, and it draws every part.
// A part's own function is called from there only. A second caller would draw one part and leave the others showing
// old information, which is how five of the twelve app bugs before v1.55.8 came about.
const PARTS = [
  'renderRoster',
  'renderMatchup',
  'renderMovePreview',
  'refreshMoveHints',
  'drawChallenge',
  'restoreAfterChallenge',
];

test('only views/battle-screen.js calls a function that draws one part of the battle view', async () => {
  const calls = [];
  for (const folder of ['../src/', '../src/views/']) {
    for (const file of await readdir(new URL(folder, import.meta.url))) {
      if (!/\.m?js$/.test(file) || `${folder}${file}` === '../src/views/battle-screen.js') continue;
      const lines = (await readFile(new URL(`${folder}${file}`, import.meta.url), 'utf8')).split('\n');
      for (const [at, line] of lines.entries()) {
        // A line that is only a comment may name a part, and so may the line that defines it.
        if (/^\s*(\/\/|\*)/.test(line)) continue;
        for (const part of PARTS)
          if (new RegExp(`(?<!function )\\b${part}\\(`).test(line))
            calls.push(`${folder}${file}:${at + 1} calls ${part}`);
      }
    }
  }
  assert.deepEqual(calls, []);
});

test('the guard above reads the files it means to read', async () => {
  // Each part is still defined where the guard looks, so a renamed part cannot make the guard pass by finding nothing.
  const source = (
    await Promise.all(
      [
        '../src/views/roster.js',
        '../src/views/side-panels.js',
        '../src/views/move-row.js',
        '../src/battle-state.js',
        '../src/views/start-menu.js',
      ].map(file => readFile(new URL(file, import.meta.url), 'utf8')),
    )
  ).join('\n');
  for (const part of PARTS) assert.match(source, new RegExp(`export function ${part}\\(`), part);
  const screen = await readFile(new URL('../src/views/battle-screen.js', import.meta.url), 'utf8');
  assert.match(screen, /export function redraw\(/);
  for (const part of PARTS) assert.match(screen, new RegExp(`\\b${part}\\(`), part);
});
