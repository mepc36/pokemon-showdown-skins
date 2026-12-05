// Run against the Vite dev server. All battle traffic is simulated.
import {chromium, webkit} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {ASSETS_BASE, missingAssetWarning} from '../src/assets.mjs';
const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:4173';
const engineName = process.env.TEST_BROWSER === 'webkit' ? 'webkit' : 'chromium';
const browser = await (engineName === 'webkit' ? webkit : chromium).launch({
  headless: true,
  ...(engineName === 'chromium' && process.env.CHROMIUM_PATH ? {executablePath: process.env.CHROMIUM_PATH} : {}),
});
await mkdir('test-results', {recursive: true});
// The app asks GitHub once a day whether newer sets data exists (v1.53.0, src/sets-update.mjs). No check in this file may depend on
// what GitHub says that day, so every page gets a stand-in that answers "nothing newer". A check about the update itself passes its
// own stand-in. The answers carry the header GitHub sends, without which the browser would refuse them.
const fromGitHub = body => ({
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
const fromBucket = route =>
  !process.env.SKIP_REMOTE_ASSETS && route.request().url().includes('/sprites/itemicons-sheet.png')
    ? route.continue()
    : route.fulfill({contentType: 'image/gif', headers: {'access-control-allow-origin': '*'}, body: clearDot});
const openPage = async (options, github = nothingNewer) => {
  const opened = await browser.newPage(options);
  await opened.route('https://api.github.com/**', github);
  await opened.route(`${ASSETS_BASE}**`, fromBucket);
  return opened;
};
// The badge must show the version in package.json, whatever it is, so a version bump never breaks this file.
const appVersion = `v${JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version}`;
let passed = 0;
const failures = [];
const check = (condition, message) => {
  if (condition) {
    console.log(`PASS: ${message}`);
    passed++;
  } else {
    failures.push(message);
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
async function settled(page, fn, arg) {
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
// This file must not hand a promise of the page to page.evaluate again (see settled above), so it reads itself.
// It reads the whole file, not line by line, so a call that is broken over several lines is found too.
{
  const ownSource = await readFile(new URL(import.meta.url), 'utf8');
  const handed = [/\.evaluate\(\s*async\b/g, /\.evaluate\(\s*(?:\([^()]*\)|\w+)\s*=>\s*new Promise\b/g].flatMap(
    pattern => [...ownSource.matchAll(pattern)].map(match => ownSource.slice(0, match.index).split('\n').length),
  );
  check(
    handed.length === 0,
    `No page.evaluate in this file is given an async function; such functions go through settled(): lines ${handed.join(', ') || 'none'}`,
  );
}
// The Start menu's buttons are all one size and fill rows of three from the top (v1.54.0; rows of two before), so only
// the last row can hold fewer. Every row sits in the middle of the menu, whether it holds three buttons, two or one.
const startLayout = page =>
  page.evaluate(() => {
    const body = document.querySelector('#modal-body').getBoundingClientRect(),
      boxes = [...document.querySelectorAll('.start-grid > button')].map(button => button.getBoundingClientRect());
    const same = (one, other) => Math.abs(one.width - other.width) < 1 && Math.abs(one.height - other.height) < 1;
    const rows = [];
    for (let at = 0; at < boxes.length; at += 3) rows.push(boxes.slice(at, at + 3));
    return (
      boxes.length >= 1 &&
      boxes.every(box => same(box, boxes[0])) &&
      Math.abs(boxes[0].width - (body.width - 16) / 3) < 1 &&
      rows.every(
        (row, at) =>
          row.every(box => Math.abs(box.top - row[0].top) < 1) &&
          (row.length === 3 || at === rows.length - 1) &&
          Math.abs(row[0].left - body.left - (body.right - row.at(-1).right)) < 2 &&
          row.every((box, place) => place === 0 || Math.abs(box.left - row[place - 1].right - 8) < 1) &&
          (at === 0 || row[0].top > rows[at - 1][0].bottom),
      )
    );
  });
// A row of buttons, or one button, sits in the middle of the open menu: as far from its left edge as from its right edge.
const rowCentered = (page, firstId, lastId = firstId) =>
  page.evaluate(
    ([first, last]) => {
      const body = document.querySelector('#modal-body').getBoundingClientRect(),
        left = document.getElementById(first).getBoundingClientRect(),
        right = document.getElementById(last).getBoundingClientRect();
      return Math.abs(left.left - body.left - (body.right - right.right)) < 2 && Math.abs(left.top - right.top) < 1;
    },
    [firstId, lastId],
  );
const fit = async page =>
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
const height = (page, selector) =>
  page.evaluate(sel => document.querySelector(sel)?.getBoundingClientRect().height ?? 0, selector);
// The keys 2 and 1 go to the opponent's row and back to the own row; this goes to whichever row is not showing.
const flip = async target => target.keyboard.press((await target.locator('#opponent-roster').isVisible()) ? '1' : '2');
async function pad(page, index) {
  // Synchronize with the real controller poll. A fixed 55 ms pulse can fall
  // entirely between WebKit frames, especially immediately after a screenshot.
  await page.waitForFunction(() => window.testPadObserved);
  await page.evaluate(i => (window.testPad.buttons[i].pressed = true), index);
  await page.waitForFunction(i => window.testPadObserved[i], index, {polling: 10});
  await page.evaluate(i => (window.testPad.buttons[i].pressed = false), index);
  await page.waitForFunction(i => !window.testPadObserved[i], index, {polling: 10});
}
// Right-stick push, synchronized with the poll the same way pad() is: a fixed
// 120 ms wait can straddle WebKit frames and the flip is never observed.
async function stick(page, value, axis = 2) {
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
async function gamepad(page) {
  await page.addInitScript(() => {
    window.testPad = {
      id: 'Controller fixture',
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({length: 16}, () => ({pressed: false, value: 0})),
    };
    navigator.getGamepads = () => {
      window.testPadObserved = window.testPad.buttons.map(button => button.pressed);
      window.testAxisObserved = [...window.testPad.axes];
      return [window.testPad];
    };
  });
}
try {
  // The three screen sizes run at the same time, each in its own page, so the block takes as long as one size.
  await Promise.all(
    [
      {width: 1024, height: 650},
      {width: 1180, height: 700},
      {width: 1024, height: 540},
    ].map(async viewport => {
      const page = await openPage({viewport, hasTouch: true, isMobile: true});
      await gamepad(page);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(base);
      await page.waitForSelector('#switch-1');
      // Side panels: the set label on top, then the names and stats, then one row per multiplier and type, then the status moves.
      await page.waitForFunction(
        () =>
          document.querySelectorAll('#matchup-foe .move-line').length > 1 &&
          [...document.querySelectorAll('.matchup img')].every(image => image.complete),
      );
      const panelState = () =>
        page.evaluate(() =>
          Object.fromEntries(
            ['own', 'foe'].map(side => {
              const panel = document.querySelector(`#matchup-${side}`),
                list = panel.querySelector('.matchup-moves'),
                role = panel.querySelector('.matchup-role');
              const spot = el => {
                const box = el.getBoundingClientRect();
                return [box.left, box.top, box.width, box.height].map(Math.round).join(',');
              };
              const box = el => el.getBoundingClientRect();
              const rowText = line =>
                line.matches('.type-row')
                  ? `${line.querySelector('.factor').textContent} ${line.querySelector('.type-label').alt} ${line.querySelector('.row-cues').textContent}`.trim()
                  : `${line.querySelector('.factor').textContent} ${line.querySelector('.status-name').textContent} ${line.querySelector('.row-cues')?.textContent || ''}`.trim();
              return [
                side,
                {
                  role: role.textContent,
                  roleAlign: getComputedStyle(role).textAlign,
                  roleFirst: panel.firstElementChild === role,
                  groups: [...list.querySelectorAll('.move-line')].map(rowText),
                  html: list.innerHTML,
                  lineTops: [...list.querySelectorAll('.move-line')].map(line =>
                    Math.round(line.getBoundingClientRect().top),
                  ),
                  // Every row's two parts: where the multiplier ends, where the type label (or the status move's name) starts, and the label's size.
                  rows: [...list.querySelectorAll('.move-line')].map(line => {
                    const factor = line.querySelector('.factor'),
                      label = line.querySelector('.type-label'),
                      name = line.querySelector('.status-name'),
                      css = getComputedStyle(factor);
                    return {
                      kind: label ? 'type' : 'status',
                      factor: line.dataset.factor || '',
                      factorLeft: Math.round(box(factor).left - box(list).left),
                      inside: box(line.lastElementChild).right <= box(list).right + 0.5,
                      parts: line.children.length,
                      marksLast:
                        !label ||
                        (line.lastElementChild.matches('.row-cues') &&
                          box(line.lastElementChild).left >= box(label).right - 0.5),
                      second: Math.round(box(label || name).left),
                      size: label ? `${Math.round(box(label).width)}x${Math.round(box(label).height)}` : '',
                      loaded: label ? label.complete && label.naturalWidth === 32 && label.naturalHeight === 14 : true,
                      src: label?.getAttribute('src') || '',
                      color: css.color,
                      background: css.backgroundColor,
                    };
                  }),
                  tera: (row => ({
                    state: row.dataset.state,
                    type: row.dataset.type,
                    label: row.getAttribute('aria-label') || '',
                    gem: row.querySelector('img.tera-gem')?.getAttribute('src') || '',
                    text: row.textContent.trim(),
                    gems: [...row.querySelectorAll('img.tera-gem')].map(gem => gem.getAttribute('src')),
                    gemsInside: [...row.querySelectorAll('img.tera-gem')].every(gem => {
                      const box = gem.getBoundingClientRect(),
                        outer = row.getBoundingClientRect();
                      return (
                        box.width >= 10 &&
                        box.left >= outer.left &&
                        box.right <= outer.right + 0.5 &&
                        box.top >= outer.top &&
                        box.bottom <= outer.bottom + 0.5
                      );
                    }),
                    allLoaded: [...row.querySelectorAll('img.tera-gem')].every(
                      gem => gem.complete && gem.naturalWidth > 0,
                    ),
                    loaded: row.querySelector('img.tera-gem')
                      ? row.querySelector('img.tera-gem').complete && row.querySelector('img.tera-gem').naturalWidth > 0
                      : true,
                    spot: spot(row),
                    left: Math.round(
                      row.firstElementChild.getBoundingClientRect().left - list.getBoundingClientRect().left,
                    ),
                    above: row.getBoundingClientRect().bottom <= list.getBoundingClientRect().top,
                    listGap: Math.round(list.getBoundingClientRect().top - row.getBoundingClientRect().bottom),
                    top: Math.round(row.getBoundingClientRect().top),
                    gap: Math.round(
                      row.getBoundingClientRect().top -
                        panel.querySelector('.matchup-item').getBoundingClientRect().bottom,
                    ),
                    insidePanel:
                      row.getBoundingClientRect().bottom <=
                      (side === 'own'
                        ? document.querySelector('#app-version').getBoundingClientRect().top
                        : panel.getBoundingClientRect().bottom),
                  }))(panel.querySelector('.matchup-tera')),
                  // The item row: its state, its words, the item its icon names, where its first part starts, and how far under the last row of stats it sits.
                  item: (row => ({
                    state: row.dataset.state,
                    text: row.textContent,
                    icon: row.querySelector('.item-icon')?.title || '',
                    height: Math.round(box(row).height),
                    left: Math.round(box(row.firstElementChild).left - box(list).left),
                    gap: Math.round(
                      box(row).top -
                        Math.max(...[...panel.querySelectorAll('.stat-pair')].map(pair => box(pair).bottom)),
                    ),
                    top: Math.round(box(row).top),
                    spot: spot(row),
                    aboveTera: box(row).bottom <= box(panel.querySelector('.matchup-tera')).top,
                    inside: [...row.children].every(part => box(part).right <= box(row).right + 0.5),
                  }))(panel.querySelector('.matchup-item')),
                  font: getComputedStyle(list).fontSize,
                  compact: list.dataset.compact,
                  fits: list.scrollHeight <= list.clientHeight,
                  list: spot(list),
                  stats: [...panel.querySelectorAll('.stat-pair')].map(spot).join('|'),
                  clear:
                    side === 'foe' ||
                    list.getBoundingClientRect().bottom <=
                      document.querySelector('#app-version').getBoundingClientRect().top,
                },
              ];
            }),
          ),
        );
      const panels = await panelState();
      check(
        panels.own.roleFirst &&
          panels.foe.roleFirst &&
          panels.own.roleAlign === 'left' &&
          panels.foe.roleAlign === 'right' &&
          panels.own.role === 'Role Unknown' &&
          panels.foe.role === '❓ Role Unknown',
        `Each side panel starts with its set label, yours at the left and theirs at the right, and says Role Unknown until the set is known, theirs with ❓ in front: ${panels.own.role} / ${panels.foe.role}`,
      );
      check(
        JSON.stringify(panels.own.groups) === JSON.stringify(['1x Ghost', '1x Fairy', '1x Psychic', '🌀 Nasty Plot']),
        `Your panel has one row per damaging move type, the multiplier first and then the type, and your status move by its name after the status icon: ${panels.own.groups.join(' / ')}`,
      );
      check(
        panels.foe.groups[0] === '1x Ground ✅' &&
          panels.foe.groups.includes('🌀 Stealth Rock ❓') &&
          panels.foe.groups.every(row =>
            /^((4x|2x|1x|\.5x|\.25x|0x)\??) [A-Z][a-z]+( [✅❓]+)?$|^(🌀|0x) [A-Z][A-Za-z' -]+( [✅❓])?$/u.test(row),
          ) &&
          panels.foe.groups.filter(row => row.startsWith('🌀')).every(row => /[✅❓]$/u.test(row)) &&
          !/✅|❓/u.test(panels.own.html) &&
          panels.foe.groups.filter(row => /^[.\d]/.test(row)).every(row => /[✅❓]$/u.test(row)) &&
          panels.foe.groups.join().includes('❓') &&
          new Set(panels.foe.groups.filter(row => /^[.\d]/.test(row)).map(row => row.split(' ').slice(0, 2).join(' ')))
            .size === panels.foe.groups.filter(row => /^[.\d]/.test(row)).length,
        `Their panel has one row per multiplier and type for every move their remaining sets allow, ✅ after the type of a move they are known to have, ❓ after the type of every other possible move, status moves by name after 🌀 with the same marks after the name, and no mark in your own panel: ${panels.foe.groups.join(' / ')}`,
      );
      // v1.49.0: the item row takes 30px of your panel. On the short test screen (540px tall) that leaves your four rows 50px, so your
      // list is in its compact form there, two rows to a line. The checks of one row per line look at the sides that are not compact.
      const rowSides = panels.own.compact === 'true' ? ['foe'] : ['own', 'foe'];
      check(
        panels.foe.compact === 'false' && (panels.own.compact === 'true') === viewport.height <= 540,
        `Only your list on the 540px screen is in its compact form: ${panels.own.compact} / ${panels.foe.compact} at ${viewport.width}×${viewport.height}`,
      );
      check(
        panels.foe.lineTops.length >= 5 &&
          panels.own.lineTops.length === 4 &&
          rowSides.every(side => new Set(panels[side].lineTops).size === panels[side].lineTops.length),
        `Every row takes a line of its own (${rowSides.join(' and ')}): ${panels.own.lineTops} / ${panels.foe.lineTops}`,
      );
      // Uniform rows: in a panel every multiplier starts at the list's left edge, every type label starts at the same place and is the same
      // size (Showdown's 32x14 picture from the repository, drawn one and a half times as big: 48x21 at the list's full 14px). A status move's 🌀
      // starts where the multipliers start and its name starts where the type labels start. The marks are the last part of a type row.
      const uniform = rowSides.every(side => {
        const rows = panels[side].rows,
          types = rows.filter(row => row.kind === 'type');
        return (
          types.length >= 1 &&
          rows.some(row => row.kind === 'status') &&
          rows.every(row => row.factorLeft === 0) &&
          new Set(rows.map(row => row.second)).size === 1 &&
          new Set(types.map(row => row.size)).size === 1 &&
          rows.every(row => row.inside) &&
          types.every(row => row.loaded && /^\.\/types\/[A-Z][a-z]+\.png$/.test(row.src)) &&
          rows.every(row => row.parts === (row.kind === 'type' || side === 'foe' ? 3 : 2) && row.marksLast)
        );
      });
      check(
        uniform && (viewport.height <= 540 || panels.own.rows[0].size === '48x21'),
        `In each panel the multipliers start at the list's left edge, the type labels start at one line and are all one size, a status move's name starts on that same line, the marks come after the type, and every row stays inside the panel: ${JSON.stringify(panels.foe.rows)}`,
      );
      const foeHalf = panels.foe.rows.find(row => row.factor === '.5x'),
        plain = [...panels.own.rows, ...panels.foe.rows].filter(row => row.factor === '1x');
      check(
        foeHalf.color === 'rgb(20, 107, 54)' &&
          foeHalf.background === 'rgb(201, 237, 214)' &&
          plain.length >= 4 &&
          plain.every(row => row.color === 'rgb(39, 48, 59)' && row.background === 'rgba(0, 0, 0, 0)'),
        `.5x is green on their side, on the green of a Pokémon on the field, and 1x is black with no tint: ${JSON.stringify(foeHalf)}`,
      );
      // The other multiplier colors, read by giving a drawn row each multiplier in turn.
      const labelColors = await page.evaluate(() =>
        Object.fromEntries(
          ['own', 'foe'].map(side => {
            const row = document.querySelector(`#matchup-${side} .type-row`),
              drawn = row.dataset.factor;
            const colors = Object.fromEntries(
              ['4x', '2x', '.5x', '.25x', '0x'].map(value => {
                row.dataset.factor = value;
                const css = getComputedStyle(row.querySelector('.factor'));
                return [value, `${css.color} on ${css.backgroundColor}`];
              }),
            );
            row.dataset.factor = drawn;
            return [side, colors];
          }),
        ),
      );
      // The green of a Pokémon on the field and the red of a fainted one, with the type chart's text colors for those tints.
      const green = 'rgb(20, 107, 54) on rgb(201, 237, 214)',
        red = 'rgb(156, 30, 38) on rgb(243, 196, 196)';
      check(
        JSON.stringify(labelColors) ===
          JSON.stringify({
            own: {'4x': green, '2x': green, '.5x': red, '.25x': red, '0x': red},
            foe: {'4x': red, '2x': red, '.5x': green, '.25x': green, '0x': green},
          }),
        `4x and 2x are green on your side and red on theirs; .5x, .25x and 0x are red on your side and green on theirs: ${JSON.stringify(labelColors)}`,
      );
      // A status move the target is immune to: "0x" stands where 🌀 was, in the colors of a 0x type row, and the name stays in place.
      const blockedRow = await page.evaluate(() =>
        Object.fromEntries(
          ['own', 'foe'].map(side => {
            const row = document.querySelector(`#matchup-${side} .status-row`),
              kept = row.outerHTML,
              nameLeft = row.querySelector('.status-name').getBoundingClientRect().left,
              typeLeft = document.querySelector(`#matchup-${side} .type-row .factor`).getBoundingClientRect().left;
            row.dataset.blocked = 'true';
            row.dataset.factor = '0x';
            row.querySelector('.factor').textContent = '0x';
            const factor = row.querySelector('.factor'),
              css = getComputedStyle(factor),
              result = {
                colors: `${css.color} on ${css.backgroundColor}`,
                lined: Math.abs(factor.getBoundingClientRect().left - typeLeft) < 1,
                still: row.querySelector('.status-name').getBoundingClientRect().left === nameLeft,
              };
            row.outerHTML = kept;
            return [side, result];
          }),
        ),
      );
      check(
        blockedRow.own.colors === red &&
          blockedRow.foe.colors === green &&
          rowSides.every(side => blockedRow[side].lined && blockedRow[side].still),
        `A status move the target is immune to reads 0x in front of its name, red on your side and green on theirs, in line with the other multipliers, and the name does not move: ${JSON.stringify(blockedRow)}`,
      );
      // A status move's name too wide for its row shrinks by itself until it fits; the rows around it keep their font size.
      const longName = await settled(page, () => {
        const panel = document.querySelector('#matchup-own'),
          list = panel.querySelector('.matchup-moves'),
          row = list.querySelector('.status-row'),
          name = row.querySelector('.status-name'),
          kept = name.textContent;
        const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const look = () => ({
          font: parseFloat(getComputedStyle(name).fontSize),
          fits: name.scrollWidth <= name.clientWidth,
          left: Math.round(name.getBoundingClientRect().left),
          list: parseFloat(getComputedStyle(list).fontSize),
          rowTop: Math.round(row.getBoundingClientRect().top),
        });
        // The panel's own size has to change for the list to be fitted again: a pixel narrower, then back.
        const refit = async () => {
          panel.style.width = `${panel.getBoundingClientRect().width - 1}px`;
          await frame();
          panel.style.width = '';
          await frame();
        };
        return (async () => {
          const before = look();
          name.textContent = 'Clangorous Soul';
          const tooWide = name.scrollWidth > name.clientWidth;
          await refit();
          const long = {...look(), tooWide};
          name.textContent = kept;
          await refit();
          return {before, long, back: look()};
        })();
      });
      check(
        longName.before.fits &&
          longName.long.fits &&
          (longName.long.tooWide
            ? longName.long.font < longName.before.font
            : longName.long.font === longName.before.font) &&
          longName.long.font >= 9 &&
          (rowSides.length === 1 ||
            (longName.long.left === longName.before.left && longName.long.rowTop === longName.before.rowTop)) &&
          longName.long.list === longName.before.list &&
          longName.back.font === longName.before.font,
        `A status move's name too wide for its row (Clangorous Soul, where the panel is narrow enough) shrinks by itself until it fits, stays in place, leaves the list's font alone, and returns to full size: ${JSON.stringify(longName)}`,
      );
      check(
        panels.own.tera.state === 'open' &&
          panels.own.tera.type === 'Psychic' &&
          panels.own.tera.text === '' &&
          panels.own.tera.label === 'Tera type: Psychic' &&
          panels.own.tera.gem === './tera/TeraPsychic.png' &&
          panels.own.tera.loaded &&
          ['own', 'foe'].every(side => panels[side].tera.above && panels[side].tera.insidePanel),
        `The Tera row sits above the moves, with your type's gem from the repository in color and no type name: ${JSON.stringify(panels.own.tera)}`,
      );
      check(
        panels.foe.tera.state === 'open' &&
          panels.foe.tera.gems.length >= 1 &&
          new Set(panels.foe.tera.gems).size === panels.foe.tera.gems.length &&
          panels.foe.tera.gems.every(gem => /^\.\/tera\/Tera[A-Z][a-z]+\.png$/.test(gem) && !gem.includes('Stellar')) &&
          panels.foe.tera.text === '' &&
          panels.foe.tera.allLoaded &&
          panels.foe.tera.gemsInside,
        `While their Tera type is not known, their Tera row holds the gem of every type their remaining sets allow, side by side, with no rainbow gem and no words: ${JSON.stringify(panels.foe.tera.gems)}`,
      );
      // The most types any Pokémon's sets allow is nine (Gothitelle). Nine gems still fit the row.
      const nineGems = await page.evaluate(() => {
        const row = document.querySelector('#matchup-foe .matchup-tera'),
          kept = row.innerHTML,
          outer = row.getBoundingClientRect();
        row.innerHTML = ['Bug', 'Dark', 'Dragon', 'Electric', 'Fairy', 'Fighting', 'Fire', 'Ghost', 'Grass']
          .map(type => `<img class="tera-gem" src="./tera/Tera${type}.png" alt="" width="22" height="22">`)
          .join('');
        const boxes = [...row.querySelectorAll('img')].map(gem => gem.getBoundingClientRect()),
          after = row.getBoundingClientRect();
        const result = {
          fits: boxes.every(
            box => box.right <= after.right + 0.5 && box.bottom <= after.bottom + 0.5 && box.width >= 10,
          ),
          sameRow:
            Math.round(after.height) === Math.round(outer.height) && Math.round(after.top) === Math.round(outer.top),
          width: Math.round(boxes[0].width),
        };
        row.innerHTML = kept;
        return result;
      });
      check(
        nineGems.fits && nineGems.sameRow,
        `Nine possible Tera types still fit their Tera row, each gem a little smaller, and the row keeps its size and place: ${JSON.stringify(nineGems)}`,
      );
      // The smallest screen leaves less room, so its lists may already have stepped down; the other two show the full 14px.
      const fullSize = viewport.height > 540;
      check(
        ['own', 'foe'].every(
          side =>
            panels[side].fits &&
            (fullSize
              ? panels[side].font === '14px' && panels[side].compact === 'false'
              : parseFloat(panels[side].font) >= 8 && parseFloat(panels[side].font) <= 14),
        ) && panels.own.clear,
        `The move lists fit their boxes${fullSize ? ' at 14px with one move per line on their side' : ', stepped down where needed'}, and yours stays clear of the version badge and the timer at ${viewport.width}×${viewport.height}: ${panels.own.font} / ${panels.foe.font}`,
      );
      // v1.50.1: the item row sits directly under the stats, the Tera row directly under the item row and the move rows directly under the Tera row, with only the panel's own gap between them.
      check(
        ['own', 'foe'].every(
          side =>
            panels[side].tera.above &&
            panels[side].tera.gap >= 0 &&
            panels[side].tera.gap <= 8 &&
            panels[side].item.gap >= 0 &&
            panels[side].item.gap <= 8 &&
            panels[side].tera.listGap >= 0 &&
            panels[side].tera.listGap <= 8 &&
            panels[side].item.aboveTera &&
            panels[side].item.height === 26,
        ),
        `In both panels the item row sits directly under the stats, the Tera row directly under the item row and the move rows directly under the Tera row, with no empty space between them: ${panels.own.item.gap}px, ${panels.own.tera.gap}px, ${panels.own.tera.listGap}px / ${panels.foe.item.gap}px, ${panels.foe.tera.gap}px, ${panels.foe.tera.listGap}px`,
      );
      // The two panels have different numbers of move rows, and their item rows and Tera rows are still at the same height.
      check(
        panels.own.groups.length !== panels.foe.groups.length &&
          panels.own.item.top === panels.foe.item.top &&
          panels.own.tera.top === panels.foe.tera.top,
        `The item row and the Tera row are at the same height in both panels, with ${panels.own.groups.length} move rows on your side and ${panels.foe.groups.length} on theirs: item ${panels.own.item.top} / ${panels.foe.item.top}, Tera ${panels.own.tera.top} / ${panels.foe.tera.top}`,
      );
      // Items (v1.49.0, v1.49.1): the row is the item's icon alone on both sides, with no name and no ✅.
      check(
        panels.own.item.state === 'held' &&
          panels.own.item.text === '' &&
          panels.own.item.icon === 'Leftovers' &&
          panels.foe.item.state === 'held' &&
          panels.foe.item.text === '' &&
          panels.foe.item.icon === 'Life Orb' &&
          panels.own.item.inside &&
          panels.foe.item.inside,
        `Both item rows show the item's icon alone, with no name and no ✅: ${JSON.stringify(panels.own.item)} / ${JSON.stringify(panels.foe.item)}`,
      );
      // Moves, items and Tera types all start at the panel's left edge, on both sides.
      check(
        rowSides.every(side => panels[side].rows.every(row => row.factorLeft === 0)) &&
          ['own', 'foe'].every(
            side =>
              panels[side].item.left >= 0 &&
              panels[side].item.left <= 5 &&
              panels[side].tera.left >= 0 &&
              panels[side].tera.left <= 5,
          ),
        `On both sides the move rows, the item and the Tera type start at the panel's left edge: ${JSON.stringify(['own', 'foe'].map(side => [panels[side].rows[0].factorLeft, panels[side].item.left, panels[side].tera.left]))}`,
      );
      // The cursor on a bench Pokémon changes the rows; the stats, the item row and the Tera row stay exactly where they were.
      await page.locator('#roster button[data-active="false"][data-fainted="false"]').first().focus();
      await page.waitForFunction(
        before => document.querySelector('#matchup-own .matchup-moves').innerHTML !== before,
        panels.own.html,
      );
      const benchPanels = await panelState();
      check(
        ['own', 'foe'].every(
          side =>
            benchPanels[side].stats === panels[side].stats &&
            benchPanels[side].list.split(',').slice(0, 3).join() === panels[side].list.split(',').slice(0, 3).join() &&
            benchPanels[side].tera.spot === panels[side].tera.spot &&
            benchPanels[side].item.spot === panels[side].item.spot &&
            benchPanels[side].tera.insidePanel,
        ) && benchPanels.own.html !== panels.own.html,
        `Rows that appear or disappear move nothing: the stats, the item row, the Tera row and the top of each list keep their place when the cursor goes to the bench: ${benchPanels.own.groups.join(' / ')}`,
      );
      // Up from any roster cell lands on that Pokémon's first move, also from the last cell, which sits under the fourth move and Tera.
      await page.locator('#roster button').last().focus();
      await page.waitForFunction(() => document.querySelectorAll('#choices .moves .move-preview').length === 4);
      const lastCell = await page.evaluate(() => ({
        id: document.activeElement.id,
        tera: document.querySelector('#tera .tera-type').textContent,
        teraEnabled: !document.querySelector('#tera').disabled,
        name: document.activeElement.querySelector('strong').firstChild.textContent,
      }));
      await page.keyboard.press('ArrowUp');
      const afterUp = await page.evaluate(() => ({
        focus: document.activeElement.id,
        tera: document.querySelector('#tera .tera-type').textContent,
        panel: document.querySelector('#matchup-own .matchup-names span').textContent,
      }));
      check(
        lastCell.teraEnabled &&
          afterUp.focus === 'preview-move-1' &&
          afterUp.tera === lastCell.tera &&
          afterUp.panel === lastCell.name,
        `Up from the last roster cell goes to that Pokémon's first move, and the preview stays on it: ${JSON.stringify([lastCell, afterUp])}`,
      );
      // Down from any of its moves goes back to that Pokémon's roster cell, not to the cell under the move.
      await page.keyboard.press('ArrowRight');
      const onSecond = await page.evaluate(() => document.activeElement.id);
      await page.keyboard.press('ArrowDown');
      check(
        onSecond === 'preview-move-2' && (await page.evaluate(() => document.activeElement.id)) === lastCell.id,
        `Down from the second move of the Pokémon in the last roster cell goes back to that cell: ${onSecond} then ${await page.evaluate(() => document.activeElement.id)}`,
      );
      await page.keyboard.press('ArrowUp');
      for (let presses = 0; presses < 4; presses++) await page.keyboard.press('ArrowRight');
      check(
        (await page.evaluate(() => document.activeElement.id)) === 'tera',
        'Right from the fourth move still reaches the Tera button',
      );
      // The same on their side: up from their Pokémon's roster cell is its first move, and down from a move is that cell again.
      await page.keyboard.press('2');
      const foeCell = await page.evaluate(() => document.activeElement.id);
      await page.keyboard.press('ArrowUp');
      const foeUp = await page.evaluate(() => document.activeElement.id);
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowDown');
      check(
        /^opponent-\d$/.test(foeCell) &&
          foeUp === 'preview-move-1' &&
          (await page.evaluate(() => document.activeElement.id)) === foeCell,
        `On their side, up from ${foeCell} goes to that Pokémon's first move and down from its second move goes back to ${foeCell}: ${foeUp}`,
      );
      await page.keyboard.press('1');
      await page.locator('#roster button[data-active="false"][data-fainted="false"]').first().focus();
      // A list is never cut off. Too tall for its box, it steps its font down; still too tall at 10px, it goes compact: the rows
      // share lines. With room again it returns to what it was.
      const squeezed = await settled(page, () => {
        const panel = document.querySelector('#matchup-foe'),
          list = panel.querySelector('.matchup-moves');
        const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const look = () => ({
          font: parseFloat(getComputedStyle(list).fontSize),
          compact: list.dataset.compact,
          fits: list.scrollHeight <= list.clientHeight,
          height: list.clientHeight,
          sameLine: (lines =>
            lines.length > 1 &&
            Math.abs(lines[0].getBoundingClientRect().top - lines[1].getBoundingClientRect().top) < 2)([
            ...list.querySelectorAll('.move-line'),
          ]),
        });
        return (async () => {
          const before = look();
          // The room the list could take: its own height plus the empty space under it (the list is the last thing in the panel). All of it but 60px is taken away.
          const css = getComputedStyle(panel),
            free =
              panel.getBoundingClientRect().bottom -
              parseFloat(css.paddingBottom) -
              list.getBoundingClientRect().bottom;
          panel.style.width = `${panel.getBoundingClientRect().width - 1}px`;
          panel.style.paddingBottom = `${parseFloat(css.paddingBottom) + list.clientHeight + free - 60}px`;
          await frame();
          const small = look();
          panel.style.width = '';
          panel.style.paddingBottom = '';
          await frame();
          return {before, small, back: look()};
        })();
      });
      check(
        squeezed.small.compact === 'true' &&
          squeezed.small.fits &&
          squeezed.small.sameLine &&
          squeezed.small.font >= 8 &&
          squeezed.small.font <= 14 &&
          squeezed.back.font === squeezed.before.font &&
          squeezed.back.compact === squeezed.before.compact &&
          squeezed.back.fits,
        `A move list too tall for one row per line goes compact, with rows sharing lines, instead of being cut off, and returns to what it was with room: ${JSON.stringify(squeezed)}`,
      );
      await page.keyboard.press('ArrowUp');
      // The Foe row is shaded by state: revealed yellow, active green, not revealed dark slate with one large "?".
      const foeRow = await page.evaluate(() => {
        const look = id => {
          const el = document.querySelector(id),
            box = el.getBoundingClientRect();
          return {
            background: getComputedStyle(el).backgroundColor,
            size: `${Math.round(box.width)}x${Math.round(box.height)}`,
          };
        };
        const row = document.querySelector('.team-row[data-side="opponent"]'),
          wasHidden = row.hidden,
          ownHeight = document.querySelector('#switch-1').getBoundingClientRect().height;
        row.hidden = false;
        const unknown = document.querySelector('#opponent-5'),
          mark = unknown.querySelector('.unknown-pokemon'),
          markBox = mark.getBoundingClientRect(),
          cellBox = unknown.getBoundingClientRect();
        const result = {
          active: look('#opponent-1'),
          revealed: look('#opponent-3'),
          unknown: look('#opponent-5'),
          ownHeight: Math.round(ownHeight),
          wordShown: !!unknown.querySelector('strong').getClientRects().length,
          markColor: getComputedStyle(mark).color,
          markSize: parseFloat(getComputedStyle(mark).fontSize),
          centered:
            Math.abs((markBox.left + markBox.right) / 2 - (cellBox.left + cellBox.right) / 2) <= 2 &&
            Math.abs((markBox.top + markBox.bottom) / 2 - (cellBox.top + cellBox.bottom) / 2) <= 6,
        };
        row.hidden = wasHidden;
        return result;
      });
      check(
        foeRow.active.background === 'rgb(201, 237, 214)' &&
          foeRow.revealed.background === 'rgb(251, 238, 181)' &&
          foeRow.unknown.background === 'rgb(74, 85, 96)',
        `Foe row cells are green when active, yellow when revealed and dark slate when not revealed: ${JSON.stringify(foeRow)}`,
      );
      check(
        !foeRow.wordShown && foeRow.markColor === 'rgb(255, 255, 255)' && foeRow.markSize >= 40 && foeRow.centered,
        `An unrevealed Foe cell shows one large centered white "?" and no "Unknown" word: ${JSON.stringify(foeRow)}`,
      );
      check(
        foeRow.active.size === foeRow.revealed.size &&
          foeRow.revealed.size === foeRow.unknown.size &&
          Number(foeRow.unknown.size.split('x')[1]) === foeRow.ownHeight,
        `The shaded Foe cells keep one size, as tall as the own row's cells: ${JSON.stringify(foeRow)}`,
      );
      check(
        (await page.locator('#all-moves, #info, #move-details').count()) === 0,
        'Duplicate menus and separate Move info button are removed',
      );
      check(
        await settled(
          page,
          async assetsBase => {
            const source = await fetch('/vendor/pokemon-showdown/battle-animations.ts').then(r => r.text());
            return (
              source.includes(`${JSON.stringify(`${assetsBase}fx/`)} + BattleEffects[id].url`) &&
              !source.includes('window.Dex')
            );
          },
          ASSETS_BASE,
        ),
        "Effect sprite URLs are prefixed with the bucket's fx folder regardless of window.Dex",
      );
      check(
        (await page.locator('#roster button').count()) === 6 &&
          (await page.locator('#opponent-roster button').count()) === 6 &&
          (await page.locator('#roster').isVisible()) &&
          !(await page.locator('#opponent-roster').isVisible()),
        'Six slots per team; your row shows first, one row at a time',
      );
      check(
        (await page
          .locator('#view-own, #view-opponent, #skip, #music, #display, #reconnect, .controller-bar kbd')
          .count()) === 0,
        'Redundant controls and hints are removed',
      );
      check(
        (await page
          .locator('.app-header, #utility, #timer-toggle, #toggle-tools, .controller-bar, #turn-label')
          .count()) === 0,
        'The header row and the Timer button are gone',
      );
      check(
        (await page.locator('#arena-wrap > #battle-timer').count()) === 1 &&
          (await page.locator('#battle-timer').evaluate(el => {
            const r = el.getBoundingClientRect(),
              w = el.parentElement.getBoundingClientRect();
            const panel = document.querySelector('#matchup-own').getBoundingClientRect();
            return (
              parseFloat(getComputedStyle(el).borderTopWidth) >= 2 &&
              Math.abs(r.bottom - w.bottom) < 20 &&
              r.left >= panel.left - 1 &&
              r.right <= panel.right + 1
            );
          })),
        'The bordered timer clock sits in the bottom-left corner, inside your panel',
      );
      check((await page.locator('#timer-value').innerText()) !== 'Timer off', 'The timer is on without a Timer button');
      const rosterText = await page.locator('#roster button, #opponent-roster button').allInnerTexts();
      check(
        rosterText.length === 12 && rosterText.every(text => !/%|\d+\/\d+|Active/.test(text)),
        `Roster entries show no HP numbers and no Active text: ${rosterText.join(' | ')}`,
      );
      check(
        (await page.locator('#switch-1[data-active=true]').count()) === 1 &&
          (await page.locator('#roster [data-active=true]').count()) === 1,
        'The active Pokémon is marked by attribute, not text',
      );
      check(
        await page.evaluate(
          () =>
            ['#switch-1', '#opponent-1'].every(sel => {
              const css = getComputedStyle(document.querySelector(sel));
              return (
                css.backgroundColor === 'rgb(201, 237, 214)' &&
                css.backgroundImage === 'none' &&
                css.boxShadow === 'none'
              );
            }) &&
            ['#switch-2', '#opponent-2'].every(
              sel => getComputedStyle(document.querySelector(sel)).backgroundColor !== 'rgb(201, 237, 214)',
            ),
        ),
        'Active Pokémon on both rosters are shaded green, with no blue border; bench Pokémon are not',
      );
      await page.locator('#switch-3').focus();
      await stick(page, 1);
      check(
        (await page.locator('#roster').isVisible()) &&
          (await page.evaluate(() => document.activeElement.id)) === 'switch-3',
        'The right stick no longer flips the team row',
      );
      await pad(page, 3);
      const bumperOpened = await page.evaluate(
        () => document.querySelector('#modal').open && document.querySelector('#modal').dataset.view === 'chat',
      );
      await pad(page, 3);
      check(
        bumperOpened &&
          (await page.locator('dialog[open]').count()) === 0 &&
          (await page.locator('#roster').isVisible()) &&
          (await page.evaluate(() => document.activeElement.id)) === 'switch-3',
        'X (button 3) opens the chat from the battle screen and closes it again, back on the same button',
      );
      for (const other of [6, 7, 10, 11]) await pad(page, other);
      check(
        (await page.locator('dialog[open]').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id)) === 'switch-3',
        'Buttons 6, 7, 10 and 11 (R3) do nothing on the battle screen',
      );
      await pad(page, 4);
      check(
        (await page.locator('#roster').isVisible()) &&
          (await page.evaluate(() => document.activeElement.id)) === 'move-1',
        "The top left bumper (4) on the own side puts the cursor on the active Pokémon's first move",
      );
      await page.locator('#switch-3').focus();
      await pad(page, 5);
      check(
        (await page.locator('#opponent-roster').isVisible()) &&
          !(await page.locator('#roster').isVisible()) &&
          (await page.evaluate(
            () => document.activeElement.id === 'opponent-1' && document.activeElement.dataset.active === 'true',
          )) &&
          (await page.locator('.move-preview').count()) === 4,
        'The top right bumper (5) flips to the opponent row and focuses their active Pokémon, with its moves in the move row',
      );
      const foeFirstMove = await page.locator('#preview-move-1 strong').innerText();
      await page.locator('#preview-move-1').focus();
      await pad(page, 2);
      await page.waitForSelector('#info-content');
      check(
        (await page.locator('#modal-title').innerText()).startsWith(foeFirstMove.replace(/ ✅$/, '')),
        `R3 on the foe's first move opens that move, not an own move: ${await page.locator('#modal-title').innerText()}`,
      );
      const foeTitles = [await page.locator('#modal-title').innerText()];
      for (let press = 0; press < 12; press++) {
        await pad(page, 15);
        const shown = await page.locator('#modal-title').innerText();
        if (shown === foeTitles[0]) break;
        foeTitles.push(shown);
      }
      const foeListed = await page.evaluate(
        () =>
          [...document.querySelectorAll('#choices .move-preview strong')]
            .map(el => el.textContent)
            .filter(text => text && text !== '—' && !text.startsWith('+')).length,
      );
      await pad(page, 14);
      check(
        new Set(foeTitles).size === foeTitles.length &&
          foeTitles.length >= foeListed &&
          foeTitles.length <= 12 &&
          (await page.locator('#modal-title').innerText()) === foeTitles.at(-1),
        `Left and right on a foe move page run through that Pokémon's listed moves and wrap around: ${foeTitles.join('|')} (${foeListed} in the move row)`,
      );
      await pad(page, 2);
      check((await page.locator('dialog[open]').count()) === 0, 'Y closes the move page it opened');
      await page.locator('#opponent-3').focus();
      check(
        (await page.locator('#opponent-3 strong').innerText()).replace(/\s+/g, ' ') === 'Rotom-Wash PAR',
        'Status sits on the name line of the roster button',
      );
      check(
        (await page.locator('.move-preview').count()) === 4 &&
          (await page.locator('.move-preview:not(.unknown-move)').count()) >= 1 &&
          (await page.locator('.move-preview').first().innerText()).includes('Hydro Pump') &&
          !(await page.locator('#move-1').isVisible()) &&
          (await page.locator('#tera').isDisabled()),
        "The cursor on an opponent shows that Pokémon's known moves in the move row, blanks for the rest",
      );
      await page.locator('#opponent-5').focus();
      check(
        (await page.locator('.move-preview.unknown-move').count()) === 4,
        'An unrevealed opponent shows four blank move slots',
      );
      await page.locator('#opponent-3').focus();
      await page.waitForFunction(
        () => document.querySelector('#matchup-own .matchup-names > span:last-child')?.textContent === 'Rotom-Wash',
        null,
        {timeout: 20000},
      );
      check(
        (await page.locator('#matchup-foe .matchup-names span').first().innerText()) === 'Rotom-Wash',
        'The cursor on an opponent roster button swaps that Pokémon into both side panels',
      );
      await flip(page);
      check(
        (await page.locator('#roster').isVisible()) &&
          (await page.evaluate(() => document.activeElement.id)) === 'move-1',
        "F flips back to your row and focuses your active Pokémon's first move",
      );
      await page.waitForFunction(
        () => document.querySelector('#matchup-own .matchup-names > span:last-child')?.textContent === 'Landorus',
        null,
        {timeout: 20000},
      );
      check(true, 'Leaving the opponent row returns the panels to their active Pokémon');
      check(
        (await page.evaluate(() =>
          parseFloat(getComputedStyle(document.querySelector('#switch-1 strong')).fontSize),
        )) >= 14.5,
        'Roster names are larger',
      );
      check(
        (await page.locator('#battle-timer').evaluate(el => getComputedStyle(el).color)) !== 'rgb(17, 17, 17)',
        'Timer is no longer black',
      );
      check(
        await page.evaluate(() => {
          const badge = document.querySelector('#app-version'),
            timer = document.querySelector('#battle-timer');
          const wrap = document.querySelector('#arena-wrap').getBoundingClientRect(),
            r = badge.getBoundingClientRect();
          return (
            /^v\d+\.\d+\.\d+$/.test(badge.textContent) &&
            getComputedStyle(badge).color === getComputedStyle(timer).color &&
            r.left - wrap.left < 20 &&
            r.left === timer.getBoundingClientRect().left &&
            timer.getBoundingClientRect().top - r.bottom >= 2 &&
            timer.getBoundingClientRect().top - r.bottom <= 12
          );
        }),
        `Version badge shows a semver in the timer's blue and sits right on top of the timer box: ${await page.locator('#app-version').innerText()}`,
      );
      // v1.54.0 (Martin, 2026-12-05): their name stands under the Turn badge at the top left of the field, as "vs Name". It is drawn over
      // the field, starts where the badge starts, and touches neither Pokémon's name and HP bar.
      await page.waitForSelector('#arena .turn');
      const foeName = await page.evaluate(() => {
        const name = document.querySelector('#foe-name'),
          wrap = document.querySelector('#arena-wrap').getBoundingClientRect(),
          box = name.getBoundingClientRect(),
          badge = document.querySelector('#arena .turn').getBoundingClientRect();
        return {
          text: name.textContent,
          hidden: name.hidden,
          position: getComputedStyle(name).position,
          left: Math.round(box.left - badge.left),
          gap: Math.round(box.top - badge.bottom),
          inside: box.left >= wrap.left && box.right <= wrap.right && box.bottom <= wrap.bottom,
          blue: getComputedStyle(name).color === getComputedStyle(document.querySelector('#app-version')).color,
          clear: [...document.querySelectorAll('#arena .statbar')].every(bar => {
            const other = bar.getBoundingClientRect();
            return (
              other.left >= box.right || other.right <= box.left || other.top >= box.bottom || other.bottom <= box.top
            );
          }),
        };
      });
      check(
        foeName.text === 'vs Offline preview' &&
          !foeName.hidden &&
          foeName.position === 'absolute' &&
          Math.abs(foeName.left) <= 1 &&
          foeName.gap >= 2 &&
          foeName.gap <= 8 &&
          foeName.inside &&
          foeName.blue &&
          foeName.clear,
        `Their name stands right under the Turn badge as "vs Name", in the version badge's blue, drawn over the field and clear of both HP bars at ${viewport.width}×${viewport.height}: ${JSON.stringify(foeName)}`,
      );
      if (viewport.width === 1024 && viewport.height === 650) {
        const fresh = await openPage();
        await fresh.goto(`${base}/fresh.html`);
        await fresh.waitForSelector('#switch-1');
        // The icons must load from the page (Chrome's new-tab tiles want a 192px icon, iPad Chrome the apple-touch-icon).
        for (const href of [
          './icons/favicon-32.png',
          './icons/icon-192.png',
          './icons/apple-touch-icon.png',
          './manifest.webmanifest',
        ]) {
          const linked = await page.evaluate(h => !!document.querySelector(`head link[href="${h}"]`), href);
          const status = (await page.request.get(`${base}/${href.slice(2)}`)).status();
          check(linked && status === 200, `${href} is linked in the head and loads (${status})`);
        }
        check(
          (await page.title()) === 'Showdown Pro+',
          `The browser tab reads "Showdown Pro+" (Martin, 2026-12-03): ${await page.title()}`,
        );
        check(
          /\?fresh=\d{13}$/.test(fresh.url()) && (await fresh.locator('#app-version').innerText()) === appVersion,
          `fresh.html redirects to the app under a timestamped query string: ${fresh.url()}`,
        );
        await fresh.close();
      }
      // Chrome 158 reports `align-items:flex-start` under its new name, `flow-start`; Chrome 151, which Playwright 1.62.1 brings, still
      // says `flex-start` (Chromium's "Intent to Ship: CSS flow-start and flow-end alignment keywords", October 2026: the two names
      // mean the same, and either one is reported as flow-start). Both names pass, so a newer browser does not fail this check.
      check(
        await page.evaluate(
          () =>
            ['flex-start', 'flow-start'].includes(
              getComputedStyle(document.querySelector('#battle-timer')).alignItems,
            ) && [...document.querySelectorAll('.timer-who')].every(el => getComputedStyle(el).textAlign === 'left'),
        ),
        'Timer rows are left-justified',
      );
      check(
        (await page.locator('.moves > #tera').count()) === 1 &&
          (await page.locator('.command-heading, #prompt').count()) === 0 &&
          (await page
            .locator('#tera')
            .evaluate(
              el => el.getBoundingClientRect().right > document.querySelector('#move-4').getBoundingClientRect().right,
            )),
        'Tera sits at the right end of the move row and the heading row is gone',
      );
      check(
        await page.evaluate(() => {
          const widths = [...document.querySelectorAll('.moves > button')]
            .map(b => Math.round(b.getBoundingClientRect().width))
            .filter(Boolean);
          return widths.length === 5 && new Set(widths).size === 1 && !document.querySelector('.moves > #undo');
        }),
        'Four moves and Tera share one width; there is no Cancel button in the row',
      );
      check(
        (await page.locator('#roster button[data-cue]:not([data-cue=""])').count()) === 0,
        'Own roster no longer carries speed cue borders',
      );
      await page.waitForFunction(
        () => document.querySelector('#matchup-foe .matchup-names span:first-child')?.textContent === 'Landorus',
        null,
        {timeout: 20000},
      );
      await page.locator('#switch-1').focus(); // Focusing the active Pokémon ends the bench preview
      const panelNames = async id => page.locator(`${id} .matchup-names > span`).allInnerTexts();
      check(
        JSON.stringify(await panelNames('#matchup-own')) === '["Grumpig","Landorus"]' &&
          JSON.stringify(await panelNames('#matchup-foe')) === '["Landorus","Grumpig"]',
        'Both panels name the attacker on the left and the defender on the right',
      );
      // Query and measure in one evaluate: the panels re-render during animations, and a two-step locator read can land on detached nodes.
      check(
        await page.evaluate(() => {
          const els = [...document.querySelectorAll('.matchup-names span')];
          return (
            els.length > 0 &&
            els.every(
              el => getComputedStyle(el).textOverflow === 'ellipsis' && getComputedStyle(el).overflow === 'hidden',
            )
          );
        }),
        'Panel names clip with an ellipsis',
      );
      const cues = async id =>
        page.evaluate(
          sel =>
            [...document.querySelectorAll(`${sel} .stat-box`)].map(
              el => `${el.querySelector('small').textContent}:${el.dataset.stat}`,
            ),
          id,
        );
      check(
        JSON.stringify(await cues('#matchup-own')) === '["Atk:tie","Def:high","SpA:tie","SpD:low","Spe:"]',
        `Left panel marks their higher defense green and lower red, your tied attack stats yellow: ${await cues('#matchup-own')}`,
      );
      check(
        JSON.stringify(await cues('#matchup-foe')) === '["Atk:high","Def:tie","SpA:low","SpD:tie","Spe:"]',
        `Right panel puts their attack stats left, higher green and lower red, your tied defenses yellow: ${await cues('#matchup-foe')}`,
      );
      check(
        await page.evaluate(() => {
          const style = el => getComputedStyle(el);
          const high = document.querySelector('.stat-box[data-stat=high]'),
            low = document.querySelector('.stat-box[data-stat=low]'),
            plain = document.querySelector('.stat-box[data-stat=""]');
          const key = el => style(el).borderTopColor + style(el).backgroundColor;
          return (
            key(high) !== key(plain) &&
            key(low) !== key(plain) &&
            key(high) !== key(low) &&
            key(high) === 'rgb(143, 207, 168)rgb(201, 237, 214)' &&
            key(low) === 'rgb(220, 154, 154)rgb(243, 196, 196)'
          );
        }),
        'Cued stat boxes look different from plain ones and from each other, in the roster green and the roster red',
      );
      const pairs = await page.locator('#matchup-own .stat-pair small').allInnerTexts();
      check(
        JSON.stringify(pairs) === JSON.stringify(['Atk', 'Def', 'SpA', 'SpD', 'Spe']) &&
          (await page.locator('#matchup-own .stat-pair strong').allInnerTexts()).slice(0, 2).join() ===
            '150,~' + (Math.floor((Math.floor(2 * 90 + 31 + 21) * 76) / 100) + 5),
        'Left panel pairs your Attack with their estimated Defense',
      );
      check(
        (await page.locator('#matchup-own .speed-badge').count()) === 1 &&
          (await page.locator('#matchup-foe .speed-badge').count()) === 1 &&
          ((await page.locator('#matchup-own .speed-badge').innerText()).includes('1') !==
            (await page.locator('#matchup-foe .speed-badge').innerText()).includes('1') ||
            (await page.locator('.speed-badge[data-first=true]').count()) === 2),
        'Exactly one side moves first unless tied',
      );
      await page.locator('#switch-2').focus();
      check(
        (await panelNames('#matchup-own'))[0] === 'Palossand' &&
          (await page.locator('.move-preview').count()) === 4 &&
          !(await page.locator('#move-1').isVisible()) &&
          (await page.locator('.move-preview strong').allInnerTexts()).includes('Earth Power'),
        'Cursor on a bench Pokémon previews its moves and matchup',
      );
      check(
        (await page.locator('#tera .tera-type').innerText()) === 'Water' &&
          (await page.locator('#tera .tera-gem').getAttribute('src')) === './tera/TeraWater.png' &&
          (await page.locator('#tera .tera-gem').evaluate(gem => gem.decode().then(() => gem.naturalWidth > 0))),
        'The Tera button follows the previewed Pokémon, name plus the gem kept in the repository',
      );
      check(
        (await page.locator('.form-tag').count()) === 0 &&
          (await page.evaluate(() => {
            const name = document.querySelector('#switch-1 .mon-name');
            return name.scrollWidth <= name.clientWidth + 1;
          })),
        'Roster names fit; no region tags on the demo team',
      );
      await pad(page, 5);
      await pad(page, 4);
      await page.locator('#switch-2').focus();
      await pad(page, 13);
      check(
        /^preview-move-\d$/.test(await page.evaluate(() => document.activeElement.id)) &&
          (await page.locator('.move-preview').count()) === 4,
        'The cursor can move onto a previewed move without ending the preview',
      );
      check(
        (await page.evaluate(() => getComputedStyle(document.querySelector('#preview-move-1')).opacity)) === '1',
        'Previewed moves are not grayed out',
      );
      await pad(page, 1);
      check(
        (await page.locator('.move-preview').count()) === 4 &&
          !(await page.locator('#notice').innerText()).includes('selected'),
        'Pressing a previewed move selects nothing',
      );
      await page.locator('#switch-2').focus();
      await pad(page, 12);
      check(
        (await page.locator('.move-preview').count()) === 4 &&
          /^preview-move-\d$/.test(await page.evaluate(() => document.activeElement.id)) &&
          (await page.evaluate(() => getComputedStyle(document.querySelector('.move-preview')).borderTopStyle)) ===
            'solid',
        "Up from the bench lands on the benched Pokémon's moves, drawn solid and gray",
      );
      await pad(page, 2);
      check(
        (await page.locator('#modal').isVisible()) && (await page.locator('#modal-title').innerText()) !== '',
        "R3 on a grayed preview move opens that move's info",
      );
      await pad(page, 0);
      check(
        (await page.locator('.move-preview').count()) === 4 &&
          /^preview-move-\d$/.test(await page.evaluate(() => document.activeElement.id)),
        'Closing the info returns to the preview move; the preview stays',
      );
      await page.locator('#switch-2').focus();
      await pad(page, 0);
      check(
        (await page.locator('.move-preview').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id === 'move-1')),
        "B on a bench Pokémon returns to the active Pokémon's first move and ends the preview",
      );
      await page.locator('#switch-2').focus();
      await pad(page, 4);
      check(
        (await page.locator('.move-preview').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id === 'move-1')) &&
          (await page.locator('#tera').getAttribute('aria-pressed')) === 'false',
        "The top left bumper on an own bench Pokémon returns to the active Pokémon's first move and ends the preview",
      );
      await page.locator('#switch-2').focus();
      await pad(page, 5);
      await page.locator('#opponent-3').focus();
      await pad(page, 8);
      await pad(page, 0);
      check(
        (await page.locator('dialog[open]').count()) === 0 &&
          (await page.locator('#opponent-roster').isVisible()) &&
          !(await page.locator('#roster').isVisible()),
        'B in a menu opened from the opponent row only closes the menu and keeps the opponent row',
      );
      await page.locator('#opponent-3').focus();
      await pad(page, 0);
      check(
        (await page.locator('#roster').isVisible()) &&
          !(await page.locator('#opponent-roster').isVisible()) &&
          (await page.locator('.move-preview').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id === 'move-1')),
        "B on an opponent flips to the own row and returns to the active Pokémon's first move",
      );
      await pad(page, 5);
      await page.locator('#opponent-3').focus();
      await pad(page, 4);
      check(
        (await page.locator('.move-preview').count()) === 0 &&
          (await page.locator('#move-1').isVisible()) &&
          (await page.evaluate(() => document.activeElement.id === 'move-1')),
        "The top left bumper on an opponent returns to the active Pokémon's first move and ends the preview",
      );
      check(
        (await page.locator('#roster').isVisible()) && !(await page.locator('#opponent-roster').isVisible()),
        'The top left bumper on an opponent flips the team row back to the own side',
      );
      await page.locator('#switch-1').focus();
      check(
        (await page.locator('#tera .tera-type').innerText()) === 'Psychic',
        "Leaving the preview restores the active Pokémon's Tera type",
      );
      check(
        (await page.locator('.info-facts > div[data-cue]:not([data-cue=""])').count()) === 0,
        'No stale cue borders remain outside the panels',
      );
      check((await height(page, '#switch-1')) >= 60, 'Roster buttons are at least 60px tall');
      check((await height(page, '#switch-1 .team-hp')) >= 8, 'Roster HP bars are at least 8px tall');
      check(
        (await page.locator('#switch-4').getAttribute('data-fainted')) === 'true' &&
          (await page.locator('#switch-4').getAttribute('aria-label')).includes('Fainted') &&
          (await page.locator('#switch-4 .status-tag').count()) === 0,
        'Fainted Pokémon are styled and announced, with no tag or numbers',
      );
      await page.screenshot({path: `test-results/${engineName}-battle-${viewport.width}-${viewport.height}.png`});
      check(
        !(await fit(page)).length,
        `Battle and header controls fit ${viewport.width}×${viewport.height}: ${await fit(page)}`,
      );
      await page.locator('#switch-1').focus();
      await pad(page, 8);
      check(
        (await page.locator('dialog[open]').count()) === 1 &&
          (await page.locator('#modal-title').innerText()) === 'Menu' &&
          (await page
            .locator(
              '#modal #stats, #modal #controls, #modal #errors, #modal #setup, #modal #diagnostics, #modal #github, #modal #typechart, #modal #options',
            )
            .count()) === 8 &&
          (await page.locator('#modal #chat, #modal #source').count()) === 0 &&
          (await page.locator('#modal #rating, #modal #record').count()) === 0 &&
          (await page.locator('#modal #open-replay').count()) === 0 &&
          (await page.locator('#modal #primary, #modal #forfeit').count()) === 0 &&
          (await page.locator('.menu-grid button').allInnerTexts()).join(',') ===
            'Ladder stats,Controls,Errors,Setup,Controller check,GitHub,Type chart,Options' &&
          (await page.evaluate(() => {
            const box = id => document.querySelector(id).getBoundingClientRect();
            return (
              ['#controls', '#errors'].every(id => box(id).top === box('#stats').top) &&
              box('#stats').left < box('#controls').left &&
              box('#controls').left < box('#errors').left &&
              box('#setup').top > box('#stats').top &&
              box('#setup').left === box('#stats').left &&
              ['#diagnostics', '#github'].every(id => box(id).top === box('#setup').top) &&
              box('#diagnostics').left === box('#controls').left &&
              box('#github').left === box('#errors').left &&
              box('#typechart').top > box('#setup').top &&
              box('#options').top === box('#typechart').top &&
              box('#typechart').left > box('#setup').left &&
              box('#options').left > box('#typechart').left &&
              box('#typechart').width === box('#setup').width
            );
          })),
        'Select opens a menu modal with Ladder stats, Controls, Errors on the first row, Setup, Controller check, GitHub on the second, and Type chart and Options on the third, and no Chat, Source, battle buttons or Open replay',
      );
      check(
        (await rowCentered(page, 'stats', 'errors')) &&
          (await rowCentered(page, 'setup', 'github')) &&
          (await rowCentered(page, 'typechart', 'options')) &&
          (await page.evaluate(
            () =>
              new Set(
                [...document.querySelectorAll('.menu-grid button')].map(button => {
                  const box = button.getBoundingClientRect();
                  return `${Math.round(box.width)}x${Math.round(box.height)}`;
                }),
              ).size,
          )) === 1,
        'Every row of the Select menu sits in the middle of the menu, the last row of two included, and every button is the same size',
      );
      const popup = page.waitForEvent('popup', {timeout: 5000});
      await page.locator('#github').focus();
      await pad(page, 1);
      const opened = await popup;
      check(
        opened.url() === 'https://github.com/mepc36/pokemon-showdown-skins' &&
          (await page.locator('#modal-title').innerText()) === 'Menu',
        `GitHub opens the repository in a new tab and leaves the menu open: ${opened.url()}`,
      );
      await opened.close();
      await page.locator('#diagnostics').focus();
      await pad(page, 12);
      check(
        (await page.evaluate(() => document.activeElement.id)) === 'controls',
        'Up from the second menu row lands on the button above, not the close button',
      );
      await pad(page, 13);
      check((await page.evaluate(() => document.activeElement.id)) === 'diagnostics', 'Down returns to the second row');
      check((await page.locator('#modal #replay').count()) === 0, 'Replay is not in the menu');
      // Type chart: our own table, drawn from the type data, fills the view without scrolling, and B goes back to the menu.
      await page.locator('#typechart').focus();
      await pad(page, 1);
      await page.waitForSelector('table.type-chart');
      const chart = await page.evaluate(() => {
        const table = document.querySelector('.type-chart'),
          box = table.getBoundingClientRect(),
          body = document.querySelector('#modal-body');
        const types = [...table.querySelectorAll('thead th[data-type]')].map(cell => cell.textContent);
        const cell = (attacker, defender) => {
          const found = [...table.querySelectorAll('tbody tr')]
            .find(row => row.querySelector('th').textContent === attacker)
            .querySelectorAll('td')[types.indexOf(defender)];
          return `${found.textContent}|${getComputedStyle(found).backgroundColor}`;
        };
        return {
          title: document.querySelector('#modal-title').innerText,
          types: types.length,
          rows: table.querySelectorAll('tbody tr').length,
          images: document.querySelectorAll('#modal img').length,
          fireGrass: cell('Fire', 'Grass'),
          fireWater: cell('Fire', 'Water'),
          normalGhost: cell('Normal', 'Ghost'),
          fireNormal: cell('Fire', 'Normal'),
          tint: getComputedStyle(table.querySelector('tbody th[data-type="Water"]')).backgroundColor,
          top: box.top,
          bottom: box.bottom,
          left: box.left,
          right: box.right,
          scrolls: body.scrollHeight > body.clientHeight + 1 || body.scrollWidth > body.clientWidth + 1,
          rowHeight: table.querySelector('tbody tr').getBoundingClientRect().height,
        };
      });
      check(
        chart.title === 'Type chart' &&
          chart.types === 18 &&
          chart.rows === 18 &&
          chart.images === 0 &&
          chart.fireGrass === '2|rgb(201, 237, 214)' &&
          chart.fireWater === '½|rgb(243, 196, 196)' &&
          chart.normalGhost === '0|rgb(74, 85, 96)' &&
          chart.fireNormal === '|rgb(255, 255, 255)' &&
          chart.tint === 'rgb(212, 227, 250)' &&
          chart.top >= 0 &&
          chart.bottom <= viewport.height &&
          chart.left >= 0 &&
          chart.right <= viewport.width &&
          !chart.scrolls &&
          chart.rowHeight >= 20 &&
          !(await fit(page)).length,
        `Type chart is our own 18 by 18 table in the app's colors (2 green, ½ red, 0 dark, 1 empty), inside the screen without scrolling at ${viewport.width}×${viewport.height}: ${JSON.stringify(chart)} ${await fit(page)}`,
      );
      await page.screenshot({path: `test-results/${engineName}-type-chart-${viewport.width}-${viewport.height}.png`});
      await pad(page, 0);
      check(
        (await page.locator('#modal-title').innerText()) === 'Menu',
        'B on the Type chart goes back to the Select menu',
      );
      await pad(page, 0);
      await pad(page, 9);
      check(
        (await page.locator('dialog[open]').count()) === 1 &&
          (await page.locator('#modal-title').innerText()) === 'Battle' &&
          (await page.locator('#modal-body button').allInnerTexts()).join(',') === 'Connect to Showdown' &&
          (await page.evaluate(() => document.activeElement.id)) === 'primary' &&
          (await page.evaluate(() => {
            const button = document.querySelector('#primary').getBoundingClientRect(),
              body = document.querySelector('#modal-body').getBoundingClientRect();
            return (
              Math.abs((button.left + button.right) / 2 - (body.left + body.right) / 2) < 1 &&
              Math.abs(button.width - (body.width - 16) / 3) < 1
            );
          })),
        'Before the app is connected, Start opens a menu with one button, Connect to Showdown, in the middle of the menu at the size of a Select menu button, with the cursor on it: no Format, no Challenge User, no Forfeit',
      );
      await pad(page, 0);
      check((await page.locator('dialog[open]').count()) === 0, 'B closes the battle menu');
      await pad(page, 9);
      await pad(page, 9);
      check((await page.locator('dialog[open]').count()) === 0, 'Start pressed again closes the battle menu');
      await pad(page, 8);
      await pad(page, 8);
      check((await page.locator('dialog[open]').count()) === 0, 'Select pressed again closes the Select menu');
      await pad(page, 8);
      check(!(await fit(page)).length, `Menu has no scrolling: ${await fit(page)}`);
      await page.screenshot({path: `test-results/${engineName}-menu-${viewport.width}-${viewport.height}.png`});
      await pad(page, 0);
      check(
        (await page.locator('dialog[open]').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id)) === 'switch-1',
        'B closes the menu and returns to the battle choices',
      );
      await page.locator('#move-1').focus();
      await pad(page, 5);
      check(
        (await page.locator('dialog[open]').count()) === 0 &&
          (await page.locator('#opponent-roster').isVisible()) &&
          (await page.evaluate(
            () => document.activeElement.id === 'opponent-1' && document.activeElement.dataset.active === 'true',
          )) &&
          (await page.locator('.move-preview').count()) === 4,
        "The top right bumper from the move row flips to the opponent row, shows their active Pokémon's moves and focuses that Pokémon",
      );
      await page.locator('#opponent-3').focus();
      await pad(page, 5);
      check(
        await page.evaluate(
          () => document.activeElement.id === 'opponent-1' && document.activeElement.dataset.active === 'true',
        ),
        'The top right bumper on the opponent side returns to their active Pokémon',
      );
      await page.locator('#opponent-3').focus();
      await pad(page, 1);
      check(
        (await page.locator('dialog[open]').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id)) === 'opponent-3',
        'A on an opponent roster button does nothing; only Y opens the page',
      );
      await flip(page);
      await page.locator('#switch-1').focus();
      await pad(page, 1);
      check(
        (await page.locator('dialog[open]').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id)) === 'switch-1',
        "A on your active Pokémon's roster button does nothing",
      );
      await page.locator('#switch-4').focus();
      await pad(page, 1);
      check(
        (await page.locator('dialog[open]').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id)) === 'switch-4',
        "A on a fainted Pokémon's roster button does nothing",
      );
      await pad(page, 2);
      check(
        (await page.locator('dialog[open]').count()) === 1 &&
          (await page.locator('#modal-title').innerText()).includes('Breloom'),
        "Y still opens that Pokémon's page",
      );
      await pad(page, 0);
      await pad(page, 5);
      await pad(page, 4);
      await page.keyboard.press('t');
      check(
        (await page.locator('dialog[open]').count()) === 0 &&
          (await page.locator('#roster').isVisible()) &&
          (await page.evaluate(() => document.activeElement.id)) === 'move-1',
        "The top left bumper flips back to the own side on the active Pokémon's first move; T does nothing",
      );
      const fieldBefore = await page.locator('#arena').evaluate(el => el.getBoundingClientRect().width);
      await page.keyboard.press('Tab');
      check(
        (await page.evaluate(() => document.activeElement.id)) === 'stats' &&
          (await page
            .locator('.menu-grid button')
            .first()
            .evaluate(el => el.id)) === 'stats',
        'The menu opens with Ladder stats as the first button and focused',
      );
      await pad(page, 5);
      check(
        (await page.locator('#modal-title').innerText()) === 'Menu',
        'A bumper does nothing while the menu is open',
      );
      // An error in the app's code replaces the open view with the error view; B returns to the battle screen.
      await page.evaluate(() => {
        setTimeout(() => {
          throw new Error('Test failure 1');
        }, 0);
      });
      await page.waitForFunction(() => document.querySelector('#modal').dataset.view === 'error');
      check(
        (await page.locator('#modal-title').innerText()) === 'Error' &&
          (await page.locator('.error-entry p').innerText()) === 'Error: Test failure 1' &&
          (await page.locator('.error-stack').count()) === 1 &&
          (await page.locator('dialog[open]').count()) === 1,
        'An error opens the error view at once, over the menu that was open, with its exact message and stack',
      );
      await page.waitForTimeout(4000);
      check(
        (await page.evaluate(() => document.querySelector('#modal').dataset.view)) === 'error',
        'The error view stays until dismissed',
      );
      await pad(page, 0);
      check(
        (await page.locator('dialog[open]').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id)) === 'move-1',
        'B dismisses the error view and the cursor returns to where it was before the menu',
      );
      await page.keyboard.press('Tab');
      await page.locator('#errors').click();
      check(
        (await page.locator('#modal-title').innerText()) === 'Errors' &&
          (await page.locator('.error-entry').count()) === 1 &&
          (await page.locator('.error-entry p').innerText()) === 'Error: Test failure 1' &&
          (await page.locator('.error-stack').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id)) === 'modal-close',
        'The Errors view lists the error and opens with the cursor on close',
      );
      await page.locator('#clear-errors').focus();
      await pad(page, 1);
      check(
        (await page.locator('.error-entry').count()) === 0 &&
          (await page.locator('#modal-body').innerText()).includes('No errors') &&
          (await page.locator('#clear-errors').isDisabled()),
        'Clear empties the list',
      );
      await pad(page, 0);
      check((await page.locator('#modal-title').innerText()) === 'Menu', 'B on Errors goes back to the Select menu');
      await pad(page, 0);
      // The chat is opened with the key C now that it has no menu button.
      await page.keyboard.press('c');
      const chatTitle = async () => page.locator('#modal-title').innerText();
      const turnCount = await page.locator('#hidden-log .inner > h2').count();
      // The fixture's last heading (Turn 16) has no lines under it, so the chat opens on the turn before it.
      const lastWithLines = await page.evaluate(() => {
        const nodes = [...document.querySelectorAll('#hidden-log .inner > *')];
        let title = 'Battle start';
        let lines = 0;
        let shown = 'Battle start';
        for (const node of nodes) {
          if (node.tagName === 'H2') {
            if (lines) shown = title;
            title = node.textContent;
            lines = 0;
          } else lines++;
        }
        return lines ? title : shown;
      });
      check(
        (await page.locator('dialog[open]').count()) === 1 &&
          (await page.evaluate(() => document.querySelector('#modal').dataset.view)) === 'chat' &&
          (await chatTitle()) === lastWithLines &&
          (await page.locator('.chat-turn').count()) === 1 &&
          (await page.locator('.chat-hint').count()) === 0,
        `Chat opens a modal on the last turn with lines, no hint text: ${await chatTitle()}`,
      );
      check(
        !(await page.locator('#chat-drawer').isVisible()) &&
          (await page.locator('#arena').evaluate(el => el.getBoundingClientRect().width)) === fieldBefore,
        'No chat drawer; the field keeps its size',
      );
      const openedTitle = await chatTitle();
      await pad(page, 12);
      const upMoved = (await chatTitle()) !== openedTitle;
      check(
        turnCount < 2 || openedTitle === 'Battle start' || upMoved,
        `Up shows the previous turn: ${await chatTitle()}`,
      );
      const shownTitle = await chatTitle();
      await pad(page, 14);
      await pad(page, 15);
      // v1.51.0: the chat ends with the text box and Send on one row. The offline preview has no battle on a server, so both are switched off.
      const offRow = () =>
        page.evaluate(() => {
          const box = document.querySelector('#chat-text'),
            send = document.querySelector('#send-chat'),
            spot = el => {
              const r = el.getBoundingClientRect();
              return [r.left, r.top, r.width, r.height].map(Math.round).join(',');
            };
          return {
            box: spot(box),
            send: spot(send),
            off: box.disabled && send.disabled,
            focus: document.activeElement.id,
          };
        });
      const chatRowBefore = await offRow();
      check(
        (await chatTitle()) === shownTitle &&
          (await page.evaluate(() => document.querySelector('#modal').dataset.view)) === 'chat' &&
          chatRowBefore.off &&
          chatRowBefore.focus === 'modal-close',
        `With no battle on a server the chat's text box and Send are switched off, and Left and Right leave the cursor on the ×: ${JSON.stringify(chatRowBefore)}`,
      );
      await pad(page, 13);
      check(!upMoved || (await chatTitle()) === openedTitle, 'Down returns to the opened turn');
      await pad(page, 13);
      check(
        (await chatTitle()) === 'Battle start',
        `Down from the newest turn with lines wraps to Battle start, skipping the empty current turn: ${await chatTitle()}`,
      );
      await pad(page, 12);
      check(
        (await chatTitle()) === lastWithLines,
        `Up from Battle start wraps back to the newest turn with lines: ${await chatTitle()}`,
      );
      const chatRowAfter = await offRow();
      check(
        chatRowAfter.box === chatRowBefore.box && chatRowAfter.send === chatRowBefore.send,
        `The chat's text box and Send keep their place and size from turn to turn: ${chatRowAfter.box} / ${chatRowAfter.send}`,
      );
      check(!(await fit(page)).length, `Chat turn fits without scrolling: ${await fit(page)}`);
      const chatBox = async () =>
        page.evaluate(() => {
          const r = document.querySelector('#modal').getBoundingClientRect();
          return `${Math.round(r.width)}x${Math.round(r.height)}`;
        });
      const sizeLatest = await chatBox();
      await pad(page, 12);
      const sizePrevious = await chatBox();
      await pad(page, 13);
      check(
        sizeLatest === sizePrevious &&
          (await page.evaluate(
            () =>
              document.querySelector('#modal').getBoundingClientRect().height >= Math.min(650, innerHeight - 24) - 1,
          )),
        `Chat modal keeps one size across turns: ${sizeLatest} vs ${sizePrevious}`,
      );
      await pad(page, 0);
      check(
        (await page.locator('dialog[open]').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id)) === 'move-1',
        'B in the chat closes it, back on the battle screen',
      );
      await page.locator('#switch-1').focus();
      await pad(page, 2);
      await page.waitForSelector('#info-content');
      check(
        (await page.locator('[data-info-tab], .inspection-note').count()) === 0 &&
          (await page.locator('.inspection-footer').innerText()).includes('Page 1 / 2'),
        'Own Pokémon have the main page and the ability page: no Overview tab, no footnote',
      );
      check(
        (await page.locator('#modal-title').innerText()) === 'Grumpig · Lv 92',
        'R3 shows name and level without gender',
      );
      check(
        (await page.locator('.identity-hp strong').innerText()).startsWith('297/297 (100%)') &&
          (await page.locator('.identity-types .type-badge').innerText()) === 'Psychic',
        'Types and exact HP share the banner',
      );
      for (const label of ['Attack', 'Defense', 'Sp. Atk', 'Sp. Def']) {
        check(
          (await page
            .locator('.info-facts > div')
            .filter({has: page.getByText(label, {exact: true})})
            .locator('dd')
            .innerText()) === '150',
          `Exact private ${label} remains available`,
        );
      }
      check(
        (await page.locator('.compact-move').count()) === 4 &&
          (await page.locator('.compact-move button').count()) === 0,
        'Four compact moves cannot open a nested menu',
      );
      check(
        JSON.stringify(await page.locator('.stats-layout dt').allInnerTexts()) ===
          JSON.stringify(['Attack', 'Defense', 'Sp. Atk', 'Sp. Def', 'Speed']) &&
          (await page.locator('.identity-speed').count()) === 0,
        'Stats read Attack, Defense, Sp. Atk, Sp. Def, Speed in one row',
      );
      check(
        JSON.stringify(await page.locator('.overview-layout > .info-facts dt').allInnerTexts()) ===
          JSON.stringify(['Ability', 'Item', 'Tera']) &&
          (await page.locator('.overview-layout > .info-facts').innerText()).includes('Thick Fat') &&
          !(await page.locator('#modal-body').innerText()).includes('IVs'),
        'Own overview reads Ability, Item, Tera, without the IV note',
      );
      check(
        (await height(page, '.overview-layout .compact-move')) >=
          0.85 * (await height(page, '.stats-layout .info-facts > div')),
        'R3 move entries are about as tall as the stat cells',
      );
      check(
        (await page
          .locator('.compact-moves')
          .evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length)) === 4,
        'Known moves sit in one row of four',
      );
      // SKIP_REMOTE_ASSETS=1 skips this where the assets bucket is unreachable; CI always runs it, against the real bucket.
      if (viewport.height === 540 && !process.env.SKIP_REMOTE_ASSETS) {
        const icons = await settled(
          page,
          async assetsBase => {
            const {itemLabel} = await import('/src/info-components.mjs');
            const sprite = new Image();
            sprite.src = `${assetsBase}sprites/itemicons-sheet.png?v1`;
            await sprite.decode();
            const snapshot = await fetch('/data/gen9randombattle.json').then(r => r.json());
            const items = new Set(
              Object.values(snapshot.pokemon).flatMap(p =>
                Object.values(p.roles).flatMap(r => Object.keys(r.items || {})),
              ),
            );
            return {
              loaded: sprite.naturalWidth === 384,
              missing: [...items].filter(name => !itemLabel(name).includes('class="item-icon"')),
            };
          },
          ASSETS_BASE,
        );
        check(
          icons.loaded && !icons.missing.length,
          `Complete item sheet loads and covers every possible held item: ${icons.missing}`,
        );
      }
      check(!(await fit(page)).length, `Overview fits without scrolling: ${await fit(page)}`);
      await page.screenshot({path: `test-results/${engineName}-overview-${viewport.width}-${viewport.height}.png`});
      await pad(page, 13);
      check(
        (await page.locator('#modal-title').innerText()) === 'Grumpig · Lv 92' &&
          (await page.locator('.inspection-banner').innerText()).includes('297/297') &&
          (await page.locator('.identity-types .type-badge').innerText()) === 'Psychic' &&
          (await page.locator('.overview-layout').count()) === 0 &&
          (await page.locator('.ability-entry strong').innerText()) === 'Thick Fat' &&
          (await page.locator('.ability-entry .move-description').innerText()).length > 20 &&
          (await page.locator('.inspection-footer').innerText()).includes('Page 2 / 2'),
        `Down on an own Pokémon shows its ability page under the same title and banner: ${await page.locator('.ability-entry').innerText()}`,
      );
      check(!(await fit(page)).length, `The ability page fits without scrolling: ${await fit(page)}`);
      await page.screenshot({path: `test-results/${engineName}-ability-${viewport.width}-${viewport.height}.png`});
      await pad(page, 13);
      check(
        (await page.locator('.ability-entry').count()) === 1 &&
          (await page.locator('.inspection-footer').innerText()).includes('Page 2 / 2'),
        'Down on the ability page goes nowhere',
      );
      await pad(page, 12);
      check(
        (await page.locator('.overview-layout').count()) === 1 && (await page.locator('.ability-entry').count()) === 0,
        'Up on the ability page returns to the main page',
      );
      await pad(page, 12);
      check(
        (await page.locator('.overview-layout').count()) === 1 &&
          (await page.locator('.inspection-footer').innerText()).includes('Page 1 / 2'),
        'Up on the main page goes nowhere',
      );
      await pad(page, 15);
      check(
        (await page.locator('#modal-title').innerText()).includes('Palossand'),
        'D-pad right moves to the next Pokémon, matching the roster',
      );
      await pad(page, 4);
      await pad(page, 5);
      await flip(page);
      await pad(page, 3);
      await pad(page, 11);
      check(
        (await page.locator('#modal-title').innerText()).includes('Palossand') &&
          (await page.locator('#roster').isVisible()),
        'The bumpers, the side keys, X and R3 inside a page do nothing',
      );
      await pad(page, 14);
      check(
        (await page.locator('#modal-title').innerText()).includes('Grumpig'),
        'D-pad left moves to the previous Pokémon',
      );
      await pad(page, 14);
      check(
        (await page.locator('#modal-title').innerText()).includes('Iron Hands') &&
          (await page.locator('#roster').isVisible()) &&
          !(await page.locator('#opponent-roster').isVisible()),
        'D-pad left from your first Pokémon wraps to your sixth, and the roster behind stays on your side',
      );
      await pad(page, 15);
      check(
        (await page.locator('#modal-title').innerText()).includes('Grumpig') &&
          (await page.locator('#roster').isVisible()),
        'D-pad right from your sixth wraps to your first',
      );
      for (let press = 0; press < 5; press++) await pad(page, 15);
      check(
        (await page.locator('#modal-title').innerText()).includes('Iron Hands') &&
          /0(\/\d+)? \(0%\)/.test(await page.locator('.identity-hp').innerText()) &&
          !(await page.locator('.identity-hp').innerText()).includes('fnt'),
        `D-pad right reaches the sixth, fainted Pokémon, whose banner reads zero HP and 0%, not fnt: ${await page.locator('.identity-hp').innerText()}`,
      );
      await pad(page, 2);
      check(
        !(await page.locator('#modal').isVisible()) &&
          (await page.evaluate(() => document.activeElement.id)) === 'switch-1',
        'One Y closes the whole panel and restores the original roster focus',
      );
      await page.locator('#switch-2').focus();
      await pad(page, 2);
      await pad(page, 14);
      await pad(page, 14);
      await pad(page, 2);
      check(
        (await page.locator('#roster').isVisible()) &&
          (await page.evaluate(() => document.activeElement.id)) === 'switch-2',
        'Paging past your first Pokémon inside a page keeps your row, and closing lands on the opening button',
      );
      check(
        !(await page.locator('#arena .leftbar').isVisible()) && !(await page.locator('#arena .rightbar').isVisible()),
        'Renderer side bars are hidden',
      );
      await page.locator('#switch-1').focus();
      await page.locator('#move-2').focus();
      await pad(page, 2);
      check(
        (await page.locator('#modal-title').innerText()) === 'Shadow Ball' &&
          (await page.locator('#info-content').innerText()).includes('20%'),
        'R3 on a main move opens its detailed effects',
      );
      check(!(await fit(page)).length, `Move details fit: ${await fit(page)}`);
      check(
        await page.evaluate(() => {
          const layout = document.querySelector('.move-detail-layout');
          const desc = layout.querySelector('.move-description'),
            facts = layout.querySelector('.info-facts');
          const labels = [...facts.querySelectorAll('dt')].map(d => d.textContent);
          return (
            desc &&
            facts &&
            desc.getBoundingClientRect().bottom <= facts.getBoundingClientRect().top &&
            getComputedStyle(facts).gridTemplateColumns.split(' ').length === 3 &&
            labels.join('|') === '💥 Power|🎯 Accuracy|🔋 PP|🏃 Priority|🥊 Contact|👥 Target' &&
            /^(?:⚔️|✨|🌀)/u.test(document.querySelector('.move-banner strong').textContent)
          );
        }),
        'Move page: description on top, then two rows of three emoji-led fact boxes, category emoji in the banner',
      );
      await page.screenshot({path: `test-results/${engineName}-move-${viewport.width}-${viewport.height}.png`});
      const moveTitles = [];
      for (const button of [15, 15, 15, 14]) {
        await pad(page, button);
        moveTitles.push(await page.locator('#modal-title').innerText());
      }
      check(
        moveTitles.join('|') === 'Dazzling Gleam|Psyshock|Nasty Plot|Psyshock',
        `Left and right on a move page run through that Pokémon's four moves and wrap around: ${moveTitles.join('|')}`,
      );
      await pad(page, 13);
      check((await page.locator('#modal-title').innerText()) === 'Psyshock', 'Up and down do nothing on a move page');
      await pad(page, 0);
      check(
        (await page.evaluate(() => document.activeElement.id)) === 'move-2',
        'B closes move details directly to the battle move',
      );
      await flip(page);
      await page.locator('#opponent-1').focus();
      await pad(page, 2);
      check(
        /^Landorus · Lv 76 · [✅❓] /u.test(await page.locator('#modal-title').innerText()) &&
          (await page.locator('.info-facts').first().innerText()).includes('Sheer Force') &&
          (await page.locator('.identity-hp').innerText()).includes('31%'),
        'Opponent title shows level and the role badge; cards show the revealed ability and last shown HP',
      );
      check(
        (await page.locator('.overview-layout').count()) === 1 &&
          (await page.locator('.role-layout, .merged-overview, [data-identified]').count()) === 0 &&
          (await page.evaluate(() =>
            [...document.querySelectorAll('.role-group')].every(
              group => group.querySelector('.role-heading') && group.querySelector('.compact-moves'),
            ),
          )) &&
          (await page.locator('.compact-move[data-revealed="true"]').count()) >= 1,
        'The opponent page uses the own-Pokémon layout, with revealed moves marked and no duplicate role tags',
      );
      const roleTitle = await page.locator('#modal-title').innerText();
      await page.locator('.compact-move').first().click();
      await pad(page, 11);
      check(
        (await page.locator('#modal-title').innerText()) === roleTitle &&
          (await page.locator('.overview-layout').count()) === 1,
        'R3 on a role move never opens another menu',
      );
      await pad(page, 2);
      check(
        (await page.locator('dialog[open]').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id)) === 'opponent-1',
        'Y on a role move closes the page, back on the roster button',
      );
      await pad(page, 2);
      check((await page.locator('#modal-title').innerText()) === roleTitle, 'Y opens the page again');
      check(
        (await page
          .locator('#info-content .move-description, #info-content .move-metrics, #info-content .move-summary')
          .count()) === 0,
        'Role move lists omit power and descriptions',
      );
      check(!(await fit(page)).length, `Role fits without scrolling: ${await fit(page)}`);
      await page.screenshot({
        path: `test-results/${engineName}-possible-role-${viewport.width}-${viewport.height}.png`,
      });
      await pad(page, 15);
      await pad(page, 15);
      check(
        (await page.locator('.info-facts > div[data-list="true"]').count()) >= 1 &&
          (await page.locator('.overview-layout > h3').allInnerTexts()).join('|') === 'Stats (before modifiers)' &&
          (await page.locator('.role-group').count()) >= 1 &&
          (await page.locator('.stats-layout dt').allInnerTexts()).join(',') ===
            'Attack,Defense,Sp. Atk,Sp. Def,Speed' &&
          (await page.locator('.stats-layout dd').allInnerTexts()).every(text => text.startsWith('~')),
        'Right moves to the next opponent; the page uses the own layout: Ability/Item/Tera cards, five ~estimated stat boxes, one move row per role',
      );
      check(
        await page.evaluate(() =>
          [...document.querySelectorAll('.overview-layout .role-heading')].every(heading => {
            const range = document.createRange();
            range.selectNodeContents(heading);
            const text = range.getBoundingClientRect(),
              box = heading.getBoundingClientRect();
            return Math.abs((text.left + text.right) / 2 - (box.left + box.right) / 2) <= 1;
          }),
        ),
        'Role names are centered above their moves',
      );
      const lastKnownFoe = await page.locator('#modal-title').innerText();
      await pad(page, 15);
      check(
        (await page.locator('#modal-title').innerText()).includes('Landorus') &&
          (await page.locator('#opponent-roster').isVisible()),
        `Right from the opponent's last known Pokémon wraps to their first, skipping unknown slots: ${lastKnownFoe}`,
      );
      await pad(page, 14);
      check(
        (await page.locator('#modal-title').innerText()) === lastKnownFoe &&
          (await page.locator('#opponent-roster').isVisible()),
        "Left from the opponent's first Pokémon wraps to their last known one",
      );
      await pad(page, 2);
      await page.locator('#opponent-5').focus();
      await pad(page, 2);
      check(
        (await page.locator('[data-info-tab]').count()) === 0 &&
          (await page.locator('#modal .type-badge, #modal .compact-move').count()) === 0 &&
          (await page.locator('#modal-title').innerText()).includes('Unknown'),
        'Unknown slots expose neither a guessed identity nor possible sets',
      );
      await pad(page, 15);
      check(
        (await page.locator('#modal-title').innerText()).includes('Landorus'),
        "Right from an unknown slot goes to the opponent's first Pokémon",
      );
      await pad(page, 2);
      await flip(page);
      for (const id of ['setup', 'diagnostics']) {
        await page.keyboard.press('Tab');
        await page.locator(`#${id}`).click();
        check(!(await fit(page)).length, `${id} has no scrolling: ${await fit(page)}`);
        if (id === 'diagnostics') {
          await pad(page, 0);
          check(
            (await page.locator('dialog[open]').count()) === 1 &&
              (await page.locator('#input-log').innerText()).includes('Button 0'),
            'B on the controller check shows its number and does not close the screen',
          );
          await pad(page, 1);
          check(
            (await page.locator('dialog[open]').count()) === 1 &&
              (await page.locator('#input-log').innerText()).includes('Button 1') &&
              (await page.evaluate(() => document.activeElement.id)) === 'modal-close',
            'The first A on the controller check shows its number and moves the cursor to a button',
          );
          await pad(page, 1);
          check(
            (await page.locator('dialog[open]').count()) === 0,
            'A on the close button closes the controller check',
          );
          await page.keyboard.press('Tab');
          await page.locator(`#${id}`).click();
        }
        await page.locator('#modal-close').click();
      }
      // Keyboard: Tab and Space open and close the two menus, I a page; 2 goes to their side and 1 back to yours.
      const titleNow = async () =>
        (await page.locator('dialog[open]').count()) ? await page.locator('#modal-title').innerText() : '';
      const keyTitles = [];
      for (const key of ['Tab', 'Tab', 'Space', 'Space']) {
        await page.keyboard.press(key);
        keyTitles.push(await titleNow());
      }
      check(
        keyTitles.join('|') === 'Menu||Battle|',
        `Tab opens and closes the Select menu, Space the Start menu: ${keyTitles.join('|')}`,
      );
      await page.locator('#switch-1').focus();
      await page.keyboard.press('i');
      const pageByKey = await page.locator('dialog[data-view=pokemon][open]').count();
      await page.keyboard.press('i');
      check(
        pageByKey === 1 &&
          (await page.locator('dialog[open]').count()) === 0 &&
          (await page.evaluate(() => document.activeElement.id)) === 'switch-1',
        'I opens the page under the cursor and closes it again',
      );
      await page.keyboard.press('2');
      const theirSide =
        (await page.locator('#opponent-roster').isVisible()) &&
        (await page.evaluate(() => document.activeElement.id === 'opponent-1'));
      await page.keyboard.press('2');
      const stillTheirs =
        (await page.locator('#opponent-roster').isVisible()) &&
        (await page.evaluate(() => document.activeElement.id === 'opponent-1'));
      await page.keyboard.press('1');
      const backHome =
        (await page.locator('#roster').isVisible()) &&
        (await page.evaluate(() => document.activeElement.id)) === 'move-1';
      await page.locator('#switch-2').focus();
      await page.keyboard.press('1');
      const benchToMove = (await page.evaluate(() => document.activeElement.id)) === 'move-1';
      await page.keyboard.press('2');
      await page.locator('#opponent-3').focus();
      await page.keyboard.press('2');
      const backToActiveFoe = await page.evaluate(
        () => document.activeElement.id === 'opponent-1' && document.activeElement.dataset.active === 'true',
      );
      await page.keyboard.press('1');
      check(
        theirSide &&
          stillTheirs &&
          backHome &&
          benchToMove &&
          backToActiveFoe &&
          (await page.locator('#roster').isVisible()) &&
          (await page.evaluate(() => document.activeElement.id)) === 'move-1',
        '2 goes to their side and, pressed there, returns to their active Pokémon; 1 goes to your side and, pressed there, returns to your first move',
      );
      const rowBefore = await page.locator('#roster').isVisible();
      for (const key of ['f', 'l', 'h', 'x', 't', 'a', 's']) await page.keyboard.press(key);
      check(
        (await page.locator('dialog[open]').count()) === 0 &&
          (await page.locator('#roster').isVisible()) === rowBefore &&
          (await page.evaluate(() => document.activeElement.id)) === 'move-1' &&
          (await page.locator('#tera').getAttribute('aria-pressed')) === 'false',
        'The removed keys F, L, H, X, A and S, and T, do nothing',
      );
      await page.keyboard.press('Tab');
      await page.locator('#controls').click();
      check(
        (await page.locator('#modal-title').innerText()) === 'Controls' &&
          (await page.locator('.controls-table thead th').allInnerTexts()).join('|') === '|Controller|Keyboard' &&
          (await page.locator('.controls-table tbody tr').count()) === 10 &&
          !(await page.locator('.controls-table').innerText()).includes('Flip') &&
          (await page.locator('.controls-table tbody tr').allInnerTexts())
            .map(row => row.replace(/\s+/g, ' '))
            .includes("Go to your active Pokémon's first move Top left bumper 1") &&
          (await page.locator('#modal-body button').count()) === 0,
        `Controls lists each action with its controller button and keyboard key: ${(await page.locator('.controls-table tbody td').allInnerTexts()).join(',')}`,
      );
      check(
        !(await fit(page)).length &&
          (await page.evaluate(() => {
            const dialog = document.querySelector('#modal');
            return dialog.scrollHeight <= dialog.clientHeight + 1;
          })),
        `Controls fit without scrolling: ${await fit(page)}`,
      );
      await page.screenshot({path: `test-results/${engineName}-controls-${viewport.width}-${viewport.height}.png`});
      await pad(page, 0);
      check(
        (await page.locator('dialog[open]').count()) === 1 &&
          (await page.locator('#modal-title').innerText()) === 'Menu',
        'B on Controls goes back to the Select menu',
      );
      await pad(page, 0);
      check((await page.locator('dialog[open]').count()) === 0, 'A second B closes the Select menu');
      await page.route('**/users/mepc36363636.json', route =>
        route.fulfill({
          json: {userid: 'mepc36363636', ratings: {gen9randombattle: {elo: 1375.16, gxe: 54.5, w: 228, l: 244}}},
        }),
      );
      await page.keyboard.press('Tab');
      await page.locator('#stats').click();
      await page.waitForFunction(() => document.querySelector('#modal-body').textContent.includes('1375'));
      check(
        (await page.locator('#modal-title').innerText()) === 'Ladder stats' &&
          (await page.locator('#modal .info-facts').first().locator('dt').allInnerTexts()).join('|') ===
            'GXE|Elo|Peak Elo' &&
          (await page.locator('#modal .info-facts').first().locator('dd').allInnerTexts()).join('|') ===
            '54.5%|1375|1375' &&
          (await page.locator('#rating-source').count()) === 0 &&
          !(await page.locator('#modal-body').innerText()).includes('estimated win chance') &&
          (await page.locator('#modal-body').innerText()).includes('Last successful check') &&
          (await page.locator('.stats-columns h3').allInnerTexts()).slice(0, 2).join('|') ===
            'All time|Since last reset' &&
          (await page.locator('.stats-columns dd').allInnerTexts()).join('|') === '228|244|0|0' &&
          (await page.evaluate(() => {
            const [first, second] = [...document.querySelectorAll('.stats-columns > div')].map(el =>
              el.getBoundingClientRect(),
            );
            return first.top === second.top && first.right <= second.left;
          })),
        `Ladder stats reads GXE, Elo, Peak Elo, then the all-time and since-last-reset counts side by side, with the last check and no GXE note or link: ${(await page.locator('#modal dd').allInnerTexts()).join('|')}`,
      );
      check(!(await fit(page)).length, `Ladder stats fit: ${await fit(page)}`);
      await page.screenshot({path: `test-results/${engineName}-ladder-stats-${viewport.width}-${viewport.height}.png`});
      await pad(page, 0);
      check(
        (await page.locator('#modal-title').innerText()) === 'Menu',
        'B on Ladder stats goes back to the Select menu',
      );
      await pad(page, 0);
      check(
        errors.every(message => message.includes('Test failure 1')),
        `No runtime errors other than the one the check threw: ${errors.join(', ')}`,
      );
      await page.close();
    }),
  );

  // Render every real candidate role at the smallest supported landscape size.
  const pools = await openPage({viewport: {width: 1024, height: 540}, hasTouch: true, isMobile: true});
  await pools.goto(base);
  await pools.waitForSelector('#switch-1');
  await flip(pools);
  await pools.locator('#opponent-1').focus();
  await pools.keyboard.press('i');
  await pools.waitForSelector('.overview-layout');
  // v1.54.0 (Martin, 2026-12-04 and 2026-12-05): every Pokémon in the snapshot, built as the app builds its page before any move is seen
  // (the state with the most moves), at the short test screen and at his iPad Chrome size. Both move sections are on the one page with
  // the facts and the stats, so the ability page is always page 2. The moves stand in four columns that sit in the middle of the page
  // as a block; every row fills from the left column, a row of one move too; no name is cut; no box carries ✅ or ❓; a section with no
  // move reads "None" in the middle.
  for (const viewport of [
    {width: 1024, height: 540},
    {width: 1000, height: 622},
  ]) {
    await pools.setViewportSize(viewport);
    const coverage = await settled(pools, async () => {
      const {rolePages} = await import('/src/info-components.mjs');
      const {narrowSets, certainMoves} = await import('/src/possible-sets.mjs');
      const snapshot = await fetch('/data/gen9randombattle.json').then(r => r.json());
      const el = document.querySelector('#info-content'),
        stats = el.querySelector('.stats-layout').outerHTML;
      const failures = [];
      let count = 0,
        most = 0,
        none = 0,
        lone = 0;
      for (const [name, pokemon] of Object.entries(snapshot.pokemon)) {
        const inference = narrowSets(snapshot, name, pokemon.level);
        const pages = rolePages({snapshot}, name, pokemon.level, stats, inference, {
          certain: certainMoves(snapshot, inference),
        });
        el.innerHTML = pages[0].content;
        count++;
        const page = el.getBoundingClientRect(),
          groups = [...el.querySelectorAll('.role-group')];
        const problems = [];
        if (pages.length !== 1) problems.push(`${pages.length} pages`);
        if (
          groups.map(group => group.dataset.section).join() !== 'always,could' ||
          groups.some(group => !group.firstElementChild.matches('.role-heading'))
        )
          problems.push('both headings');
        if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)
          problems.push(`runs over by ${el.scrollHeight - el.clientHeight}px`);
        let columns = null;
        for (const group of groups) {
          const boxes = [...group.querySelectorAll('.compact-move')].map(box => box.getBoundingClientRect()),
            empty = group.querySelector('.no-moves');
          most = Math.max(most, boxes.length);
          if (!boxes.length) {
            none++;
            const word = empty?.getBoundingClientRect();
            if (
              !empty ||
              empty.textContent !== 'None' ||
              Math.abs(word.left + word.width / 2 - (page.left + page.width / 2)) > 1 ||
              getComputedStyle(empty).justifyContent !== 'center'
            )
              problems.push(`${group.dataset.section}: None in the middle`);
            continue;
          }
          if (empty) problems.push(`${group.dataset.section}: None beside moves`);
          if (boxes.length < 4) lone++;
          // The four columns, read from this page's fullest list, or from the list's own grid when no list has four moves.
          const lefts = getComputedStyle(group.querySelector('.compact-moves')).gridTemplateColumns.split(' ');
          if (lefts.length !== 4) problems.push(`${group.dataset.section}: ${lefts.length} columns`);
          const width = boxes[0].width,
            gap = parseFloat(getComputedStyle(group.querySelector('.compact-moves')).columnGap),
            first = page.left + (page.width - 4 * width - 3 * gap) / 2;
          columns ??= first;
          if (Math.abs(first - columns) > 1) problems.push(`${group.dataset.section}: columns moved`);
          boxes.forEach((box, at) => {
            if (Math.abs(box.left - (first + (at % 4) * (width + gap))) > 1 || Math.abs(box.width - width) > 1)
              problems.push(`${group.dataset.section}: box ${at + 1} out of its column`);
          });
          if (gap < 20 || width > 210) problems.push(`${group.dataset.section}: ${width}px boxes, ${gap}px apart`);
          for (const move of group.querySelectorAll('.move-name')) {
            if (move.scrollWidth > move.clientWidth + 1) problems.push(`${move.textContent} is cut`);
          }
          if (
            [...group.querySelectorAll('.compact-move strong')].some(
              move => !['none', 'normal', '""'].includes(getComputedStyle(move, '::after').content),
            )
          )
            problems.push(`${group.dataset.section}: a mark in a box`);
        }
        if (problems.length) failures.push(`${name}: ${[...new Set(problems)].join(', ')}`);
      }
      return {count, most, none, lone, failures};
    });
    check(
      !coverage.failures.length &&
        coverage.count > 500 &&
        coverage.most === 20 &&
        coverage.none > 0 &&
        coverage.lone > 0,
      `All ${coverage.count} Pokémon show facts, stats and both move sections on one page at ${viewport.width}×${viewport.height}: four columns in the middle of the page, every row filled from the left, no name cut, no mark in a box, and "None" under an empty heading (most moves in a section: ${coverage.most}; sections reading None: ${coverage.none}; sections with fewer than four moves: ${coverage.lone}): ${coverage.failures.slice(0, 10).join(' | ')}`,
    );
  }
  await pools.setViewportSize({width: 1024, height: 540});
  await settled(pools, async () => {
    const {rolePages} = await import('/src/info-components.mjs');
    const snapshot = await fetch('/data/gen9randombattle.json').then(r => r.json());
    document.querySelector('#info-content').innerHTML = rolePages(
      {snapshot},
      'Mew',
      snapshot.pokemon.Mew.level,
      document.querySelector('#info-content .stats-layout').outerHTML,
    )[0].content;
  });
  await pools.screenshot({path: `test-results/${engineName}-largest-pool.png`});
  // Every move in the game, in a real move page, at the short test screen and at Martin's iPad Chrome size.
  await pools.keyboard.press('i');
  await flip(pools);
  for (const viewport of [
    {width: 1024, height: 540},
    {width: 1000, height: 622},
  ]) {
    await pools.setViewportSize(viewport);
    await pools.locator('#move-1').focus();
    await pools.keyboard.press('i');
    await pools.waitForSelector('dialog[data-view=move] .move-detail-layout');
    const onePage = await settled(pools, async () => {
      const {movePages, fitMoveDescription} = await import('/src/info-components.mjs');
      const {moveInformation} = await import('/src/information.mjs');
      const {Dex} = await import('/node_modules/@pkmn/dex/build/index.mjs');
      const el = document.querySelector('#info-content'),
        chrome = document.querySelectorAll('[data-info-tab], #prev-info-page, .inspection-note').length;
      const opened = el.scrollHeight <= el.clientHeight;
      const overflowing = [];
      let count = 0,
        smallest = Infinity,
        pages = 0;
      for (const move of Dex.moves.all()) {
        const information = moveInformation(move.id),
          cards = movePages(information);
        count++;
        pages = Math.max(pages, cards.length);
        el.innerHTML = cards[0].content;
        fitMoveDescription(el);
        if (el.scrollHeight > el.clientHeight || !el.textContent.includes(information.description))
          overflowing.push(move.name);
        smallest = Math.min(smallest, parseFloat(getComputedStyle(el.querySelector('.move-description')).fontSize));
      }
      return {count, pages, chrome, opened, overflowing, smallest};
    });
    check(
      onePage.opened && onePage.chrome === 0 && onePage.pages === 1 && !onePage.overflowing.length,
      `All ${onePage.count} moves show their whole description on one page at ${viewport.width}×${viewport.height}, with no tabs, paging or footnote (smallest text ${onePage.smallest}px): ${onePage.overflowing.slice(0, 10)}`,
    );
    await pools.keyboard.press('i');
  }
  await pools.close();

  const failed = await openPage();
  await failed.route('**/data/gen9randombattle.json', route => route.fulfill({status: 503, body: 'Unavailable'}));
  await failed.goto(base);
  await failed.waitForSelector('#switch-1');
  await failed.locator('#switch-1').focus();
  await failed.keyboard.press('i');
  check((await failed.locator('.compact-move').count()) === 4, 'Known moves survive unavailable set data');
  check((await failed.locator('#retry-sets').count()) === 0, 'Own Pokémon never show a set-data retry page');
  await failed.keyboard.press('i');
  await flip(failed);
  await failed.locator('#opponent-1').focus();
  await failed.keyboard.press('i');
  // The retry page is the opponent's first page; Down would turn to the ability page.
  await failed.waitForSelector('#retry-sets');
  await failed.unroute('**/data/gen9randombattle.json');
  await failed.keyboard.press('Enter');
  await failed.waitForSelector('.overview-layout');
  check(
    (await failed.locator('.overview-layout').count()) === 1,
    'Retry restores a possible-role page at the same depth',
  );
  await failed.close();

  const renderer = await openPage();
  await renderer.goto(`${base}/test/renderer.html`);
  await renderer.waitForFunction(() => typeof document.querySelector('#run').onclick === 'function');
  await renderer.locator('#run').click();
  await renderer.waitForFunction(
    () =>
      document.querySelector('#results').textContent.includes('All checks passed') ||
      document.querySelector('#results').textContent.includes('FAIL'),
  );
  const rendererResult = await renderer.locator('#results').innerText();
  check(!rendererResult.includes('FAIL'), rendererResult);
  await renderer.close();

  // Roster marks for the held item (v1.47.0), on the simulated server's battle. 🚫 stands where the item's icon sat once
  // the Pokémon holds nothing; an item that came from another Pokémon shows its icon with no mark; an item that comes back shows its icon again.
  const items = await openPage();
  await items.goto(`${base}/test/cancel.html`);
  await items.waitForSelector('#switch-1');
  await items.keyboard.press('Space');
  await items.locator('#primary').click();
  await items.waitForFunction(() => document.querySelector('#arena-wrap').dataset.room.includes('12345'));
  await items.waitForFunction(() => document.querySelector('#test-commands').textContent.includes('/timer on'));
  const send = (lines, ownItem) =>
    settled(
      items,
      async ([lines, ownItem]) => {
        const {demoRequest} = await import('/src/demo.mjs');
        const request = structuredClone(demoRequest);
        request.rqid = window.testRqid = (window.testRqid || 1) + 1;
        request.side.pokemon[0].item = ownItem;
        window.testSocket.onmessage({
          data: `>battle-gen9randombattle-12345\n${lines.join('\n')}\n|request|${JSON.stringify(request)}`,
        });
      },
      [lines, ownItem],
    );
  const held = id =>
    items.evaluate(id => {
      const button = document.getElementById(id),
        cell = button.querySelector('.roster-held'),
        mark = cell?.querySelector('.roster-item-mark'),
        icon = cell?.querySelector('.roster-item'),
        box = button.getBoundingClientRect();
      return {
        mark: mark?.textContent || '',
        markSize: mark
          ? `${Math.round(mark.getBoundingClientRect().width)}x${Math.round(mark.getBoundingClientRect().height)}`
          : '',
        icon: icon?.title || '',
        markOverIcon: !!(
          mark &&
          icon &&
          mark.getBoundingClientRect().left < icon.getBoundingClientRect().right &&
          mark.getBoundingClientRect().left > icon.getBoundingClientRect().left
        ),
        heldWidth: cell ? cell.scrollWidth : 0,
        iconLeft: icon ? Math.round(icon.getBoundingClientRect().left) : null,
        size: `${Math.round(box.width)}x${Math.round(box.height)}`,
        label: button.getAttribute('aria-label'),
      };
    }, id);
  // The side panels' item rows (v1.49.0) follow the same events.
  const itemRows = () =>
    items.evaluate(() =>
      Object.fromEntries(
        ['own', 'foe'].map(side => {
          const row = document.querySelector(`#matchup-${side} .matchup-item`),
            outer = row.getBoundingClientRect(),
            icons = [...row.querySelectorAll('.item-icon')];
          return [
            side,
            {
              state: row.dataset.state,
              text: row.textContent,
              icons: icons.map(icon => icon.title),
              height: Math.round(outer.height),
              label: row.getAttribute('aria-label') || '',
              gray: icons.length ? getComputedStyle(icons[0]).filter : '',
              smallest: Math.min(...icons.map(icon => Math.round(icon.getBoundingClientRect().width))),
              inside: [...row.querySelectorAll('.item-icon,.item-lost')].every(part => {
                const box = part.getBoundingClientRect();
                return box.left >= outer.left - 0.5 && box.right <= outer.right + 0.5;
              }),
            },
          ];
        }),
      ),
    );
  const foeId = await items.evaluate(() => document.querySelector('#opponent-roster button[data-active="true"]').id);
  const start = {own: await held('switch-1')};
  await items.keyboard.press('2');
  start.foe = await held(foeId);
  await items.keyboard.press('1');
  await send(
    [
      '|-enditem|p1a: Grumpig|Leftovers|[from] move: Knock Off|[of] p2a: Landorus',
      '|-item|p2a: Landorus|Leftovers|[from] move: Trick',
    ],
    '',
  );
  await items.waitForFunction(
    id =>
      document.querySelector(`#${id} .roster-item`)?.title === 'Leftovers' &&
      document.querySelector('#switch-1 .roster-item-lost'),
    foeId,
  );
  const swapped = {own: await held('switch-1')};
  await items.waitForFunction(
    () =>
      document.querySelector('#matchup-own .matchup-item').dataset.state === 'lost' &&
      document.querySelector('#matchup-foe .matchup-item .item-icon')?.title === 'Leftovers',
  );
  const rowsSwapped = await itemRows();
  check(
    rowsSwapped.own.state === 'lost' &&
      rowsSwapped.own.text === '🚫' &&
      rowsSwapped.own.icons.join() === 'Leftovers' &&
      rowsSwapped.own.gray.includes('grayscale') &&
      rowsSwapped.own.label === 'Lost Leftovers' &&
      rowsSwapped.own.height === 26 &&
      rowsSwapped.foe.state === 'held' &&
      rowsSwapped.foe.text === '' &&
      rowsSwapped.foe.icons.join() === 'Leftovers' &&
      rowsSwapped.foe.gray === 'none',
    `Your side panel's item row shows 🚫 and the lost item's icon in gray, and theirs shows the icon of the item it took: ${JSON.stringify(rowsSwapped)}`,
  );
  await items.keyboard.press('2');
  swapped.foe = await held(foeId);
  check(
    start.own.icon === 'Leftovers' &&
      !start.own.mark &&
      swapped.own.mark === '🚫' &&
      !swapped.own.icon &&
      swapped.own.markSize === '24x24' &&
      swapped.own.size === start.own.size &&
      swapped.own.label.includes('Lost Leftovers.'),
    `Your Pokémon that lost its item to Knock Off shows 🚫 in the item icon's 24px square, and the roster button keeps its size: ${JSON.stringify(swapped.own)}`,
  );
  check(
    start.foe.icon === 'Life Orb' &&
      swapped.foe.icon === 'Leftovers' &&
      !swapped.foe.mark &&
      swapped.foe.iconLeft === start.foe.iconLeft &&
      swapped.foe.heldWidth === start.foe.heldWidth &&
      swapped.foe.size === start.foe.size,
    `Their Pokémon that got an item from Trick shows that item's icon with no mark, and nothing beside the icon moves: ${JSON.stringify(swapped.foe)}`,
  );
  await send(['|-enditem|p2a: Landorus|Leftovers|[eat]'], '');
  await items.waitForFunction(id => document.querySelector(`#${id} .roster-item-lost`), foeId);
  const eaten = await held(foeId);
  check(
    eaten.mark === '🚫' && !eaten.icon && eaten.size === start.foe.size,
    `Their Pokémon that used its item up shows 🚫 and no guessed item: ${JSON.stringify(eaten)}`,
  );
  await send(
    ['|-item|p2a: Landorus|Leftovers|[from] move: Recycle', '|-item|p1a: Grumpig|Leftovers|[from] ability: Pickup'],
    'leftovers',
  );
  await items.waitForFunction(
    id => !document.querySelector(`#${id} .roster-item-lost`) && !document.querySelector('#switch-1 .roster-item-lost'),
    foeId,
  );
  const back = {foe: await held(foeId)};
  await items.keyboard.press('1');
  back.own = await held('switch-1');
  check(
    back.foe.icon === 'Leftovers' &&
      !back.foe.mark &&
      back.own.icon === 'Leftovers' &&
      !back.own.mark &&
      back.own.size === start.own.size,
    `An item that comes back (Recycle, Pickup) shows its icon again with no mark: ${JSON.stringify(back)}`,
  );
  // Their Pokémon whose item the battle has not shown: the icon of every item its remaining sets allow, on one row, with no words
  // and no mark, at the size of Martin's iPad. Klawf's sets allow seven, the most of any Pokémon; all seven fit the row, each drawn a little smaller.
  await items.setViewportSize({width: 1000, height: 622});
  await send(['|switch|p2a: Klawf|Klawf, L90, M|100/100', '|turn|17'], 'heavydutyboots');
  await items.waitForFunction(
    () =>
      document.querySelectorAll('#matchup-foe .matchup-item[data-state=possible] .item-icon').length === 7 &&
      document.querySelector('#matchup-own .matchup-item .item-icon')?.title === 'Heavy-Duty Boots',
  );
  const rowsKlawf = await itemRows();
  check(
    rowsKlawf.foe.state === 'possible' &&
      rowsKlawf.foe.text === '' &&
      rowsKlawf.foe.icons.includes('Life Orb') &&
      rowsKlawf.foe.icons.includes('Sitrus Berry') &&
      rowsKlawf.foe.inside &&
      rowsKlawf.foe.smallest >= 16 &&
      rowsKlawf.foe.height === 26,
    `While their item is not known, their item row holds the icon of every item their remaining sets allow, with no words, no ✅ and no ❓, and Klawf's seven fit the row: ${JSON.stringify(rowsKlawf.foe)}`,
  );
  // No item name is printed (v1.49.1): a known item is its icon alone on both sides, with no ✅.
  await send(['|-item|p2a: Klawf|Heavy-Duty Boots|[from] ability: Frisk|[of] p1a: Grumpig'], 'heavydutyboots');
  await items.waitForFunction(() => document.querySelector('#matchup-foe .matchup-item').dataset.state === 'held');
  const rowsBoots = await itemRows();
  check(
    ['own', 'foe'].every(
      side =>
        rowsBoots[side].icons.join() === 'Heavy-Duty Boots' &&
        rowsBoots[side].label === 'Item: Heavy-Duty Boots' &&
        rowsBoots[side].inside &&
        rowsBoots[side].height === 26,
    ) &&
      rowsBoots.foe.text === '' &&
      rowsBoots.own.text === '',
    `The item row shows the item's icon and never its name or ✅: ${JSON.stringify(rowsBoots)}`,
  );
  // Their Pokémon whose sets allow a single item: the item is known without the battle showing it, so the row shows that icon alone.
  await send(['|switch|p2a: Ditto|Ditto, L87|100/100', '|turn|18'], 'heavydutyboots');
  await items.waitForFunction(
    () => document.querySelector('#matchup-foe .matchup-item .item-icon')?.title === 'Choice Scarf',
  );
  const rowsDitto = await itemRows();
  check(
    rowsDitto.foe.state === 'held' && rowsDitto.foe.text === '' && rowsDitto.foe.icons.join() === 'Choice Scarf',
    `An item known because their sets allow only one shows its icon alone, like an item the battle has shown: ${JSON.stringify(rowsDitto.foe)}`,
  );
  await items.close();

  // Their move row slides (v1.49.0). The demo's Corviknight has an identified role with five moves and one possible Tera type.
  const slide = await openPage({viewport: {width: 1000, height: 622}});
  await slide.goto(base);
  await slide.waitForSelector('#switch-1');
  await flip(slide);
  await slide.locator('#opponent-2').focus();
  await slide.waitForFunction(
    () => document.querySelectorAll('#choices .moves .move-preview:not(.unknown-move)').length === 4,
  );
  // ✅ marks a move we know they have, seen or not; ❓ marks a possible one. Every Bulky Support set has Brave Bird and Roost.
  const marksKnown = await slide.evaluate(() => ({
    row: [...document.querySelectorAll('#choices .moves .move-preview')].map(
      button =>
        `${button.querySelector('strong').textContent}${getComputedStyle(button.querySelector('strong'), '::after').content.replace(/["\s]/g, '')}`,
    ),
    panel: [...document.querySelectorAll('#matchup-foe .type-row')]
      .map(line => `${line.dataset.type}${line.querySelector('.row-cues').textContent}`)
      .sort(),
  }));
  check(
    marksKnown.row.join() === 'Brave Bird✅,Roost✅,Body Press❓,Defog❓' &&
      marksKnown.panel.join() === 'Bug❓,Fighting❓,Flying✅',
    `Moves every remaining set has carry ✅ without having been seen and come first; possible moves carry ❓, in their move row and in their side panel: ${JSON.stringify(marksKnown)}`,
  );
  // Before the role is known, their move row lists every move the remaining sets allow: the seen move first, then the possible ones with ❓.
  await slide.locator('#opponent-3').focus();
  await slide.waitForFunction(
    () =>
      document.querySelector('#choices .moves').dataset.owner === 'opponent-3' &&
      document.querySelectorAll('#choices .moves .move-preview').length === 4,
  );
  const unknownRole = await slide.evaluate(() => {
    const buttons = [...document.querySelectorAll('#choices .moves .move-preview')];
    return {
      role: document.querySelector('#matchup-foe .matchup-role').textContent,
      roleColor: getComputedStyle(document.querySelector('#matchup-foe .matchup-role')).color,
      blanks: buttons.filter(button => button.classList.contains('unknown-move')).length,
      first: `${buttons[0].querySelector('strong')?.textContent}|${buttons[0].dataset.seen || ''}`,
      possible: buttons.filter(button => button.dataset.candidate === 'true').length,
      after: buttons[3].querySelector('.more-mark[data-side=after]')?.textContent || '',
    };
  });
  check(
    unknownRole.roleColor === 'rgb(39, 48, 59)',
    `A role that is not identified keeps the side panel's own color: ${unknownRole.role} ${unknownRole.roleColor}`,
  );
  check(
    unknownRole.role.includes('Role Unknown') &&
      unknownRole.blanks === 0 &&
      unknownRole.first === 'Hydro Pump|true' &&
      unknownRole.possible >= 1 &&
      /^\+\d+▶$/.test(unknownRole.after),
    `Before their role is known, their move row lists the moves the remaining sets allow instead of blank slots: ${JSON.stringify(unknownRole)}`,
  );
  await slide.locator('#opponent-2').focus();
  await slide.waitForFunction(() => document.querySelector('#choices .moves').dataset.owner === 'opponent-2');
  const slideState = () =>
    slide.evaluate(() => {
      const buttons = [...document.querySelectorAll('#choices .moves .move-preview')];
      return {
        focus: document.activeElement.id,
        names: buttons.map(button => button.querySelector('strong')?.textContent || '—'),
        before: buttons[0].querySelector('.more-mark[data-side=before]')?.textContent || '',
        after: buttons[3].querySelector('.more-mark[data-side=after]')?.textContent || '',
        marks: document.querySelectorAll('#choices .moves .more-mark').length,
        boxes: buttons
          .map(button => {
            const box = button.getBoundingClientRect();
            return [box.left, box.top, box.width, box.height].map(Math.round).join(',');
          })
          .join('|'),
        inside: [...document.querySelectorAll('#choices .moves .more-mark')].every(mark => {
          const box = mark.getBoundingClientRect(),
            outer = mark.closest('button').getBoundingClientRect();
          return box.left >= outer.left && box.right <= outer.right && box.bottom <= outer.bottom;
        }),
      };
    });
  const foeTeraKnown = await slide.evaluate(() => {
    const row = document.querySelector('#matchup-foe .matchup-tera');
    return {
      text: row.textContent,
      type: row.dataset.type,
      gems: row.querySelectorAll('img.tera-gem').length,
      state: row.dataset.state,
    };
  });
  check(
    foeTeraKnown.text === '' && foeTeraKnown.type === 'Dragon' && foeTeraKnown.gems === 1,
    `A Tera type known because their sets allow only one is its gem alone, with no name and no ✅: ${JSON.stringify(foeTeraKnown)}`,
  );
  const press = async keys => {
    for (const key of keys) await slide.keyboard.press(key);
    return slideState();
  };
  const slideStart = await press(['ArrowUp', 'ArrowRight', 'ArrowRight', 'ArrowRight']);
  check(
    slideStart.focus === 'preview-move-4' &&
      slideStart.names.join() === 'Brave Bird,Roost,Body Press,Defog' &&
      slideStart.before === '' &&
      slideStart.after === '+1▶' &&
      slideStart.marks === 1 &&
      slideStart.inside,
    `Their move row shows four moves, and the fourth button counts the move hidden to its right: ${JSON.stringify(slideStart)}`,
  );
  const slid = await press(['ArrowRight']);
  check(
    slid.focus === 'preview-move-4' &&
      slid.names.join() === 'Roost,Body Press,Defog,U-turn' &&
      slid.before === '◀1' &&
      slid.after === '' &&
      slid.boxes === slideStart.boxes &&
      slid.inside,
    `Right on the fourth button slides their row one move, the cursor stays on the fourth button, the first button counts the move hidden to its left, and no button moves or changes size: ${JSON.stringify(slid)}`,
  );
  await slide.keyboard.press('i');
  await slide.waitForSelector('dialog[open]');
  const slidInfo = await slide.locator('#modal-title').innerText();
  await slide.keyboard.press('i');
  await slide.waitForFunction(() => !document.querySelector('dialog[open]'));
  const afterInfo = await slideState();
  check(
    slidInfo.includes('U-turn') && afterInfo.names.join() === slid.names.join() && afterInfo.focus === 'preview-move-4',
    `The move page opens for the move the row slid to, and the row stays where it was after the page closes: ${slidInfo.split('\n')[0]} / ${JSON.stringify(afterInfo.names)}`,
  );
  // At either end the cursor stops: right at their last move and left at their first move do nothing.
  const stopRight = await press(['ArrowRight']);
  check(
    stopRight.focus === 'preview-move-4' && stopRight.names.join() === slid.names.join(),
    `Right at their last move does nothing: ${JSON.stringify(stopRight)}`,
  );
  const atFirst = await press(['ArrowLeft', 'ArrowLeft', 'ArrowLeft']);
  const slidBack = await press(['ArrowLeft']);
  const stopLeft = await press(['ArrowLeft']);
  check(
    atFirst.focus === 'preview-move-1' &&
      atFirst.names.join() === slid.names.join() &&
      slidBack.focus === 'preview-move-1' &&
      slidBack.names.join() === slideStart.names.join() &&
      stopLeft.focus === 'preview-move-1' &&
      stopLeft.names.join() === slideStart.names.join(),
    `Left on the first button slides their row back, and left at their first move does nothing: ${JSON.stringify(slidBack.names)} / ${JSON.stringify(stopLeft)}`,
  );
  const slidAgain = await press(['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight']);
  const left = await press(['ArrowDown', 'ArrowUp']);
  check(
    slidAgain.names.join() === slid.names.join() &&
      left.focus === 'preview-move-1' &&
      left.names.join() === slideStart.names.join(),
    `Their row returns to its first four moves once the cursor leaves it: ${JSON.stringify(left)}`,
  );
  await slide.close();

  // Their move row lists moves from the sets data. When the cursor is on their Pokémon before that data has loaded, the row
  // fills in as soon as it has, without the cursor moving.
  const late = await openPage({viewport: {width: 1000, height: 622}});
  await late.route('**/data/gen9randombattle.json', async route => {
    await new Promise(resolve => setTimeout(resolve, 2500));
    await route.continue();
  });
  await late.goto(base);
  await late.waitForSelector('#switch-1');
  await flip(late);
  await late.locator('#opponent-2').focus();
  const lateRow = () =>
    late.evaluate(
      () =>
        `${document.querySelectorAll('#choices .moves .move-preview:not(.unknown-move)').length} on ${document.activeElement.id}`,
    );
  const lateBefore = await lateRow();
  await late
    .waitForFunction(
      () => document.querySelectorAll('#choices .moves .move-preview:not(.unknown-move)').length === 4,
      null,
      {timeout: 15000},
    )
    .catch(() => {});
  check(
    lateBefore === '0 on opponent-2' && (await lateRow()) === '4 on opponent-2',
    `Their move row fills in once the sets data has loaded, with the cursor still on their Pokémon: ${lateBefore} / ${await lateRow()}`,
  );
  await late.close();

  // A Terastallization on either side changes both panels at once (Martin, 2026-11-30), on the simulated server's battle.
  // Their Raichu has used Thunder Wave, Tera Blast and Thunderbolt against your Grumpig (Psychic, Thick Fat).
  const tera = await openPage({viewport: {width: 1000, height: 622}});
  await tera.goto(`${base}/test/cancel.html`);
  await tera.waitForSelector('#switch-1');
  await tera.keyboard.press('Space');
  await tera.locator('#primary').click();
  await tera.waitForFunction(() => document.querySelector('#arena-wrap').dataset.room.includes('12345'));
  await tera.waitForFunction(() => document.querySelector('#test-commands').textContent.includes('/timer on'));
  const teraLines = lines =>
    tera.evaluate(
      lines => window.testSocket.onmessage({data: `>battle-gen9randombattle-12345\n${lines.join('\n')}`}),
      lines,
    );
  // Waits until their panel holds every row in `wanted` (the animations take a few seconds), then returns both panels' rows.
  const teraRows = async wanted => {
    const read = () =>
      Object.fromEntries(
        ['own', 'foe'].map(side => [
          side,
          [...document.querySelectorAll(`#matchup-${side} .move-line`)].map(
            line =>
              `${line.querySelector('.factor').textContent.trim()} ${line.matches('.type-row') ? line.dataset.type : line.querySelector('.status-name').textContent}`,
          ),
        ]),
      );
    await tera
      .waitForFunction(`(${read})().foe.join('|').includes(${JSON.stringify(wanted)})`, null, {timeout: 30000})
      .catch(() => {});
    return tera.evaluate(read);
  };
  await teraLines([
    '|switch|p2a: Raichu|Raichu, L88, M|100/100',
    '|move|p2a: Raichu|Thunder Wave|p1a: Grumpig|[miss]',
    '|move|p2a: Raichu|Tera Blast|p1a: Grumpig|[miss]',
    '|move|p2a: Raichu|Thunderbolt|p1a: Grumpig|[miss]',
    '|turn|17',
  ]);
  const teraBefore = await teraRows('🌀 Thunder Wave');
  // v1.52.0 (Martin, 2026-12-03): it should be easier to tell that their Tera is used up. One string per Tera badge on the Foe row:
  // the Pokémon, the type, whether the badge has the used-up look, then what decides its look and its size.
  const foeTeraBadges = () =>
    tera.evaluate(() =>
      [...document.querySelectorAll('#opponent-roster .roster-tera')].map(badge => {
        const css = getComputedStyle(badge);
        return {
          who: badge.closest('button').querySelector('.mon-name').textContent,
          type: badge.dataset.type,
          spent: badge.dataset.spent,
          line: css.textDecorationLine,
          background: css.backgroundColor,
          color: css.color,
          size: [
            css.fontSize,
            css.fontWeight,
            css.paddingTop,
            css.paddingLeft,
            css.borderTopWidth,
            css.lineHeight,
          ].join(),
        };
      }),
    );
  const badgesOpen = await foeTeraBadges();
  await teraLines(['|-terastallize|p2a: Raichu|Ice']);
  const teraTheirs = await teraRows('.5x Ice');
  const badgesSpent = await foeTeraBadges(),
    badgeOf = (list, who) => list.find(badge => badge.who === who);
  check(
    badgesOpen.length >= 1 &&
      badgesOpen.every(badge => badge.spent === 'false' && badge.line === 'none') &&
      !!badgeOf(badgesOpen, 'Corviknight'),
    `While their side can still Terastallize, no Tera badge on the Foe row is grayed or struck through: ${JSON.stringify(badgesOpen.map(badge => `${badge.who} ${badge.type} ${badge.spent}`))}`,
  );
  check(
    badgeOf(badgesSpent, 'Raichu')?.type === 'Ice' &&
      badgeOf(badgesSpent, 'Raichu').spent === 'false' &&
      badgeOf(badgesSpent, 'Raichu').line === 'none' &&
      badgesSpent.filter(badge => badge.who !== 'Raichu').length >= 1 &&
      badgesSpent
        .filter(badge => badge.who !== 'Raichu')
        .every(
          badge =>
            badge.spent === 'true' &&
            badge.line === 'line-through' &&
            badge.background === 'rgb(227, 230, 234)' &&
            badge.color === 'rgb(123, 135, 148)',
        ),
    `Once their Raichu has Terastallized, its Tera badge keeps its color, and every other Tera badge on the Foe row is gray with its type struck through, like your own used Tera button: ${JSON.stringify(badgesSpent.map(badge => `${badge.who} ${badge.type} ${badge.spent} ${badge.line}`))}`,
  );
  check(
    badgeOf(badgesSpent, 'Corviknight').size === badgeOf(badgesOpen, 'Corviknight').size,
    `A used-up Tera badge keeps its size: ${badgeOf(badgesSpent, 'Corviknight').size}`,
  );
  // Their Pokémon that Terastallized: the Tera row is a box tinted in the type's color with the type's name inside, as on your side.
  const foeUsed = await tera.evaluate(() => {
    const row = document.querySelector('#matchup-foe .matchup-tera'),
      css = getComputedStyle(row),
      probe = document.createElement('span');
    probe.dataset.type = 'Ice';
    probe.style.cssText = 'background:var(--type-tint);border:1px solid var(--type-border)';
    row.parentElement.append(probe);
    const tint = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return {
      state: row.dataset.state,
      text: row.textContent,
      gems: row.querySelectorAll('img.tera-gem').length,
      background: css.backgroundColor,
      tint,
    };
  });
  check(
    foeUsed.state === 'used' &&
      foeUsed.text === 'Ice' &&
      foeUsed.gems === 1 &&
      foeUsed.background !== 'rgba(0, 0, 0, 0)' &&
      foeUsed.background === foeUsed.tint,
    `Their Pokémon that Terastallized has its type's name inside a box in that type's color: ${JSON.stringify(foeUsed)}`,
  );
  await teraLines(['|-terastallize|p1a: Grumpig|Ground']);
  const teraYours = await teraRows('0x Thunder Wave');
  check(
    teraBefore.foe.includes('1x Normal') &&
      teraBefore.foe.includes('1x Electric') &&
      teraBefore.foe.includes('🌀 Thunder Wave') &&
      teraTheirs.foe.includes('.5x Ice') &&
      !teraTheirs.foe.includes('1x Normal'),
    `Once their Pokémon Terastallizes, their Tera Blast row takes the Tera type (Ice, halved by Thick Fat): ${JSON.stringify(teraBefore.foe)} / ${JSON.stringify(teraTheirs.foe)}`,
  );
  check(
    teraYours.foe.includes('0x Electric') &&
      teraYours.foe.includes('0x Thunder Wave') &&
      teraYours.foe.includes('1x Ice'),
    `Once your Pokémon Terastallizes into Ground, their Electric moves and their Thunder Wave read 0x and their Ice move is recalculated: ${JSON.stringify(teraYours.foe)}`,
  );
  await teraLines(['|-terastallize|p2a: Raichu|Dark']);
  await tera
    .waitForFunction(
      () =>
        [...document.querySelectorAll('#matchup-own .type-row')].some(
          line => line.dataset.type === 'Psychic' && line.dataset.factor === '0x',
        ),
      null,
      {timeout: 30000},
    )
    .catch(() => {});
  const teraOwn = await teraRows('0x Thunder Wave');
  check(
    teraOwn.own.includes('0x Psychic') && teraOwn.own.includes('2x Fairy') && teraOwn.own.includes('.5x Ghost'),
    `Once their Pokémon Terastallizes into Dark, your Psychic move reads 0x and your other moves are recalculated: ${JSON.stringify(teraOwn.own)}`,
  );
  // v1.53.0 (Martin, 2026-12-03). A Pokémon that the sets data does not have means Showdown has added it to random battles since.
  // The app carries on and looks for newer sets data at once. Here GitHub has nothing newer, so the app says that it could not update:
  // one line in the Errors view, and a small ⚠️ mark with the number of warnings not looked at yet, the size and look of the 💬 chat mark.
  const fieldPlace = () =>
    tera.evaluate(() => {
      const box = document.querySelector('#arena-wrap').getBoundingClientRect();
      return [box.left, box.top, box.width, box.height].map(Math.round).join();
    });
  const warningMark = () =>
    tera.evaluate(() => {
      const mark = document.querySelector('#warning-mark');
      return mark.hidden ? '' : mark.textContent;
    });
  const fieldBeforeWarning = await fieldPlace();
  // The test battle's Pokémon have made-up levels (Landorus at 76, where the sets data has 75). A level raises no warning.
  check(
    (await warningMark()) === '',
    `No warning mark while every Pokémon of the battle is in the sets data, whatever its level: ${await warningMark()}`,
  );
  await teraLines(['|switch|p2a: Newmon|Newmon, L80|100/100']);
  await tera
    .waitForFunction(
      () => {
        const mark = document.querySelector('#warning-mark');
        return !mark.hidden && mark.textContent === '⚠️1';
      },
      null,
      {timeout: 30000},
    )
    .catch(() => {});
  const markLook = await tera.evaluate(() => {
    const look = el => {
      const css = getComputedStyle(el);
      return [
        css.fontSize,
        css.paddingTop,
        css.paddingLeft,
        css.borderTopWidth,
        css.borderTopColor,
        css.borderTopLeftRadius,
        css.backgroundColor,
        css.right,
      ].join();
    };
    const mark = document.querySelector('#warning-mark'),
      chat = document.querySelector('#chat-unread'),
      chatHidden = chat.hidden;
    chat.hidden = false;
    const box = mark.getBoundingClientRect(),
      chatBox = chat.getBoundingClientRect(),
      field = document.querySelector('#arena-wrap').getBoundingClientRect();
    const result = {
      text: mark.hidden ? '' : mark.textContent,
      sameLook: look(mark) === look(chat),
      sameHeight: Math.abs(box.height - chatBox.height) < 1,
      above: box.bottom <= chatBox.top && box.bottom > chatBox.top - 12,
      inside: box.left >= field.left && box.right <= field.right && box.top >= field.top && box.bottom <= field.bottom,
      dialog: !!document.querySelector('dialog[open]'),
      foe: [...document.querySelectorAll('#opponent-roster .mon-name')].map(el => el.textContent).includes('Newmon'),
    };
    chat.hidden = chatHidden;
    return result;
  });
  check(
    markLook.text === '⚠️1' && markLook.foe && !markLook.dialog && (await fieldPlace()) === fieldBeforeWarning,
    `A Pokémon that the sets data does not have comes in: the battle carries on, no view opens, the field keeps its place and size, and a ⚠️ mark with the count 1 shows: ${JSON.stringify(markLook)}`,
  );
  check(
    markLook.sameLook && markLook.sameHeight && markLook.above && markLook.inside,
    `The ⚠️ mark has the size and the look of the 💬 chat mark and sits right above that mark's place, inside the field: ${JSON.stringify(markLook)}`,
  );
  await teraLines(['|switch|p2a: Othermon|Othermon, L99|100/100']);
  await tera
    .waitForFunction(
      () => document.querySelector('#opponent-roster button[data-active="true"] .mon-name')?.textContent === 'Othermon',
      null,
      {timeout: 30000},
    )
    .catch(() => {});
  await tera.waitForTimeout(500);
  check(
    (await warningMark()) === '⚠️1',
    `A second missing Pokémon adds no line: the app looks for newer data once per page load: ${await warningMark()}`,
  );
  await tera.keyboard.press('Tab');
  await tera.locator('#errors').click();
  const warningLines = await tera.evaluate(() =>
    [...document.querySelectorAll('.error-entry')].map(
      entry =>
        `${entry.querySelector('small').textContent.includes('warning') ? 'warning' : 'error'}|${entry.querySelector('p').textContent}`,
    ),
  );
  check(
    warningLines.length === 1 &&
      warningLines[0] === 'warning|Sets data is out of date: Newmon is missing. Could not update.' &&
      (await warningMark()) === '',
    `The Errors view of the Select menu lists the warning as one line, and no error; opening it takes the ⚠️ mark away: ${JSON.stringify(warningLines)}`,
  );
  for (let presses = 0; presses < 3 && (await tera.locator('dialog[open]').count()); presses++)
    await tera.keyboard.press('Escape');
  check(
    (await tera.locator('dialog[open]').count()) === 0 &&
      (await warningMark()) === '' &&
      (await fieldPlace()) === fieldBeforeWarning,
    'After the Errors view closes the mark stays away and the field is where it was',
  );
  // v1.55.0 (Martin, 2026-12-05): sprites come from the assets bucket, and the app has no second place to load one from. The app
  // shows the still sprites of sprites/gen5 (it never loads the size table that the renderer needs for the moving ones). Here the
  // bucket answers for Garchomp's sprites as it answers for a file it does not have. Garchomp comes in: the battle carries on, and
  // one warning line names the file. A second sprite that fails adds no line.
  await tera.route(`${ASSETS_BASE}**/garchomp*`, route =>
    route.fulfill({status: 403, contentType: 'application/xml', body: '<Error><Code>AccessDenied</Code></Error>'}),
  );
  await tera.route(`${ASSETS_BASE}**/dragonite*`, route =>
    route.fulfill({status: 403, contentType: 'application/xml', body: '<Error><Code>AccessDenied</Code></Error>'}),
  );
  await teraLines(['|switch|p2a: Garchomp|Garchomp, L77, M|100/100']);
  await tera
    .waitForFunction(
      () => {
        const mark = document.querySelector('#warning-mark');
        return !mark.hidden && mark.textContent === '⚠️1';
      },
      null,
      {timeout: 30000},
    )
    .catch(() => {});
  const missingSprite = await tera.evaluate(() => ({
    mark: document.querySelector('#warning-mark').hidden ? '' : document.querySelector('#warning-mark').textContent,
    dialog: !!document.querySelector('dialog[open]'),
    asked: [...document.querySelectorAll('#arena img')].map(img => img.src).filter(src => src.includes('garchomp')),
  }));
  check(
    missingSprite.mark === '⚠️1' &&
      !missingSprite.dialog &&
      (await fieldPlace()) === fieldBeforeWarning &&
      missingSprite.asked.every(src => src.startsWith(ASSETS_BASE)) &&
      missingSprite.asked.length > 0,
    `A sprite that the bucket does not have: the battle carries on, no view opens, the field keeps its place and size, and the ⚠️ mark shows the count 1: ${JSON.stringify(missingSprite)}`,
  );
  await teraLines(['|switch|p2a: Dragonite|Dragonite, L74, M|100/100']);
  await tera
    .waitForFunction(
      () => [...document.querySelectorAll('#arena img')].some(img => img.src.includes('dragonite')),
      null,
      {timeout: 30000},
    )
    .catch(() => {});
  await tera.waitForTimeout(500);
  check((await warningMark()) === '⚠️1', `A second sprite that does not load adds no line: ${await warningMark()}`);
  await tera.keyboard.press('Tab');
  await tera.locator('#errors').click();
  const spriteLines = await tera.evaluate(() =>
    [...document.querySelectorAll('.error-entry')].map(
      entry =>
        `${entry.querySelector('small').textContent.includes('warning') ? 'warning' : 'error'}|${entry.querySelector('p').textContent}`,
    ),
  );
  check(
    spriteLines.length === 2 &&
      spriteLines[0] === `warning|${missingAssetWarning('sprites/gen5/garchomp.png')}` &&
      spriteLines[1].startsWith('warning|Sets data is out of date') &&
      (await warningMark()) === '',
    `The Errors view names the file that did not load, above the earlier warning, and no error: ${JSON.stringify(spriteLines)}`,
  );
  for (let presses = 0; presses < 3 && (await tera.locator('dialog[open]').count()); presses++)
    await tera.keyboard.press('Escape');
  await tera.close();

  // v1.53.0 (Martin, 2026-12-03): the sets data keeps itself up to date. After the app has opened, the browser asks GitHub whether
  // the sets file is newer than ours. Here it is: their Landorus has gained Surf. The app downloads the sets and the rules they were
  // made from, saves them in the browser, uses them at once, and says "Sets data updated." with the ⚠️ mark.
  const shippedSets = JSON.parse(
    await readFile(new URL('../public/data/gen9randombattle.json', import.meta.url), 'utf8'),
  );
  const newerSets = structuredClone(shippedSets.pokemon);
  newerSets.Landorus.roles['Fast Attacker'].moves.Surf = 0.5;
  const newerRules = structuredClone(
    JSON.parse(await readFile(new URL('../src/set-rules.json', import.meta.url), 'utf8')).pokemon,
  );
  newerRules.landorus.sets[0].movepool.push('Surf');
  const githubAsked = [];
  const hasNewer = route => {
    const url = route.request().url();
    githubAsked.push(url);
    if (url.includes('/commits?'))
      return route.fulfill(fromGitHub([{sha: 'a'.repeat(40), commit: {committer: {date: '2030-01-01T00:00:00Z'}}}]));
    if (url.includes('/contents/vendor/pokemon-showdown?ref=' + 'a'.repeat(40)))
      return route.fulfill(fromGitHub({type: 'submodule', sha: 'b'.repeat(40)}));
    return route.abort();
  };
  const updates = await openPage({viewport: {width: 1000, height: 622}}, hasNewer);
  await updates.route('https://raw.githubusercontent.com/**', route => {
    const url = route.request().url();
    githubAsked.push(url);
    return route.fulfill(
      fromGitHub(
        url.includes(`/pkmn/randbats/${'a'.repeat(40)}/`)
          ? newerSets
          : url.includes(`/smogon/pokemon-showdown/${'b'.repeat(40)}/`)
            ? newerRules
            : {},
      ),
    );
  });
  const markOf = opened =>
    opened.evaluate(() => {
      const mark = document.querySelector('#warning-mark');
      return mark.hidden ? '' : mark.textContent;
    });
  const markShows = opened =>
    opened
      .waitForFunction(() => !document.querySelector('#warning-mark').hidden, null, {timeout: 30000})
      .catch(() => {});
  // Every move on the pages of their first Pokémon, Landorus, in the offline preview.
  const landorusMoves = async opened => {
    await opened.keyboard.press('2');
    await opened.locator('#opponent-1').focus();
    await opened.keyboard.press('i');
    await opened.waitForSelector('.role-group');
    const moves = [];
    for (let turned = 0; turned < 3; turned++) {
      moves.push(
        ...(await opened.evaluate(() =>
          [...document.querySelectorAll('.role-group .compact-move[data-move]')].map(move => move.dataset.move),
        )),
      );
      await opened.keyboard.press('ArrowDown');
    }
    await opened.keyboard.press('i');
    await opened.keyboard.press('1');
    return [...new Set(moves)];
  };
  const errorLines = async opened => {
    await opened.keyboard.press('Tab');
    await opened.locator('#errors').click();
    const lines = await opened.evaluate(() =>
      [...document.querySelectorAll('.error-entry')].map(
        entry =>
          `${entry.querySelector('small').textContent.includes('warning') ? 'warning' : 'error'}|${entry.querySelector('p').textContent}`,
      ),
    );
    for (let presses = 0; presses < 3 && (await opened.locator('dialog[open]').count()); presses++)
      await opened.keyboard.press('Escape');
    return lines;
  };
  const savedSets = opened =>
    opened.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem('ps-mve-sets') || 'null');
      return {
        commit: saved?.snapshot?.source?.commit || '',
        rulesFor: saved?.rules?.source?.randbatsCommit || '',
        looked: !!localStorage.getItem('ps-mve-sets-check'),
      };
    });
  await updates.goto(base);
  await updates.waitForSelector('#switch-1');
  await markShows(updates);
  const afterUpdate = {
    mark: await markOf(updates),
    asked: githubAsked.length,
    saved: await savedSets(updates),
    dialog: await updates.locator('dialog[open]').count(),
  };
  check(
    afterUpdate.mark === '⚠️1' &&
      afterUpdate.asked === 4 &&
      afterUpdate.saved.commit === 'a'.repeat(40) &&
      afterUpdate.saved.rulesFor === 'a'.repeat(40) &&
      afterUpdate.saved.looked &&
      afterUpdate.dialog === 0,
    `Newer sets data on GitHub: the app asks once, downloads the sets and their rules, saves both in the browser, opens no view, and shows the ⚠️ mark with the count 1: ${JSON.stringify(afterUpdate)}`,
  );
  const updatedMoves = await landorusMoves(updates);
  check(
    updatedMoves.includes('surf') && updatedMoves.includes('earthpower'),
    `The newer data is in use at once: their Landorus now lists Surf among its moves: ${updatedMoves}`,
  );
  const updatedLines = await errorLines(updates);
  check(
    updatedLines.length === 1 && updatedLines[0] === 'warning|Sets data updated.' && (await markOf(updates)) === '',
    `The Errors view says "Sets data updated.", and opening it takes the mark away: ${JSON.stringify(updatedLines)}`,
  );
  // The next page load on the same day: the saved copy is used, GitHub is asked nothing, and nothing is said.
  githubAsked.length = 0;
  await updates.reload();
  await updates.waitForSelector('#switch-1');
  await updates.waitForFunction(() => !!document.querySelector('#opponent-1 .mon-name'));
  const reloadedMoves = await landorusMoves(updates);
  check(
    reloadedMoves.includes('surf') &&
      githubAsked.length === 0 &&
      (await markOf(updates)) === '' &&
      (await errorLines(updates)).length === 0,
    `After a reload the same day, the saved sets data is used without asking GitHub again, and no mark shows: asked ${githubAsked.length} times; ${reloadedMoves}`,
  );
  await updates.close();
  // GitHub cannot be reached: the app carries on with the sets data it has and says so.
  const unreachable = await openPage({viewport: {width: 1000, height: 622}}, route => route.abort());
  await unreachable.goto(base);
  await unreachable.waitForSelector('#switch-1');
  await markShows(unreachable);
  const failedMark = await markOf(unreachable),
    failedSaved = await savedSets(unreachable),
    failedMoves = await landorusMoves(unreachable),
    failedLines = await errorLines(unreachable);
  check(
    failedMark === '⚠️1' &&
      failedLines.length === 1 &&
      failedLines[0] === 'warning|Could not check for a sets data update.' &&
      !failedSaved.commit &&
      !failedSaved.looked,
    `When GitHub cannot be reached the app says "Could not check for a sets data update.", saves nothing, and will look again on the next page load: ${JSON.stringify(failedLines)} ${JSON.stringify(failedSaved)}`,
  );
  check(
    failedMoves.includes('earthpower') && !failedMoves.includes('surf'),
    `It carries on with the sets data shipped with the app: their Landorus lists its moves, without Surf: ${failedMoves}`,
  );
  await unreachable.close();

  const lobby = await openPage();
  await gamepad(lobby);
  await lobby.goto(`${base}/test/cancel.html?lobby`);
  await lobby.waitForSelector('#switch-1');
  await lobby.setViewportSize({width: 1000, height: 622});
  const commands = async () => (await lobby.locator('#test-commands').innerText()).split('\n').filter(Boolean);
  const server = data => lobby.evaluate(packet => window.testSocket.onmessage({data: packet}), data);
  const privately = (from, to, message) => server(`|pm|${from}|${to}|${message}`);
  const challengeLine = '/challenge gen9randombattle|gen9randombattle|||';
  const recentUsers = () => lobby.evaluate(() => JSON.parse(localStorage.getItem('ps-mve-recent-users') || '[]'));
  const fieldBox = () =>
    lobby.evaluate(() => {
      const box = document.querySelector('#arena-wrap').getBoundingClientRect();
      return [box.left, box.top, box.width, box.height].join(',');
    });
  const modalBox = () =>
    lobby.evaluate(() => {
      const box = document.querySelector('#modal').getBoundingClientRect();
      return [box.left, box.top, box.width, box.height].join(',');
    });
  await lobby.keyboard.press('Space');
  await lobby.locator('#primary').click();
  // Connecting no longer searches: the Start menu comes back with the cursor on Find Battle.
  await lobby.waitForFunction(
    () => document.querySelector('#modal').open && document.querySelector('#primary')?.textContent === 'Find Battle',
  );
  check(
    !(await commands()).some(line => line.includes('/search')) &&
      (await lobby.locator('#primary, #challenge, #forfeit').allInnerTexts()).join(',') ===
        'Find Battle,Challenge User' &&
      (await lobby.evaluate(() => document.activeElement.id)) === 'primary' &&
      (await lobby.locator('#challenge').isEnabled()) &&
      (await lobby.locator('#forfeit').count()) === 0 &&
      (await startLayout(lobby)),
    'Connect to Showdown signs in, searches for nothing, and opens the Start menu on Find Battle beside Challenge User',
  );
  const idleField = await fieldBox();
  // Challenge view: a text box, a line for the server's answer, and 10 cells for the recent users.
  await lobby.locator('#challenge').click();
  const emptyView = await modalBox();
  check(
    (await lobby.locator('#modal-title').innerText()) === 'Challenge a user' &&
      (await lobby.locator('#recent-users button').count()) === 10 &&
      (await lobby.locator('#recent-users .recent-empty').count()) === 10 &&
      (await lobby.locator('#recent-users [data-nav]').count()) === 0 &&
      (await lobby.locator('#challenge-name').count()) === 1 &&
      (await fit(lobby)).length === 0,
    `The challenge view has a text box and 10 empty cells with no names yet, and nothing overflows: ${(await fit(lobby)).join('; ')}`,
  );
  // The text box is typed in while the server keeps talking; it must stay the same element, or the iPad keyboard would close.
  await lobby.locator('#challenge-name').click();
  await lobby.keyboard.type('Riv');
  await lobby.evaluate(() => {
    window.keptBox = document.querySelector('#challenge-name');
  });
  await server('|queryresponse|userdetails|{"userid":"mepc36363636"}');
  check(
    await lobby.evaluate(
      () =>
        document.querySelector('#challenge-name') === window.keptBox &&
        document.activeElement === window.keptBox &&
        window.keptBox.value === 'Riv',
    ),
    'A server message while a name is being typed leaves the text box, its text and the cursor alone',
  );
  // Keys typed into the box are text, not shortcuts: "c" must not open the chat.
  await lobby.keyboard.type('c');
  await lobby.keyboard.press('Backspace');
  await lobby.keyboard.type('al');
  check(
    (await lobby.locator('#modal-title').innerText()) === 'Challenge a user' &&
      (await lobby.locator('#challenge-name').inputValue()) === 'Rival',
    'Letters typed into the text box are text, not keyboard shortcuts',
  );
  await lobby.keyboard.press('Enter');
  check(
    (await commands()).slice(-2).join(' ') === '|/utm null |/challenge Rival, gen9randombattle' &&
      (await lobby.locator('#challenge-notice').innerText()) === 'Challenging Rival…' &&
      (await lobby.locator('#send-challenge').isDisabled()) &&
      (await lobby.locator('dialog[open]').count()) === 1,
    'Enter in the text box sends the challenge for Gen 9 Random Battle and the view waits for the server',
  );
  await server("|popup|The user 'Rival' was not found.");
  check(
    (await lobby.locator('#challenge-notice').innerText()) === "The user 'Rival' was not found." &&
      (await lobby.locator('#send-challenge').isEnabled()) &&
      (await recentUsers()).length === 0 &&
      (await modalBox()) === emptyView &&
      (await lobby.locator('#challenge-name').inputValue()) === 'Rival',
    "A user the server cannot find shows the server's words in the view, saves no name, and leaves the view its size",
  );
  await lobby.locator('#send-challenge').click();
  await privately(' mepc36363636', ' Rival', challengeLine);
  check(
    (await lobby.locator('dialog[open]').count()) === 0 &&
      (await lobby.locator('#challenge-overlay').isVisible()) &&
      (await lobby.locator('#challenge-status').innerText()) === 'Waiting for Rival' &&
      (await lobby.evaluate(() => getComputedStyle(document.querySelector('#challenge-overlay .dots')).visibility)) ===
        'visible' &&
      (await recentUsers()).join() === 'Rival' &&
      (await fieldBox()) === idleField,
    'Once the server confirms the challenge the view closes, the field shows who is being waited for without resizing, and the name is saved',
  );
  // While the challenge waits, the Start menu offers to cancel it and Find Battle is off.
  await lobby.keyboard.press('Space');
  check(
    (await lobby.locator('#primary, #challenge, #forfeit').allInnerTexts()).join(',') ===
      'Find Battle,Cancel challenge' &&
      (await lobby.locator('#primary').isDisabled()) &&
      (await lobby.evaluate(() => document.activeElement.id)) === 'challenge',
    'A waiting challenge turns the button into Cancel challenge and turns Find Battle off',
  );
  await lobby.keyboard.press('Enter');
  check(
    (await commands()).at(-1) === '|/cancelchallenge Rival' &&
      (await lobby.locator('#challenge-overlay').isHidden()) &&
      (await lobby.locator('dialog[open]').count()) === 0,
    'Cancel challenge tells the server and clears the field',
  );
  await privately(
    ' mepc36363636',
    ' Rival',
    '/log mepc36363636 cancelled the challenge.\n|pm| mepc36363636| Rival|/challenge',
  );
  // A repeat challenge needs no typing: the view opens on the most recently used name.
  await lobby.keyboard.press('Space');
  await lobby.keyboard.press('ArrowRight');
  await lobby.keyboard.press('Enter');
  check(
    (await lobby.evaluate(() => document.activeElement.id)) === 'recent-1' &&
      (await lobby.locator('#recent-1').innerText()) === 'Rival' &&
      (await lobby.locator('#recent-users .recent-empty').count()) === 9 &&
      (await modalBox()) === emptyView,
    'The challenge view opens with the cursor on the most recently used name and keeps its size',
  );
  await lobby.keyboard.press('Enter');
  check(
    (await commands()).filter(line => line === '|/challenge Rival, gen9randombattle').length === 3 &&
      (await lobby.locator('#recent-1').isDisabled()),
    'A on a recent name challenges that user',
  );
  await privately(' mepc36363636', ' Rival', challengeLine);
  await privately(
    ' Rival',
    ' mepc36363636',
    '/nonotify Rival rejected the challenge.\n|pm| mepc36363636| Rival|/challenge',
  );
  check(
    (await lobby.locator('#challenge-overlay').isVisible()) &&
      (await lobby.locator('#challenge-status').innerText()) === 'Rival rejected the challenge.' &&
      (await lobby.evaluate(() => getComputedStyle(document.querySelector('#challenge-overlay .dots')).visibility)) ===
        'hidden' &&
      (await fieldBox()) === idleField,
    'A rejected challenge says so on the field, without the waiting dots',
  );
  // B from the challenge view goes back to the Start menu, and opening that menu puts the answer away.
  await lobby.keyboard.press('Space');
  await lobby.locator('#challenge').click();
  await lobby.keyboard.press('Escape');
  check(
    (await lobby.locator('#modal-title').innerText()) === 'Battle' &&
      (await lobby.locator('#challenge-overlay').isHidden()),
    'B in the challenge view returns to the Start menu, and the rejected notice is gone',
  );
  await lobby.keyboard.press('Escape');
  // A full list: 2 columns of 5, most recent at the top left, filled down the first column and then the second.
  await lobby.evaluate(() =>
    localStorage.setItem(
      'ps-mve-recent-users',
      JSON.stringify(['<b>Bold</b>', ...Array.from({length: 9}, (_, at) => `User ${at + 2}`)]),
    ),
  );
  await lobby.keyboard.press('Space');
  await lobby.locator('#challenge').click();
  const cells = await lobby.evaluate(() =>
    [...document.querySelectorAll('#recent-users button')].map(button => {
      const box = button.getBoundingClientRect();
      return {
        id: button.id,
        text: button.textContent,
        x: Math.round(box.left),
        y: Math.round(box.top),
        w: Math.round(box.width),
        h: Math.round(box.height),
      };
    }),
  );
  check(
    cells.length === 10 &&
      cells.every(cell => cell.id) &&
      cells.slice(0, 5).every((cell, at) => cell.x === cells[0].x && (!at || cell.y > cells[at - 1].y)) &&
      cells.slice(5).every((cell, at) => cell.x > cells[0].x && cell.y === cells[at].y) &&
      cells.every(cell => cell.w === cells[0].w && cell.h === cells[0].h) &&
      (await modalBox()) === emptyView &&
      (await fit(lobby)).length === 0,
    `Ten names fill 2 columns of 5 in equal cells and the view keeps its size with nothing overflowing: ${(await fit(lobby)).join('; ')}`,
  );
  check(
    cells[0].text === '<b>Bold</b>' && (await lobby.locator('#recent-users b').count()) === 0,
    'A name is shown as plain text',
  );
  await lobby.keyboard.press('ArrowDown');
  const downTo = await lobby.evaluate(() => document.activeElement.id);
  await lobby.keyboard.press('ArrowRight');
  const rightTo = await lobby.evaluate(() => document.activeElement.id);
  await lobby.keyboard.press('ArrowUp');
  await lobby.keyboard.press('ArrowUp');
  const upTo = await lobby.evaluate(() => document.activeElement.id);
  check(
    downTo === 'recent-2' && rightTo === 'recent-7' && upTo === 'send-challenge',
    `The cursor moves down a column, across to the other column, and up to the Challenge button: ${downTo}, ${rightTo}, ${upTo}`,
  );
  await lobby.keyboard.press('Escape');
  await lobby.keyboard.press('Escape');
  await lobby.evaluate(() => localStorage.setItem('ps-mve-recent-users', JSON.stringify(['Rival'])));
  // An incoming challenge covers the whole screen the moment it arrives and takes every button until it is answered.
  // It has two buttons, Accept and Decline: the d-pad moves between them and A presses the one under the cursor.
  // Each answer is then asked once more with Yes and No; B there goes back.
  const incoming = () =>
    lobby.evaluate(() => {
      const box = document.querySelector('#challenge-incoming').getBoundingClientRect();
      return {
        shown: !document.querySelector('#challenge-incoming').hidden,
        question: document.querySelector('#challenge-question').textContent,
        buttons: [...document.querySelectorAll('.challenge-answers button')]
          .map(button => button.textContent.replace(/\s+/g, ' ').trim())
          .join(','),
        cover: [box.left, box.top, box.width, box.height].join(','),
      };
    });
  const sent = async text => (await commands()).filter(line => line.includes(text)).length;
  await privately(' Friend', ' mepc36363636', challengeLine);
  let asked = await incoming();
  check(
    asked.shown &&
      asked.question === 'Friend challenges you' &&
      asked.buttons === 'Accept,Decline' &&
      asked.cover === '0,0,1000,622' &&
      (await fieldBox()) === idleField &&
      (await lobby.evaluate(() => document.activeElement.id)) === 'challenge-a',
    `An incoming challenge names the challenger over the whole screen with Accept and Decline, the cursor starts on Accept, and the field keeps its size: ${JSON.stringify(asked)}`,
  );
  await lobby.keyboard.press('Space');
  await lobby.keyboard.press('Tab');
  await lobby.keyboard.press('c');
  check(
    (await lobby.locator('dialog[open]').count()) === 0 && (await incoming()).shown,
    'While a challenge waits for its answer, no other button opens anything',
  );
  await lobby.keyboard.press('Escape');
  asked = await incoming();
  check(
    asked.question === 'Friend challenges you' &&
      (await sent('/reject')) === 0 &&
      (await lobby.evaluate(() => document.activeElement.id)) === 'challenge-a',
    'B on Accept and Decline does nothing',
  );
  await lobby.keyboard.press('ArrowRight');
  const onDecline = await lobby.evaluate(() => document.activeElement.id);
  await lobby.keyboard.press('ArrowRight');
  await lobby.keyboard.press('ArrowLeft');
  check(
    onDecline === 'challenge-b' && (await lobby.evaluate(() => document.activeElement.id)) === 'challenge-b',
    'The d-pad moves the cursor between Accept and Decline',
  );
  await lobby.keyboard.press('Enter');
  asked = await incoming();
  check(
    asked.shown &&
      asked.question === "Decline Friend's challenge?" &&
      asked.buttons === 'Yes,No' &&
      (await sent('/reject')) === 0 &&
      (await lobby.evaluate(() => document.activeElement.id)) === 'challenge-a',
    `A on Decline asks whether to decline, with the cursor on Yes, and sends nothing yet: ${JSON.stringify(asked)}`,
  );
  await lobby.keyboard.press('Escape');
  asked = await incoming();
  check(
    asked.shown &&
      asked.question === 'Friend challenges you' &&
      asked.buttons === 'Accept,Decline' &&
      (await sent('/reject')) === 0,
    'B on the confirmation goes back to Accept and Decline; the challenge stays up',
  );
  await lobby.keyboard.press('ArrowRight');
  await lobby.keyboard.press('Enter');
  await lobby.keyboard.press('ArrowRight');
  await lobby.keyboard.press('Enter');
  asked = await incoming();
  check(
    asked.question === 'Friend challenges you' && (await sent('/reject')) === 0,
    'No on the confirmation goes back as well',
  );
  await lobby.keyboard.press('ArrowRight');
  await lobby.keyboard.press('Enter');
  await lobby.keyboard.press('Enter');
  check(
    (await commands()).at(-1) === '|/reject Friend' && (await lobby.locator('#challenge-incoming').isHidden()),
    'Decline and then Yes declines the challenge',
  );
  await privately(' Friend', ' mepc36363636', '/challenge');
  // A challenge that lands while a view is open closes that view.
  await lobby.keyboard.press('Space');
  const menuOpen = await lobby.locator('dialog[open]').count();
  await privately(' Friend', ' mepc36363636', challengeLine);
  check(
    menuOpen === 1 && (await lobby.locator('dialog[open]').count()) === 0 && (await incoming()).shown,
    'A challenge that arrives while a view is open closes the view and shows at once',
  );
  await pad(lobby, 1);
  asked = await incoming();
  check(
    asked.shown &&
      asked.question === "Accept Friend's challenge?" &&
      asked.buttons === 'Yes,No' &&
      (await sent('/accept')) === 0,
    `A asks whether to accept and sends nothing yet: ${JSON.stringify(asked)}`,
  );
  await pad(lobby, 0);
  check(
    (await incoming()).question === 'Friend challenges you' && (await sent('/accept')) === 0,
    'B goes back from the accept confirmation too',
  );
  await pad(lobby, 1);
  await pad(lobby, 1);
  check(
    (await commands()).slice(-2).join(' ') === '|/utm null |/accept Friend' &&
      (await lobby.locator('#challenge-incoming').isHidden()) &&
      (await recentUsers()).join() === 'Friend,Rival',
    'A and then A accepts the challenge with no team, and the challenger goes to the top of the recent users',
  );
  // The battle that follows is not rated.
  await settled(lobby, async () => {
    const {demoLines, demoRequest} = await import('/src/demo.mjs');
    window.testSocket.onmessage({data: '|pm| Friend| mepc36363636|/challenge'});
    window.testSocket.onmessage({
      data: `>battle-gen9randombattle-12345\n|init|battle\n${demoLines.join('\n')}\n|request|${JSON.stringify(demoRequest)}`,
    });
  });
  await lobby.waitForFunction(() => document.querySelector('#arena-wrap').dataset.room.includes('12345'));
  await lobby.waitForFunction(() => document.activeElement?.id === 'move-1');
  // A challenge that arrives during a battle shows the same way. Declining it keeps the battle.
  await privately(' Later', ' mepc36363636', challengeLine);
  await lobby.keyboard.press('c');
  asked = await incoming();
  check(
    asked.shown &&
      asked.question === 'Later challenges you' &&
      asked.cover === '0,0,1000,622' &&
      (await lobby.evaluate(() => document.activeElement.id)) === 'challenge-a' &&
      (await lobby.locator('dialog[open]').count()) === 0 &&
      (await sent('/choose')) === 0,
    `A challenge during a battle shows at once over the whole screen with the cursor on Accept, and the battle is left alone: ${JSON.stringify(asked)}`,
  );
  await lobby.keyboard.press('ArrowRight');
  await lobby.keyboard.press('Enter');
  await lobby.keyboard.press('Enter');
  check(
    (await commands()).at(-1) === '|/reject Later' &&
      (await lobby.locator('#challenge-incoming').isHidden()) &&
      (await sent('/forfeit')) === 0 &&
      (await lobby.evaluate(() => document.querySelector('#arena-wrap').dataset.room.includes('12345'))) &&
      (await lobby.evaluate(() => document.activeElement.id)) === 'move-1',
    'Declining during a battle keeps the battle going, and the cursor returns to where it was',
  );
  await privately(' Later', ' mepc36363636', '/challenge');
  // Chat: what the two players write joins the chat screen as plain text, and an unread mark shows over the field.
  const battleField = await fieldBox();
  check(await lobby.locator('#chat-unread').isHidden(), 'No unread mark before anyone writes');
  await server(
    '>battle-gen9randombattle-12345\n|c|☆Offline preview|<img src=x onerror=alert(1)> gl hf\n|c|+Spectator|hello\n|c|☆Offline preview|/me waves',
  );
  check(
    (await lobby.locator('#chat-unread').isVisible()) && (await fieldBox()) === battleField,
    'A message from the other player shows the unread mark, and the field keeps its size',
  );
  const unreadMark = () =>
    lobby.evaluate(() => {
      const mark = document.querySelector('#chat-unread');
      return `${mark.textContent}|${mark.getAttribute('aria-label')}`;
    });
  check(
    (await unreadMark()) === '💬16|New chat message on turn 16',
    `The unread mark names the turn that holds the message: ${await unreadMark()}`,
  );
  await lobby.keyboard.press('c');
  const chatLines = async () => (await lobby.locator('.chat-turn .chat-message').allInnerTexts()).join(' / ');
  check(
    (await chatLines()) === 'Offline preview: <img src=x onerror=alert(1)> gl hf' &&
      (await lobby.locator('.chat-turn img').count()) === 0 &&
      (await lobby.locator('#chat-unread').isHidden()) &&
      (await lobby.locator('#modal-title').innerText()) === 'Turn 16',
    `The chat shows the other player's message as plain text in its turn, hides spectators and commands, and clears the unread mark: ${await chatLines()}`,
  );
  await server('>battle-gen9randombattle-12345\n|c:|1700000000|☆mepc36363636|you too');
  check(
    (await chatLines()) === 'Offline preview: <img src=x onerror=alert(1)> gl hf / mepc36363636: you too' &&
      (await lobby.locator('.chat-message[data-own=true]').count()) === 1,
    'A message that arrives while the chat is open joins the shown turn, and your own lines are marked',
  );
  {
    // Sending chat (v1.51.0). The chat ends with one row: the text box and, to its right, the Send button. The line over the row holds the
    // reason a message was not sent. None of the three ever moves or changes size.
    const chatRow = () =>
      lobby.evaluate(() => {
        const dialog = document.querySelector('#modal').getBoundingClientRect(),
          turn = document.querySelector('#chat-turn').getBoundingClientRect();
        const box = document.querySelector('#chat-text'),
          send = document.querySelector('#send-chat'),
          notice = document.querySelector('#chat-notice');
        const spot = el => {
          const r = el.getBoundingClientRect();
          return [r.left, r.top, r.width, r.height].map(Math.round).join(',');
        };
        const b = box.getBoundingClientRect(),
          s = send.getBoundingClientRect(),
          n = notice.getBoundingClientRect();
        return {
          box: spot(box),
          send: spot(send),
          notice: spot(notice),
          turn: spot(document.querySelector('#chat-turn')),
          sameRow: Math.abs(b.top - s.top) < 1 && Math.abs(b.height - s.height) < 1,
          sendRight: s.left >= b.right,
          wider: b.width > s.width * 2,
          order: turn.bottom <= n.top + 0.5 && n.bottom <= b.top + 0.5,
          inside: b.left >= dialog.left && s.right <= dialog.right + 0.5 && s.bottom <= dialog.bottom + 0.5,
          atBottom: dialog.bottom - s.bottom < 24,
          noticeText: notice.textContent,
          noticeHeight: Math.round(n.height),
          noticeColor: getComputedStyle(notice).color,
          value: box.value,
          off: box.disabled || send.disabled,
          sendText: send.textContent,
          hint: box.placeholder,
          focus: document.activeElement.id,
        };
      });
    const row = await chatRow();
    check(
      row.sameRow &&
        row.sendRight &&
        row.wider &&
        row.order &&
        row.inside &&
        row.atBottom &&
        !row.off &&
        row.sendText === 'Send' &&
        row.hint === 'Tap to type a message' &&
        row.noticeText === '' &&
        row.noticeHeight === 40 &&
        row.focus === 'modal-close' &&
        !(await fit(lobby)).length,
      `The chat ends with the text box and, to its right on the same row, the Send button, at the bottom of the view; the cursor starts on the ×: ${JSON.stringify(row)}`,
    );
    // The cursor reaches Send and never the text box: Right and Left go between the × and Send, and Up and Down still turn the turns.
    await pad(lobby, 15);
    const onSend = await lobby.evaluate(() => document.activeElement.id);
    await pad(lobby, 15);
    const backOnClose = await lobby.evaluate(() => document.activeElement.id);
    await pad(lobby, 14);
    const leftToSend = await lobby.evaluate(() => document.activeElement.id);
    await pad(lobby, 12);
    const turnedTitle = await lobby.locator('#modal-title').innerText(),
      turnedRow = await chatRow();
    check(
      onSend === 'send-chat' &&
        backOnClose === 'modal-close' &&
        leftToSend === 'send-chat' &&
        turnedTitle !== 'Turn 16' &&
        turnedRow.focus === 'send-chat' &&
        turnedRow.box === row.box &&
        turnedRow.send === row.send &&
        turnedRow.notice === row.notice,
      `Right and Left move the cursor between the × and Send, never to the text box; Up still turns to the turn before (${turnedTitle}), and the row keeps its place: ${onSend}, ${backOnClose}, ${leftToSend}`,
    );
    // Tapping the box and typing: the keyboard's Enter sends the message to the battle's room, the box empties and stays the same box with
    // the typing cursor in it (so the iPad keyboard stays up), and the chat goes to the newest turn, where the message sits.
    await lobby.locator('#chat-text').click();
    await lobby.evaluate(() => {
      window.keptChatBox = document.querySelector('#chat-text');
    });
    await lobby.keyboard.type('nice catch');
    await lobby.keyboard.press('Enter');
    await lobby.waitForFunction(() =>
      [...document.querySelectorAll('.chat-turn .chat-message')].some(line => line.textContent.includes('nice catch')),
    );
    const sent = await chatRow();
    check(
      (await commands()).includes('battle-gen9randombattle-12345|nice catch') &&
        (await chatLines()).endsWith('mepc36363636: nice catch') &&
        (await lobby.locator('#modal-title').innerText()) === 'Turn 16' &&
        sent.value === '' &&
        sent.focus === 'chat-text' &&
        (await lobby.evaluate(() => document.querySelector('#chat-text') === window.keptChatBox)) &&
        sent.box === row.box &&
        sent.send === row.send,
      `Letters typed into the box are text (the "c" does not close the chat), Enter sends the message to the battle's room, the box empties and keeps the typing cursor, and the chat shows the message in the newest turn: ${await chatLines()}`,
    );
    // A message from the other player while one is being typed redraws the turn's lines and leaves the box, its text and the typing cursor alone.
    await lobby.keyboard.type('half a');
    await server('>battle-gen9randombattle-12345\n|c|☆Offline preview|thanks');
    await lobby.waitForFunction(() =>
      [...document.querySelectorAll('.chat-turn .chat-message')].some(line => line.textContent.includes('thanks')),
    );
    check(
      await lobby.evaluate(
        () =>
          document.querySelector('#chat-text') === window.keptChatBox &&
          document.activeElement === window.keptChatBox &&
          window.keptChatBox.value === 'half a',
      ),
      'A message that arrives while one is being typed leaves the text box, its text and the typing cursor alone',
    );
    // A message that starts with "/" or "!" would be a command to the server. It is not sent; the reason shows in red over the row, the
    // text stays in the box, and nothing moves.
    const sentBefore = (await commands()).length;
    await lobby.locator('#chat-text').fill('/forfeit');
    await lobby.keyboard.press('Enter');
    const slash = await chatRow();
    await lobby.locator('#chat-text').fill('!dt pikachu');
    await lobby.keyboard.press('Enter');
    const bang = await chatRow();
    check(
      (await commands()).length === sentBefore &&
        slash.noticeText === 'A message cannot start with "/" or "!".' &&
        bang.noticeText === slash.noticeText &&
        slash.noticeColor === 'rgb(197, 30, 38)' &&
        slash.value === '/forfeit' &&
        slash.box === row.box &&
        slash.send === row.send &&
        slash.notice === row.notice &&
        slash.turn === row.turn,
      `A message that starts with "/" or "!" is not sent: the reason shows in red over the row, the text stays in the box, and nothing moves: ${slash.noticeText}`,
    );
    // An empty box sends nothing and says nothing.
    await lobby.locator('#chat-text').fill('   ');
    await lobby.keyboard.press('Enter');
    check(
      (await commands()).length === sentBefore && (await chatRow()).noticeText === '',
      'An empty message sends nothing and clears the reason',
    );
    // The server's own reason for not posting a message shows in the same line. A on Send sends too.
    await lobby.evaluate(() => {
      window.refuseChat = '|error|You are muted and cannot talk in this room.';
    });
    await lobby.locator('#chat-text').fill('hello?');
    await pad(lobby, 15);
    const cursorForSend = await lobby.evaluate(() => document.activeElement.id);
    await pad(lobby, 1);
    await lobby.waitForFunction(() => document.querySelector('#chat-notice').textContent !== '');
    const refused = await chatRow();
    check(
      cursorForSend === 'send-chat' &&
        (await commands()).includes('battle-gen9randombattle-12345|hello?') &&
        refused.noticeText === 'You are muted and cannot talk in this room.' &&
        refused.value === '' &&
        !(await chatLines()).includes('hello?') &&
        refused.box === row.box &&
        refused.send === row.send &&
        refused.notice === row.notice &&
        refused.turn === row.turn,
      `A on Send sends the message, and the server's reason for not posting it shows over the row with nothing moving: ${refused.noticeText}`,
    );
    // A long reason from the server takes the line's two lines and no more.
    await lobby.evaluate(() => {
      window.refuseChat =
        "|error|Moderated chat is set. To speak in this room, your account must be autoconfirmed, which means being registered for at least one week and winning at least one rated game (any game started through the 'Battle!' button).";
    });
    await lobby.locator('#chat-text').fill('anyone?');
    await lobby.keyboard.press('Enter');
    await lobby.waitForFunction(() => document.querySelector('#chat-notice').textContent.startsWith('Moderated'));
    const longReason = await chatRow();
    check(
      longReason.notice === row.notice &&
        longReason.box === row.box &&
        longReason.send === row.send &&
        longReason.turn === row.turn &&
        !(await fit(lobby)).length,
      `A long reason keeps the line at its two lines, and nothing moves: ${longReason.notice}`,
    );
    // The next message that the server posts clears the reason.
    await lobby.locator('#chat-text').fill('gg');
    await lobby.keyboard.press('Enter');
    await lobby.waitForFunction(() =>
      [...document.querySelectorAll('.chat-turn .chat-message')].some(line => line.textContent === 'mepc36363636: gg'),
    );
    check((await chatRow()).noticeText === '', 'A message that the server posts clears the reason');
    // A message sent while an earlier turn is shown brings the chat to the newest turn, where the message sits.
    await pad(lobby, 14);
    await pad(lobby, 12);
    const earlier = await lobby.locator('#modal-title').innerText();
    await lobby.locator('#chat-text').fill('from an earlier turn');
    await lobby.keyboard.press('Enter');
    await lobby.waitForFunction(() =>
      [...document.querySelectorAll('.chat-turn .chat-message')].some(line =>
        line.textContent.includes('from an earlier turn'),
      ),
    );
    check(
      earlier !== 'Turn 16' && (await lobby.locator('#modal-title').innerText()) === 'Turn 16',
      `A message sent from ${earlier} brings the chat to the newest turn, where it sits`,
    );
    // The controller's cursor goes back to the ×, so the next key is a shortcut again and not text.
    await pad(lobby, 14);
    await pad(lobby, 14);
    check(
      (await lobby.evaluate(() => document.activeElement.id)) === 'modal-close',
      'Left and Right take the cursor out of the text box',
    );
  }
  await lobby.keyboard.press('c');
  check(await lobby.locator('#chat-unread').isHidden(), 'Your own message never shows the unread mark');
  await server('>battle-gen9randombattle-12345\n|c|☆Offline preview|nice one');
  check(
    await lobby.locator('#chat-unread').isVisible(),
    'A new message after the chat closed shows the unread mark again',
  );
  // The unread mark clears only once the chat has shown the turn that holds the message. The room's log is sent again
  // with one message before the first turn and one in the newest turn; the chat opens on the newest turn.
  await lobby.keyboard.press('c');
  await lobby.keyboard.press('c');
  check(
    (await lobby.locator('#chat-unread').isHidden()) && (await lobby.locator('dialog[open]').count()) === 0,
    'Opening the chat on the turn that holds the new message clears the unread mark',
  );
  await settled(lobby, async () => {
    const {demoLines, demoRequest} = await import('/src/demo.mjs');
    const at = demoLines.findIndex(line => line.startsWith('|player|p2')) + 1;
    const lines = [
      ...demoLines.slice(0, at),
      '|c|☆Offline preview|early hello',
      ...demoLines.slice(at),
      '|c|☆Offline preview|late hello',
    ];
    window.testSocket.onmessage({
      data: `>battle-gen9randombattle-12345\n|init|battle\n${lines.join('\n')}\n|request|${JSON.stringify(demoRequest)}`,
    });
  });
  await lobby.waitForFunction(() => !document.querySelector('#chat-unread').hidden);
  check(
    (await unreadMark()) === '💬Start|New chat message at the battle start',
    `With unread messages in two turns (before the first turn and turn 16), the mark names the earliest one: ${await unreadMark()}`,
  );
  await lobby.keyboard.press('c');
  check(
    (await lobby.locator('#modal-title').innerText()) === 'Turn 16' &&
      (await chatLines()) === 'Offline preview: late hello' &&
      (await lobby.evaluate(() => !document.querySelector('#chat-unread').hidden)),
    `The chat opens on the newest turn, and the unread mark stays for the message in an earlier turn: ${await chatLines()}`,
  );
  await lobby.keyboard.press('c');
  check(
    (await lobby.locator('#chat-unread').isVisible()) &&
      (await fieldBox()) === battleField &&
      (await unreadMark()).startsWith('💬Start|'),
    `Closing the chat without reaching that turn leaves the unread mark up, still naming that turn: ${await unreadMark()}`,
  );
  await lobby.keyboard.press('c');
  await lobby.keyboard.press('ArrowDown');
  check(
    (await lobby.locator('#modal-title').innerText()) === 'Battle start' &&
      (await chatLines()) === 'Offline preview: early hello' &&
      (await lobby.evaluate(() => document.querySelector('#chat-unread').hidden)),
    `Turning to the turn that holds the message clears the unread mark: ${await chatLines()}`,
  );
  await lobby.keyboard.press('c');
  // Options, from the Select menu: the first option hides what the other player writes. It is off by default.
  const optionState = () =>
    lobby.evaluate(() => ({
      checked: document.querySelector('#option-hideFoeChat').getAttribute('aria-checked'),
      mark: document.querySelector('#option-hideFoeChat .option-check').textContent,
      saved: localStorage.getItem('ps-mve-options'),
      focus: document.activeElement.id,
    }));
  await lobby.keyboard.press('Tab');
  await lobby.locator('#options').click();
  const optionsBox = await modalBox(),
    optionOff = await optionState();
  const checkBox = () =>
    lobby.evaluate(() => {
      const box = document.querySelector('.option-check').getBoundingClientRect(),
        button = document.querySelector('#option-hideFoeChat').getBoundingClientRect();
      return [box.left, box.top, box.width, box.height, button.width, button.height].join(',');
    });
  const checkOff = await checkBox();
  check(
    (await lobby.locator('#modal-title').innerText()) === 'Options' &&
      (await lobby.locator('#option-hideFoeChat').innerText()).trim() === 'Hide chat messages from the other player' &&
      optionOff.checked === 'false' &&
      optionOff.mark === '' &&
      optionOff.saved === null &&
      optionOff.focus === 'option-hideFoeChat' &&
      (await fit(lobby)).length === 0,
    `Options opens from the Select menu on its first option, which is off by default with nothing saved: ${JSON.stringify(optionOff)}`,
  );
  await lobby.keyboard.press('Enter');
  const optionOn = await optionState();
  check(
    optionOn.checked === 'true' &&
      optionOn.mark === '✓' &&
      optionOn.saved === '{"hideFoeChat":true}' &&
      optionOn.focus === 'option-hideFoeChat' &&
      (await modalBox()) === optionsBox &&
      (await checkBox()) === checkOff,
    `A switches the option on, saves it, keeps the cursor on it, and moves nothing: ${JSON.stringify(optionOn)}`,
  );
  await lobby.keyboard.press('Escape');
  check((await lobby.locator('#modal-title').innerText()) === 'Menu', 'B in Options returns to the Select menu');
  await lobby.keyboard.press('Escape');
  await server('>battle-gen9randombattle-12345\n|c|☆Offline preview|hidden one\n|c|☆mepc36363636|mine');
  check(
    await lobby.locator('#chat-unread').isHidden(),
    "With the other player's chat hidden, their message shows no unread mark",
  );
  await lobby.keyboard.press('c');
  check(
    (await chatLines()) === 'mepc36363636: mine',
    `With the other player's chat hidden, the chat shows only your own messages: ${await chatLines()}`,
  );
  await lobby.keyboard.press('c');
  await lobby.keyboard.press('Tab');
  await lobby.locator('#options').click();
  await lobby.keyboard.press('Enter');
  check((await optionState()).saved === '{"hideFoeChat":false}', 'Switching the option off saves that too');
  await lobby.keyboard.press('Escape');
  await lobby.keyboard.press('Escape');
  check(
    await lobby.locator('#chat-unread').isVisible(),
    "Showing the other player's chat again brings back the unread mark for the message that was never shown",
  );
  await lobby.keyboard.press('c');
  check(
    (await chatLines()) === 'Offline preview: late hello / Offline preview: hidden one / mepc36363636: mine' &&
      (await lobby.evaluate(() => document.querySelector('#chat-unread').hidden)),
    `The chat shows both players again: ${await chatLines()}`,
  );
  await lobby.keyboard.press('c');
  // Accepting during a battle asks about the forfeit. The battle is forfeited only once the new battle has started.
  await privately(' Rematch', ' mepc36363636', challengeLine);
  await lobby.keyboard.press('Enter');
  asked = await incoming();
  check(
    asked.question === 'Are you sure you want to leave and forfeit the current game?' &&
      asked.buttons === 'Yes,No' &&
      (await sent('/accept Rematch')) === 0,
    `Accepting during a battle asks about the forfeit first: ${JSON.stringify(asked)}`,
  );
  await lobby.keyboard.press('Enter');
  check(
    (await commands()).slice(-2).join(' ') === '|/utm null |/accept Rematch' &&
      (await sent('/forfeit')) === 0 &&
      (await lobby.locator('#challenge-incoming').isHidden()) &&
      (await lobby.evaluate(() => document.querySelector('#arena-wrap').dataset.room.includes('12345'))),
    'Confirming sends the accept and forfeits nothing while the old battle is still the only one',
  );
  await settled(lobby, async () => {
    const {demoLines, demoRequest} = await import('/src/demo.mjs');
    window.testSocket.onmessage({data: '|pm| Rematch| mepc36363636|/challenge'});
    window.testSocket.onmessage({
      data: `>battle-gen9randombattle-777\n|init|battle\n${demoLines.join('\n')}\n|request|${JSON.stringify(demoRequest)}`,
    });
  });
  await lobby.waitForFunction(() => document.querySelector('#arena-wrap').dataset.room.includes('777'));
  const afterAccept = await commands();
  check(
    afterAccept.indexOf('battle-gen9randombattle-12345|/forfeit') > afterAccept.indexOf('|/accept Rematch') &&
      afterAccept.includes('battle-gen9randombattle-12345|/leave') &&
      (await recentUsers())[0] === 'Rematch',
    'Once the new battle starts, the old battle is forfeited and left, and the app is in the new battle',
  );
  // Between battles the challenge shows the same way, and the buttons can be tapped.
  await server('>battle-gen9randombattle-777\n|win|mepc36363636');
  await privately(' Later', ' mepc36363636', challengeLine);
  check(
    (await incoming()).question === 'Later challenges you' &&
      (await lobby.evaluate(() => !JSON.parse(localStorage.getItem('ps-mve-record') || '{}').wins)),
    'A battle from a challenge is not counted as a ladder win',
  );
  await lobby.locator('#challenge-b').click();
  asked = await incoming();
  check(
    asked.question === "Decline Later's challenge?" && (await sent('/reject Later')) === 1,
    'Tapping Decline asks first',
  );
  await lobby.locator('#challenge-a').click();
  check(
    (await sent('/reject Later')) === 2 && (await lobby.locator('#challenge-incoming').isHidden()),
    'Tapping Yes declines the challenge',
  );
  // The option lasts across the tab being closed and opened: it is read from local storage when the page loads.
  await lobby.keyboard.press('Tab');
  await lobby.locator('#options').click();
  await lobby.keyboard.press('Enter');
  await lobby.reload();
  await lobby.waitForSelector('#switch-1');
  await lobby.keyboard.press('Tab');
  await lobby.locator('#options').click();
  check(
    (await optionState()).checked === 'true' && (await optionState()).mark === '✓',
    'After the page loads again the option is still on',
  );
  await lobby.close();

  // Find Battle still searches, from a fresh sign-in.
  const lobby2 = await openPage();
  await gamepad(lobby2);
  await lobby2.goto(`${base}/test/cancel.html?lobby`);
  await lobby2.waitForSelector('#switch-1');
  await lobby2.keyboard.press('Space');
  await lobby2.locator('#primary').click();
  await lobby2.waitForFunction(
    () => document.querySelector('#modal').open && document.querySelector('#primary')?.textContent === 'Find Battle',
  );
  await lobby2.keyboard.press('Enter');
  await lobby2.waitForFunction(() => document.querySelector('#arena-wrap').dataset.room.includes('12345'));
  check(
    (await lobby2.locator('#test-commands').innerText()).match(/\/search gen9randombattle/g).length === 1 &&
      (await lobby2.locator('dialog[open]').count()) === 0,
    'Find Battle searches once and closes the menu',
  );
  // Forfeit, pressed for real: until v1.55.1 the tests only looked at the dialog. Mid-battle the Start menu opens on Forfeit.
  await lobby2.keyboard.press('Space');
  await lobby2.waitForFunction(() => document.activeElement?.id === 'forfeit');
  await lobby2.locator('#forfeit').click();
  await lobby2.locator('#confirm-forfeit').click();
  check(
    (await lobby2.locator('#test-commands').innerText()).trim().split('\n').at(-1) ===
      'battle-gen9randombattle-12345|/forfeit' && (await lobby2.locator('dialog[open]').count()) === 0,
    "Forfeit in the Forfeit battle? dialog sends /forfeit to the battle's room and closes the dialog",
  );
  await lobby2.close();

  const cancel = await openPage();
  await gamepad(cancel);
  // Sound checks: every tune is answered with 200 seconds of silence (a WAV file), so music can start without the real MP3s,
  // and the page records each time a tune starts or stops and from which second it starts.
  const silence = Buffer.alloc(44 + 200 * 8000, 128);
  silence.write('RIFF', 0);
  silence.writeUInt32LE(silence.length - 8, 4);
  silence.write('WAVEfmt ', 8);
  silence.writeUInt32LE(16, 16);
  silence.writeUInt16LE(1, 20);
  silence.writeUInt16LE(1, 22);
  silence.writeUInt32LE(8000, 24);
  silence.writeUInt32LE(8000, 28);
  silence.writeUInt16LE(1, 32);
  silence.writeUInt16LE(8, 34);
  silence.write('data', 36);
  silence.writeUInt32LE(silence.length - 44, 40);
  await cancel.route('**/audio/*.mp3', route => route.fulfill({status: 200, contentType: 'audio/wav', body: silence}));
  // Cries get the same silent file. A tune is the looping sound; a sound that does not loop is a cry, recorded
  // with the seconds between the switch-in and its start.
  await cancel.route('**/audio/cries/*.mp3', route =>
    route.fulfill({status: 200, contentType: 'audio/wav', body: silence}),
  );
  await cancel.addInitScript(() => {
    window.tuneLog = {playing: false, starts: []};
    window.cryLog = [];
    const start = AudioBufferSourceNode.prototype.start,
      stop = AudioBufferSourceNode.prototype.stop;
    AudioBufferSourceNode.prototype.start = function (when, offset) {
      if (!this.loop) {
        window.cryLog.push(when - this.context.currentTime);
        return start.apply(this, arguments);
      }
      window.tuneLog.playing = true;
      window.tuneLog.starts.push(offset || 0);
      return start.apply(this, arguments);
    };
    AudioBufferSourceNode.prototype.stop = function () {
      window.tuneLog.playing = false;
      return stop.apply(this, arguments);
    };
  });
  const tune = () => cancel.evaluate(() => ({...window.tuneLog, starts: [...window.tuneLog.starts]}));
  // Every tune the page asks for, in order. A battle asks for one; the next battle must ask for a different one.
  const tunes = [];
  cancel.on('request', request => {
    const tune = request.url().match(/\/audio\/([a-z0-9-]+)\.mp3/);
    if (tune) tunes.push(tune[1]);
  });
  const cries = [];
  cancel.on('request', request => {
    const cry = request.url().match(/\/audio\/cries\/([a-z0-9-]+)\.mp3/);
    if (cry) cries.push(cry[1]);
  });
  await cancel.goto(`${base}/test/cancel.html`);
  await cancel.waitForSelector('#switch-1');
  await cancel.keyboard.press('Space');
  await cancel.locator('#primary').click();
  await cancel.waitForFunction(() => document.querySelector('#arena-wrap').dataset.room.includes('12345'));
  await cancel.waitForFunction(() => document.querySelector('#test-commands').textContent.includes('/timer on'));
  // Showdown's own tooltip box must never open over the field: not on hover, not on a touch, not on a long press.
  const fieldSpot = await cancel.evaluate(() => {
    const box = document.querySelector('#arena .has-tooltip').getBoundingClientRect();
    return {
      count: document.querySelectorAll('#arena .has-tooltip').length,
      x: box.left + box.width / 2,
      y: box.top + box.height / 2,
    };
  });
  await cancel.mouse.move(fieldSpot.x, fieldSpot.y);
  await cancel.mouse.down();
  await cancel.waitForTimeout(900);
  await cancel.mouse.up();
  await cancel.evaluate(() => {
    const spot = document.querySelector('#arena .has-tooltip');
    for (const type of ['touchstart', 'touchend'])
      spot.dispatchEvent(new Event(type, {bubbles: true, cancelable: true}));
    spot.dispatchEvent(new MouseEvent('mouseover', {bubbles: true}));
  });
  check(
    fieldSpot.count > 0 && (await cancel.locator('#tooltipwrapper .tooltip, .tooltipinner').count()) === 0,
    'Hovering, pressing or touching a Pokémon on the field opens no Showdown tooltip',
  );
  await cancel.mouse.move(5, 5);
  check(
    (await cancel.locator('#test-commands').innerText()).match(/\/timer on/g).length === 1 &&
      (await cancel.locator('#timer-toggle').count()) === 0,
    'The timer starts itself once when the battle starts',
  );
  check((await cancel.locator('dialog[open]').count()) === 0, 'Find Battle closes the menu');
  await cancel.locator('#switch-2').focus();
  await cancel.keyboard.press('i');
  await cancel.keyboard.press('ArrowRight');
  await cancel.keyboard.press('ArrowDown');
  await cancel.keyboard.press('i');
  check(
    !(await cancel.locator('#test-commands').innerText()).includes('/choose'),
    'Flat information navigation never sends a battle choice',
  );
  await cancel.locator('#switch-2').focus();
  await cancel.keyboard.press('i');
  const keyOpened = await cancel.locator('dialog[data-view=pokemon][open]').count();
  await cancel.keyboard.press('ArrowDown');
  await cancel.keyboard.press('i');
  check(
    keyOpened === 1 &&
      (await cancel.locator('dialog[open]').count()) === 0 &&
      (await cancel.evaluate(() => document.activeElement.id)) === 'switch-2',
    'The keyboard key I opens a Pokémon page and closes it again, also from its ability page, back on the same button',
  );
  // Up from the bench Pokémon lands on one of its previewed moves.
  await cancel.keyboard.press('ArrowUp');
  const keyMove = await cancel.evaluate(() => document.activeElement.id);
  await cancel.keyboard.press('i');
  const keyOpenedMove = await cancel.locator('dialog[data-view=move][open]').count();
  await cancel.keyboard.press('i');
  check(
    /^preview-move-\d$/.test(keyMove) &&
      keyOpenedMove === 1 &&
      (await cancel.locator('dialog[open]').count()) === 0 &&
      (await cancel.evaluate(() => document.activeElement.id)) === keyMove,
    `The keyboard key I opens a move page and closes it again: ${keyMove}`,
  );
  await cancel.locator('#switch-2').focus();
  await cancel.locator('#switch-1').focus();
  await cancel.locator('#move-1').click();
  check(
    (await cancel.locator('#test-commands').innerText()).includes('/choose move 1|1'),
    'Battle choices still submit immediately',
  );
  await cancel.keyboard.press('ArrowLeft');
  await cancel.locator('#move-2').click();
  check(
    (await cancel.evaluate(() => {
      const el = document.querySelector('#move-2');
      return !el.disabled && el.dataset.locked === 'true' && document.activeElement === el;
    })) && !(await cancel.locator('#test-commands').innerText()).includes('/choose move 2'),
    'Moves stay focusable for review while a choice is pending but cannot be chosen',
  );
  check(
    await cancel.evaluate(
      () =>
        document.querySelector('#choices').dataset.pending === 'true' &&
        getComputedStyle(document.querySelector('#switch-1')).backgroundColor === 'rgb(228, 239, 232)' &&
        getComputedStyle(document.querySelector('#move-2')).backgroundColor === 'rgb(211, 216, 221)',
    ),
    'A sent choice grays the move row and washes out the active Pokémon to a pale green',
  );
  // While the choice waits, every cell of your row keeps its state color in a pale shade, and no cell changes size.
  const washed = await cancel.evaluate(() =>
    [...document.querySelectorAll('#roster button')].map(el => {
      const box = el.getBoundingClientRect();
      return {
        group: el.dataset.active === 'true' ? 0 : el.dataset.fainted === 'true' ? 2 : 1,
        background: getComputedStyle(el).backgroundColor,
        size: `${box.width}x${box.height}`,
      };
    }),
  );
  const paleShade = {0: 'rgb(228, 239, 232)', 1: 'rgb(245, 240, 222)', 2: 'rgb(238, 223, 223)'};
  check(
    washed.some(cell => cell.group === 1) && washed.every(cell => cell.background === paleShade[cell.group]),
    `While a choice waits your row is washed out: pale green, pale yellow, pale red: ${washed.map(cell => `${cell.group}:${cell.background}`)}`,
  );
  check(
    await cancel.evaluate(() => {
      const chosen = document.querySelector('#move-1'),
        other = document.querySelector('#move-2'),
        size = el => {
          const box = el.getBoundingClientRect();
          return `${Math.round(box.width)}x${Math.round(box.height)}`;
        };
      return (
        chosen.dataset.chosen === 'true' &&
        other.dataset.chosen === 'false' &&
        getComputedStyle(chosen).backgroundColor === 'rgb(95, 157, 240)' &&
        getComputedStyle(chosen).boxShadow.includes('inset') &&
        getComputedStyle(chosen.querySelector('strong')).fontWeight === '800' &&
        size(chosen) === size(other) &&
        document.querySelectorAll('#choices [data-chosen="true"]').length === 1
      );
    }),
    'The chosen move looks pressed in while the choice is pending (darker blue, inner shadow, heavier text), the same size as the other moves, and nothing else is marked chosen',
  );
  await flip(cancel);
  await cancel.locator('#opponent-2').focus();
  await cancel.keyboard.press('Escape');
  check(
    (await cancel.locator('#test-commands').innerText()).includes('/undo |1') &&
      (await cancel.evaluate(
        () =>
          !document.querySelector('.team-row[data-side="own"]').hidden &&
          document.querySelector('.team-row[data-side="opponent"]').hidden &&
          document.activeElement.id === 'move-1',
      )),
    'B / Escape from the foe roster invokes Showdown undo, flips to the own row and lands on the first move',
  );
  check(
    await cancel.evaluate(
      sizes =>
        document.querySelectorAll('#choices [data-chosen="true"]').length === 0 &&
        getComputedStyle(document.querySelector('#move-1')).backgroundColor !== 'rgb(95, 157, 240)' &&
        getComputedStyle(document.querySelector('#roster button[data-active="true"]')).backgroundColor ===
          'rgb(201, 237, 214)' &&
        [...document.querySelectorAll('#roster button')]
          .map(el => {
            const box = el.getBoundingClientRect();
            return `${box.width}x${box.height}`;
          })
          .join('|') === sizes,
      washed.map(cell => cell.size).join('|'),
    ),
    'After the undo no move is marked chosen, and your row has its full colors back at the same sizes',
  );
  // A chosen switch gives the incoming Pokémon's roster cell the same pressed blue, without resizing it.
  const rosterSizes = () =>
    cancel.evaluate(() =>
      [...document.querySelectorAll('#roster button')]
        .map(el => {
          const box = el.getBoundingClientRect();
          return `${box.width}x${box.height}`;
        })
        .join('|'),
    );
  const sizesBeforeSwitch = await rosterSizes();
  await cancel.locator('#switch-2').click();
  check(
    (await cancel.locator('#test-commands').innerText()).includes('/choose switch 2|1') &&
      (await cancel.evaluate(() => {
        const incoming = document.querySelector('#switch-2');
        return (
          incoming.dataset.chosen === 'true' &&
          getComputedStyle(incoming).backgroundColor === 'rgb(95, 157, 240)' &&
          getComputedStyle(incoming.querySelector('strong')).fontWeight === '800' &&
          getComputedStyle(document.querySelector('#switch-1')).backgroundColor === 'rgb(228, 239, 232)' &&
          document.querySelectorAll('#choices [data-chosen="true"]').length === 1
        );
      })) &&
      (await rosterSizes()) === sizesBeforeSwitch,
    'The Pokémon chosen to come in looks pressed in while the choice is pending; the active one is pale green and no roster cell changes size',
  );
  await cancel.keyboard.press('Escape');
  check(
    await cancel.evaluate(
      () =>
        document.querySelectorAll('#choices [data-chosen="true"]').length === 0 &&
        document.querySelector('#choices').dataset.pending === 'false' &&
        document.activeElement.id === 'move-1',
    ),
    'Undoing the switch clears the blue cell',
  );
  check(
    (await cancel.locator('#foe-timer-value').innerText()) === '—' &&
      (await cancel.locator('#battle-timer .timer-who').allInnerTexts()).join(' ') === 'You: Them:',
    'The opponent timer shows a dash until the server warns about them',
  );
  await cancel.evaluate(() =>
    window.testSocket.onmessage({
      data: '>battle-gen9randombattle-12345\n|inactive|Offline preview has 20 seconds left.',
    }),
  );
  check((await cancel.locator('#foe-timer-value').innerText()) === '0:20', 'An opponent warning fills the Them timer');
  const clockColors = () =>
    cancel.evaluate(() =>
      ['#timer-value', '#foe-timer-value'].map(id => getComputedStyle(document.querySelector(id)).color),
    );
  await cancel.evaluate(() =>
    window.testSocket.onmessage({data: '>battle-gen9randombattle-12345\n|inactive|mepc36363636 has 31 seconds left.'}),
  );
  check(
    JSON.stringify(await clockColors()) === JSON.stringify(['rgb(29, 78, 137)', 'rgb(197, 30, 38)']),
    `At 31 seconds your clock stays blue while the Them clock at 20 seconds is red: ${await clockColors()}`,
  );
  await cancel.evaluate(() =>
    window.testSocket.onmessage({data: '>battle-gen9randombattle-12345\n|inactive|mepc36363636 has 30 seconds left.'}),
  );
  const timerRows = await cancel.evaluate(() =>
    [...document.querySelector('#battle-timer').children].map(child => child.textContent.trim()),
  );
  check(
    (await cancel.locator('#timer-warning').count()) === 0 &&
      timerRows.length === 2 &&
      (await cancel.locator('#foe-timer-value').innerText()) === '0:20' &&
      !(await cancel.locator('#battle-timer').innerText()).includes('left'),
    `A server warning adds no text line to the timer box, and your warning leaves the Them timer alone: ${timerRows}`,
  );
  check(
    JSON.stringify(await clockColors()) === JSON.stringify(['rgb(197, 30, 38)', 'rgb(197, 30, 38)']) &&
      (await cancel.locator('#timer-value').innerText()) === '0:30',
    `At 30 seconds your clock turns red: ${await clockColors()}`,
  );
  await cancel.screenshot({path: `test-results/${engineName}-timer-warning.png`});
  await cancel.setViewportSize({width: 1024, height: 540});
  await cancel.evaluate(() =>
    window.testSocket.onmessage({
      data: '>battle-gen9randombattle-12345\n|switch|p2a: Raichu|Raichu, L88, M|100/100\n|turn|17',
    }),
  );
  await cancel.waitForFunction(() => document.querySelector('#opponent-4')?.textContent.includes('Raichu'));
  if (engineName === 'chromium') {
    await cancel.waitForFunction(() => window.cryLog.length > 0, null, {timeout: 15000});
    const cryDelays = await cancel.evaluate(() => [...window.cryLog]);
    check(
      cries.join() === 'raichu' && cryDelays.length === 1 && cryDelays[0] > 0 && cryDelays[0] < 2,
      `A Pokémon that switches in sounds its cry once, timed to its appearance: ${cries}, ${cryDelays.map(delay => delay.toFixed(2))} seconds after the switch`,
    );
  }
  await flip(cancel);
  await cancel.locator('#opponent-4').focus();
  await cancel.keyboard.press('i');
  // v1.54.0: the facts, the stats and both move sections are one page for every Pokémon, and the ability page comes right after it. Down
  // turns the page and does not wrap. (Before, a section that did not fit went to a further page.)
  const rolePageCount =
    -1 +
    Number(
      ((await cancel.locator('#prev-info-page + span').count())
        ? await cancel.locator('#prev-info-page + span').innerText()
        : 'Page 1 / 1'
      ).match(/\/ (\d+)/)[1],
    );
  const roleRows = [],
    facts = [],
    pageCandidates = [],
    sectionNames = [];
  check(
    rolePageCount === 1 && (await cancel.locator('.inspection-footer').innerText()).includes('Page 1 / 2'),
    `An opponent's page has two pages, the moves and then the ability: ${rolePageCount + 1}`,
  );
  for (let shown = 0; shown < rolePageCount; shown++) {
    sectionNames.push(...(await cancel.locator('.role-group .role-heading').allInnerTexts()));
    roleRows.push(
      ...(await cancel.evaluate(() =>
        [...document.querySelectorAll('.role-group')].map(group =>
          [...group.querySelectorAll('.compact-move[data-move]')].map(li => li.dataset.move),
        ),
      )),
    );
    facts.push(await cancel.locator('#info-content .info-facts').count());
    pageCandidates.push(await cancel.locator('.compact-move[data-candidate="true"]').count());
    check(
      await cancel.evaluate(() => {
        const el = document.querySelector('#info-content');
        return el.scrollHeight <= el.clientHeight + 2;
      }),
      `Role page ${shown + 1} of ${rolePageCount} fits without clipping`,
    );
    await cancel.keyboard.press('ArrowDown');
  }
  check(
    (await cancel.locator('.ability-entry').count()) >= 1 &&
      (await cancel.locator('.role-group, #info-content .info-facts').count()) === 0 &&
      (await cancel.locator('#modal-title').innerText()).includes('❓') &&
      (await cancel.locator('.identity-types .type-badge').count()) >= 1 &&
      (await cancel.evaluate(() => {
        const el = document.querySelector('#info-content');
        return el.scrollHeight <= el.clientHeight + 2;
      })),
    `After the opponent's page of moves comes the ability page, under the same title and banner: ${(await cancel.locator('.ability-entry strong').allInnerTexts()).join(', ')}`,
  );
  for (let shown = 0; shown < rolePageCount; shown++) await cancel.keyboard.press('ArrowUp');
  check(
    pageCandidates.some(count => count > 0),
    `Before a role is identified, the page lists possible moves too (candidates on the page): ${pageCandidates}`,
  );
  // v1.52.0 (Martin, 2026-12-03): one move list in two sections instead of one list per role, so no move is listed twice.
  check(
    sectionNames.join('|') === '✅ Always has|❓ Could have' &&
      roleRows.length === 2 &&
      roleRows[0].length >= 1 &&
      roleRows[1].length >= 2 &&
      new Set(roleRows.flat()).size === roleRows.flat().length,
    `An opponent's page lists its moves once each, under "Always has" and "Could have", with no heading per role: ${sectionNames.join(' | ')}: ${roleRows.map(row => row.join(',')).join(' / ')}`,
  );
  check(
    await cancel.evaluate(
      () =>
        getComputedStyle(document.querySelector('#modal-title .title-role')).color ===
        getComputedStyle(document.querySelector('#modal-title')).color,
    ),
    "A role that is not identified yet keeps the title's own color",
  );
  check(
    (await cancel.locator('[data-info-tab], .inspection-tabs').count()) === 0 &&
      rolePageCount >= 1 &&
      facts[0] > 0 &&
      facts.slice(1).every(count => count === 0) &&
      (await cancel.locator('#modal-title').innerText()).includes('❓') &&
      (await cancel.locator('#modal-title').innerText()).includes('possible roles'),
    `An opponent with several possible roles has the ❓ badge and their count in the title; the facts and stats sit on page 1 only: ${roleRows.length} sections on ${rolePageCount} pages`,
  );
  await cancel.evaluate(() =>
    window.testSocket.onmessage({
      data: '>battle-gen9randombattle-12345\n|move|p2a: Raichu|Tera Blast|p1a: Grumpig\n|turn|18',
    }),
  );
  await cancel.waitForFunction(() => document.querySelector('#modal-title').textContent.includes('✅'));
  const inferredTera = cancel.locator('.info-facts > div').filter({has: cancel.getByText('Tera', {exact: true})});
  check(
    (await inferredTera.locator('dd').innerText()) === 'Ice' &&
      (await inferredTera.getAttribute('data-cue')) === 'green',
    'A unique live move infers the fixed Tera and marks it green',
  );
  const identifiedPage = await cancel.evaluate(() => ({
    headings: [...document.querySelectorAll('.role-group .role-heading')].map(heading => heading.textContent).join('|'),
    layouts: document.querySelectorAll('.overview-layout').length,
    role: document.querySelector('#modal-title .title-role')?.textContent || '',
    color: getComputedStyle(document.querySelector('#modal-title .title-role')).color,
    title: document.querySelector('#modal-title').textContent,
  }));
  check(
    '✅ Always has|❓ Could have'.startsWith(identifiedPage.headings) &&
      identifiedPage.headings !== '' &&
      identifiedPage.layouts === 1 &&
      identifiedPage.title.includes('✅ Tera Blast user') &&
      identifiedPage.role === '✅ Tera Blast user',
    `Live inference removes incompatible roles: the title names the one role with the ✅ badge, and the move sections name no role: ${JSON.stringify(identifiedPage)}`,
  );
  check(
    identifiedPage.color === 'rgb(32, 128, 68)',
    `An identified role in the title is green (#208044), not the title's black: ${identifiedPage.color}`,
  );
  check(
    (await cancel.locator('#opponent-4').getAttribute('data-cue')) === 'green',
    'Identified opponent gets a green roster border',
  );
  check(!(await fit(cancel)).length, `Inferred overview fits the smallest viewport: ${await fit(cancel)}`);
  // v1.54.0 (Martin, 2026-12-05): the move boxes of an opponent's page carry no ✅ or ❓; the heading over them says which kind a move is.
  check(
    (await cancel.locator('.compact-move[data-revealed="true"]').count()) >= 1 &&
      (await cancel.evaluate(
        () =>
          [...document.querySelectorAll('.role-group .compact-move strong')].every(name =>
            ['none', 'normal', '""'].includes(getComputedStyle(name, '::after').content),
          ) &&
          [...document.querySelectorAll('.role-heading')].map(heading => heading.firstChild.textContent).join('|') ===
            '✅ Always has|❓ Could have',
      )),
    "No move box on an opponent's page carries a mark, seen moves included; the two headings carry ✅ and ❓",
  );
  check(
    await cancel.evaluate(() => {
      const strong = document.querySelector('.overview-layout .compact-move[data-revealed="true"] strong'),
        name = strong.querySelector('.move-name'),
        widthBefore = strong.style.width;
      strong.style.width = '60px';
      const cut = name.scrollWidth > name.clientWidth && getComputedStyle(name).textOverflow === 'ellipsis',
        room = strong.getBoundingClientRect().width - name.getBoundingClientRect().width;
      strong.style.width = widthBefore;
      return cut && room >= 0;
    }),
    "When a move name on an opponent's page is cut off, the name ends in an ellipsis inside its box",
  );
  check(
    await cancel.evaluate(() => {
      const items = [...document.querySelectorAll('.role-group .compact-move[data-move]')];
      const unseen = items.filter(li => li.dataset.revealed !== 'true');
      const under = li => li.closest('.role-group').dataset.section;
      return (
        unseen.length >= 1 &&
        unseen.every(li =>
          li.dataset.certain === 'true'
            ? li.dataset.candidate === 'false' && under(li) === 'always'
            : li.dataset.candidate === 'true' && under(li) === 'could',
        ) &&
        items
          .filter(li => li.dataset.revealed === 'true')
          .every(li => li.dataset.candidate === 'false' && under(li) === 'always')
      );
    }),
    'On an opponent\'s page a seen move and an unseen move that every remaining set has stand under "Always has", and every other unseen move under "Could have"',
  );
  check(
    await cancel.evaluate(() => {
      const items = [...document.querySelectorAll('.compact-move:not(.unknown-move)')];
      const firstUnseen = items.findIndex(li => li.dataset.revealed !== 'true');
      return (
        items[0]?.dataset.revealed === 'true' &&
        items.slice(Math.max(firstUnseen, 0)).every(li => firstUnseen < 0 || li.dataset.revealed !== 'true')
      );
    }),
    'Seen moves come first in the role page move list',
  );
  await cancel.keyboard.press('i');
  await cancel.locator('#opponent-3').focus();
  await cancel.locator('#opponent-4').focus();
  const foeRow = await cancel.evaluate(() => {
    const b = [...document.querySelectorAll('.move-preview')];
    return {
      total: b.length,
      revealed: b.filter(
        x => !x.dataset.candidate && !x.classList.contains('more-moves') && !x.classList.contains('unknown-move'),
      ).length,
      candidates: b.filter(x => x.dataset.candidate).length,
      more: b.filter(x => x.classList.contains('more-moves')).length,
      shown: b.map(x => x.querySelector('strong')?.textContent || ''),
      after: b[3]?.querySelector('.more-mark[data-side=after]')?.textContent || '',
      blanks: b.filter(x => x.classList.contains('unknown-move')).length,
    };
  });
  check(
    foeRow.total === 4 &&
      foeRow.revealed >= 1 &&
      foeRow.blanks === 0 &&
      foeRow.revealed + foeRow.candidates === 4 &&
      !foeRow.more &&
      new Set(foeRow.shown).size === 4 &&
      (!foeRow.after || /^\+\d+▶$/.test(foeRow.after)),
    `An identified role fills the foe move row with four moves, no blanks and no slot that only counts moves: ${JSON.stringify(foeRow)}`,
  );
  check(
    await cancel.evaluate(
      () =>
        getComputedStyle(document.querySelector('.move-preview[data-seen="true"] strong'), '::after').content.includes(
          '✅',
        ) &&
        getComputedStyle(
          document.querySelector('.move-preview[data-candidate="true"] strong'),
          '::after',
        ).content.includes('❓'),
    ),
    'Foe move row marks seen moves ✅ and inferred candidates ❓',
  );
  const knownPanel = await cancel.evaluate(() => {
    const panel = document.querySelector('#matchup-foe'),
      text = [...panel.querySelectorAll('.move-line')].map(el => el.textContent).join(' / ');
    return {
      role: panel.querySelector('.matchup-role').textContent,
      name: panel.querySelector('.matchup-names span').textContent,
      text,
      own: document.querySelector('#matchup-own .matchup-role').textContent,
      color: getComputedStyle(panel.querySelector('.matchup-role')).color,
      ownColor: getComputedStyle(document.querySelector('#matchup-own .matchup-role')).color,
      box: [
        panel.querySelector('.matchup-role').offsetHeight,
        getComputedStyle(panel.querySelector('.matchup-role')).fontSize,
        getComputedStyle(panel.querySelector('.matchup-role')).fontWeight,
      ].join(),
    };
  });
  check(
    /^✅ \S/.test(knownPanel.role) && knownPanel.text.includes('✅') && knownPanel.text.includes('❓'),
    `With the cursor on an opponent whose role is identified, their panel shows ✅ and the role, and marks the types of the role's other moves ❓: ${JSON.stringify(knownPanel)}`,
  );
  // v1.53.1 (Martin, 2026-12-03): an identified role at the top of their side panel is green, like the role in the title of their page.
  check(
    knownPanel.color === 'rgb(32, 128, 68)' &&
      knownPanel.ownColor === 'rgb(39, 48, 59)' &&
      knownPanel.box === '16,13px,700',
    `Their identified role at the top of their side panel is green (#208044), with its size unchanged; your own panel's role keeps its color: ${knownPanel.color} / ${knownPanel.ownColor} / ${knownPanel.box}`,
  );
  // ✅ and ❓ come last on a row, after the type label or the status move's name, and inside the panel. Your own panel has none.
  const marked = await cancel.evaluate(() =>
    [...document.querySelectorAll('#matchup-foe .move-line')].map(line => {
      const cues = line.querySelector('.row-cues'),
        label = line.querySelector('.type-label') || line.querySelector('.status-name');
      return {
        text: line.textContent.trim(),
        typed: !!line.querySelector('.type-label'),
        marks: cues?.textContent || '',
        placed:
          !!cues &&
          line.lastElementChild === cues &&
          cues.getBoundingClientRect().left >= label.getBoundingClientRect().right - 0.5 &&
          cues.getBoundingClientRect().right <= line.parentElement.getBoundingClientRect().right + 0.5,
      };
    }),
  );
  check(
    marked.filter(row => row.typed && /^[✅❓]+$/u.test(row.marks)).length >= 1 &&
      marked.some(row => !row.typed && /^[✅❓]$/u.test(row.marks)) &&
      marked.every(row => row.placed) &&
      (await cancel.evaluate(
        () =>
          !/✅|❓/u.test(document.querySelector('#matchup-own').textContent) &&
          [...document.querySelectorAll('#matchup-foe .status-name')].every(
            name => name.scrollWidth <= name.clientWidth,
          ),
      )),
    `In their panel ✅ and ❓ stand after a move's type or a status move's name, inside the panel; every status move's name fits; your own panel has no mark: ${JSON.stringify(marked)}`,
  );
  await cancel.keyboard.press('Space');
  check(
    (await cancel.evaluate(() => document.activeElement.id)) === 'forfeit' &&
      (await cancel.locator('#primary').isDisabled()) &&
      (await cancel.locator('.start-grid > button').allInnerTexts()).join(',') ===
        'Find Battle,Challenge User,Format: Random Battle,Forfeit…' &&
      (await startLayout(cancel)) &&
      (await cancel.evaluate(() => {
        const box = id => document.getElementById(id).getBoundingClientRect();
        return (
          Math.abs(box('format').top - box('primary').top) < 1 &&
          box('format').left > box('challenge').right &&
          box('forfeit').top > box('primary').bottom &&
          Math.abs(box('forfeit').left - box('challenge').left) < 1
        );
      })),
    'Mid-battle the Start menu shows Forfeit and opens on it because Find Battle is disabled; Find Battle, Challenge User and Format fill the first row of three, and Forfeit sits alone in the middle of the second row',
  );
  await cancel.locator('#forfeit').click();
  check(
    (await cancel.evaluate(() => document.activeElement.id)) === 'keep-playing' &&
      (await cancel.locator('#modal-title').innerText()) === 'Forfeit battle?' &&
      (await cancel.locator('#confirm-forfeit').innerText()) === 'Forfeit' &&
      (await cancel.evaluate(() => {
        const [left, right] = document.querySelectorAll('.modal-actions button');
        return (
          left.id === 'keep-playing' &&
          right.id === 'confirm-forfeit' &&
          getComputedStyle(left.parentElement).justifyContent === 'center'
        );
      })),
    'The forfeit dialog is titled Forfeit battle?, opens on Keep playing (left) with Forfeit on the right, buttons centered',
  );
  await cancel.locator('#keep-playing').click();
  await cancel.locator('#opponent-4').focus();
  await cancel.keyboard.press('i');
  await cancel.waitForSelector('.inspection-note');
  await cancel.screenshot({path: `test-results/${engineName}-inferred-set.png`});
  await cancel.evaluate(() =>
    window.testSocket.onmessage({
      data: '>battle-gen9randombattle-12345\n|move|p2a: Raichu|Spore|p1a: Grumpig\n|turn|19',
    }),
  );
  await cancel.waitForFunction(() => document.querySelector('.inspection-note').textContent.includes('do not match'));
  check(
    (await cancel.locator('#opponent-4').getAttribute('data-cue')) === '' &&
      (await cancel.locator('.info-facts > div[data-cue="green"]').count()) === 0,
    'Contradictory reveals clear inferred certainty and restore the full list',
  );
  await cancel.keyboard.press('i');
  await flip(cancel);

  // The server request already knows the turn's result; the roster must wait for the hit to land.
  const barWidth = async id =>
    cancel.evaluate(sel => parseFloat(document.querySelector(`${sel} .team-hp > span`).style.width), id);
  await settled(cancel, async () => {
    const {demoRequest} = await import('/src/demo.mjs');
    const hurt = {
      ...demoRequest,
      rqid: 2,
      side: {
        ...demoRequest.side,
        pokemon: demoRequest.side.pokemon.map(p => (p.ident === 'p1: Grumpig' ? {...p, condition: '150/297'} : p)),
      },
    };
    window.testSocket.onmessage({data: `>battle-gen9randombattle-12345\n|request|${JSON.stringify(hurt)}`});
  });
  check(
    (await barWidth('#switch-1')) === 100,
    'A request that already knows the damage does not drain the roster bar early',
  );
  await cancel.evaluate(() =>
    window.testSocket.onmessage({
      data: '>battle-gen9randombattle-12345\n|move|p2a: Raichu|Thunderbolt|p1a: Grumpig\n|-damage|p1a: Grumpig|150/297\n|turn|20',
    }),
  );
  check((await barWidth('#switch-1')) === 100, 'The roster bar still waits while the attack animation plays');
  await cancel.waitForFunction(
    () => parseFloat(document.querySelector('#switch-1 .team-hp > span').style.width) < 100,
    null,
    {timeout: 15000},
  );
  check(
    Math.abs((await barWidth('#switch-1')) - (150 / 297) * 100) < 0.01,
    'After the hit lands the roster bar drains to the renderer HP',
  );

  // Tera has three looks: available (type tint), selected (pressed in, like the chosen move), used (gray, struck through, no dot).
  const teraLook = () =>
    cancel.evaluate(() => {
      const el = document.querySelector('#tera'),
        css = getComputedStyle(el);
      return {
        used: el.dataset.used,
        pressed: el.getAttribute('aria-pressed'),
        image: css.backgroundImage,
        color: css.backgroundColor,
        strike: getComputedStyle(el.querySelector('.tera-type')).textDecorationLine,
        gem: getComputedStyle(el.querySelector('.tera-gem')).filter,
        dot: el.querySelectorAll('.tera-active').length,
        shadow: css.boxShadow,
        weight: css.fontWeight,
        text: css.color,
        size: `${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`,
      };
    });
  const teraFree = await teraLook();
  // B switches a selected Tera off again when no choice has been sent, without sending anything or moving the cursor.
  const undoCount = async () => ((await cancel.locator('#test-commands').innerText()).match(/\/undo/g) || []).length;
  const undosBefore = await undoCount();
  await cancel.locator('#move-2').focus();
  await cancel.locator('#tera').click();
  const teraOn = await teraLook();
  await cancel.locator('#move-2').focus();
  await pad(cancel, 0);
  check(
    teraOn.pressed === 'true' &&
      (await teraLook()).pressed === 'false' &&
      (await undoCount()) === undosBefore &&
      (await cancel.evaluate(() => document.activeElement.id)) === 'move-1',
    `B switches off a selected Tera with no choice sent, sends no undo and returns to the first move: ${teraOn.pressed}`,
  );
  check(
    teraFree.used === 'false' &&
      teraFree.image.includes('gradient') &&
      teraFree.strike === 'none' &&
      teraFree.gem === 'none' &&
      teraFree.dot === 0,
    `Tera available: type tint, no strike, no dot: ${JSON.stringify(teraFree)}`,
  );
  // v1.51.0: a selected Tera has the pressed look of the chosen move: the same blue, an inner shadow and heavy text, at the same size.
  check(
    teraOn.color === 'rgb(95, 157, 240)' &&
      teraOn.image === 'none' &&
      teraOn.shadow.includes('inset') &&
      teraOn.weight === '800' &&
      teraOn.text === 'rgb(15, 27, 45)' &&
      teraOn.size === teraFree.size,
    `A selected Tera looks pressed in like the chosen move, and keeps its size: ${JSON.stringify(teraOn)}`,
  );
  // A move sent with Tera: the chosen move and the Tera button at the right end of the move row both look pressed while the choice waits.
  await cancel.locator('#tera').click();
  await cancel.locator('#move-2').click();
  await cancel.waitForFunction(() => document.querySelector('#choices').dataset.pending === 'true');
  const sentWithTera = await cancel.evaluate(() => {
    const look = el => {
      const css = getComputedStyle(el);
      return `${css.backgroundColor} ${css.boxShadow.includes('inset')}`;
    };
    return {
      move: look(document.querySelector('#move-2')),
      tera: look(document.querySelector('#tera')),
      other: look(document.querySelector('#move-1')),
      chosen: document.querySelector('#move-2').dataset.chosen,
      off: document.querySelector('#tera').disabled,
    };
  });
  check(
    (await cancel.locator('#test-commands').innerText()).includes('/choose move 2 terastallize|') &&
      sentWithTera.chosen === 'true' &&
      sentWithTera.move === 'rgb(95, 157, 240) true' &&
      sentWithTera.tera === sentWithTera.move &&
      sentWithTera.other !== sentWithTera.move &&
      sentWithTera.off &&
      (await teraLook()).size === teraFree.size,
    `A move sent with Tera shows two pressed buttons in the move row, the move and Tera, while the choice waits: ${JSON.stringify(sentWithTera)}`,
  );
  await pad(cancel, 0);
  await cancel.waitForFunction(() => document.querySelector('#choices').dataset.pending === 'false');
  check(
    (await teraLook()).pressed === 'false' && (await teraLook()).image.includes('gradient'),
    'After the undo Tera is off and has its type tint again',
  );
  // After a page reload the server repeats the choice it holds, and Tera is marked from that.
  await settled(cancel, () =>
    window.testSocket.onmessage({data: '>battle-gen9randombattle-12345\n|sentchoice|move 2 terastallize'}),
  );
  await cancel.waitForFunction(() => document.querySelector('#choices').dataset.pending === 'true');
  const resent = await teraLook();
  check(
    resent.pressed === 'true' &&
      resent.color === 'rgb(95, 157, 240)' &&
      (await cancel.evaluate(() => document.querySelector('#move-2').dataset.chosen === 'true')),
    `A choice with Tera that the server repeats after a reload marks the move and Tera again: ${resent.pressed} ${resent.color}`,
  );
  await pad(cancel, 0);
  await cancel.waitForFunction(() => document.querySelector('#choices').dataset.pending === 'false');
  await settled(cancel, async () => {
    const {demoRequest} = await import('/src/demo.mjs');
    const active = {...demoRequest.active[0]};
    delete active.canTerastallize;
    const spent = {
      ...demoRequest,
      rqid: 2,
      active: [active],
      side: {
        ...demoRequest.side,
        pokemon: demoRequest.side.pokemon.map(p =>
          p.ident === 'p1: Grumpig' ? {...p, condition: '150/297', terastallized: 'Psychic'} : p,
        ),
      },
    };
    window.testSocket.onmessage({
      data: `>battle-gen9randombattle-12345\n|-terastallize|p1a: Grumpig|Psychic\n|request|${JSON.stringify(spent)}`,
    });
  });
  await cancel.waitForFunction(() => document.querySelector('#tera').dataset.used === 'true');
  const teraSpent = await teraLook();
  check(
    teraSpent.image === 'none' &&
      teraSpent.color === 'rgb(227, 230, 234)' &&
      teraSpent.strike === 'line-through' &&
      teraSpent.gem.includes('grayscale') &&
      teraSpent.dot === 0 &&
      (await cancel.locator('#tera').isDisabled()),
    `Tera already used: gray button, type struck through, gray gem, no dot: ${JSON.stringify(teraSpent)}`,
  );
  const teraRow = () =>
    cancel.evaluate(() => {
      const row = document.querySelector('#matchup-own .matchup-tera'),
        css = getComputedStyle(row);
      return {
        state: row.dataset.state,
        type: row.dataset.type,
        text: row.textContent,
        tinted: css.backgroundColor !== 'rgba(0, 0, 0, 0)',
        weight: row.querySelector('.tera-type') ? getComputedStyle(row.querySelector('.tera-type')).fontWeight : '',
        gem: getComputedStyle(row.querySelector('.tera-gem')).filter,
        size: `${row.getBoundingClientRect().width}x${row.getBoundingClientRect().height}`,
      };
    });
  const rowUsed = await teraRow();
  check(
    rowUsed.state === 'used' &&
      rowUsed.type === 'Psychic' &&
      rowUsed.text === 'Psychic' &&
      rowUsed.weight === '800' &&
      rowUsed.tinted &&
      rowUsed.gem === 'none',
    `The Pokémon that Terastallized has a Tera row tinted in its type, with the gem in color and the type's name in bold: ${JSON.stringify(rowUsed)}`,
  );
  await cancel.locator('#switch-3').focus();
  await cancel.waitForFunction(() => document.querySelector('#matchup-own .matchup-tera').dataset.state === 'spent');
  const rowSpent = await teraRow();
  check(
    rowSpent.state === 'spent' &&
      !rowSpent.tinted &&
      rowSpent.text === '' &&
      rowSpent.gem.includes('grayscale') &&
      rowSpent.size === rowUsed.size,
    `A Pokémon whose teammate Terastallized has a gray gem and no name, in a row of the same size: ${JSON.stringify(rowSpent)}`,
  );
  check((await teraLook()).used === 'true', 'A bench preview keeps the used look');
  await pad(cancel, 5);
  await pad(cancel, 4);
  await settled(cancel, async () => {
    const {demoRequest} = await import('/src/demo.mjs');
    // The server deletes a Pokémon's terastallized flag when it faints, so from then on no request carries it.
    const active = {...demoRequest.active[0]};
    delete active.canTerastallize;
    const hurt = {
      ...demoRequest,
      rqid: 3,
      active: [active],
      side: {
        ...demoRequest.side,
        pokemon: demoRequest.side.pokemon.map(p => (p.ident === 'p1: Grumpig' ? {...p, condition: '150/297'} : p)),
      },
    };
    window.testSocket.onmessage({data: `>battle-gen9randombattle-12345\n|request|${JSON.stringify(hurt)}`});
  });
  await cancel.waitForTimeout(300);
  check(
    (await teraLook()).used === 'true' && (await cancel.locator('#tera').isDisabled()),
    'Tera stays used for the rest of the battle when no request carries the flag any more',
  );
  await cancel.locator('#switch-3').focus();
  check((await teraLook()).used === 'true', 'A bench preview still shows Tera as used then');
  await pad(cancel, 5);
  await pad(cancel, 4);

  // Switching reorders the server request (active first); the roster keeps the lead first.
  await settled(cancel, async () => {
    const {demoRequest} = await import('/src/demo.mjs');
    const team = demoRequest.side.pokemon.map(p => ({...p, active: p.ident === 'p1: Palossand'}));
    const swapped = {
      ...demoRequest,
      rqid: 3,
      side: {...demoRequest.side, pokemon: [team[1], team[0], ...team.slice(2)]},
    };
    window.testSocket.onmessage({data: `>battle-gen9randombattle-12345\n|request|${JSON.stringify(swapped)}`});
    window.testSocket.onmessage({
      data: '>battle-gen9randombattle-12345\n|switch|p1a: Palossand|Palossand, L80|118/324\n|switch|p2a: Rotom|Rotom-Wash, L80|34/100 par\n|turn|21',
    });
  });
  await cancel.waitForFunction(() => document.querySelector('#switch-2')?.dataset.active === 'true', null, {
    timeout: 15000,
  });
  const names = id =>
    cancel.evaluate(sel => [...document.querySelectorAll(`${sel} strong`)].map(el => el.firstChild.textContent), id);
  const ownRow = await cancel.evaluate(() =>
    [...document.querySelectorAll('#roster button')].map(el => ({
      id: el.id,
      name: el.querySelector('strong').firstChild.textContent,
      group: el.dataset.active === 'true' ? 0 : el.dataset.fainted === 'true' ? 2 : 1,
      background: getComputedStyle(el).backgroundColor,
    })),
  );
  check(
    ownRow[0].name === 'Palossand' &&
      ownRow[0].id === 'switch-2' &&
      ownRow.every((cell, at) => at === 0 || ownRow[at - 1].group <= cell.group) &&
      JSON.stringify(ownRow.filter(cell => cell.group === 1).map(cell => cell.id)) ===
        JSON.stringify(
          ownRow
            .filter(cell => cell.group === 1)
            .map(cell => cell.id)
            .sort(),
        ),
    `After a switch your active Pokémon is first, then alive in the order first seen, then fainted, and each button keeps its id: ${ownRow.map(cell => `${cell.name}:${cell.group}`)}`,
  );
  const ownShade = {0: 'rgb(201, 237, 214)', 1: 'rgb(251, 238, 181)', 2: 'rgb(243, 196, 196)'};
  check(
    ownRow.every(cell => cell.background === ownShade[cell.group]),
    `Your row is shaded like the Foe row: active green, alive yellow, fainted red: ${ownRow.map(cell => `${cell.group}:${cell.background}`)}`,
  );
  check(
    (await cancel.locator('#switch-2').getAttribute('data-active')) === 'true' &&
      (await cancel.locator('#switch-1').getAttribute('data-active')) === 'false',
    'The active marker follows the Pokémon, not the slot',
  );
  await cancel.waitForFunction(() => document.querySelector('#opponent-3')?.dataset.active === 'true', null, {
    timeout: 15000,
  });
  const foeNames = await names('#opponent-roster');
  check(
    JSON.stringify(foeNames) ===
      JSON.stringify(['Rotom-Wash', 'Landorus', 'Raichu', 'Corviknight', 'Unknown', 'Unknown']),
    `After a switch the opponent's active Pokémon is first, then alive in reveal order, then fainted, then not revealed: ${foeNames}`,
  );
  check(
    (await cancel.evaluate(() => document.querySelector('#opponent-roster button').id)) === 'opponent-3',
    'A Foe button keeps its id when it moves, so the id still names the same Pokémon',
  );

  // The opponent's Pokémon faints and they pick the next one: the side panels stay, with my numbers and dashes for theirs.
  await settled(cancel, async () => {
    const {demoRequest} = await import('/src/demo.mjs');
    const team = demoRequest.side.pokemon.map(p => ({...p, active: p.ident === 'p1: Palossand'}));
    const waiting = {wait: true, rqid: 4, side: {...demoRequest.side, pokemon: [team[1], team[0], ...team.slice(2)]}};
    window.testSocket.onmessage({
      data: '>battle-gen9randombattle-12345\n|move|p1a: Palossand|Earth Power|p2a: Rotom\n|-damage|p2a: Rotom|0 fnt\n|faint|p2a: Rotom',
    });
    window.testSocket.onmessage({data: `>battle-gen9randombattle-12345\n|request|${JSON.stringify(waiting)}`});
  });
  await cancel.waitForFunction(
    () => document.querySelector('#matchup-foe .matchup-names span:first-child')?.textContent === '—',
    null,
    {timeout: 15000},
  );
  check(
    await cancel.evaluate(() => {
      const fainted = [...document.querySelectorAll('#opponent-roster button[data-fainted="true"]')];
      return fainted.length >= 1 && fainted.every(el => getComputedStyle(el).backgroundColor === 'rgb(243, 196, 196)');
    }),
    'A fainted Pokémon on the Foe row is red',
  );
  await cancel.waitForFunction(
    () => {
      const rotom = document.querySelector('#opponent-3');
      return rotom?.dataset.fainted === 'true' && rotom.dataset.active === 'false';
    },
    null,
    {timeout: 15000},
  );
  const foeOrder = await cancel.evaluate(() =>
    [...document.querySelectorAll('#opponent-roster button')].map(el =>
      el.dataset.active === 'true'
        ? 0
        : el.querySelector('.unknown-pokemon')
          ? 3
          : el.dataset.fainted === 'true'
            ? 2
            : 1,
    ),
  );
  // No opponent is on the field here: their active Pokémon just fainted, and it keeps the first cell until the replacement comes in.
  check(
    !foeOrder.includes(0) &&
      foeOrder[0] === 2 &&
      foeOrder.slice(1).includes(2) &&
      foeOrder.slice(1).every((group, at, rest) => at === 0 || rest[at - 1] <= group),
    `The Pokémon that just fainted on the field stays first; after it come alive, fainted, then not revealed: ${foeOrder.join('')}`,
  );
  await flip(cancel);
  check(
    (await cancel.locator('#opponent-roster').isVisible()) &&
      (await cancel.evaluate(() => document.activeElement.id)) === 'opponent-3',
    `With no opponent on the field, flipping to their side lands on the Pokémon that just fainted: ${await cancel.evaluate(() => document.activeElement.id)}`,
  );
  await flip(cancel);
  await cancel.locator('#switch-2').focus();
  check(
    (await cancel.locator('#matchup-own').isVisible()) &&
      (await cancel.locator('#matchup-foe').isVisible()) &&
      (await cancel.locator('#matchup-own .matchup-names span').first().innerText()) === 'Palossand' &&
      /^\d+$/.test(await cancel.locator('#matchup-own .stat-box strong').first().innerText()) &&
      (await cancel.locator('#matchup-foe .stat-box strong').first().innerText()) === '—',
    'Side panels stay while the opponent picks a replacement, keeping my columns',
  );
  // You switch mid-turn and the opponent's U-turn makes the server send a wait request: the locked move row shows the
  // Pokémon that is active now, not the one whose request came last.
  // Sends a request with the named Pokémon active: a wait request, or a move request when moves are given.
  const requestWithActive = (name, rqid, moves) =>
    settled(
      cancel,
      async ([name, rqid, moves]) => {
        const {demoRequest} = await import('/src/demo.mjs');
        const team = demoRequest.side.pokemon.map(p => ({...p, active: p.ident === `p1: ${name}`}));
        const request = moves
          ? {rqid, active: [{moves}], side: {...demoRequest.side, pokemon: team}}
          : {wait: true, rqid, side: {...demoRequest.side, pokemon: team}};
        window.testSocket.onmessage({data: `>battle-gen9randombattle-12345\n|request|${JSON.stringify(request)}`});
      },
      [name, rqid, moves],
    );
  const moveRow = () =>
    cancel.evaluate(() =>
      [...document.querySelectorAll('#choices .moves > button[id^="move-"]')]
        .map(el => `${el.querySelector('strong').textContent}:${el.querySelector('small span:last-child').textContent}`)
        .join('|'),
    );
  await requestWithActive('Amoonguss', 5);
  await cancel.waitForTimeout(300);
  await pad(cancel, 4);
  check(
    (await moveRow()) === 'Spore:— / — PP|Giga Drain:— / — PP|Sludge Bomb:— / — PP|Foul Play:— / — PP' &&
      (await cancel.evaluate(() => document.activeElement.id)) === 'move-1',
    `A Pokémon that switched in mid-turn shows its own moves while waiting, PP unknown, and the top left bumper lands on its first move: ${await moveRow()}`,
  );
  // While the server has sent a wait request, a benched Pokémon's previewed moves look locked like the active one's.
  const benchLook = () =>
    cancel.evaluate(() => {
      const row = document.querySelector('#choices .moves'),
        preview = row.querySelector('.move-preview:not(.unknown-move)'),
        box = row.getBoundingClientRect();
      return {
        waiting: document.querySelector('#choices').dataset.waiting,
        bench: row.dataset.bench,
        background: preview && getComputedStyle(preview).backgroundColor,
        name: preview && getComputedStyle(preview.querySelector('strong')).color,
        rowSize: `${box.width}x${box.height}`,
      };
    });
  await cancel.locator('#switch-1').focus();
  const benchWaiting = await benchLook();
  const lockedLook = await cancel.evaluate(() => {
    const row = document.querySelector('#choices .moves');
    row.dataset.preview = 'false';
    const locked = row.querySelector('button[id^="move-"]');
    const look = {
      background: getComputedStyle(locked).backgroundColor,
      name: getComputedStyle(locked.querySelector('strong')).color,
    };
    row.dataset.preview = 'true';
    return look;
  });
  check(
    benchWaiting.waiting === 'true' &&
      benchWaiting.bench === 'true' &&
      benchWaiting.background === 'rgb(211, 216, 221)' &&
      benchWaiting.background === lockedLook.background &&
      benchWaiting.name === lockedLook.name,
    `During a wait request a benched Pokémon's moves look locked, the same as the active Pokémon's: ${JSON.stringify(benchWaiting)} / ${JSON.stringify(lockedLook)}`,
  );
  await pad(cancel, 4);
  // Amoonguss gets a move request, then Grumpig switches back in mid-turn: Grumpig's moves come from its own earlier request.
  await requestWithActive(
    'Amoonguss',
    6,
    [
      ['Spore', 'spore', 16],
      ['Giga Drain', 'gigadrain', 16],
      ['Sludge Bomb', 'sludgebomb', 16],
      ['Foul Play', 'foulplay', 24],
    ].map(([move, id, maxpp]) => ({move, id, pp: maxpp - 1, maxpp})),
  );
  await cancel.waitForTimeout(300);
  await cancel.locator('#switch-1').focus();
  const benchChoosing = await benchLook();
  check(
    benchChoosing.waiting === 'false' &&
      benchChoosing.bench === 'true' &&
      benchChoosing.background !== 'rgb(211, 216, 221)' &&
      benchChoosing.rowSize === benchWaiting.rowSize,
    `With a move request a benched Pokémon's moves keep their usual preview look, and the move row keeps its size: ${JSON.stringify(benchChoosing)}`,
  );
  await pad(cancel, 4);
  await requestWithActive('Grumpig', 7);
  await cancel.waitForTimeout(300);
  check(
    (await moveRow()) === 'Nasty Plot:32 / 32 PP|Shadow Ball:24 / 24 PP|Dazzling Gleam:16 / 16 PP|Psyshock:16 / 16 PP',
    `A Pokémon that had a move request earlier shows its moves with PP from that request: ${await moveRow()}`,
  );
  await settled(cancel, async () => {
    const {demoRequest} = await import('/src/demo.mjs');
    const team = demoRequest.side.pokemon.map(p => ({...p, active: p.ident === 'p1: Palossand'}));
    window.testSocket.onmessage({
      data: `>battle-gen9randombattle-12345\n|request|${JSON.stringify({...demoRequest, rqid: 3, side: {...demoRequest.side, pokemon: [team[1], team[0], ...team.slice(2)]}})}`,
    });
    window.testSocket.onmessage({
      data: '>battle-gen9randombattle-12345\n|switch|p2a: Raichu|Raichu, L88, M|100/100\n|turn|22',
    });
  });
  await cancel.waitForFunction(
    () => document.querySelector('#matchup-foe .matchup-names span:first-child')?.textContent === 'Raichu',
    null,
    {timeout: 15000},
  );
  await cancel.locator('#switch-1').focus();
  await cancel.keyboard.press('i');
  check(
    (await cancel.locator('#modal-title').innerText()).includes('Grumpig'),
    'R3 on the first roster slot still opens the lead',
  );
  await cancel.keyboard.press('i');
  await cancel.locator('#switch-1').click();
  check(
    (await cancel.locator('#test-commands').innerText()).includes('/choose switch 2|3'),
    'Switching to the displayed lead sends its current server index',
  );
  await cancel.keyboard.press('Escape');
  await cancel.keyboard.press('Tab');
  check(
    (await cancel.locator('#modal-title').innerText()) === 'Menu' && (await cancel.locator('#replay').count()) === 0,
    'Keyboard H opens the menu; no replay controls while the battle runs',
  );
  await cancel.keyboard.press('Escape');
  await cancel.keyboard.press('c');
  const openedOn = await cancel.locator('#modal-title').innerText();
  // The empty Turn 22 heading comes from the switch sent above. Nothing else is queued here, so Turn 22 stays empty
  // for the next three checks however fast the battle animation runs. (Before v1.31.1 a move was sent here first;
  // its line landed under Turn 22 whenever the animation outran the checks, which failed CI.)
  await cancel.waitForFunction(() =>
    [...document.querySelectorAll('#hidden-log h2')].some(el => el.textContent === 'Turn 22'),
  );
  check(
    (await cancel.locator('#modal-title').innerText()) === openedOn &&
      (await cancel.evaluate(() => document.querySelector('#modal').dataset.view)) === 'chat',
    `A new turn arriving keeps the chat on ${openedOn}`,
  );
  const shownTurn = () => cancel.locator('#modal-title').innerText();
  await pad(cancel, 13);
  check(
    (await shownTurn()) === 'Battle start',
    `Down from ${openedOn}, the newest turn with lines, skips the empty Turn 22 and wraps to Battle start: ${await shownTurn()}`,
  );
  await pad(cancel, 12);
  check((await shownTurn()) === openedOn, `Up from Battle start wraps back to ${openedOn}: ${await shownTurn()}`);
  await cancel.evaluate(() =>
    window.testSocket.onmessage({
      data: '>battle-gen9randombattle-12345\n|move|p2a: Raichu|Thunderbolt|p1a: Palossand\n|turn|18',
    }),
  );
  await cancel.evaluate(() =>
    window.testSocket.onmessage({data: '>battle-gen9randombattle-12345\n|move|p2a: Raichu|Thunderbolt|p1a: Palossand'}),
  );
  // Wait for Turn 22's own first line, not for any line: later turns' lines arrive after it.
  await cancel.waitForFunction(() => {
    const heading = [...document.querySelectorAll('#hidden-log h2')].find(el => el.textContent === 'Turn 22');
    return !!heading?.nextElementSibling && heading.nextElementSibling.tagName !== 'H2';
  });
  check(
    (await shownTurn()) === openedOn,
    `Lines arriving while the chat is open keep it on ${openedOn}: ${await shownTurn()}`,
  );
  await pad(cancel, 13);
  check((await shownTurn()) === 'Turn 22', `Once the current turn gets a line, Down reaches it: ${await shownTurn()}`);
  await cancel.keyboard.press('c');
  await cancel.evaluate(() =>
    window.testSocket.onmessage({
      data: '>battle-gen9randombattle-12345\n|switch|p2a: Ninetales|Ninetales-Alola, L78|100/100\n|turn|19',
    }),
  );
  await cancel.waitForFunction(() =>
    [...document.querySelectorAll('#opponent-roster .mon-name')].some(el => el.textContent === 'Ninetales'),
  );
  check(
    (await cancel.locator('#opponent-roster .form-tag').innerText()) === 'ALOLA' &&
      (await cancel.locator('#matchup-foe .matchup-names .form-tag').count()) === 1,
    'Regional forms show the species with a region tag on the roster and the side panel',
  );
  const alolaIcon = await cancel.evaluate(() =>
    [...document.querySelectorAll('#opponent-roster button')]
      .find(button => button.querySelector('.mon-name')?.textContent === 'Ninetales')
      .querySelector('.picon')
      .getAttribute('style'),
  );
  check(
    alolaIcon.includes('-200px -2880px'),
    `A regional form's roster icon is its own (Ninetales-Alola is icon 1157), not the base species': ${alolaIcon}`,
  );
  check(
    (await cancel.locator('#opponent-roster button:has(.form-tag) .roster-ability').innerText()) === 'Snow Warning' &&
      (await cancel.locator('#opponent-roster button:has(.form-tag) .roster-item.inferred').count()) === 1,
    'Opponent roster shows the ability and item every remaining set agrees on, marked inferred',
  );
  // v1.52.0 (Martin, 2026-12-03). A Pokémon has four moves, so once four are known no other move is listed as possible. Their
  // Ninetales-Alola always has Aurora Veil, Blizzard and Moonblast; its fourth move is Encore, Freeze-Dry or Nasty Plot.
  // His Vileplume had four moves out and still listed Leech Seed with a ❓, because its role's sets allow it.
  await cancel.keyboard.press('2');
  const ninetalesId = await cancel.evaluate(
    () =>
      [...document.querySelectorAll('#opponent-roster button')].find(
        button => button.querySelector('.mon-name')?.textContent === 'Ninetales',
      ).id,
  );
  await cancel.locator(`#${ninetalesId}`).focus();
  await cancel.keyboard.press('i');
  await cancel.waitForSelector('.role-group');
  const moveSections = () =>
    cancel.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll('.role-group')].map(group => [
          group.dataset.section,
          [...group.querySelectorAll('.compact-move[data-move]')]
            .map(move => `${move.dataset.move}${move.dataset.candidate === 'true' ? '?' : ''}`)
            .join(),
        ]),
      ),
    );
  const beforeFourth = await moveSections();
  check(
    beforeFourth.always === 'auroraveil,blizzard,moonblast' &&
      beforeFourth.could === 'encore?,freezedry?,nastyplot?' &&
      (await cancel.locator('#modal-title').innerText()).includes('❓ 2 possible roles'),
    `With three moves known, their Ninetales lists them under "Always has" and its three possible fourth moves under "Could have": ${JSON.stringify(beforeFourth)}`,
  );
  await cancel.keyboard.press('i');
  await cancel.waitForFunction(
    id =>
      document.querySelector('#choices .moves').dataset.owner === id &&
      document.querySelectorAll('#choices .moves .move-preview').length === 4,
    ninetalesId,
  );
  // v1.52.1: the move buttons follow the battle while the cursor stays on their Pokémon. The field learns of Encore when its
  // animation plays, which is after your own move's animation here, as in a real turn: the turn's lines arrive together, and the
  // screen has already been drawn for them by then. CI run #266 failed here on v1.52.0: the side panel listed Encore with ✅ while
  // the move buttons still showed "Aurora Veil, Blizzard, Moonblast, Encore ❓ +2▶" until the cursor moved.
  await cancel.locator('#preview-move-2').focus();
  await cancel.evaluate(() =>
    window.testSocket.onmessage({
      data: '>battle-gen9randombattle-12345\n|move|p1a: Palossand|Earth Power|p2a: Ninetales|[miss]\n|move|p2a: Ninetales|Encore|p1a: Palossand|[miss]',
    }),
  );
  await cancel.waitForFunction(() => document.querySelector('#matchup-foe').textContent.includes('Encore✅'), null, {
    timeout: 30000,
  });
  const fullRow = await cancel.evaluate(() => ({
    moves: [...document.querySelectorAll('#choices .moves .move-preview strong')]
      .map(strong => strong.textContent)
      .join(),
    candidates: document.querySelectorAll('#choices .moves .move-preview[data-candidate]').length,
    more: document.querySelectorAll('#choices .moves .more-mark').length,
    focus: document.activeElement.id,
    panel: [...document.querySelectorAll('#matchup-foe .move-line')].map(line => line.textContent.trim()).join(' / '),
  }));
  check(
    fullRow.moves === 'Encore,Aurora Veil,Blizzard,Moonblast' &&
      fullRow.candidates === 0 &&
      fullRow.more === 0 &&
      fullRow.panel.includes('✅') &&
      !fullRow.panel.includes('❓'),
    `With four moves known, the move buttons along the bottom show those four with no ❓ and no count of further moves, and their side panel has no ❓ row: ${JSON.stringify(fullRow)}`,
  );
  check(
    fullRow.focus === 'preview-move-2',
    `The move buttons were drawn again under the cursor, which stayed on the second button: ${fullRow.focus}`,
  );
  await cancel.locator(`#${ninetalesId}`).focus();
  await cancel.keyboard.press('i');
  await cancel.waitForFunction(
    () => document.querySelector('dialog[open] #modal-title')?.textContent.includes('✅ Fast Support'),
    null,
    {timeout: 30000},
  );
  const afterFourth = await moveSections();
  check(
    afterFourth.always === 'encore,auroraveil,blizzard,moonblast' &&
      afterFourth.could === '' &&
      (await cancel.locator('#info-content .compact-move[data-candidate="true"]').count()) === 0 &&
      !(await fit(cancel)).length &&
      (await cancel.locator('#info-content .role-group[data-section="could"] .no-moves').innerText()) === 'None' &&
      (await cancel.locator('.inspection-footer').innerText()).includes('Page 1 / 2'),
    `Once Encore is seen, four moves are known: the page lists those four, and "Could have" keeps its heading and reads None, though the role's sets also allow Nasty Plot; the ability is still page 2: ${JSON.stringify(afterFourth)}`,
  );
  await cancel.keyboard.press('i');
  await cancel.waitForFunction(
    id =>
      document.querySelector('#choices .moves').dataset.owner === id &&
      document.querySelectorAll('#choices .moves .move-preview').length === 4,
    ninetalesId,
  );
  // v1.52.0 (Martin, 2026-12-03): a move page shows PP as PP remaining over full PP, like 15/20, and never "base PP". Their PP is
  // counted from the uses the battle has shown: Encore has 8 PP in full and was used once.
  const ppShown = page =>
    page.evaluate(
      () =>
        [...document.querySelectorAll('#info-content .info-facts > div')]
          .find(fact => fact.querySelector('dt').textContent.includes('PP'))
          ?.querySelector('dd').textContent || '',
    );
  await cancel.locator('#preview-move-1').focus();
  await cancel.keyboard.press('i');
  await cancel.waitForFunction(() => document.querySelector('dialog[open] #modal-title')?.textContent === 'Encore');
  const encorePP = await ppShown(cancel);
  await cancel.keyboard.press('ArrowRight');
  await cancel.waitForFunction(
    () => document.querySelector('dialog[open] #modal-title')?.textContent === 'Aurora Veil',
  );
  const veilPP = await ppShown(cancel);
  check(
    encorePP === '7/8' && veilPP === '32/32' && !/base PP/.test(await cancel.locator('#info-content').innerText()),
    `Their move's page counts its PP down from full: Encore, used once, reads ${encorePP}; Aurora Veil, not used yet, reads ${veilPP}`,
  );
  await cancel.keyboard.press('i');
  await cancel.keyboard.press('1');
  await cancel.waitForFunction(() => /^move-\d$/.test(document.activeElement.id));
  const ownButtonPP = await cancel.evaluate(
    () => document.activeElement.querySelector('small span:last-child').textContent,
  );
  await cancel.keyboard.press('i');
  await cancel.waitForSelector('dialog[open] .move-detail-layout');
  const ownPagePP = await ppShown(cancel);
  check(
    /^\d+\/\d+$/.test(ownPagePP) &&
      (!/^\d/.test(ownButtonPP) || ownPagePP === ownButtonPP.replace(' PP', '').replace(/ /g, '')),
    `Your own move's page reads PP remaining over full PP, the numbers on its move button when the button has them: ${ownPagePP} (button: ${ownButtonPP})`,
  );
  await cancel.keyboard.press('i');
  await cancel.keyboard.press('Tab');
  await cancel.keyboard.press('Escape');
  check(await cancel.locator('#tera').isVisible(), 'Tera shows during the battle');
  const fieldBattle = await cancel.locator('#arena-wrap').boundingBox();
  const duringBattle = engineName === 'chromium' ? await tune() : null;
  await cancel.evaluate(() => window.testSocket.onmessage({data: '>battle-gen9randombattle-12345\n|win|Opponent'}));
  await cancel.waitForSelector('.replay-row #replay');
  // v1.54.0 (Martin, 2026-12-05): after a battle the Start menu shows "Rematch Name" where Forfeit stood during the battle, alone in the
  // middle of the second row. One press challenges that player in the format of the battle that just ended and closes the menu; the
  // field then shows "Waiting for Name". While the challenge waits, Rematch is off and the second button cancels the challenge.
  await cancel.keyboard.press('Space');
  await cancel.waitForSelector('#rematch');
  const rematchMenu = await cancel.evaluate(() => {
    const box = id => document.getElementById(id).getBoundingClientRect();
    return {
      buttons: [...document.querySelectorAll('.start-grid > button')].map(button => button.textContent).join(','),
      on: !document.getElementById('rematch').disabled,
      focus: document.activeElement.id,
      forfeit: !!document.getElementById('forfeit'),
      under: box('rematch').top > box('primary').bottom && Math.abs(box('rematch').left - box('challenge').left) < 1,
    };
  });
  check(
    rematchMenu.buttons === 'Find Battle,Challenge User,Format: Random Battle,Rematch Offline preview' &&
      rematchMenu.on &&
      rematchMenu.focus === 'primary' &&
      !rematchMenu.forfeit &&
      rematchMenu.under &&
      (await startLayout(cancel)),
    `After a battle the Start menu shows "Rematch" and their name where Forfeit stood, alone in the middle of the second row, and opens on Find Battle: ${JSON.stringify(rematchMenu)}`,
  );
  await cancel.locator('#rematch').click();
  const sentByRematch = async () => (await cancel.locator('#test-commands').innerText()).split('\n').filter(Boolean);
  check(
    (await sentByRematch()).slice(-2).join(' ') === '|/utm null |/challenge Offline preview, gen9randombattle' &&
      (await cancel.locator('dialog[open]').count()) === 0,
    `Rematch challenges the player of the battle that just ended, in that battle's format, and closes the menu: ${(await sentByRematch()).slice(-2).join(' ')}`,
  );
  await cancel.evaluate(() =>
    window.testSocket.onmessage({
      data: '|pm| mepc36363636| Offline preview|/challenge gen9randombattle|gen9randombattle|||',
    }),
  );
  await cancel.waitForFunction(() => !document.querySelector('#challenge-overlay').hidden);
  check(
    (await cancel.locator('#challenge-status').innerText()) === 'Waiting for Offline preview' &&
      (await cancel.evaluate(() => JSON.parse(localStorage.getItem('ps-mve-recent-users'))[0])) === 'Offline preview',
    'Once the server confirms the rematch, the field shows "Waiting for" and their name, and the name is on top of the recent users',
  );
  await cancel.keyboard.press('Space');
  await cancel.waitForSelector('#rematch');
  check(
    (await cancel.locator('#rematch').isDisabled()) &&
      (await cancel.locator('#challenge').innerText()) === 'Cancel challenge',
    'While the rematch waits for its answer, Rematch is off and the second button reads Cancel challenge',
  );
  await cancel.locator('#challenge').click();
  check(
    (await sentByRematch()).at(-1) === '|/cancelchallenge Offline preview',
    'Cancel challenge takes the rematch back',
  );
  await cancel.evaluate(() => window.testSocket.onmessage({data: '|pm| mepc36363636| Offline preview|/challenge'}));
  await cancel.waitForFunction(() => document.querySelector('#challenge-overlay').hidden);
  // A lost battle counts once; the count and the peak Elo sit behind the Select menu.
  await cancel.evaluate(() =>
    window.testSocket.onmessage({
      data: ">battle-gen9randombattle-12345\n|raw|Opponent's rating: 1700 &rarr; <strong>1720</strong><br />(+20 for winning)\n|raw|mepc36363636's rating: 1432 &rarr; <strong>1412</strong><br />(-20 for losing)",
    }),
  );
  await cancel.keyboard.press('Tab');
  await cancel.locator('#stats').click();
  // Since last reset is the second column; the peak Elo is the third box of the first row.
  const recordShown = async () =>
    [
      ...(await cancel.locator('.stats-columns > div:nth-child(2) dd').allInnerTexts()),
      await cancel.locator('#modal .info-facts').first().locator('dd').nth(2).innerText(),
    ].join('|');
  check(
    (await cancel.locator('#modal-title').innerText()) === 'Ladder stats' &&
      /^0\|1\|\d+$/.test(await recordShown()) &&
      Number((await recordShown()).split('|')[2]) >= 1432 &&
      (await cancel.evaluate(() => document.activeElement.id)) === 'stats-format' &&
      (await cancel.locator('#refresh-rating').count()) === 0 &&
      (await cancel.locator('#modal .stats-columns button').allInnerTexts()).join('|') === 'Reset session',
    `Ladder stats shows the lost battle since the last reset and the peak Elo, with the cursor on the Format button and no Refresh button: ${await recordShown()}`,
  );
  // The heading over those wins and losses names the time they count from; the view ends with the last 10 results.
  const sinceHeading = () => cancel.locator('#record-since').innerText();
  const recentShown = () =>
    cancel.evaluate(() => {
      const row = document.querySelector('#recent-results'),
        box = row.getBoundingClientRect();
      return {
        letters: [...row.children].map(el => `${el.textContent}:${getComputedStyle(el).color}`).join('|'),
        last:
          row.nextElementSibling === document.querySelector('#modal-body').lastElementChild &&
          row.nextElementSibling.matches('.format-grid') &&
          !!row.nextElementSibling.querySelector('#stats-format'),
        height: box.height,
      };
    });
  const sinceBefore = await sinceHeading(),
    recentBefore = await recentShown();
  check(
    /^Since (1[0-2]|[1-9]):[0-5]\d (AM|PM) on (1[0-2]|[1-9])\/([1-9]|[12]\d|3[01])$/.test(sinceBefore),
    `The wins and losses heading names when they started counting: ${sinceBefore}`,
  );
  check(
    recentBefore.letters === 'L:rgb(197, 30, 38)' && recentBefore.last,
    `The lost battle is a red L in the row of results, and the Format button is the last thing in Ladder stats, right under that row: ${JSON.stringify(recentBefore)}`,
  );
  check(!(await fit(cancel)).length, `Ladder stats with a result row fits: ${await fit(cancel)}`);
  // Reset is the last cell of the row of all-time and since-reset wins and losses, as tall as the boxes beside it.
  const resetCell = await cancel.evaluate(() => {
    const cells = [...document.querySelectorAll('.stats-columns .info-facts > div')].map(cell =>
        cell.getBoundingClientRect(),
      ),
      button = document.querySelector('#reset-record').getBoundingClientRect(),
      body = document.querySelector('#modal-body').getBoundingClientRect();
    return {
      cells: cells.length,
      sameRow: cells.every(cell => Math.abs(cell.top - button.top) <= 1 && Math.abs(cell.bottom - button.bottom) <= 1),
      last: cells.every(cell => cell.right <= button.left),
      inside: button.right <= body.right + 0.5,
      actions: document.querySelectorAll('#modal-body .modal-actions').length,
    };
  });
  check(
    resetCell.cells === 4 && resetCell.sameRow && resetCell.last && resetCell.inside && resetCell.actions === 0,
    `The Reset button is the last cell of the row of the four win and loss counts: ${JSON.stringify(resetCell)}`,
  );
  await cancel.locator('#reset-record').focus();
  await cancel.keyboard.press('Enter');
  check(
    (await cancel.evaluate(() => document.activeElement.id)) === 'reset-record' &&
      /^0\|0\|\d+$/.test(await recordShown()),
    `Reset clears the wins and losses and keeps the peak Elo: ${await recordShown()}`,
  );
  const recentAfter = await recentShown();
  check(
    recentAfter.letters === '' &&
      recentAfter.last &&
      recentAfter.height === recentBefore.height &&
      /^Since (1[0-2]|[1-9]):[0-5]\d (AM|PM) on /.test(await sinceHeading()),
    `Reset clears the last results row, the row keeps its height, and the heading still names a time: ${JSON.stringify(recentAfter)} / ${await sinceHeading()}`,
  );
  // Ten results fill the row oldest to newest, wins green. The view reads the record when it opens, so the ten
  // results are stored and the view is opened again from the menu. Reset then empties the row at the same height.
  await cancel.evaluate(() => {
    const record = JSON.parse(localStorage.getItem('ps-mve-record'));
    localStorage.setItem(
      'ps-mve-record',
      JSON.stringify({...record, wins: 6, losses: 4, recent: 'WWWLLWWWLL'.split('')}),
    );
  });
  await cancel.keyboard.press('Escape');
  await cancel.locator('#stats').click();
  await cancel.waitForFunction(() => document.querySelector('#recent-results')?.textContent === 'WWWLLWWWLL');
  const rowFull = await cancel.evaluate(() => ({
    height: document.querySelector('#recent-results').getBoundingClientRect().height,
    text: document.querySelector('#recent-results').textContent,
    win: getComputedStyle(document.querySelector('#recent-results [data-result="W"]')).color,
    wide: document.querySelector('#modal-body').scrollWidth > document.querySelector('#modal-body').clientWidth + 2,
  }));
  await cancel.locator('#reset-record').focus();
  await cancel.keyboard.press('Enter');
  const rowEmpty = await cancel.evaluate(() => ({
    height: document.querySelector('#recent-results').getBoundingClientRect().height,
    text: document.querySelector('#recent-results').textContent,
    stored: JSON.parse(localStorage.getItem('ps-mve-record')).recent.length,
  }));
  check(
    rowFull.text === 'WWWLLWWWLL' &&
      rowFull.win === 'rgb(31, 138, 76)' &&
      !rowFull.wide &&
      rowFull.height === recentBefore.height,
    `Ten results read oldest to newest with green wins: ${JSON.stringify(rowFull)}`,
  );
  check(
    rowEmpty.text === '' &&
      rowEmpty.stored === 0 &&
      rowEmpty.height === rowFull.height &&
      /^0\|0\|\d+$/.test(await recordShown()),
    `Reset clears ten results with the wins and losses, and the row keeps its height when empty: ${JSON.stringify(rowEmpty)} / ${await recordShown()}`,
  );
  await cancel.keyboard.press('Escape');
  await cancel.keyboard.press('Escape');
  check((await cancel.locator('dialog[open]').count()) === 0, 'B closes Ladder stats');
  check(
    (await cancel.locator('#tera').isVisible()) && (await cancel.locator('#tera').isDisabled()),
    'Tera keeps its move-row cell after the battle, disabled',
  );
  if (engineName === 'chromium')
    check(
      duringBattle.playing && duringBattle.starts[0] === 0 && !(await tune()).playing,
      `Music plays during the battle from its beginning and stops when the battle ends: ${JSON.stringify(duringBattle)}`,
    );
  check(
    (await cancel
      .locator(
        '.replay-row #replay, .replay-row #first-turn, .replay-row #prev-turn, .replay-row #play, .replay-row #next-turn, .replay-row #end-turn, .replay-row #open-replay',
      )
      .count()) === 7 &&
      (await cancel.locator('.replay-row > button').last().innerText()) === '🔗 Open replay' &&
      (await cancel.locator('#upload-replay, #download-replay, #rematch, #main-menu').count()) === 0 &&
      (await cancel.locator('#replay').innerText()) === '🔁 Replay battle',
    'After the battle a replay row holds Replay battle, First turn, Prev turn, Play, Next turn, Last turn and, at the very end, Open replay',
  );
  check(
    await cancel.evaluate(() => {
      const replay = document.querySelector('.replay-row').getBoundingClientRect(),
        moves = document.querySelector('#choices .moves').getBoundingClientRect();
      const own = [...document.querySelectorAll('#choices .moves > button[id^="move-"]')];
      return (
        replay.bottom <= moves.top &&
        own.length === 4 &&
        own.every(button => !button.disabled && button.dataset.locked === 'true')
      );
    }),
    'After the battle the replay row sits above the move slots, which keep the four own moves, locked',
  );
  check(
    (await cancel.locator('#test-commands').innerText()).includes('|/savereplay'),
    'The replay is saved automatically when the battle ends',
  );
  // R3 opens a move's page whenever the move is on screen: a locked own move, and a fainted Pokémon's move.
  const lockedMove = await cancel.locator('#move-2 strong').innerText();
  // The cursor may sit on a bench Pokémon here, whose preview hides the own moves; flipping to the opponent row and back returns to them.
  await pad(cancel, 5);
  await pad(cancel, 4);
  await cancel.locator('#move-2').focus();
  await cancel.keyboard.press('i');
  check(
    (await cancel.locator('dialog[data-view=move][open]').count()) === 1 &&
      (await cancel.locator('#modal-title').innerText()) === lockedMove,
    `R3 on a locked own move opens that move: ${lockedMove}`,
  );
  await cancel.keyboard.press('i');
  await cancel.locator('#roster button[data-fainted="true"]').first().focus();
  await cancel.keyboard.press('ArrowUp');
  const faintedMove = await cancel.evaluate(() => document.activeElement.querySelector('strong')?.textContent || '');
  await cancel.keyboard.press('i');
  check(
    /^preview-move-\d$/.test(
      await cancel.evaluate(
        () => document.querySelector('#choices .move-preview:focus, #choices .move-preview')?.id || '',
      ),
    ) &&
      faintedMove !== '' &&
      (await cancel.locator('dialog[data-view=move][open]').count()) === 1 &&
      (await cancel.locator('#modal-title').innerText()) === faintedMove,
    `R3 on a fainted Pokémon's move opens that move: ${faintedMove}`,
  );
  await cancel.keyboard.press('i');
  await cancel.locator('#move-1').focus();
  const fieldEnded = await cancel.locator('#arena-wrap').boundingBox();
  await flip(cancel);
  await cancel.waitForTimeout(150);
  const fieldFoe = await cancel.locator('#arena-wrap').boundingBox(),
    foeSlots = await cancel.locator('.move-preview').count();
  await flip(cancel);
  await cancel.waitForTimeout(150);
  const fieldOwn = await cancel.locator('#arena-wrap').boundingBox();
  check(
    foeSlots === 4 && fieldFoe.height === fieldEnded.height && fieldOwn.height === fieldEnded.height,
    `After the battle flipping teams shows the foe's four move slots and keeps the field size: ${fieldEnded.height}, ${fieldFoe.height}, ${fieldOwn.height}`,
  );
  // Palossand in slot 2 is the active Pokémon by now, so pick a slot that is on the bench.
  await cancel.locator('#roster button[data-active="false"]').first().focus();
  await cancel.waitForTimeout(100);
  check(
    (await cancel.locator('.move-preview').count()) === 4 &&
      (await cancel.locator('.replay-row > button').count()) === 7,
    'After the battle the cursor on a benched Pokémon previews its moves below the replay row',
  );
  const replayCells = () =>
    cancel.evaluate(() =>
      [...document.querySelectorAll('.replay-row > button')]
        .map(button => Math.round(button.getBoundingClientRect().width))
        .join(),
    );
  const cellsBefore = await replayCells();
  check(
    await cancel.locator('.replay-row #open-replay').isDisabled(),
    'Open replay in the replay row is disabled until the upload finishes',
  );
  await cancel.evaluate(() =>
    window.testSocket.onmessage({
      data: '|popup|html <p>Your replay has been uploaded! It\'s available at:</p><p> <a href="https://replay.pokemonshowdown.com/gen9randombattle-2711033563">https://replay.pokemonshowdown.com/gen9randombattle-2711033563</a>',
    }),
  );
  await cancel.waitForTimeout(100);
  check(
    (await cancel.locator('.arena-top').isHidden()) &&
      !(await cancel.locator('#notice').innerText()).includes('replay'),
    'The upload popup never shows as a banner',
  );
  check(
    (await cancel.locator('.replay-row #open-replay').isEnabled()) && (await replayCells()) === cellsBefore,
    `Open replay enables once the server reports the upload, and no replay button changes width: ${cellsBefore}`,
  );
  await cancel.locator('#end-turn').focus();
  await cancel.keyboard.press('ArrowRight');
  check(
    (await cancel.evaluate(() => document.activeElement.id)) === 'open-replay',
    'Right from Last turn lands on Open replay',
  );
  await cancel.keyboard.press('Tab');
  check(
    (await cancel.locator('#modal #open-replay').count()) === 0,
    'The Select menu has no Open replay button after the battle either',
  );
  await cancel.keyboard.press('Escape');
  await cancel.locator('#first-turn').click();
  const earliestTurn = async () =>
    cancel.evaluate(() => ({
      shown: document.querySelector('#arena .turn')?.innerText,
      first: document.querySelector('#hidden-log h2')?.textContent,
      play: !!document.querySelector('#arena .playbutton'),
    }));
  check(
    await earliestTurn().then(t => !t.play && t.shown === t.first),
    `First turn shows the earliest turn, not the pre-battle Play overlay: ${JSON.stringify(await earliestTurn())}`,
  );
  await cancel.locator('#prev-turn').click();
  check(await earliestTurn().then(t => !t.play && t.shown === t.first), 'Prev turn never goes before the first turn');
  // Both rosters show the replay's current point, not the final result. One string per slot: name, A for on the field, F for fainted, HP bar percent.
  const rosters = () =>
    cancel.evaluate(() =>
      Object.fromEntries(
        [
          ['own', '#roster'],
          ['foe', '#opponent-roster'],
        ].map(([side, id]) => [
          side,
          [...document.querySelectorAll(`${id} button`)].map(
            button =>
              `${button.querySelector('.mon-name')?.textContent || ''}:${button.dataset.active === 'true' ? 'A' : ''}${button.dataset.fainted === 'true' ? 'F' : ''}:${Math.round(parseFloat(button.querySelector('.team-hp span')?.style.width)) || 0}`,
          ),
        ]),
      ),
    );
  await cancel.waitForTimeout(600); // the rosters refresh every 250 ms after a seek
  const paused = await rosters();
  check(
    paused.own[0] === 'Grumpig:A:100' && paused.own[1] === 'Palossand::36',
    `Paused at the first turn, your roster shows who was on the field then, at the HP it had then: ${paused.own}`,
  );
  check(
    paused.foe[0] === 'Landorus:A:31' &&
      paused.foe[1] === 'Rotom-Wash::34' &&
      paused.foe.includes('Corviknight:F:0') &&
      paused.foe.includes('Raichu::100'),
    `Paused at the first turn, the foe roster shows that turn's field and HP, and a Pokémon that only comes in later is already there at full HP: ${paused.foe}`,
  );
  // v1.50.0: during a replay everything the whole battle showed about their Pokémon is known from the first turn: the moves their
  // Raichu used later are on its move buttons, with the marks of a live battle. The side panels work during a replay too.
  const pausedAt = (await earliestTurn()).shown;
  await cancel.keyboard.press('2');
  await cancel.locator('#opponent-4').focus();
  await cancel.waitForFunction(
    () =>
      document.querySelector('#choices .moves').dataset.owner === 'opponent-4' &&
      document.querySelectorAll('#choices .moves .move-preview').length === 4,
  );
  const replayKnown = await cancel.evaluate(() => ({
    seen: [...document.querySelectorAll('#choices .moves .move-preview[data-seen="true"] strong')].map(
      strong => strong.textContent,
    ),
    role: document.querySelector('#matchup-foe .matchup-role').textContent,
    panel: document.querySelectorAll('#matchup-foe .move-line').length,
    ownRows: document.querySelectorAll('#matchup-own .move-line').length,
    foeName: document.querySelector('#matchup-foe .matchup-names span')?.textContent || '',
    turn: document.querySelector('#arena .turn')?.innerText,
  }));
  check(
    replayKnown.seen.includes('Tera Blast') &&
      replayKnown.seen.includes('Thunderbolt') &&
      replayKnown.turn === pausedAt &&
      replayKnown.panel >= 2 &&
      replayKnown.role !== '' &&
      replayKnown.foeName === 'Raichu' &&
      replayKnown.ownRows >= 1,
    `Paused at the first turn of the replay, their Raichu is on the roster, its move buttons already show the moves it used later, and both side panels are filled in: ${JSON.stringify(replayKnown)}`,
  );
  await cancel.keyboard.press('1');
  const pausedTurn = (await earliestTurn()).shown;
  const beforePlay = engineName === 'chromium' ? await tune() : null;
  await cancel.locator('#play').click();
  await cancel.waitForFunction(
    turn => {
      const shown = document.querySelector('#arena .turn')?.innerText;
      return shown && shown !== turn;
    },
    pausedTurn,
    {timeout: 60000},
  );
  check(
    (await earliestTurn()).shown !== pausedTurn,
    `Play continues the replay from the paused turn: ${pausedTurn} then ${(await earliestTurn()).shown}`,
  );
  if (engineName === 'chromium') {
    const played = await tune();
    check(
      !beforePlay.playing &&
        played.playing &&
        played.starts.length === beforePlay.starts.length + 1 &&
        played.starts.at(-1) === 0,
      `Turn buttons alone start no music; Play begins the replay with the tune from its beginning: ${JSON.stringify(played)}`,
    );
    await cancel.locator('#prev-turn').click();
    await cancel.waitForTimeout(400);
    await cancel.locator('#next-turn').click();
    await cancel.waitForTimeout(400);
    const stepped = await tune();
    check(
      stepped.playing && stepped.starts.length === played.starts.length,
      `Prev turn and Next turn leave the replay music playing, untouched: ${JSON.stringify(stepped)}`,
    );
    await cancel.locator('#play').click();
    await cancel.waitForTimeout(200);
    check(
      (await tune()).starts.length === played.starts.length,
      'Play during a running replay does not restart the tune',
    );
  }
  await cancel.locator('#end-turn').click();
  if (engineName === 'chromium') {
    await cancel.waitForFunction(() => !window.tuneLog.playing, null, {timeout: 15000});
    check(!(await tune()).playing, 'The replay music stops when the replay reaches the last turn');
    const before = await tune();
    await cancel.locator('#replay').click();
    await cancel.waitForFunction(count => window.tuneLog.starts.length > count, before.starts.length, {timeout: 15000});
    const replayed = await tune();
    check(
      replayed.playing && replayed.starts.at(-1) === 0,
      `Replay battle starts the same tune from its beginning: ${JSON.stringify(replayed)}`,
    );
    await cancel.locator('#end-turn').click();
    await cancel.waitForFunction(() => !window.tuneLog.playing, null, {timeout: 15000});
  }
  const finished = await rosters();
  check(
    finished.own[0] === 'Palossand:A:36' &&
      finished.own[1] === 'Grumpig::51' &&
      finished.foe[0] === 'Ninetales:A:100' &&
      finished.foe[4] === 'Rotom-Wash:F:0',
    `At the last turn both rosters show the final result again: ${finished.own} / ${finished.foe}`,
  );
  await cancel.locator('#next-turn').click();
  await cancel.locator('#end-turn').click();
  check((await cancel.locator('.replay-row #first-turn').count()) === 1, 'Next turn and Last turn seek without error');
  // v1.52.0: the PP on a move page follows the replay. At the last turn their Raichu's Thunderbolt has lost what it used; paused at
  // the first turn, before Raichu came in, it is full.
  const raichuThunderbolt = async () => {
    await cancel.keyboard.press('2');
    await cancel.locator('#opponent-4').focus();
    await cancel.waitForFunction(
      () =>
        document.querySelector('#choices .moves').dataset.owner === 'opponent-4' &&
        document.querySelectorAll('#choices .moves .move-preview').length === 4,
    );
    const id = await cancel.evaluate(
      () =>
        [...document.querySelectorAll('#choices .moves .move-preview')].find(
          button => button.querySelector('strong')?.textContent === 'Thunderbolt',
        )?.id,
    );
    await cancel.locator(`#${id}`).focus();
    await cancel.keyboard.press('i');
    await cancel.waitForFunction(
      () => document.querySelector('dialog[open] #modal-title')?.textContent === 'Thunderbolt',
    );
    const pp = await ppShown(cancel);
    await cancel.keyboard.press('i');
    await cancel.keyboard.press('1');
    return pp;
  };
  const ppAtEnd = await raichuThunderbolt();
  await cancel.locator('#first-turn').click();
  await cancel.waitForTimeout(600);
  const ppAtStart = await raichuThunderbolt();
  check(
    /^\d+\/24$/.test(ppAtEnd) && Number(ppAtEnd.split('/')[0]) < 24 && ppAtStart === '24/24',
    `During a replay a move's PP is what it was at that point: their Raichu's Thunderbolt reads ${ppAtStart} at the first turn and ${ppAtEnd} at the last`,
  );
  // v1.52.0 (Martin, 2026-12-03): the chat opens on the turn the replay is showing, with everything that happened in that turn,
  // and never moves by itself. The log on the page only reaches the replay's turn, so the chat reads the whole battle's log.
  const replayTurn = () => cancel.evaluate(() => document.querySelector('#arena .turn')?.innerText || '');
  const logCount = () => cancel.evaluate(() => document.querySelectorAll('#hidden-log .inner > *').length);
  const pageHeadings = () =>
    cancel.evaluate(() => [...document.querySelectorAll('#hidden-log h2')].map(heading => heading.textContent));
  const firstTurn = await replayTurn(),
    pausedLog = await logCount();
  await cancel.keyboard.press('c');
  const chatAtFirst = {title: await shownTurn(), lines: await cancel.locator('#chat-turn > :not(p.small)').count()};
  check(
    chatAtFirst.title === firstTurn && chatAtFirst.lines >= 1,
    `Paused on the replay's first turn, the chat opens on that turn and shows what happened in it: replay on ${firstTurn}, chat on ${chatAtFirst.title} with ${chatAtFirst.lines} lines`,
  );
  await pad(cancel, 13);
  const chatNext = await shownTurn();
  check(
    chatNext !== firstTurn &&
      /^Turn \d+$/.test(chatNext) &&
      !(await pageHeadings()).includes(chatNext) &&
      (await cancel.locator('#chat-turn > :not(p.small)').count()) >= 1 &&
      (await replayTurn()) === firstTurn,
    `Down in the chat reaches the turns after the replay's turn, read from the whole battle's log; the replay stays where it is: chat on ${chatNext}, replay on ${await replayTurn()}`,
  );
  await pad(cancel, 12);
  check((await shownTurn()) === firstTurn, `Up returns to the replay's turn: ${await shownTurn()}`);
  await cancel.keyboard.press('c');
  await cancel.waitForTimeout(1500);
  check(
    (await cancel.locator('dialog[open]').count()) === 0 &&
      (await logCount()) === pausedLog &&
      (await replayTurn()) === firstTurn,
    'A replay that was paused when the chat opened is still paused after the chat closes',
  );
  await cancel.locator('#next-turn').click();
  await cancel.waitForTimeout(600);
  const secondTurn = await replayTurn();
  await cancel.keyboard.press('c');
  check(
    secondTurn !== firstTurn && (await shownTurn()) === secondTurn,
    `After Next turn the chat opens on the replay's new turn: replay on ${secondTurn}, chat on ${await shownTurn()}`,
  );
  await cancel.keyboard.press('c');
  // A replay that is running is heldReplay while the chat is open and carries on when the chat closes.
  const beforeRun = await logCount();
  await cancel.locator('#play').click();
  await cancel.waitForFunction(count => document.querySelectorAll('#hidden-log .inner > *').length > count, beforeRun, {
    timeout: 60000,
  });
  await cancel.keyboard.press('c');
  await cancel.waitForTimeout(300);
  const heldReplay = {log: await logCount(), turn: await replayTurn(), chat: await shownTurn()};
  await cancel.waitForTimeout(4000);
  check(
    heldReplay.chat === heldReplay.turn &&
      (await logCount()) === heldReplay.log &&
      (await replayTurn()) === heldReplay.turn &&
      (await shownTurn()) === heldReplay.chat,
    `Opening the chat holds a running replay: for four seconds nothing more plays, and the chat stays on ${heldReplay.chat}, the replay's turn`,
  );
  await cancel.keyboard.press('c');
  const resumed = await cancel
    .waitForFunction(count => document.querySelectorAll('#hidden-log .inner > *').length > count, heldReplay.log, {
      timeout: 60000,
    })
    .then(
      () => true,
      () => false,
    );
  check(
    resumed && (await cancel.locator('dialog[open]').count()) === 0,
    'Closing the chat lets the held replay carry on from where it stopped',
  );
  await cancel.locator('#end-turn').click();
  if (engineName === 'chromium') await cancel.waitForFunction(() => !window.tuneLog.playing, null, {timeout: 15000});
  check(
    (await cancel.locator('.replay-row > button').allInnerTexts()).every((t, i) =>
      t.trim().startsWith(['🔁', '⏮️', '◀️', '⏯️', '▶️', '⏭️', '🔗'][i]),
    ),
    'Replay controls lead with their emojis',
  );
  // Leave the finished battle with the cursor on a benched Pokémon (slot 3, also benched in the next battle), which previews it.
  // The next battle must not start on that slot or its preview.
  await cancel.locator('#switch-3').focus();
  const previewedBefore = await cancel.evaluate(() => [
    document.querySelector('#choices .moves').dataset.preview,
    document.querySelectorAll('.move-preview').length,
  ]);
  await cancel.keyboard.press('Space');
  const fieldBefore = await cancel.locator('#arena-wrap').boundingBox();
  await cancel.locator('#primary').click();
  await cancel.waitForFunction(() => !document.querySelector('#search-overlay').hidden);
  await cancel.waitForTimeout(400); // let the renderer's resize settle before measuring
  const fieldAfter = await cancel.locator('#arena-wrap').boundingBox();
  // Searching leaves the finished battle, so the replay row goes and the field returns to its size during a battle.
  check(
    (await cancel.locator('#search-overlay').isVisible()) &&
      (await cancel.locator('.replay-row').count()) === 0 &&
      fieldAfter.height === fieldBattle.height &&
      fieldAfter.width === fieldBefore.width,
    `Searching after a battle shows an overlay on the field, which returns to its battle size: ${fieldBattle.height}, ${fieldBefore.height}, ${fieldAfter.height}`,
  );
  const battleTunes = tunes.length,
    firstTune = tunes.at(-1);
  await settled(cancel, async () => {
    const {demoRequest} = await import('/src/demo.mjs');
    window.testSocket.onmessage({
      data: '>battle-gen9randombattle-67890\n|init|battle\n|title|mepc36363636 vs. Opponent',
    });
    window.testSocket.onmessage({
      data: `>battle-gen9randombattle-67890\n|request|${JSON.stringify({...demoRequest, rqid: 9})}`,
    });
  });
  await cancel.waitForFunction(
    () => document.querySelector('#arena-wrap').dataset.room.includes('67890') && document.querySelector('#move-1'),
  );
  const nextBattle = await cancel.evaluate(() => ({
    preview: document.querySelector('#choices .moves').dataset.preview,
    previews: document.querySelectorAll('.move-preview').length,
    moves: [...document.querySelectorAll('#choices .moves > button[id^="move-"]')]
      .filter(button => button.offsetParent)
      .map(button => button.querySelector('strong').textContent),
    panel: document.querySelector('#matchup-own .matchup-names span')?.textContent,
    cursor: document.activeElement.id,
  }));
  check(
    previewedBefore[0] === 'true' &&
      previewedBefore[1] === 4 &&
      nextBattle.preview === 'false' &&
      nextBattle.previews === 0 &&
      nextBattle.moves.join(',') === 'Nasty Plot,Shadow Ball,Dazzling Gleam,Psyshock' &&
      nextBattle.panel === 'Grumpig' &&
      nextBattle.cursor === 'move-1',
    `A new battle starts with the cursor on the active Pokémon's first move, not on the slot or preview left from the last battle: ${JSON.stringify(nextBattle)}`,
  );
  // Audio unlock from Playwright key presses is only known to work in Chromium.
  if (engineName === 'chromium') {
    for (let wait = 0; wait < 50 && tunes.length === battleTunes; wait++) await cancel.waitForTimeout(100);
    // A missing file is asked for again on each key press, so count distinct tunes, not requests.
    const distinct = [...new Set(tunes.slice(0, battleTunes))];
    check(
      distinct.length === 1 && tunes.length > battleTunes && tunes.at(-1) !== firstTune,
      `One tune per battle, and the next battle loads a different one: ${distinct} then ${tunes.slice(battleTunes)}`,
    );
  }
  await cancel.close();

  // Audio implementation is unchanged; keep its existing Chromium regression.
  if (engineName === 'chromium') {
    // VGC doubles (v1.40.0). The server is simulated with messages a real Showdown server sent (test/doubles-fixture.json).
    {
      const doubles = await openPage({viewport: {width: 1180, height: 820}});
      await gamepad(doubles);
      const doublesErrors = [];
      doubles.on('pageerror', error => doublesErrors.push(String(error)));
      await doubles.route('**/users/mepc36363636.json', route =>
        route.fulfill({
          json: {
            userid: 'mepc36363636',
            ratings: {
              gen9randombattle: {elo: 1375.16, gxe: 54.5, w: 228, l: 244},
              gen9championsvgc2026regmc: {elo: 1288.4, gxe: 61.2, w: 31, l: 22},
            },
          },
        }),
      );
      // Where the shared parts of the battle screen sit: the field, the move row and its cells, and the team row.
      const places = () =>
        doubles.evaluate(() =>
          Object.fromEntries(
            [
              '#arena-wrap',
              '#choices .moves',
              '#choices .team-row:not([hidden])',
              '#app-version',
              '#tera',
              '#choices .moves > :nth-child(1)',
              '#choices .moves > :nth-child(4)',
            ].map(selector => {
              const box = document.querySelector(selector)?.getBoundingClientRect();
              return [
                selector,
                box ? [box.x, box.y, box.width, box.height].map(value => Math.round(value)).join(',') : 'missing',
              ];
            }),
          ),
        );
      // The team row's buttons, each as "x,y,width,height".
      const teamCells = () =>
        doubles.evaluate(() =>
          [...document.querySelectorAll('#choices .team-row:not([hidden]) .team > button')].map(button => {
            const box = button.getBoundingClientRect();
            return [box.x, box.y, box.width, box.height].map(value => Math.round(value)).join(',');
          }),
        );
      const timerPlace = () =>
        doubles.evaluate(() => {
          const box = document.querySelector('#battle-timer').getBoundingClientRect();
          return [Math.round(box.x), Math.round(box.bottom), Math.round(box.height)].join(',');
        });
      const sent = () =>
        doubles.evaluate(() => document.querySelector('#test-commands').textContent.trim().split('\n'));
      const row = () =>
        doubles.evaluate(() => ({
          step: document.querySelector('#choices .moves')?.dataset.step,
          focus: document.activeElement?.id,
          cells: [...document.querySelectorAll('#choices .moves > button')].map(
            button =>
              `${button.id}${button.disabled ? '(off)' : ''}${button.hidden ? '(hidden)' : ''}:${button.querySelector('strong')?.textContent || button.textContent.trim()}`,
          ),
          own: [...document.querySelectorAll('#roster button:not(.start-cell)')].map(
            button =>
              `${button.querySelector('.mon-name')?.textContent}:${button.dataset.active === 'true' ? 'A' : ''}${button.dataset.fainted === 'true' ? 'F' : ''}${button.dataset.turn === 'true' ? 'T' : ''}${button.dataset.unavailable === 'false' ? 'u' : ''}${button.querySelector('.pick-badge')?.textContent || ''}`,
          ),
          targets: [...document.querySelectorAll('#targets .target-cell[data-cells]')]
            .map(button => `${button.id}:${button.querySelector('strong').textContent}`)
            .join(),
          foe: [...document.querySelectorAll('#opponent-roster button')].map(
            button => button.querySelector('.mon-name')?.textContent,
          ),
        }));
      const menu = () =>
        doubles.evaluate(() => ({
          title: document.querySelector('#modal-title').textContent,
          focus: document.activeElement?.id,
          top: [...document.querySelectorAll('#format, #vgc-team')]
            .map(button => `${button.textContent}${button.disabled ? '(off)' : ''}`)
            .join(),
          buttons: [...document.querySelectorAll('#primary, #challenge, #forfeit')]
            .map(button => `${button.textContent}${button.disabled ? '(off)' : ''}`)
            .join(),
        }));
      const press = async (...keys) => {
        for (const key of keys) await doubles.keyboard.press(key);
      };
      const stepIs = name =>
        doubles.waitForFunction(wanted => document.querySelector('#choices .moves')?.dataset.step === wanted, name);
      const startMenu = async () => {
        await press('Space');
        await doubles.waitForFunction(
          () =>
            document.querySelector('#modal').open && document.querySelector('#modal-title').textContent === 'Battle',
        );
      };
      // The two side panels: where each sits and how big it is.
      // What the two side panels say: the names over the columns, the six stat boxes, and each row of the list ("2x Ice", "🌀 Protect",
      // or for a move that hits several Pokémon "2x Inteleon"), with the row's colors and whether it is a row into your own partner.
      const PRESSED = 'rgb(95, 157, 240)',
        GREEN_CHIP = 'rgb(201, 237, 214)',
        RED_CHIP = 'rgb(243, 196, 196)',
        NO_CHIP = 'rgba(0, 0, 0, 0)';
      const panelSays = () =>
        doubles.evaluate(() =>
          Object.fromEntries(
            ['own', 'foe'].map(side => {
              const panel = document.querySelector(`#matchup-${side}`),
                lines = [...panel.querySelectorAll('.move-line')];
              return [
                side,
                {
                  names: [...panel.querySelectorAll('.matchup-names > span')].map(name => name.textContent).join('>'),
                  stats: [...panel.querySelectorAll('.stat-box strong')].map(box => box.textContent).join(),
                  rows: lines
                    .map(line =>
                      `${line.querySelector('.factor').textContent} ${line.querySelector('.type-label')?.alt || line.querySelector('.status-name')?.textContent || ''}`.trim(),
                    )
                    .join('|'),
                  chips: lines.map(line => getComputedStyle(line.querySelector('.factor')).backgroundColor).join('|'),
                  ally: lines.map(line => line.dataset.ally === 'true').join(),
                },
              ];
            }),
          ),
        );
      const panels = () =>
        doubles.evaluate(() =>
          ['#matchup-own', '#matchup-foe'].map(selector => {
            const node = document.querySelector(selector),
              box = node.getBoundingClientRect();
            return `${getComputedStyle(node).display}:${[box.x, box.y, box.width, box.height].map(value => Math.round(value)).join(',')}`;
          }),
        );
      await doubles.goto(`${base}/`);
      await doubles.waitForSelector('#move-1');
      const randomPlaces = await places(),
        randomTimer = await timerPlace(),
        randomCells = await teamCells(),
        randomPanels = await panels();
      await doubles.goto(`${base}/test/doubles.html?reject`);
      await doubles.waitForSelector('#switch-1');
      await press('Space');
      await doubles.locator('#primary').click();
      await doubles.waitForFunction(
        () =>
          document.querySelector('#modal').open && document.querySelector('#primary')?.textContent === 'Find Battle',
      );
      let shownMenu = await menu();
      check(
        shownMenu.top === 'Format: Random Battle' &&
          shownMenu.buttons === 'Find Battle,Challenge User' &&
          shownMenu.focus === 'primary' &&
          (await doubles.locator('#vgc-team').count()) === 0,
        `The Start menu has a Format button over Find Battle and Challenge User, no Forfeit outside a battle, and no team button in Random Battle: ${JSON.stringify(shownMenu)}`,
      );
      await doubles.locator('#format').click();
      await doubles.waitForSelector('#format-1');
      check(
        (await doubles.locator('#modal-title').innerText()) === 'Format' &&
          (await doubles.locator('#format-list button:not(.recent-empty)').allInnerTexts()).join() ===
            'Random Battle,VGC Reg M-C' &&
          (await doubles.locator('#format-list button').count()) === 10 &&
          (await doubles.evaluate(
            () =>
              document.activeElement.id === 'format-1' && document.querySelector('#format-1').dataset.chosen === 'true',
          )) &&
          !(await fit(doubles)).length,
        'A on Format opens the list of formats in ten fixed cells: Random Battle and the VGC regulation the server lists, with the cursor on the current one',
      );
      await press('ArrowDown', 'Enter');
      check(
        (await doubles.locator('#modal-title').innerText()) === 'Format' &&
          (await doubles.evaluate(
            () =>
              document.activeElement.id === 'format-2' &&
              document.querySelector('#format-2').dataset.chosen === 'true' &&
              document.querySelector('#format-1').dataset.chosen === 'false' &&
              localStorage.getItem('ps-mve-format') === 'vgc',
          )),
        'A marks a format and stays in the list',
      );
      await press('Escape');
      shownMenu = await menu();
      check(
        shownMenu.title === 'Battle' &&
          shownMenu.top === 'Format: VGC Reg M-C,Pick a team' &&
          shownMenu.buttons === 'Find Battle(off),Challenge User(off)',
        `B goes back to the Start menu, now for VGC: a Pick a team button, and Find Battle and Challenge User wait for a team: ${JSON.stringify(shownMenu)}`,
      );
      await doubles.locator('#vgc-team').click();
      await doubles.waitForSelector('#team-1');
      check(
        (await doubles.locator('#modal-title').innerText()) === 'VGC team' &&
          (await doubles.locator('#team-list button:not(.recent-empty) .team-title').allInnerTexts()).join('|') ===
            "Rilla & Starmie's team|old reg team" &&
          (await doubles.locator('#team-list button').count()) === 10 &&
          (await doubles.evaluate(() => document.activeElement.id)) === 'team-1' &&
          (await sent()).includes('|/join view-teams-all-mepc36363636-200') &&
          !(await fit(doubles)).length,
        "Pick a team lists the account's uploaded VGC teams, newest first, in ten fixed cells, with the cursor on the first",
      );
      await press('Enter');
      check(
        (await doubles.locator('#modal-title').innerText()) === 'VGC team' &&
          (await doubles.evaluate(
            () => document.activeElement.id === 'team-1' && document.querySelector('#team-1').dataset.chosen === 'true',
          )),
        'A marks a team and stays in the list',
      );
      await press('Escape');
      shownMenu = await menu();
      check(
        shownMenu.title === 'Battle' &&
          shownMenu.top === "Format: VGC Reg M-C,Rilla & Starmie's team" &&
          shownMenu.buttons === 'Find Battle,Challenge User' &&
          shownMenu.focus === 'primary',
        `B goes back to the Start menu, where the team's name sits in place of Pick a team and both buttons are live: ${JSON.stringify(shownMenu)}`,
      );
      await press('Enter');
      await doubles.waitForFunction(() => document.querySelector('#modal-title')?.textContent === 'Team not accepted');
      let commands = await sent();
      check(
        commands.at(-1) === '|/search gen9championsvgc2026regmc' &&
          /^\|\/utm Rillaboom\|\|MiracleSeed\|GrassySurge\|/.test(commands.at(-2)) &&
          commands.includes('|/join view-team-2097516') &&
          (await doubles.locator('.team-problems li').allInnerTexts()).join('|') ===
            'Starmie has more than 32 Stat Points in HP.|You are limited to 1 of each item by Item Clause.' &&
          (await doubles.locator('#search-overlay').isHidden()),
        "Find Battle in VGC reads the team from the account, sends it packed, and shows the server's reasons when the server rejects it",
      );
      await press('Escape');
      await startMenu();
      await doubles.locator('#primary').click();
      await stepIs('team');
      let shown = await row();
      // What team preview looks like: no move row, Start as the last cell of your team row, and team buttons with no color.
      const YELLOW = 'rgb(251, 238, 181)';
      const previewLook = () =>
        doubles.evaluate(() => {
          const start = document.querySelector('#preview-start');
          return {
            rowHidden: getComputedStyle(document.querySelector('#choices .moves')).visibility === 'hidden',
            start: `${start?.textContent}${start?.disabled ? '(off)' : ''}`,
            last: !!start && document.querySelector('#roster').lastElementChild === start,
            colors: [...document.querySelectorAll('.team-row:not([hidden]) .team > button')]
              .map(button => getComputedStyle(button).backgroundColor)
              .join('|'),
          };
        });
      const part = (cell, at) => Number(cell.split(',')[at]);
      let look = await previewLook();
      check(
        look.rowHidden &&
          look.start === 'Start(off)' &&
          look.last &&
          shown.own.join() === 'Rillaboom:u,Wyrdeer:u,Hawlucha:u,Feraligatr:u,Infernape:u,Starmie:u' &&
          shown.focus === 'switch-1' &&
          (await sent()).filter(line => line.endsWith('|/rejectopenteamsheets')).length === 1 &&
          (await sent()).filter(line => line.startsWith('|/join view-team-2097516')).length === 2,
        `Team preview draws no move row; your six sit in the team row with Start as its last cell, off until four are picked; open team sheets are declined once, and the team was read from the account again for this search: ${JSON.stringify(look)}`,
      );
      check(
        !look.colors.includes(YELLOW) && new Set(look.colors.split('|')).size === 1,
        `At team preview your team buttons and Start carry no color: ${look.colors}`,
      );
      let previewCells = await teamCells();
      check(
        JSON.stringify(await places()) === JSON.stringify(randomPlaces) &&
          (await timerPlace()) === randomTimer &&
          JSON.stringify(await panels()) === JSON.stringify(randomPanels) &&
          !(await fit(doubles)).length &&
          previewCells.length === 7 &&
          part(previewCells[0], 0) === part(randomCells[0], 0) &&
          Math.abs(
            part(previewCells[6], 0) + part(previewCells[6], 2) - part(randomCells[5], 0) - part(randomCells[5], 2),
          ) <= 1 &&
          previewCells.every(
            cell =>
              part(cell, 1) === part(randomCells[0], 1) &&
              part(cell, 3) === part(randomCells[0], 3) &&
              Math.abs(part(cell, 2) - part(previewCells[0], 2)) <= 1,
          ),
        `At team preview the field, both side panels, timer and version badge sit where a random battle has them, the hidden move row keeps its room, and the team row holds seven equal cells in the same band: ${previewCells.join(' ')}`,
      );
      await press('2');
      shown = await row();
      look = await previewLook();
      check(
        shown.foe.join() === 'Inteleon,Sandaconda,Farfetch’d,Rampardos,Malamar,Wyrdeer' &&
          shown.focus === 'opponent-1' &&
          !look.colors.includes(YELLOW),
        'The top right bumper shows their six Pokémon at team preview, with no color either',
      );
      await press(
        '1',
        'Enter',
        'ArrowRight',
        'ArrowRight',
        'ArrowRight',
        'ArrowRight',
        'ArrowRight',
        'Enter',
        'ArrowLeft',
        'ArrowLeft',
        'Enter',
      );
      await press('Escape');
      shown = await row();
      check(
        shown.own.join() === 'Rillaboom:u1,Wyrdeer:u,Hawlucha:u,Feraligatr:u,Infernape:u,Starmie:u2' &&
          shown.focus === 'switch-1' &&
          (await previewLook()).start === 'Start(off)',
        'Each pick numbers its team button; B takes the last pick back',
      );
      await press('ArrowRight', 'ArrowRight', 'ArrowRight', 'Enter', 'ArrowLeft', 'ArrowLeft', 'Enter');
      shown = await row();
      look = await previewLook();
      check(
        shown.own.join() === 'Rillaboom:u1,Wyrdeer:u4,Hawlucha:u,Feraligatr:u3,Infernape:u,Starmie:u2' &&
          look.start === 'Start' &&
          shown.focus === 'preview-start' &&
          JSON.stringify(await places()) === JSON.stringify(randomPlaces) &&
          JSON.stringify(await teamCells()) === JSON.stringify(previewCells),
        'The fourth pick enables Start and moves the cursor onto it, and nothing on the screen has moved',
      );
      await press('Enter');
      await stepIs('move');
      shown = await row();
      commands = await sent();
      // v1.54.0: their name is on the field in a VGC battle too, at the same place.
      check(
        await doubles.evaluate(() => {
          const name = document.querySelector('#foe-name');
          return !name.hidden && name.textContent === 'vs Opponent';
        }),
        'A VGC battle shows their name over the field as "vs Name"',
      );
      check(
        commands.includes('battle-gen9championsvgc2026regmc-12345|/choose team 1642|2') &&
          shown.cells.join() ===
            'move-1:Grassy Glide,move-2:Fake Out,move-3:Wood Hammer,move-4:U-turn,tera(off)(hidden):Mega' &&
          shown.focus === 'move-1' &&
          shown.own.join() === 'Rillaboom:AT,Starmie:A,Wyrdeer:u,Feraligatr:u' &&
          (await doubles.evaluate(() => getComputedStyle(document.querySelector('#tera')).visibility)) === 'hidden',
        "Start sends the four picks in order; the battle opens on the left Pokémon's moves with the cursor on the first, its team button marked as the one choosing, and no Mega button for a Pokémon without a Mega",
      );
      // The Pokémon that is choosing has the pressed look of a sent choice in a random battle; its partner keeps the green of a Pokémon on the field.
      const turnLook = await doubles.evaluate(() => {
        const [first, second] = document.querySelectorAll('#roster button'),
          css = getComputedStyle(first);
        return {
          choosing: css.backgroundColor,
          shadow: css.boxShadow,
          partner: getComputedStyle(second).backgroundColor,
          sameSize: first.offsetWidth === second.offsetWidth && first.offsetHeight === second.offsetHeight,
        };
      });
      check(
        turnLook.choosing === PRESSED &&
          /inset/.test(turnLook.shadow) &&
          turnLook.partner !== PRESSED &&
          turnLook.sameSize,
        `The team button of the Pokémon that is choosing has the pressed look, not a ring, and keeps its size: ${JSON.stringify(turnLook)}`,
      );
      const battlePlaces = JSON.stringify(await places());
      const panelText = await doubles.evaluate(() =>
        ['#matchup-own', '#matchup-foe']
          .map(selector => document.querySelector(selector).innerText.replace(/\s+/g, ' ').trim())
          .join(' | '),
      );
      check(
        JSON.stringify(await panels()) === JSON.stringify(randomPanels) &&
          !/Rillaboom|Starmie|Inteleon|Sandaconda|\d/.test(panelText) &&
          /Atk/.test(panelText),
        `In a doubles battle both side panels show at the size a random battle gives them, with no Pokémon and no numbers in them: ${panelText}`,
      );
      check(
        battlePlaces === JSON.stringify(randomPlaces) &&
          (await timerPlace()) === randomTimer &&
          (await doubles.locator('#app-version').innerText()) === appVersion,
        'In the battle the move row, the cell of the hidden Mega button, the team row, timer and version badge sit exactly where a random battle has them',
      );
      check(
        JSON.stringify(await teamCells()) === JSON.stringify(randomCells.slice(1, 5)) &&
          (await doubles.evaluate(
            () => getComputedStyle(document.querySelector('#roster button:nth-child(3)')).backgroundColor,
          )) === YELLOW,
        "Your four Pokémon sit in the middle four of the team row's six cells, each exactly where a random battle has a cell, and the bench is yellow again",
      );
      // Where the target buttons sit: their two Pokémon in a row on top, your two underneath, over the move row and the team row.
      const targetLook = () =>
        doubles.evaluate(() => {
          const box = id => {
            const rect = document.getElementById(id)?.getBoundingClientRect();
            return rect ? [rect.x, rect.y, rect.width, rect.height].map(value => Math.round(value)) : null;
          };
          const panel = document.querySelector('#choices').getBoundingClientRect();
          return {
            boxes: [1, 2, 3, 4].map(at => box(`target-${at}`)),
            inside: [...document.querySelectorAll('#targets .target-cell')].every(cell => {
              const rect = cell.getBoundingClientRect();
              return (
                rect.top >= panel.top - 1 &&
                rect.bottom <= panel.bottom + 1 &&
                rect.left >= panel.left &&
                rect.right <= panel.right
              );
            }),
            under: [...document.querySelectorAll('#choices .moves, #choices .team-row:not([hidden])')]
              .map(node => getComputedStyle(node).visibility)
              .join(),
          };
        });
      const sameBox = (one, other) => !!one && !!other && one.join() === other.join();
      // A move that hits several Pokémon has one button for them, so the cursor cannot name one. The left panel then lists every
      // Pokémon the move hits. The recorded battle has no such move, so the left Pokémon is handed two for this check and then
      // its own request back: Discharge (Electric, everyone next to the user) and Icy Wind (Ice, both of theirs).
      await settled(doubles, async () => {
        const fixture = await (await fetch('/test/doubles-fixture.json')).json(),
          room = 'battle-gen9championsvgc2026regmc-12345';
        const packet = fixture.battles['1']
          .flat()
          .filter(text => text.includes('|request|{') && !text.includes('"teamPreview":true'))[0];
        const request = JSON.parse(packet.slice(packet.indexOf('|request|') + 9).split('\n')[0]);
        window.keptRequest = JSON.stringify(request);
        request.rqid += 1000;
        request.active[0].moves[0] = {
          ...request.active[0].moves[0],
          move: 'Discharge',
          id: 'discharge',
          target: 'allAdjacent',
        };
        request.active[0].moves[1] = {
          ...request.active[0].moves[1],
          move: 'Icy Wind',
          id: 'icywind',
          target: 'allAdjacentFoes',
        };
        window.testSocket.onmessage({data: `>${room}\n|request|${JSON.stringify(request)}`});
      });
      await doubles.waitForFunction(() => document.querySelector('#move-1 strong')?.textContent === 'Discharge');
      await press('Enter');
      await stepIs('target');
      await doubles.waitForFunction(() => document.querySelectorAll('#matchup-own .move-line').length === 3);
      let said = await panelSays();
      check(
        said.own.names === 'Rillaboom>—' &&
          said.own.rows === '0x Sandaconda|2x Inteleon|2x Starmie' &&
          said.own.ally === 'false,false,true' &&
          said.own.chips === `${RED_CHIP}|${GREEN_CHIP}|${RED_CHIP}` &&
          said.foe.names === '—>—' &&
          said.foe.rows === '' &&
          /^\d+,—,\d+,—,\d+,—$/.test(said.own.stats) &&
          !/\d/.test(said.foe.stats) &&
          (await doubles.evaluate(() => !!document.querySelector('#target-user'))),
        `A move that hits everyone next to the user lists each Pokémon it hits in the left panel, with your partner's row colored the other way round, your own stats as numbers, theirs as dashes, and nothing in the right panel: ${JSON.stringify(said)}`,
      );
      await press('Escape', 'ArrowRight', 'Enter');
      await stepIs('target');
      await doubles.waitForFunction(() => document.querySelectorAll('#matchup-own .move-line').length === 2);
      said = await panelSays();
      check(
        said.own.rows === '2x Sandaconda|.5x Inteleon' &&
          said.own.ally === 'false,false' &&
          said.own.chips === `${GREEN_CHIP}|${RED_CHIP}` &&
          said.foe.rows === '',
        `A move that hits both of theirs lists those two and not your partner: ${JSON.stringify(said.own)}`,
      );
      await press('Escape');
      await doubles.evaluate(() =>
        window.testSocket.onmessage({data: `>battle-gen9championsvgc2026regmc-12345\n|request|${window.keptRequest}`}),
      );
      await doubles.waitForFunction(
        () =>
          document.querySelector('#move-1 strong')?.textContent === 'Grassy Glide' &&
          document.activeElement?.id === 'move-1',
      );
      said = await panelSays();
      check(
        said.own.names === '—>—' && said.own.rows === '' && !/\d/.test(said.own.stats + said.foe.stats),
        `Back among the moves both panels are empty again: ${JSON.stringify(said.own)}`,
      );
      await press('ArrowRight', 'Enter');
      shown = await row();
      let aim = await targetLook();
      const [topLeft, topRight, , bottomRight] = aim.boxes;
      check(
        shown.step === 'target' &&
          shown.targets === 'target-1:Sandaconda,target-2:Inteleon,target-4:Starmie' &&
          shown.focus === 'target-1' &&
          JSON.stringify(await places()) === battlePlaces &&
          aim.inside &&
          aim.under === 'hidden,hidden' &&
          topLeft[1] === topRight[1] &&
          topRight[0] > topLeft[0] + topLeft[2] &&
          bottomRight[0] === topRight[0] &&
          bottomRight[1] >= topRight[1] + topRight[3] &&
          topLeft[2] === topRight[2] &&
          topRight[2] === bottomRight[2] &&
          topLeft[3] === bottomRight[3],
        `Picking a move shows a button for each Pokémon it can hit and no other: their left and their right Pokémon in a row on top, your partner underneath on its own side, and no button for the user. The cursor starts on a foe, and nothing around the buttons moves: ${shown.targets} ${JSON.stringify(aim)}`,
      );
      await press('ArrowRight');
      const afterRight = await doubles.evaluate(() => document.activeElement.id);
      await press('ArrowDown');
      const afterDown = await doubles.evaluate(() => document.activeElement.id);
      await press('ArrowUp', 'ArrowLeft');
      check(
        afterRight === 'target-2' &&
          afterDown === 'target-4' &&
          (await doubles.evaluate(() => document.activeElement.id)) === 'target-1',
        'The d-pad moves between the target buttons as they are laid out, and never onto the hidden rows',
      );
      // The Pokémon that is choosing stands in its own place among the targets, with the pressed look, its name and the picked move.
      // It is not a target: no cursor reaches it (the d-pad check above went round it).
      const userCell = await doubles.evaluate(() => {
        const cell = document.querySelector('#target-user'),
          box = cell?.getBoundingClientRect(),
          partner = document.querySelector('#target-4').getBoundingClientRect(),
          foe = document.querySelector('#target-1').getBoundingClientRect();
        return cell
          ? {
              text: cell.innerText.replace(/\s+/g, ' ').trim(),
              off: cell.disabled && !cell.hasAttribute('data-nav'),
              background: getComputedStyle(cell).backgroundColor,
              opacity: getComputedStyle(cell).opacity,
              place:
                Math.round(box.x) === Math.round(foe.x) &&
                Math.round(box.y) === Math.round(partner.y) &&
                Math.round(box.width) === Math.round(partner.width) &&
                Math.round(box.height) === Math.round(partner.height),
            }
          : null;
      });
      check(
        userCell &&
          /^Rillaboom Using Fake Out$/i.test(userCell.text) &&
          userCell.off &&
          userCell.background === PRESSED &&
          userCell.opacity === '1' &&
          userCell.place,
        `Among the targets the Pokémon that is choosing has a pressed cell in its own place, under itself on the field, with its name and the picked move, and it cannot be selected: ${JSON.stringify(userCell)}`,
      );
      check(
        await doubles.evaluate(() => {
          const cells = [...document.querySelectorAll('#targets .target-cell[data-cells]')];
          return (
            cells.every(cell => !cell.hasAttribute('data-cue')) &&
            new Set(
              cells.map(
                cell =>
                  getComputedStyle(cell).borderTopColor +
                  getComputedStyle(cell).backgroundImage +
                  getComputedStyle(cell).boxShadow,
              ),
            ).size <= 2
          );
        }),
        'The target buttons are plain: none carries an effectiveness color',
      );
      // The side panels follow the cursor's target: Rillaboom's Fake Out into Sandaconda, then into Inteleon, then into its own partner.
      said = await panelSays();
      check(
        said.own.names === 'Rillaboom>Sandaconda' &&
          said.own.rows === '1x Normal' &&
          said.own.chips === NO_CHIP &&
          /^\d+,—,\d+,—,\d+,—$/.test(said.own.stats) &&
          said.foe.names === 'Sandaconda>Rillaboom' &&
          /^—,\d+,—,\d+,—,—$/.test(said.foe.stats) &&
          said.foe.rows === '',
        `With the cursor on one of their Pokémon the left panel shows your Pokémon's picked move into it, with your stats as numbers and theirs as dashes, and the right panel shows that Pokémon against yours, with no moves while it has used none: ${JSON.stringify(said)}`,
      );
      await press('ArrowRight');
      await doubles.waitForFunction(() =>
        document.querySelector('#matchup-own .matchup-names')?.textContent.includes('Inteleon'),
      );
      const onSecond = await panelSays();
      await press('ArrowDown');
      await doubles.waitForFunction(() =>
        document.querySelector('#matchup-own .matchup-names')?.textContent.includes('Starmie'),
      );
      const onPartner = await panelSays();
      await press('ArrowUp', 'ArrowLeft');
      await doubles.waitForFunction(() =>
        document.querySelector('#matchup-own .matchup-names')?.textContent.includes('Sandaconda'),
      );
      check(
        onSecond.own.names === 'Rillaboom>Inteleon' &&
          onSecond.foe.names === 'Inteleon>Rillaboom' &&
          onPartner.own.names === 'Rillaboom>Starmie' &&
          onPartner.own.rows === '1x Normal' &&
          onPartner.own.ally === 'true' &&
          /^\d+,\d+,\d+,\d+,\d+,—$/.test(onPartner.own.stats) &&
          onPartner.foe.names === '—>—' &&
          onPartner.foe.rows === '',
        `Moving the cursor to their other Pokémon flips both panels to it; on your own partner the left panel shows the move into your partner, with its real Def and SpD, and the right panel is empty: ${JSON.stringify([onSecond.own, onPartner])}`,
      );
      await press('i');
      await doubles.waitForFunction(() =>
        document.querySelector('dialog[open] #modal-title')?.textContent.startsWith('Sandaconda'),
      );
      check(
        (await panelSays()).own.names === 'Rillaboom>Sandaconda',
        "With the Pokémon's page open over the targets, the panels keep showing the target the cursor was on",
      );
      await press('Escape');
      await press('Enter');
      shown = await row();
      check(
        shown.step === 'move' &&
          shown.cells.join() === 'move-1:Zen Headbutt,move-2:Ice Spinner,move-3:Liquidation,move-4:Protect,tera:Mega' &&
          shown.own.join() === 'Rillaboom:A,Starmie:AT,Wyrdeer:u,Feraligatr:u' &&
          shown.focus === 'move-1' &&
          (await doubles.evaluate(() => document.querySelector('#tera').dataset.mega)) === 'ready' &&
          !shown.targets &&
          JSON.stringify(await places()) === battlePlaces,
        "Y on a target opens that Pokémon's page; picking the target brings the move row and the team row back for the right Pokémon, which has a Mega, so its Mega button shows and can be pressed",
      );
      await press('ArrowRight', 'ArrowRight', 'ArrowRight', 'i');
      await doubles.waitForFunction(
        () => document.querySelector('dialog[open] #modal-title')?.textContent === 'Protect',
      );
      const protectPP = await doubles.evaluate(
        () =>
          [...document.querySelectorAll('#info-content .info-facts > div')]
            .find(fact => fact.querySelector('dt').textContent.includes('PP'))
            ?.querySelector('dd').textContent,
      );
      check(
        /^\d+\/8$/.test(protectPP) && !/base PP/.test(await doubles.locator('#info-content').innerText()),
        `A move page in a VGC battle shows Pokémon Champions' numbers: Protect has 8 PP in full, not Gen 9's 16, as PP remaining over full PP: ${protectPP}`,
      );
      await press('Escape', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft');
      await press('ArrowLeft', 'Enter');
      check(
        (await doubles.evaluate(
          () =>
            document.activeElement.id === 'tera' &&
            document.querySelector('#tera').getAttribute('aria-pressed') === 'true',
        )) && JSON.stringify(await places()) === battlePlaces,
        'A on Mega switches it on and keeps the cursor there',
      );
      await press('ArrowRight', 'ArrowRight', 'Enter');
      await doubles.waitForFunction(() => document.querySelector('#matchup-own .move-line .type-label')?.alt === 'Ice');
      shown = await row();
      aim = await targetLook();
      check(
        shown.targets === 'target-1:Sandaconda,target-2:Inteleon,target-3:Rillaboom' &&
          shown.focus === 'target-1' &&
          sameBox(aim.boxes[0], topLeft) &&
          sameBox(aim.boxes[1], topRight) &&
          aim.boxes[2][0] === topLeft[0] &&
          aim.boxes[2][1] === bottomRight[1] &&
          (await doubles.evaluate(() => getComputedStyle(document.querySelector('#tera')).visibility)) === 'hidden',
        `From your right Pokémon the same places hold the same Pokémon: their two on top, and your left Pokémon underneath on the left. No Mega button shows among targets: ${shown.targets}`,
      );
      said = await panelSays();
      await press('ArrowRight');
      await doubles.waitForFunction(() =>
        document.querySelector('#matchup-own .matchup-names')?.textContent.includes('Inteleon'),
      );
      const iceSecond = await panelSays();
      await press('ArrowDown');
      await doubles.waitForFunction(() =>
        document.querySelector('#matchup-own .matchup-names')?.textContent.includes('Rillaboom'),
      );
      const icePartner = await panelSays();
      check(
        said.own.names === 'Starmie>Sandaconda' &&
          said.own.rows === '2x Ice' &&
          said.own.chips === GREEN_CHIP &&
          iceSecond.own.rows === '.5x Ice' &&
          iceSecond.own.chips === RED_CHIP &&
          icePartner.own.names === 'Starmie>Rillaboom' &&
          icePartner.own.rows === '2x Ice' &&
          icePartner.own.chips === RED_CHIP &&
          icePartner.own.ally === 'true' &&
          (await doubles.evaluate(() =>
            document.querySelector('#target-user')?.innerText.replace(/\s+/g, ' ').trim(),
          )) === 'Starmie Using Ice Spinner',
        `The side panel carries the move's effectiveness against the target under the cursor: Ice Spinner is 2x and green into Sandaconda, .5x and red into Inteleon, and 2x into your own partner Rillaboom is red: ${JSON.stringify([said.own, iceSecond.own, icePartner.own])}`,
      );
      // Pokémon Champions gives a few moves another type than Gen 9 has. No move in the recorded battle is one of them,
      // so Ice Spinner is made Electric by hand here: the side panel and the Pokémon's page must then treat it as Electric.
      await settled(doubles, async () => {
        const data = (await import('/src/champions-moves.json?import')).default;
        window.keptEntry = data.moves.icespinner;
        data.moves.icespinner = {...data.moves.icespinner, type: 'Electric'};
      });
      await press('Escape', 'ArrowRight', 'Enter');
      await doubles.waitForFunction(
        () => document.querySelector('#matchup-own .move-line .type-label')?.alt === 'Electric',
      );
      const changedFirst = (await panelSays()).own.rows;
      await press('ArrowRight');
      await doubles.waitForFunction(() =>
        document.querySelector('#matchup-own .matchup-names')?.textContent.includes('Inteleon'),
      );
      const changedCues = `${changedFirst},${(await panelSays()).own.rows}`;
      await press('Escape');
      await doubles.locator('#roster button', {hasText: 'Starmie'}).focus();
      await press('i');
      await doubles.waitForSelector('dialog[open] .compact-move');
      const changedPage = await doubles.evaluate(
        () => document.querySelector('.compact-move[data-move="icespinner"]')?.dataset.type,
      );
      await press('Escape');
      await settled(doubles, async () => {
        const data = (await import('/src/champions-moves.json?import')).default;
        if (window.keptEntry) data.moves.icespinner = window.keptEntry;
        else delete data.moves.icespinner;
      });
      check(
        changedCues === '0x Electric,2x Electric' && changedPage === 'Electric',
        `A move whose type the format changes is rated by that type in the side panel (Electric: 0x into the Ground type, 2x into the Water type) and colored by it on the Pokémon's page: ${changedCues} ${changedPage}`,
      );
      await press('1', 'ArrowRight', 'Enter');
      await doubles.waitForFunction(() => document.querySelector('#matchup-own .move-line .type-label')?.alt === 'Ice');
      await press('Escape');
      shown = await row();
      check(
        shown.step === 'move' &&
          shown.focus === 'move-1' &&
          shown.own[1] === 'Starmie:AT' &&
          (await doubles.locator('#tera').getAttribute('aria-pressed')) === 'true',
        "B on a target goes back to that Pokémon's moves and keeps Mega on",
      );
      await press('Escape');
      shown = await row();
      check(
        shown.step === 'move' && shown.cells[0] === 'move-1:Grassy Glide' && shown.own[0] === 'Rillaboom:AT',
        "B again goes back to the left Pokémon's moves",
      );
      await press(
        'Enter',
        'Enter',
        'ArrowLeft',
        'Enter',
        'ArrowRight',
        'ArrowRight',
        'ArrowRight',
        'ArrowRight',
        'Enter',
      );
      shown = await row();
      aim = await targetLook();
      check(
        shown.step === 'target' &&
          shown.targets === 'target-4:Starmie' &&
          shown.focus === 'target-4' &&
          sameBox(aim.boxes[3], bottomRight),
        "A move that needs no target is still confirmed: Protect shows one button, the user itself, in the user's place",
      );
      said = await panelSays();
      check(
        said.own.names === 'Starmie>—' &&
          said.own.rows === '🌀 Protect' &&
          said.foe.names === '—>—' &&
          (await doubles.evaluate(
            () =>
              !document.querySelector('#target-user') &&
              getComputedStyle(document.querySelector('#target-4')).backgroundColor,
          )) === PRESSED,
        `For a move the Pokémon uses on itself the left panel shows the move by its name, and the Pokémon's own button has the pressed look: ${JSON.stringify(said.own)}`,
      );
      await doubles.evaluate(() => {
        window.holdAnswer = true;
      });
      await press('Enter');
      await doubles.waitForFunction(() => document.querySelector('#choices').dataset.pending === 'true');
      shown = await row();
      commands = await sent();
      check(
        commands.at(-1) === 'battle-gen9championsvgc2026regmc-12345|/choose move 1 2, move 4 mega|4' &&
          shown.step === 'locked' &&
          (await doubles.locator('#move-1').getAttribute('data-chosen')) === 'true' &&
          JSON.stringify(await places()) === battlePlaces,
        "The last target sends one line for both Pokémon, with Mega; the row then shows the left Pokémon's moves locked with the sent one shaded",
      );
      await press('Escape');
      shown = await row();
      check(
        (await sent()).at(-1) === 'battle-gen9championsvgc2026regmc-12345|/undo |4' &&
          shown.step === 'move' &&
          shown.own[0] === 'Rillaboom:AT' &&
          shown.focus === 'move-1',
        'B takes a sent choice back and starts the turn again',
      );
      await doubles.evaluate(() => window.releaseAnswer());
      await doubles.waitForFunction(() => document.querySelector('#move-2')?.disabled);
      // Turn 2: the left Pokémon switches out through the team row.
      await press('ArrowDown', 'ArrowRight', 'ArrowRight');
      shown = await row();
      check(
        shown.step === 'preview' &&
          shown.cells.slice(0, 4).every(cell => cell.startsWith('preview-move-')) &&
          JSON.stringify(await places()) === battlePlaces,
        'The cursor on a bench Pokémon shows its moves in the move row, as in a random battle',
      );
      await press('Enter');
      shown = await row();
      check(
        shown.step === 'move' && shown.own[1].endsWith('AT') && shown.focus === 'move-1',
        'A on a bench Pokémon switches it in for the Pokémon that is choosing, and the right Pokémon chooses next',
      );
      // The recorded battle has no Mega Evolution, so the used and spent looks are put on the button by hand here; which
      // state a Pokémon is in is covered by the unit tests of megaState().
      const megaLook = await doubles.evaluate(() => {
        const mega = document.querySelector('#tera'),
          was = [mega.dataset.mega, mega.dataset.used];
        const read = (state, used) => {
          mega.dataset.mega = state;
          mega.dataset.used = used;
          const style = getComputedStyle(mega);
          return `${style.fontWeight},${getComputedStyle(mega.querySelector('.tera-type')).textDecorationLine}`;
        };
        const looks = [was[0], read('used', 'false'), read('spent', 'true')].join('|');
        [mega.dataset.mega, mega.dataset.used] = was;
        return looks;
      });
      check(
        megaLook === 'ready|800,none|500,line-through',
        `The Mega button's used state is bold and its spent state is struck through, as Tera's are: ${megaLook}`,
      );
      await press('Enter', 'Enter');
      commands = await sent();
      check(
        /\|\/choose switch [34], move 1 [12]\|6$/.test(commands.at(-1)),
        'A switch and a move go out together in one line',
      );
      // The rest of the battle: the first move and the first target each time, until the server names the winner.
      for (let turn = 0; turn < 12 && !(await doubles.locator('.replay-row').count()); turn++) {
        const before = (await sent()).length;
        await press('Enter', 'Enter', 'Enter', 'Enter');
        await doubles.waitForFunction(
          count =>
            document.querySelector('#test-commands').textContent.trim().split('\n').length > count ||
            document.querySelector('.replay-row'),
          before,
        );
      }
      await doubles.waitForSelector('.replay-row');
      check(
        (await doubles.locator('.replay-row button').count()) === 7 &&
          (await sent()).at(-1).endsWith('|/savereplay') &&
          (await doubles.evaluate(() => !localStorage.getItem('ps-mve-record'))) &&
          !doublesErrors.length &&
          (await doubles.evaluate(() => !document.querySelector('dialog[open] .error-entry'))),
        'The battle plays to its end with no error, saves its replay, and leaves the random battle wins and losses alone',
      );
      // Ladder stats: one view, one format at a time. It opens on the Start menu's format.
      await doubles.evaluate(() =>
        localStorage.setItem(
          'ps-mve-record:gen9championsvgc2026regmc',
          JSON.stringify({wins: 2, losses: 1, peak: 1301, counted: [], recent: ['W', 'W', 'L'], since: null}),
        ),
      );
      await press('Tab');
      await doubles.locator('#stats').click();
      await doubles.waitForFunction(() => /1288/.test(document.querySelector('#modal-body')?.textContent || ''));
      const statsText = () =>
        doubles.evaluate(() => ({
          format: document.querySelector('#stats-format').textContent,
          kicker: document.querySelector('.info-kicker').textContent,
          body: document.querySelector('#modal-body').textContent.replace(/\s+/g, ' '),
          recent: document.querySelector('#recent-results').textContent,
          focus: document.activeElement.id,
        }));
      let stats = await statsText();
      check(
        stats.format === 'Format: VGC Reg M-C' &&
          stats.kicker.startsWith('mepc36363636 · VGC Reg M-C') &&
          /Elo\s*1288/.test(stats.body) &&
          /Peak Elo\s*1301/.test(stats.body) &&
          /All time\s*Wins\s*31\s*Losses\s*22/.test(stats.body) &&
          stats.recent === 'WWL' &&
          stats.focus === 'stats-format' &&
          !(await fit(doubles)).length &&
          (await rowCentered(doubles, 'stats-format')),
        `Ladder stats opens on the Start menu's format, with the Format button in the middle of its row, and shows that format's rating, peak, wins, losses and last games: ${JSON.stringify({...stats, body: ''})}`,
      );
      await doubles.locator('#reset-record').click();
      stats = await statsText();
      check(
        stats.recent === '' &&
          (await doubles.evaluate(() => {
            const record = JSON.parse(localStorage.getItem('ps-mve-record:gen9championsvgc2026regmc'));
            return (
              record.wins === 0 && record.losses === 0 && record.peak === 1301 && !localStorage.getItem('ps-mve-record')
            );
          })),
        "Reset clears the shown format's wins, losses and last games, keeps its peak, and touches no other format",
      );
      await doubles.locator('#stats-format').click();
      await doubles.waitForSelector('#format-1');
      check(
        await doubles.evaluate(
          () =>
            document.activeElement.id === 'format-2' && document.querySelector('#format-2').dataset.chosen === 'true',
        ),
        'The Format button in Ladder stats opens the same list, with the cursor on the shown format',
      );
      await press('ArrowUp', 'Enter', 'Escape');
      await doubles.waitForFunction(() => /1375/.test(document.querySelector('#modal-body')?.textContent || ''));
      stats = await statsText();
      check(
        stats.format === 'Format: Random Battle' &&
          stats.kicker.startsWith('mepc36363636 · Gen 9 Random Battle') &&
          /All time\s*Wins\s*228\s*Losses\s*244/.test(stats.body) &&
          (await doubles.evaluate(() => localStorage.getItem('ps-mve-format'))) === 'vgc',
        "Picking Random Battle there and pressing B shows the random battle stats, and the Start menu's format stays VGC",
      );
      await press('Escape');
      check(
        (await doubles.locator('#modal-title').innerText()) === 'Menu',
        'B in Ladder stats returns to the Select menu',
      );
      await press('Escape');
      // Battle 2 starts from a challenge. First this account challenges a user in VGC, then it accepts one.
      await doubles.goto(`${base}/test/doubles.html?battle=2`);
      await doubles.waitForSelector('#switch-1');
      await press('Space');
      await doubles.locator('#primary').click();
      await doubles.waitForFunction(
        () =>
          document.querySelector('#modal').open && document.querySelector('#primary')?.textContent === 'Find Battle',
      );
      shownMenu = await menu();
      check(
        shownMenu.top === "Format: VGC Reg M-C,Rilla & Starmie's team" &&
          shownMenu.buttons === 'Find Battle,Challenge User',
        'The format and the team are remembered when the page loads again',
      );
      await doubles.locator('#challenge').click();
      check(
        (await doubles.locator('#modal-title').innerText()) === 'Challenge a user · VGC Reg M-C',
        'Challenge User in VGC opens the same view, named after the format',
      );
      await doubles.locator('#challenge-name').click();
      await doubles.keyboard.type('Rival');
      await press('Enter');
      await doubles.waitForFunction(() =>
        /\/challenge Rival/.test(document.querySelector('#test-commands').textContent),
      );
      commands = await sent();
      check(
        commands.at(-1) === '|/challenge Rival, gen9championsvgc2026regmc' &&
          /^\|\/utm Rillaboom\|\|/.test(commands.at(-2)) &&
          commands.at(-3) === '|/join view-team-2097516',
        'A VGC challenge reads the team from the account, sends it packed, and challenges in the VGC format',
      );
      await doubles.evaluate(() =>
        window.testSocket.onmessage({
          data: '|pm| mepc36363636| Rival|/challenge gen9championsvgc2026regmc|gen9championsvgc2026regmc|||',
        }),
      );
      await doubles.waitForFunction(() => !document.querySelector('#challenge-overlay').hidden);
      await startMenu();
      await doubles.locator('#challenge').click();
      check((await sent()).at(-1) === '|/cancelchallenge Rival', 'Cancel challenge takes the VGC challenge back');
      await doubles.evaluate(() => window.testSocket.onmessage({data: '|pm| mepc36363636| Rival|/challenge'}));
      await doubles.evaluate(() =>
        window.testSocket.onmessage({data: '|pm| Rival| mepc36363636|/challenge gen9ou|gen9ou|||'}),
      );
      check(
        await doubles.locator('#challenge-incoming').isHidden(),
        'A challenge in a format this app does not play is left unanswered',
      );
      await doubles.evaluate(() =>
        window.testSocket.onmessage({
          data: '|pm| Rival| mepc36363636|/challenge gen9championsvgc2026regmc|gen9championsvgc2026regmc|||',
        }),
      );
      await doubles.waitForFunction(() => !document.querySelector('#challenge-incoming').hidden);
      check(
        (await doubles.locator('#challenge-question').innerText()) === 'Rival challenges you · VGC Reg M-C' &&
          (await doubles.locator('.challenge-answers button').allInnerTexts()).join() === 'Accept,Decline' &&
          (await doubles.evaluate(() => document.activeElement.id)) === 'challenge-a',
        'An incoming VGC challenge names its format, with the cursor on Accept',
      );
      await press('Enter');
      await press('Enter');
      await stepIs('team');
      commands = await sent();
      check(
        commands.includes('|/accept Rival') &&
          /^\|\/utm Rillaboom\|\|/.test(commands[commands.indexOf('|/accept Rival') - 1]) &&
          commands[commands.indexOf('|/accept Rival') - 2] === '|/join view-team-2097516',
        'Accept and then Yes reads the team from the account, sends it packed, and accepts',
      );
      await press('Enter', 'ArrowRight', 'Enter', 'ArrowRight', 'Enter', 'ArrowRight', 'Enter', 'Enter');
      await stepIs('move');
      const room2 = 'battle-gen9championsvgc2026regmc-67890';
      check(
        (await sent()).includes(`${room2}|/choose team 1234|2`),
        'A format that sets no number brings the whole team',
      );
      // A forced switch: nothing in the move row can be pressed, and the bench can be.
      const forced = () =>
        doubles.evaluate(
          () =>
            !document.querySelector(
              '#choices .moves > button[id^="move-"]:not([data-locked="true"]), #targets .target-cell',
            ) && document.querySelectorAll('#roster button[data-unavailable="false"]').length > 0,
        );
      const marks = list => list.map(entry => entry.replace('F', '')).join(); // the faint itself shows once its animation has played
      for (let turn = 0; turn < 6 && !(await forced()); turn++) {
        const before = (await sent()).length;
        await press('Enter', 'Enter', 'Enter', 'Enter');
        await doubles.waitForFunction(
          count => document.querySelector('#test-commands').textContent.trim().split('\n').length > count,
          before,
        );
        await doubles.waitForTimeout(50);
      }
      shown = await row();
      check(
        marks(shown.own) === 'Pikachu:AT,Eevee:A,Bulbasaur:u,Charmander:u' && shown.focus === 'switch-3',
        'After a double faint the left slot is marked as the one choosing, the two bench Pokémon can be sent in, and the cursor waits on the first',
      );
      await press('Enter');
      shown = await row();
      check(
        marks(shown.own) === 'Pikachu:A,Eevee:AT,Bulbasaur:,Charmander:u' && shown.focus === 'switch-4',
        'The first replacement is taken; the mark moves to the right slot and the cursor to the next Pokémon that can be sent in',
      );
      await press('Enter');
      await stepIs('move');
      check((await sent()).includes(`${room2}|/choose switch 3, switch 4|10`), 'Both replacements go out in one line');
      for (let turn = 0; turn < 8 && !(await doubles.locator('.replay-row').count()); turn++) {
        const before = (await sent()).length;
        await press('Enter', 'Enter', 'Enter', 'Enter');
        await doubles.waitForFunction(
          count =>
            document.querySelector('#test-commands').textContent.trim().split('\n').length > count ||
            document.querySelector('.replay-row'),
          before,
        );
        await doubles.waitForTimeout(50);
      }
      await doubles.waitForSelector('.replay-row');
      commands = await sent();
      check(
        commands.some(line => /\|\/choose move 1 \d, pass\|1[46]$/.test(line)) &&
          !doublesErrors.length &&
          (await doubles.evaluate(() => !document.querySelector('dialog[open] .error-entry'))),
        'With one Pokémon left the other slot is passed, and the battle plays to its end with no error',
      );
      // The team list has pages of ten, and Y on a team shows its Pokémon. "?teams=23" gives the account 23 VGC teams.
      await doubles.goto(`${base}/test/doubles.html?teams=23`);
      await doubles.waitForSelector('#switch-1');
      await press('Space');
      await doubles.locator('#primary').click();
      await doubles.waitForFunction(
        () =>
          document.querySelector('#modal').open && document.querySelector('#primary')?.textContent === 'Find Battle',
      );
      await doubles.locator('#vgc-team').click();
      await doubles.waitForFunction(() => document.querySelector('#teams-status')?.textContent === 'Page 1 of 3');
      const teamList = () =>
        doubles.evaluate(() => ({
          title: document.querySelector('#modal-title').textContent,
          status: document.querySelector('#teams-status')?.textContent,
          focus: document.activeElement?.id,
          names: [...document.querySelectorAll('#team-list button')]
            .map(button => (button.disabled ? '' : button.querySelector('.team-title').textContent))
            .filter(Boolean)
            .join(),
          cells: document.querySelectorAll('#team-list button').length,
          chosen: document.querySelector('#team-list button[data-chosen="true"] .team-title')?.textContent || '',
          box: ['#modal', '#team-list']
            .map(selector => {
              const box = document.querySelector(selector).getBoundingClientRect();
              return [box.x, box.y, box.width, box.height].map(Math.round).join();
            })
            .join(' '),
        }));
      let listed = await teamList();
      const listBox = listed.box;
      check(
        listed.focus === 'team-1' &&
          listed.names ===
            "Rilla & Starmie's team,old reg team,Team 03,Team 04,Team 05,Team 06,Team 07,Team 08,Team 09,Team 10" &&
          (await sent()).includes('|/join view-teams-all-mepc36363636-200') &&
          !(await fit(doubles)).length,
        `With more than ten teams the list shows the first ten and says "Page 1 of 3": ${JSON.stringify(listed)}`,
      );
      await press('ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown');
      listed = await teamList();
      check(listed.focus === 'team-5' && listed.status === 'Page 1 of 3', 'The d-pad moves inside a page as before');
      await press('ArrowDown');
      listed = await teamList();
      check(
        listed.status === 'Page 2 of 3' &&
          listed.focus === 'team-1' &&
          listed.names === 'Team 11,Team 12,Team 13,Team 14,Team 15,Team 16,Team 17,Team 18,Team 19,Team 20' &&
          listed.cells === 10 &&
          listed.box === listBox,
        `Down on the last row shows the next ten, with the cursor on the first row of the same column, and nothing moves: ${JSON.stringify(listed)}`,
      );
      await press('ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown');
      listed = await teamList();
      check(
        listed.status === 'Page 3 of 3' &&
          listed.focus === 'team-1' &&
          listed.names === 'Team 21,Team 22,Team 23' &&
          listed.cells === 10 &&
          listed.box === listBox &&
          !(await fit(doubles)).length,
        'The last page keeps its ten cells, seven of them empty, and the cursor goes to the first team when its column is empty',
      );
      await press('ArrowDown', 'ArrowDown', 'ArrowDown');
      check((await teamList()).status === 'Page 3 of 3', 'Down on the last page turns no page');
      await doubles.locator('#team-1').focus();
      await press('ArrowUp');
      listed = await teamList();
      check(
        listed.status === 'Page 2 of 3' && listed.focus === 'team-5' && listed.box === listBox,
        'Up on the first row shows the ten before, with the cursor on the last row',
      );
      await press('ArrowUp', 'ArrowUp', 'ArrowUp', 'Enter');
      listed = await teamList();
      check(
        listed.focus === 'team-2' && listed.chosen === 'Team 12' && listed.status === 'Page 2 of 3',
        'A marks a team on a later page and stays there',
      );
      const commandsBefore = (await sent()).length;
      await press('i');
      await doubles.waitForSelector('.team-set strong');
      const detail = () =>
        doubles.evaluate(() => ({
          title: document.querySelector('#modal-title').textContent,
          status: document.querySelector('#team-detail-status').textContent,
          cells: document.querySelectorAll('#team-detail .team-set').length,
          first: document.querySelector('.team-set').innerText.replace(/\s*\n\s*/g, '|'),
          species: [...document.querySelectorAll('.team-set strong')].map(node => node.textContent).join(),
          types: [...document.querySelectorAll('.team-set:first-child .team-moves li')]
            .map(node => node.dataset.type)
            .join(),
        }));
      let shownTeam = await detail();
      commands = await sent();
      check(
        shownTeam.title === 'Team 12' &&
          shownTeam.status === 'VGC Reg M-C' &&
          shownTeam.cells === 6 &&
          shownTeam.species === 'Rillaboom,Wyrdeer,Hawlucha,Feraligatr,Infernape,Starmie' &&
          shownTeam.first.startsWith('Rillaboom|Item Miracle Seed|Ability Grassy Surge|') &&
          shownTeam.first.endsWith('|Grassy Glide|Fake Out|Wood Hammer|U-turn') &&
          shownTeam.types === 'Grass,Normal,Grass,Bug' &&
          commands.length === commandsBefore + 1 &&
          commands.at(-1) === '|/join view-team-3012' &&
          !(await fit(doubles)).length,
        `Y on a team reads it from the account and shows its six Pokémon with item, ability, nature, spread and moves, and sends nothing else: ${JSON.stringify(shownTeam)}`,
      );
      await doubles.setViewportSize({width: 1000, height: 622});
      check(
        !(await fit(doubles)).length &&
          (await doubles.evaluate(() => {
            const box = document.querySelector('#modal').getBoundingClientRect();
            return (
              box.top >= 0 &&
              box.bottom <= innerHeight &&
              document.querySelector('#team-detail').getBoundingClientRect().bottom <= box.bottom
            );
          })),
        'The six Pokémon fit a small screen too',
      );
      await doubles.setViewportSize({width: 1180, height: 820});
      await press('i');
      listed = await teamList();
      check(
        listed.title === 'VGC team' &&
          listed.status === 'Page 2 of 3' &&
          listed.focus === 'team-2' &&
          listed.box === listBox,
        'Y again goes back to the list, on the same page with the cursor on the same team',
      );
      await press('ArrowDown', 'i');
      await doubles.waitForFunction(() => document.querySelector('#modal-title').textContent === 'Team 13');
      await press('Escape');
      listed = await teamList();
      check(
        listed.title === 'VGC team' && listed.focus === 'team-3' && listed.chosen === 'Team 12',
        'B goes back to the list the same way, and looking at a team does not mark it',
      );
      await press('Escape');
      shownMenu = await menu();
      check(
        shownMenu.title === 'Battle' && shownMenu.top === 'Format: VGC Reg M-C,Team 12',
        "B from the list returns to the Start menu with the marked team's name",
      );
      await doubles.locator('#vgc-team').click();
      await doubles.waitForFunction(() => document.activeElement?.id === 'team-2');
      listed = await teamList();
      check(
        listed.status === 'Page 2 of 3' && listed.chosen === 'Team 12',
        'The list opens on the page of the marked team, with the cursor on it',
      );
      // Every Start menu button is the size of a Select menu button: same width, height, padding and type.
      await press('Escape');
      await doubles.waitForFunction(() => document.querySelector('#modal-title').textContent === 'Battle');
      const sizes = selector =>
        doubles.evaluate(
          pick =>
            [...document.querySelectorAll(pick)].map(button => {
              const style = getComputedStyle(button),
                box = button.getBoundingClientRect();
              return [
                Math.round(box.width),
                Math.round(box.height),
                style.padding,
                style.fontSize,
                style.fontWeight,
              ].join();
            }),
          selector,
        );
      const startSizes = await sizes('#primary, #challenge, #format, #vgc-team'),
        laidOut = await startLayout(doubles);
      await doubles.evaluate(() =>
        localStorage.setItem(
          'ps-mve-vgc-team',
          JSON.stringify({
            id: 3012,
            title: 'a team name far too long for one button to hold in a single line',
            format: 'gen9championsvgc2026regmc',
          }),
        ),
      );
      await press('Escape', 'Space');
      await doubles.waitForFunction(() => document.querySelector('#vgc-team')?.textContent.startsWith('a team name'));
      const longSizes = await sizes('#primary, #challenge, #format, #vgc-team'),
        longLaidOut = await startLayout(doubles),
        noOverflow = !(await fit(doubles)).length;
      await press('Escape', 'Tab');
      await doubles.waitForFunction(() => document.querySelector('#modal-title').textContent === 'Menu');
      const selectSizes = await sizes('.menu-grid button');
      check(
        laidOut &&
          longLaidOut &&
          noOverflow &&
          startSizes.length === 4 &&
          selectSizes.length === 8 &&
          new Set([...startSizes, ...longSizes, ...selectSizes]).size === 1,
        `Every Start menu button is exactly the size of a Select menu button, three to a row with a shorter last row centered, and a long team name is cut and never widens its button: ${[...new Set([...startSizes, ...longSizes, ...selectSizes])].join(' / ')}`,
      );
      await press('Escape');
      check(!doublesErrors.length, `The team list and the team view raise no error: ${doublesErrors.join(' ; ')}`);
      await doubles.close();
    }
    // Signing in with Showdown (src/auth.mjs and public/auth-callback.html), the Setup view, and Save in the Controller check
    // (v1.55.1). Until this block no test ran the sign-in code at all. The page test/sign-in.html stands in for the battle
    // server as it meets a visitor who is not signed in. Showdown's sign-in service (play.pokemonshowdown.com/api/oauth/) is
    // answered here: `showdown` holds how it answers, and `asked` lists what the app asked it.
    {
      const signIn = await openPage({viewport: {width: 1000, height: 622}});
      const signInErrors = [];
      signIn.on('pageerror', error => signInErrors.push(String(error)));
      const {clientId} = JSON.parse(await readFile(new URL('../public/config.json', import.meta.url), 'utf8'));
      const asked = [];
      const showdown = {
        grant: {assertion: 'good-1', token: 'token-1', user: 'mepc36363636'},
        stay: false,
        refreshed: 'token-2',
        assertion: 'good-2',
      };
      const fromShowdown = body => ({contentType: 'text/plain', headers: {'access-control-allow-origin': '*'}, body});
      // The route is on the context, so it also answers the sign-in popup, which is a page of its own.
      await signIn.context().route('https://play.pokemonshowdown.com/api/oauth/**', route => {
        const url = new URL(route.request().url()),
          values = Object.fromEntries(url.searchParams),
          name = url.pathname.split('/').pop();
        asked.push({name, ...values});
        if (name === 'authorize') {
          // Showdown's own page, where the person picks the account. It sends the popup back to the app's address with the
          // answer added to it. With `stay` it stays open, like a page whose question has not been answered yet.
          const back = new URL(values.redirect_uri);
          for (const [key, value] of Object.entries(showdown.grant)) back.searchParams.set(key, value);
          return route.fulfill({
            contentType: 'text/html',
            body: showdown.stay
              ? '<p>Showdown sign-in</p>'
              : `<script>location.replace(${JSON.stringify(back.href)})</script>`,
          });
        }
        if (name === 'refreshtoken')
          return route.fulfill(fromShowdown(`]${JSON.stringify({success: showdown.refreshed})}`));
        if (name === 'getassertion') return route.fulfill(fromShowdown(showdown.assertion));
        return route.fulfill({status: 404, body: ''});
      });
      const sentToServer = async () => (await signIn.locator('#test-commands').innerText()).split('\n').filter(Boolean);
      const renames = async () => (await sentToServer()).filter(line => line.startsWith('|/trn '));
      const saved = () => signIn.evaluate(() => JSON.parse(localStorage.getItem('ps-mve-auth')));
      const names = () => asked.map(entry => entry.name).join();
      const startMenu = async () => {
        await signIn.keyboard.press('Space');
        await signIn.waitForFunction(
          () => document.querySelector('#modal').open && !!document.querySelector('#primary'),
        );
        return signIn.locator('#primary').innerText();
      };
      const closeMenu = async () => {
        await signIn.keyboard.press('Escape');
        await signIn.waitForFunction(() => !document.querySelector('#modal').open);
      };
      const noticeIs = text =>
        signIn.waitForFunction(wanted => document.querySelector('#notice').textContent === wanted, text);
      const signedIn = () =>
        signIn.waitForFunction(
          () =>
            document.querySelector('#modal').open && document.querySelector('#primary')?.textContent === 'Find Battle',
        );
      // Loads the page and presses Connect to Showdown in the Start menu. The server has answered once the Start menu is back
      // with Find Battle (signed in), or once the app says that a sign-in is needed.
      const connect = async () => {
        await signIn.goto(`${base}/test/sign-in.html`);
        await signIn.waitForSelector('#switch-1');
        await signIn.keyboard.press('Space');
        await signIn.locator('#primary').click();
        await signIn.waitForFunction(
          () =>
            (document.querySelector('#modal').open &&
              document.querySelector('#primary')?.textContent === 'Find Battle') ||
            /^Sign in required$|authorization expired/.test(document.querySelector('#notice').textContent),
        );
      };
      // Presses Sign in with Showdown in the open Start menu and returns the popup it opens.
      const pressSignIn = async () => {
        const opened = signIn.context().waitForEvent('page');
        await signIn.locator('#primary').click();
        return opened;
      };
      const closed = async popup => {
        if (!popup.isClosed()) await popup.waitForEvent('close');
        return popup.isClosed();
      };

      await connect();
      check(
        (await startMenu()) === 'Sign in with Showdown' &&
          (await signIn.locator('#primary').isEnabled()) &&
          !asked.length &&
          !(await renames()).length &&
          (await saved()) === null,
        `With no saved sign-in, connecting asks Showdown nothing and renames nothing, and the Start menu's button reads "Sign in with Showdown": asked ${names() || 'nothing'}`,
      );

      // A first sign-in: the popup goes to Showdown with the app's ID, the server's challenge and the address to come back to.
      let popup = await pressSignIn();
      await signedIn();
      const first = asked[0] || {},
        cameBack = new URL(first.redirect_uri || 'http://none/'),
        kept = await saved();
      check(
        names() === 'authorize' &&
          first.client_id === clientId &&
          first.challenge === '4|0123456789abcdef' &&
          `${cameBack.origin}${cameBack.pathname}` === `${base}/auth-callback.html` &&
          /^[0-9a-f-]{36}$/.test(cameBack.searchParams.get('state') || ''),
        `Sign in with Showdown opens Showdown's page with the app's ID, the server's challenge and the address of the app's own return page: ${JSON.stringify(first)}`,
      );
      check(
        (await renames()).join() === '|/trn mepc36363636,0,good-1' &&
          kept?.token === 'token-1' &&
          kept.user === 'mepc36363636' &&
          Math.abs(Date.now() - kept.created) < 60000 &&
          (await closed(popup)) &&
          (await signIn.evaluate(() => document.activeElement.id)) === 'primary',
        `Showdown's answer signs the connection in as the account, the sign-in is saved in this browser, the popup closes, and the Start menu comes back on Find Battle: ${JSON.stringify(kept)}`,
      );

      // The next visit signs in by itself from the saved sign-in: no popup, one question to Showdown.
      asked.length = 0;
      await connect();
      check(
        (await signIn.locator('#primary').innerText()) === 'Find Battle' &&
          names() === 'getassertion' &&
          asked[0].token === 'token-1' &&
          asked[0].challenge === '4|0123456789abcdef' &&
          asked[0].client_id === clientId &&
          (await renames()).join() === '|/trn mepc36363636,0,good-2' &&
          signIn.context().pages().length === 1,
        `With a saved sign-in, connecting signs in by itself with no popup: it asks Showdown for one assertion with the saved token and the new challenge: ${JSON.stringify(asked)}`,
      );

      // A saved sign-in older than a week is renewed first, and the renewed one is what gets saved and used.
      await signIn.evaluate(() => {
        const held = JSON.parse(localStorage.getItem('ps-mve-auth'));
        held.created = Date.now() - 8 * 24 * 60 * 60 * 1000;
        localStorage.setItem('ps-mve-auth', JSON.stringify(held));
      });
      asked.length = 0;
      await connect();
      const renewed = await saved();
      check(
        names() === 'refreshtoken,getassertion' &&
          asked[0].token === 'token-1' &&
          asked[1].token === 'token-2' &&
          renewed.token === 'token-2' &&
          renewed.user === 'mepc36363636' &&
          Math.abs(Date.now() - renewed.created) < 60000 &&
          (await renames()).join() === '|/trn mepc36363636,0,good-2',
        `A saved sign-in older than a week is renewed before it is used, and the renewed one is saved with today's date: ${JSON.stringify(asked.map(entry => `${entry.name} ${entry.token}`))}`,
      );

      // Showdown no longer accepts the saved sign-in: it is forgotten, nothing is sent to the server, and the app says what to do.
      showdown.assertion = ';;expired';
      asked.length = 0;
      await connect();
      check(
        (await signIn.locator('#notice').textContent()) === 'Your authorization expired. Tap Sign in again.' &&
          (await saved()) === null &&
          !(await renames()).length &&
          (await startMenu()) === 'Sign in with Showdown',
        'When Showdown refuses the saved sign-in, the app forgets it, sends no name to the server, says "Your authorization expired. Tap Sign in again." and offers Sign in with Showdown',
      );

      // The person closes Showdown's popup without answering.
      showdown.stay = true;
      asked.length = 0;
      popup = await pressSignIn();
      await popup.waitForLoadState();
      await popup.close();
      await noticeIs('Sign-in window closed.');
      check(
        !(await renames()).length && (await saved()) === null && (await startMenu()) === 'Sign in with Showdown',
        'Closing Showdown\'s popup without answering signs nothing in and saves nothing; the app says "Sign-in window closed." and offers Sign in with Showdown again',
      );

      // Showdown answers without a token.
      showdown.stay = false;
      showdown.grant = {assertion: 'good-1', token: '', user: 'mepc36363636'};
      popup = await pressSignIn();
      await noticeIs('Authorization was incomplete.');
      check(
        !(await renames()).length && (await saved()) === null && (await closed(popup)),
        'An answer from Showdown with a part missing signs nothing in and saves nothing; the app says "Authorization was incomplete."',
      );

      // The person picked another account on Showdown's page.
      showdown.grant = {assertion: 'good-1', token: 'token-9', user: 'someoneelse'};
      await startMenu();
      popup = await pressSignIn();
      await noticeIs('Choose the mepc36363636 account on Showdown.');
      check(
        !(await renames()).length && (await closed(popup)),
        'An answer for another account sends no name to the server; the app says "Choose the mepc36363636 account on Showdown."',
      );

      // The Setup view of the Select menu. Save with another application ID forgets the saved sign-in and disconnects.
      showdown.grant = {assertion: 'good-1', token: 'token-1', user: 'mepc36363636'};
      await startMenu();
      popup = await pressSignIn();
      await signedIn();
      await closeMenu();
      await signIn.keyboard.press('Tab');
      await signIn.locator('#setup').click();
      const shownId = await signIn.locator('#client-id').inputValue();
      await signIn.locator('#client-id').fill('  another-app-id ');
      await signIn.locator('#save-setup').click();
      check(
        shownId === clientId &&
          (await signIn.evaluate(() => localStorage.getItem('ps-mve-client-id'))) === 'another-app-id' &&
          (await saved()) === null &&
          (await signIn.locator('dialog[open]').count()) === 0 &&
          (await startMenu()) === 'Connect to Showdown',
        `Setup shows the application ID in use; Save with another ID keeps the new ID in this browser, forgets the saved sign-in, closes the view and disconnects, so the Start menu reads "Connect to Showdown": shown ${shownId}`,
      );
      await signIn.locator('#primary').click();
      await noticeIs('Sign in required');
      asked.length = 0;
      await startMenu();
      popup = await pressSignIn();
      await signedIn();
      check(
        names() === 'authorize' && asked[0].client_id === 'another-app-id' && (await saved())?.token === 'token-1',
        `The next sign-in goes to Showdown with the new application ID: ${asked[0]?.client_id}`,
      );

      // Clear saved sign-in.
      await closeMenu();
      await signIn.keyboard.press('Tab');
      await signIn.locator('#setup').click();
      await signIn.locator('#sign-out').click();
      check(
        (await saved()) === null &&
          (await signIn.locator('dialog[open]').count()) === 0 &&
          (await signIn.locator('#notice').textContent()) === 'Saved authorization cleared from this browser.' &&
          (await startMenu()) === 'Connect to Showdown',
        'Clear saved sign-in in Setup forgets the saved sign-in, closes the view, disconnects, and the app says "Saved authorization cleared from this browser."',
      );

      // With no application ID at all, Sign in with Showdown opens Setup and asks Showdown nothing.
      await closeMenu();
      await signIn.keyboard.press('Tab');
      await signIn.locator('#setup').click();
      await signIn.locator('#client-id').fill('');
      await signIn.locator('#save-setup').click();
      await startMenu();
      await signIn.locator('#primary').click();
      await noticeIs('Sign in required');
      asked.length = 0;
      await startMenu();
      await signIn.locator('#primary').click();
      await signIn.waitForFunction(
        () =>
          document.querySelector('#modal').open &&
          document.querySelector('#modal-title').textContent === 'Connect your account',
      );
      check(
        !asked.length &&
          (await signIn.locator('#client-id').inputValue()) === '' &&
          signIn.context().pages().length === 1,
        'With no application ID, Sign in with Showdown opens the Setup view and no popup, and asks Showdown nothing',
      );

      // The Controller check's Save keeps the listed button numbers in this browser and drops everything that is not a button number.
      await signIn.locator('#modal-close').click();
      await signIn.keyboard.press('Tab');
      await signIn.locator('#diagnostics').click();
      await signIn.locator('#ignored-buttons').fill('4, 5, x, 99, -1, 5, 2.5');
      await signIn.locator('#save-ignored').click();
      const ignoredSaved = await signIn.evaluate(() => localStorage.getItem('ps-mve-ignored'));
      const ignoredClosed = (await signIn.locator('dialog[open]').count()) === 0;
      await signIn.keyboard.press('Tab');
      await signIn.locator('#diagnostics').click();
      const ignoredShown = await signIn.locator('#ignored-buttons').inputValue();
      await signIn.goto(`${base}/test/sign-in.html`);
      await signIn.waitForSelector('#switch-1');
      await signIn.keyboard.press('Tab');
      await signIn.locator('#diagnostics').click();
      check(
        ignoredSaved === '[4,5]' &&
          ignoredClosed &&
          ignoredShown === '4, 5' &&
          (await signIn.locator('#ignored-buttons').inputValue()) === '4, 5',
        `Save ignored buttons keeps only whole button numbers from 0 to 63, once each, closes the view, and the list is still there after the page is loaded again: ${ignoredSaved}, shown "${ignoredShown}"`,
      );
      check(
        !signInErrors.length,
        `Signing in, Setup and the Controller check raise no error: ${signInErrors.join(' ; ')}`,
      );
      await signIn.close();

      // The return page opened by itself, with no app tab behind it: it tells the person what to do, and the answer leaves the address bar.
      const alone = await openPage();
      await alone.goto(`${base}/auth-callback.html?state=s&assertion=a&token=t&user=u`);
      check(
        (await alone.locator('#message').innerText()).startsWith('Return to the app and try Sign in again.') &&
          alone.url() === `${base}/auth-callback.html`,
        `The return page opened without the app behind it says to go back to the app, and takes the answer out of its address: ${alone.url()}`,
      );
      await alone.close();
    }
    const audio = await openPage();
    await audio.goto(base);
    await audio.waitForSelector('#switch-1');
    const loop = await settled(audio, async () => {
      const {Music, VOLUME} = await import('/src/music.js');
      const rate = 8000,
        offline = new OfflineAudioContext(1, rate * 2, rate);
      const context = {
        state: 'running',
        currentTime: 0,
        destination: offline.destination,
        createGain: () => offline.createGain(),
        createBufferSource: () => offline.createBufferSource(),
        addEventListener() {},
      };
      const music = new Music(() => {}, {storage: null, createContext: () => context});
      const TRACK = music.track;
      music.buffer = offline.createBuffer(1, rate * 160, rate);
      const data = music.buffer.getChannelData(0);
      data.fill(0.25);
      data.fill(0.5, Math.round(TRACK.loopStart * rate), Math.round((TRACK.loopStart + 2) * rate));
      music.offset = TRACK.loopEnd - 0.5;
      music.update(true);
      music.unlock();
      const output = (await offline.startRendering()).getChannelData(0);
      return {before: output[rate / 4], after: output[rate], nonzero: output.every(v => v > 0), volume: VOLUME};
    });
    check(
      loop.volume === 0.22 &&
        Math.abs(loop.before - 0.25 * 0.22) < 1e-6 &&
        Math.abs(loop.after - 0.5 * 0.22) < 1e-6 &&
        loop.nonzero,
      'Native Web Audio crosses the pinned loop boundary without silence or replaying the intro',
    );
    const actualAudio = await settled(audio, async () => {
      const {TRACKS} = await import('/src/music.js');
      const unusable = [];
      for (const track of TRACKS) {
        const response = await fetch(track.url, {
          mode: 'cors',
          credentials: 'omit',
          signal: AbortSignal.timeout(30000),
        });
        if (!response.ok) {
          unusable.push(`${track.url}: HTTP ${response.status}`);
          continue;
        }
        const buffer = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(await response.arrayBuffer());
        if (buffer.duration <= track.loopEnd)
          unusable.push(`${track.url}: ${buffer.duration.toFixed(2)} seconds, loop ends at ${track.loopEnd}`);
      }
      return {count: TRACKS.length, unusable};
    });
    check(
      actualAudio.count === 19 && !actualAudio.unusable.length,
      `All ${actualAudio.count} packaged official MP3s fetch from the app origin, decode, and run past their loop end: ${actualAudio.unusable.join('; ')}`,
    );
    // Live third-party call. pokemonshowdown.com throttles shared CI runner IPs now and then, so this
    // warns with the real HTTP status instead of failing the build; parseRating is covered by unit tests.
    const publicRating = await settled(audio, async () => {
      const url = 'https://pokemonshowdown.com/users/mepc36363636.json';
      const response = await fetch(url, {
        credentials: 'omit',
        mode: 'cors',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(10000),
      }).catch(error => ({ok: false, status: String(error)}));
      if (!response.ok) return {status: `HTTP ${response.status}`};
      const {PlayerRating} = await import('/src/rating.mjs');
      const rating = new PlayerRating('mepc36363636');
      await rating.load();
      return {status: rating.status, value: rating.value};
    });
    if (['ready', 'unrated'].includes(publicRating.status))
      check(true, 'Official public rating API works with browser CORS and no credentials');
    else
      console.warn(
        `WARN: public rating API unavailable from this runner (${publicRating.status}); not failing the build`,
      );
    await audio.close();
  }
  assert.equal(failures.length, 0, failures.join('\n'));
  console.log(`All ${passed} ${engineName} browser checks passed.`);
} finally {
  await browser.close();
}
