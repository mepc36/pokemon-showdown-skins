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
const nothingNewer = route =>
  route.fulfill(fromGitHub([{sha: '0'.repeat(40), commit: {committer: {date: '2020-01-01T00:00:00Z'}}}]));
// The app's pictures come from the assets bucket (v1.55.0, src/assets.mjs). No check in this file may depend on what the bucket
// holds that day, or on the bucket being reachable, so every page gets a stand-in that answers each of the bucket's files with a
// picture of one clear dot. Without it a missing sprite would add a ⚠️ warning in the middle of other checks. Two checks use the
// real thing: the item sheet check below lets its one file through (where the bucket can be reached), and the check of the
// warning itself answers one sprite as the bucket answers for a file it does not have.
const clearDot = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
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
// The Start menu's buttons are all one size, a third of the menu's row, 24px apart. The menu has three buttons in one
// row, each in one fixed place in every format and state (v1.84.0; Martin, 2026-12-26: "That shopudl leave the start
// menu with 3 buttiobns, Fiund Battkle, Challenge User, and Foirmat"): Find Battle, or "Forfeit battle" while a battle
// or a series runs; Challenge User; Format. The Format view and the choice between a game and a series are laid out
// the same way, so startLayout checks them too. A place whose button does not show stays empty, and no row is
// centered. (v1.83.0 had two rows of fixed places; v1.54.0 to v1.82.0 filled rows of three and centered them.)
// The one exception (v1.91.0; Martin, 2026-12-27): the Start menu's button that stands alone, before the app is
// connected or signed in, is in the middle place.
export const START_PLACES = {
  primary: [1, 1],
  forfeit: [1, 1],
  challenge: [1, 2],
  format: [1, 3],
  'pick-format': [1, 1],
  'vgc-team': [1, 2],
  sheets: [1, 3],
  'forfeit-game': [1, 1],
  'forfeit-series': [1, 2],
};
export const startLayout = page =>
  page.evaluate(places => {
    const body = document.querySelector('#modal-body').getBoundingClientRect(),
      buttons = [...document.querySelectorAll('.start-grid > button')],
      boxes = buttons.map(button => button.getBoundingClientRect());
    const same = (one, other) => Math.abs(one.width - other.width) < 1 && Math.abs(one.height - other.height) < 1;
    const first = document.querySelector('.start-grid').getBoundingClientRect();
    return (
      boxes.length >= 1 &&
      boxes.every(box => same(box, boxes[0])) &&
      Math.abs(boxes[0].width - (body.width - 48) / 3) < 1 &&
      Math.abs(first.left - body.left) < 1 &&
      buttons.every((button, at) => {
        const place = buttons.length === 1 && button.id === 'primary' ? [1, 2] : places[button.id];
        return (
          !!place &&
          Math.abs(boxes[at].left - (body.left + (place[1] - 1) * (boxes[0].width + 24))) < 1 &&
          Math.abs(boxes[at].top - (first.top + (place[0] - 1) * (boxes[0].height + 12))) < 1
        );
      })
    );
  }, START_PLACES);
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
