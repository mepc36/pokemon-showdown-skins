// Runs the browser tests against the Vite dev server. All battle traffic is simulated.
// The tests are in parts, one file each under test/browser/, and a part can be run alone:
//   npm run test:browser                              every part, one after the other
//   TEST_AT_ONCE=4 npm run test:browser               every part, four at a time
//   npm run test:browser -- sign-in challenges-and-chat   only the named parts
// Each entry is a part's file name and whether it runs in Chromium only. Only `audio` does: a key press starts the
// audio in Chromium alone. `doubles` and `sign-in` run in WebKit too since v1.57.0 (Martin, 2026-12-05): Chrome on
// the iPad is built on WebKit, and until then neither was ever tested in it.
import assert from 'node:assert/strict';
import {readdir, readFile} from 'node:fs/promises';
import {browser, check, currentPart, engineName, results} from './browser/support.mjs';
const parts = [
  ['offline-preview', false],
  ['pokemon-pages', false],
  ['sets-load-failure', false],
  ['battlefield', false],
  ['held-items', false],
  ['foe-move-row', false],
  ['tera-and-sets-warnings', false],
  ['sets-update', false],
  ['challenges-and-chat', false],
  ['live-battle', false],
  ['doubles', false],
  ['series', false],
  ['locked-choices', false],
  ['sign-in', false],
  ['touch', false],
  ['damage-calc', false],
  ['replays-view', false],
  ['audio', true],
];
const wanted = process.argv.slice(2);
const unknown = wanted.filter(name => !parts.some(([part]) => part === name));
if (unknown.length) {
  await browser.close();
  throw new Error(`No such part: ${unknown.join(', ')}. The parts are: ${parts.map(([part]) => part).join(', ')}`);
}
// No part may hand a promise of the page to page.evaluate (see settled in test/browser/support.mjs), so the files are read here.
// Each is read whole, not line by line, so a call that is broken over several lines is found too.
{
  const folder = new URL('./browser/', import.meta.url);
  const handed = [];
  for (const file of (await readdir(folder)).filter(name => name.endsWith('.mjs')).sort()) {
    const source = await readFile(new URL(file, folder), 'utf8');
    for (const pattern of [/\.evaluate\(\s*async\b/g, /\.evaluate\(\s*(?:\([^()]*\)|\w+)\s*=>\s*new Promise\b/g])
      for (const match of source.matchAll(pattern))
        handed.push(`${file}:${source.slice(0, match.index).split('\n').length}`);
  }
  check(
    handed.length === 0,
    `No page.evaluate in the browser tests is given an async function; such functions go through settled(): ${handed.join(', ') || 'none'}`,
  );
}
// The parts can run side by side, each in pages of its own (v1.55.7): no part uses what another part made.
// TEST_AT_ONCE says how many run at the same time. Without it they run one after the other in the order of the list,
// which is what CI does. `TEST_AT_ONCE=4 npm run test:browser` is for the work in between, where the wait matters.
// A part that throws does not stop the others: every part runs, each error is printed with its part's name when it
// happens, and the first one is thrown again at the end.
const atOnce = Math.max(1, Number(process.env.TEST_AT_ONCE) || 1);
try {
  const queue = parts.filter(
    ([name, chromiumOnly]) => (!wanted.length || wanted.includes(name)) && (!chromiumOnly || engineName === 'chromium'),
  );
  const thrown = [];
  await Promise.all(
    Array.from({length: Math.min(atOnce, queue.length)}, async () => {
      for (let next; (next = queue.shift());) {
        const [name] = next;
        try {
          const {default: run} = await import(`./browser/${name}.mjs`);
          await currentPart.run(name, run);
        } catch (error) {
          thrown.push(error);
          console.error(`ERROR in ${name}: ${error?.stack || error}`);
        }
      }
    }),
  );
  const {passed, failures} = results();
  assert.equal(failures.length, 0, failures.join('\n'));
  if (thrown.length) throw thrown[0];
  console.log(
    `All ${passed} ${engineName} browser checks passed${wanted.length ? ` (only: ${wanted.join(', ')})` : ''}.`,
  );
} finally {
  await browser.close();
}
