// What every part of the browser tests shares: the browser, the stand-ins for GitHub and the assets bucket, `check`,
// and the helpers for the controller and for layout. The parts are the other files in this folder; test/browser-checks.mjs runs them.
// Run against the Vite dev server. All battle traffic is simulated.
import {chromium, webkit} from 'playwright';
import {mkdir, readFile} from 'node:fs/promises';
import {AsyncLocalStorage} from 'node:async_hooks';
import {ASSETS_BASE, missingAssetWarning} from '../../src/assets.mjs';
export const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:4173';
export const engineName = process.env.TEST_BROWSER === 'webkit' ? 'webkit' : 'chromium';
export const browser = await (engineName === 'webkit' ? webkit : chromium).launch({
  headless: true,
  ...(engineName === 'chromium' && process.env.CHROMIUM_PATH ? {executablePath: process.env.CHROMIUM_PATH} : {}),
});
await mkdir('test-results', {recursive: true});
// The app asks GitHub once a day whether newer sets data exists (v1.53.0, src/sets-update.mjs). No check in this file may depend on
// what GitHub says that day, so every page gets a stand-in that answers "nothing newer". A check about the update itself passes its
// own stand-in. The answers carry the header GitHub sends, without which the browser would refuse them.
export const fromGitHub = body => ({
  contentType: 'application/json',
  headers: {'access-control-allow-origin': '*'},
  body: JSON.stringify(body),
});
export const nothingNewer = route =>
  route.fulfill(fromGitHub([{sha: '0'.repeat(40), commit: {committer: {date: '2020-01-01T00:00:00Z'}}}]));
