// Runs the browser tests against the Vite dev server. All battle traffic is simulated.
// The tests are in parts, one file each under test/browser/, and a part can be run alone:
//   npm run test:browser                              every part, in the order below
//   npm run test:browser -- sign-in challenges-and-chat   only the named parts
// Each entry is a part's file name and whether it runs in Chromium only.
import assert from 'node:assert/strict';
import {readdir, readFile} from 'node:fs/promises';
import {browser, check, engineName, results} from './browser/support.mjs';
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
  ['doubles', true],
  ['sign-in', true],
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
try {
  for (const [name, chromiumOnly] of parts) {
    if (wanted.length && !wanted.includes(name)) continue;
    if (chromiumOnly && engineName !== 'chromium') continue;
    const {default: run} = await import(`./browser/${name}.mjs`);
    await run();
  }
  const {passed, failures} = results();
  assert.equal(failures.length, 0, failures.join('\n'));
  console.log(
    `All ${passed} ${engineName} browser checks passed${wanted.length ? ` (only: ${wanted.join(', ')})` : ''}.`,
  );
} finally {
  await browser.close();
}