// The app's pictures come from the assets bucket (v1.55.0, src/assets.mjs). No check in this file may depend on what the bucket
// holds that day, or on the bucket being reachable, so every page gets a stand-in that answers each of the bucket's files with a
// picture of one clear dot. Without it a missing sprite would add a ⚠️ warning in the middle of other checks. Two checks use the
// real thing: the item sheet check below lets its one file through (where the bucket can be reached), and the check of the
// warning itself answers one sprite as the bucket answers for a file it does not have.
export const clearDot = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
// The tunes and cries come from the bucket too (v1.56.0, src/music.js). A sound must be a sound, or the browser cannot
// decode it and the app adds its ⚠️ warning. So a tune is answered with 200 seconds of silence, which is longer than
// every tune's loop, and a cry with one second of it: a short file is ready at once, however busy the machine is.
// Both are WAV files. The page reads them with fetch from another address than its own, which the header allows.
const silence = seconds => {
  const wav = Buffer.alloc(44 + seconds * 8000, 128);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(8000, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  return wav;
};
const tuneSilence = silence(200),
  crySilence = silence(1);
export const fromBucket = route => {
  const address = route.request().url();
  const sound = /\/audio\/cries\/[^/]+\.mp3$/.test(address)
    ? crySilence
    : /\/audio\/[^/]+\.mp3$/.test(address)
      ? tuneSilence
      : null;
  if (sound)
    return route.fulfill({contentType: 'audio/wav', headers: {'access-control-allow-origin': '*'}, body: sound});
  return !process.env.SKIP_REMOTE_ASSETS && address.includes('/sprites/itemicons-sheet.png')
    ? route.continue()
    : route.fulfill({contentType: 'image/gif', headers: {'access-control-allow-origin': '*'}, body: clearDot});
};
export const openPage = async (options, github = nothingNewer) => {
  const opened = await browser.newPage(options);
  await opened.route('https://api.github.com/**', github);
  await opened.route(`${ASSETS_BASE}**`, fromBucket);
  return opened;
};
// The badge must show the version in package.json, whatever it is, so a version bump never breaks this file.
export const appVersion = `v${JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8')).version}`;
let passed = 0;
const failures = [];
// The parts run side by side (test/browser-checks.mjs), so a failure is kept with the name of the part it happened in.
export const currentPart = new AsyncLocalStorage();
export const check = (condition, message) => {
  if (condition) {
    console.log(`PASS: ${message}`);
    passed++;
  } else {
    failures.push(`${currentPart.getStore() ? `${currentPart.getStore()}: ` : ''}${message}`);
    console.error(`FAIL: ${message}`);
  }
};
// Runs a function in the page that returns a promise (an async function, a fetch, a wait for the next frame) and returns
// what the promise resolves to. Every such function in this file goes through here, never through page.evaluate.
// Why: for page.evaluate Playwright asks Chromium's DevTools to wait for the page's promise, and DevTools holds that
// promise only weakly. A garbage collection at the wrong moment drops it, and the call fails with "Resulting promise
// was garbage collected" though nothing is wrong with the page. CI run #247 failed that way on 2026-11-30, at a
// function that imports a module and then feeds the app a whole battle.
// Here the page keeps the promise itself, in window.testHeld, until it settles, and this side asks for the outcome
// with plain calls that return at once. No promise of the page is ever handed to DevTools.
let heldCount = 0;
export async function settled(page, fn, arg) {
  const key = `held-${++heldCount}`,
    started = Date.now();
  await page.evaluate(`(() => { const slot = (window.testHeld ||= {})[${JSON.stringify(key)}] = {done: false};
    slot.promise = Promise.resolve().then(() => (${fn.toString()})(${arg === undefined ? '' : JSON.stringify(arg)})).then(value => { slot.value = value; slot.done = true; }, error => { slot.error = String(error?.stack || error); slot.done = true; }); })()`);
  for (;;) {
    const outcome = await page.evaluate(name => {
      const slot = window.testHeld?.[name];
      if (!slot) return {lost: true};
      if (!slot.done) return null;
      delete window.testHeld[name];
      return {value: slot.value, error: slot.error};
    }, key);
    if (outcome?.lost) throw new Error('The page was reloaded while a check was running in it.');
    if (outcome?.error) throw new Error(`In the page: ${outcome.error}`);
    if (outcome) return outcome.value;
    if (Date.now() - started > 300000)
      throw new Error(`A check in the page did not finish within five minutes: ${fn.toString().slice(0, 120)}`);
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}
// The Start menu's buttons are all one size and fill rows of three from the top (v1.54.0; rows of two before), so only
// the last row can hold fewer. Every row sits in the middle of the menu, whether it holds three buttons, two or one.
// v1.58.0: the buttons stand 24px apart across and 12px apart down (8px both ways before).
export const startLayout = page =>
  page.evaluate(() => {
    const body = document.querySelector('#modal-body').getBoundingClientRect(),
      boxes = [...document.querySelectorAll('.start-grid > button')].map(button => button.getBoundingClientRect());
    const same = (one, other) => Math.abs(one.width - other.width) < 1 && Math.abs(one.height - other.height) < 1;
    const rows = [];
    for (let at = 0; at < boxes.length; at += 3) rows.push(boxes.slice(at, at + 3));
    return (
      boxes.length >= 1 &&
      boxes.every(box => same(box, boxes[0])) &&
      Math.abs(boxes[0].width - (body.width - 48) / 3) < 1 &&
      rows.every(
        (row, at) =>
          row.every(box => Math.abs(box.top - row[0].top) < 1) &&
          (row.length === 3 || at === rows.length - 1) &&
          Math.abs(row[0].left - body.left - (body.right - row.at(-1).right)) < 2 &&
          row.every((box, place) => place === 0 || Math.abs(box.left - row[place - 1].right - 24) < 1) &&
          (at === 0 || Math.abs(row[0].top - rows[at - 1][0].bottom - 12) < 1),
      )
    );
  });
// A row of buttons, or one button, sits in the middle of the open menu: as far from its left edge as from its right edge.
export const rowCentered = (page, firstId, lastId = firstId) =>
  page.evaluate(
    ([first, last]) => {
      const body = document.querySelector('#modal-body').getBoundingClientRect(),
        left = document.getElementById(first).getBoundingClientRect(),
        right = document.getElementById(last).getBoundingClientRect();
      return Math.abs(left.left - body.left - (body.right - right.right)) < 2 && Math.abs(left.top - right.top) < 1;
    },
    [firstId, lastId],
  );
export const fit = async page =>
  page.evaluate(() => {
    const root = document.documentElement,
      modal = document.querySelector('dialog[open]');
    const targets = modal
      ? [modal, document.querySelector('#modal-body'), document.querySelector('#info-content')].filter(Boolean)
      : [root, document.querySelector('#app')];
    const bad = targets
      .filter(el => el.scrollHeight > el.clientHeight + 2 || el.scrollWidth > el.clientWidth + 2)
      .map(el => `${el.id || el.tagName}: ${el.scrollHeight}/${el.clientHeight}, ${el.scrollWidth}/${el.clientWidth}`);
    if (window.scrollX || window.scrollY || root.scrollHeight > innerHeight + 2)
      bad.push('document scrolled/overflowed');
    for (const el of (modal || document).querySelectorAll('button:not([hidden]):not(:disabled)')) {
      if (!el.getClientRects().length) continue;
      const r = el.getBoundingClientRect();
      if (r.top < -1 || r.bottom > innerHeight + 1 || r.left < -1 || r.right > innerWidth + 1)
        bad.push(`offscreen: ${el.id}`);
    }
    return bad;
  });
// Resolve and measure in one JS turn: the rosters re-render while animations play, so a Playwright
// element handle can go stale between lookup and measurement.
export const height = (page, selector) =>
  page.evaluate(sel => document.querySelector(sel)?.getBoundingClientRect().height ?? 0, selector);
// The keys 2 and 1 go to the opponent's row and back to the own row; this goes to whichever row is not showing.
export const flip = async target =>
  target.keyboard.press((await target.locator('#opponent-roster').isVisible()) ? '1' : '2');
export async function pad(page, index) {
  // One press is one poll of the real controller code long, however busy the machine is. The page lets the button go
  // itself, in the poll that sees it pressed (gamepad() below), and this waits until a later poll has seen it let go.
  // Before v1.55.7 the button stayed down for two round trips from here to the page. With other tests running beside
  // this one that could take longer than 350 ms, which is when a held d-pad button starts to repeat, and the cursor
  // then moved twice ("Down returns to the second row" failed that way).
  await page.waitForFunction(() => window.testPadObserved);
  await page.evaluate(i => {
    window.testPad.buttons[i].pressed = true;
    window.testTap = i;
  }, index);
  await page.waitForFunction(i => window.testTap === null && !window.testPadObserved[i], index, {polling: 10});
}
// Right-stick push, synchronized with the poll the same way pad() is: a fixed
// 120 ms wait can straddle WebKit frames and the flip is never observed.
export async function stick(page, value, axis = 2) {
  await page.waitForFunction(() => window.testPadObserved);
  await page.evaluate(
    ([v, a]) => {
      window.testPad.axes[a] = v;
      window.testAxisObserved = null;
    },
    [value, axis],
  );
  await page.waitForFunction(([v, a]) => window.testAxisObserved?.[a] === v, [value, axis], {polling: 10});
  await page.evaluate(a => {
    window.testPad.axes[a] = 0;
  }, axis);
  await page.waitForFunction(a => window.testAxisObserved?.[a] === 0, axis, {polling: 10});
}
export async function gamepad(page) {
  await page.addInitScript(() => {
    window.testPad = {
      id: 'Controller fixture',
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({length: 16}, () => ({pressed: false, value: 0})),
    };
    // The button pad() pressed, until the app's poll has seen it; null otherwise.
    window.testTap = null;
    navigator.getGamepads = () => {
      window.testPadObserved = window.testPad.buttons.map(button => button.pressed);
      window.testAxisObserved = [...window.testPad.axes];
      // The app gets the controller as it is at this poll. A button pressed by pad() is let go for the next poll.
      const seen = {
        ...window.testPad,
        axes: [...window.testPad.axes],
        buttons: window.testPad.buttons.map(button => ({...button})),
      };
      if (window.testTap !== null && window.testPad.buttons[window.testTap].pressed) {
        window.testPad.buttons[window.testTap].pressed = false;
        window.testTap = null;
      }
      return [seen];
    };
  });
}
// The runner reads the count and the failures when every part has run.
export const results = () => ({passed, failures});
export {ASSETS_BASE, missingAssetWarning, readFile};
