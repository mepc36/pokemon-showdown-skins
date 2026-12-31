// The row of your locked-in choices on the field, in a VGC battle and in a random battle (v1.107.0; Martin, 2026-12-31: "I need to make it
// easier to see what moves and mega selections I have locked in", "make sure that we print AS each move is selected",
// and "I do not want them voerflowing the battle screen, or covering each other, or shifting when other components
// re-render"). The server is simulated (test/doubles.html for the VGC battle, test/cancel.html for the random one).
// What is measured: when each cell shows and what it reads; that the row stands in the message box's place; that the
// cells stay inside the row and off each other, the side panels, the HP bars and the Turn badge; that no cell moves
// when the view is drawn again; and the same at other screen sizes and with names too long for a cell.
import {base, openPage, check, gamepad} from './support.mjs';

export default async function () {
  const page = await openPage({viewport: {width: 1180, height: 820}});
  await gamepad(page);
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  const press = async (...keys) => {
    for (const key of keys) await page.keyboard.press(key);
  };
  const stepNow = () => page.evaluate(() => document.querySelector('#choices .moves')?.dataset.step || '');
  const stepIs = name =>
    page.waitForFunction(wanted => document.querySelector('#choices .moves')?.dataset.step === wanted, name);
  // The row as it is drawn: each cell with whether it shows, its parts' words, its move's type, its box and whether
  // every part of it lies inside it; then the boxes the row is measured against. A box is "left,top,right,bottom".
  const look = (on = page) =>
    on.evaluate(() => {
      const box = node => {
        const found = node.getBoundingClientRect();
        return [found.left, found.top, found.right, found.bottom].map(value => Math.round(value * 10) / 10);
      };
      const row = document.querySelector('#locked-choices'),
        bar = document.querySelector('#arena .messagebar');
      return {
        cells: [...document.querySelectorAll('#locked-choices .locked-cell')].map(cell => {
          const own = cell.getBoundingClientRect();
          return {
            shown: getComputedStyle(cell).visibility !== 'hidden',
            words: [...cell.children].map(part => part.textContent.replace(/\s+/g, ' ').trim()).join(' | '),
            type: cell.querySelector('.move-chip')?.dataset.type || '',
            box: box(cell),
            holdsItsParts: [...cell.children].every(part => {
              const found = part.getBoundingClientRect();
              return found.left >= own.left - 0.5 && found.right <= own.right + 0.5;
            }),
          };
        }),
        row: row ? box(row) : null,
        bar: bar ? box(bar) : null,
        rightBeforeBar: !!row && row.nextElementSibling === bar,
        underBar: !!row && !!bar && Number(getComputedStyle(row).zIndex) < Number(getComputedStyle(bar).zIndex),
        field: box(document.querySelector('#arena-wrap')),
        panels: [box(document.querySelector('#matchup-own')), box(document.querySelector('#matchup-foe'))],
        others: [...document.querySelectorAll('#arena .statbar, #arena .turn')]
          .filter(node => node.getClientRects().length && getComputedStyle(node).display !== 'none')
          .map(box),
        scrolled:
          document.documentElement.scrollWidth > innerWidth + 2 ||
          document.documentElement.scrollHeight > innerHeight + 2,
      };
    });
  // What is wrong with the row's place, as a list of words; empty when nothing is.
  const wrong = found => {
    const [left, top, right, bottom] = found.row || [0, 0, 0, 0];
    const near = (first, second) => Math.abs(first - second) <= 1;
    const meets = ([l, t, r, b]) => l < right - 0.5 && r > left + 0.5 && t < bottom - 0.5 && b > top + 0.5;
    const list = [];
    if (!found.row || !found.bar) return ['no row or no message box'];
    if (found.cells.length !== 2) list.push(`${found.cells.length} cells`);
    if (!near(left, found.bar[0]) || !near(right, found.bar[2]) || !near(bottom, found.bar[3]))
      list.push(`not in the message box's place: ${found.row} / ${found.bar}`);
    if (!found.rightBeforeBar || !found.underBar) list.push('not under the message box');
    if (left < found.panels[0][2] - 0.5 || right > found.panels[1][0] + 0.5) list.push('reaches under a side panel');
    if (top < found.field[1] - 0.5 || bottom > found.field[3] + 0.5) list.push('reaches past the field');
    if (found.cells.some(cell => cell.box[0] < left - 0.5 || cell.box[2] > right + 0.5))
      list.push('a cell reaches past the row across');
    if (found.cells.some(cell => cell.box[1] < top - 0.5 || cell.box[3] > bottom + 0.5))
      list.push('a cell reaches past the row up or down');
    if (found.cells.length === 2 && found.cells[0].box[2] > found.cells[1].box[0]) list.push('the cells overlap');
    if (found.cells.some(cell => cell.shown && !cell.holdsItsParts)) list.push('a part reaches past its cell');
    if (found.others.some(meets)) list.push('covers an HP bar or the Turn badge');
    if (found.scrolled) list.push('the page scrolls');
    return list;
  };
  const boxes = found => JSON.stringify(found.cells.map(cell => cell.box));
  const words = found => found.cells.map(cell => (cell.shown ? cell.words : '')).join(' // ');

  await page.goto(`${base}/test/doubles.html`);
  await page.waitForSelector('#switch-1');
  await page.evaluate(() => {
    localStorage.setItem(
      'ps-mve-vgc-team',
      JSON.stringify({id: 2097516, title: "Rilla & Starmie's team", format: 'gen9championsvgc2026regmc'}),
    );
    localStorage.setItem('ps-mve-format', 'vgc');
  });
  await press('Space');
  await page.locator('#primary').click();
  await page.waitForFunction(
    () => document.querySelector('#modal').open && document.querySelector('#primary')?.textContent === 'Find Battle',
  );
  await page.locator('#primary').click();
  await stepIs('team');
  const atPreview = await look();
  // Rillaboom and Starmie lead; Feraligatr and Wyrdeer come along.
  await press('1', 'Enter', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'Enter');
  await press('ArrowLeft', 'ArrowLeft', 'Enter', 'ArrowLeft', 'ArrowLeft', 'Enter', 'Enter');
  await stepIs('move');
  const atStart = await look();
  check(
    atPreview.cells.every(cell => !cell.shown) &&
      atStart.cells.length === 2 &&
      atStart.cells.every(cell => !cell.shown) &&
      !wrong(atStart).length,
    `At team preview and at the start of a turn the field shows no locked-in choice, and the row's two empty cells are in their places: ${words(atPreview)} / ${words(atStart)} / ${wrong(atStart)}`,
  );
  // Rillaboom, your left Pokémon: Wood Hammer, then its target. The cell shows once the target is picked, while
  // Starmie is still choosing.
  await press('ArrowRight', 'ArrowRight', 'Enter');
  await stepIs('target');
  const aiming = await look();
  await press('Enter');
  await stepIs('move');
  const first = await look();
  check(
    words(aiming) === ' // ' &&
      words(first) === 'Rillaboom | Wood Hammer | → Sandaconda // ' &&
      first.cells[0].type === 'Grass' &&
      boxes(first) === boxes(atStart) &&
      !wrong(first).length,
    `While a target is picked nothing shows; once your left Pokémon's choice is complete its cell reads its name, the move in its type's box and the target, while your right Pokémon is still choosing, and no cell has moved: ${words(aiming)} / ${words(first)} / ${first.cells[0].type} / ${wrong(first)}`,
  );
  // B takes the choice back, and its cell goes with it. The same choice again brings the same cell back.
  await press('Escape');
  await page.waitForFunction(() =>
    [...document.querySelectorAll('#locked-choices .locked-cell')].every(cell => cell.dataset.empty === 'true'),
  );
  const takenBack = await look();
  // After a take-back the cursor stands on the first move, so Wood Hammer is two presses to the right again.
  if ((await stepNow()) === 'move') {
    await press('ArrowRight', 'ArrowRight', 'Enter');
    await stepIs('target');
  }
  await press('Enter');
  await page.waitForFunction(
    () => document.querySelector('#locked-choices .locked-cell[data-slot="0"]')?.dataset.empty === 'false',
  );
  await stepIs('move');
  const again = await look();
  check(
    words(takenBack) === ' // ' && words(again) === words(first) && boxes(again) === boxes(first),
    `B takes the choice back and its cell goes; the same choice again shows the same cell in the same place: ${words(takenBack)} / ${words(again)}`,
  );
  // Starmie, your right Pokémon: Mega, Liquidation, then their Inteleon. The server's answer is held back, so the
  // sent turn waits.
  await page.evaluate(() => {
    window.holdAnswer = true;
  });
  await press('ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'Enter', 'ArrowLeft', 'ArrowLeft', 'Enter');
  await stepIs('target');
  await press('ArrowRight', 'Enter');
  await page.waitForFunction(() => document.querySelector('#choices').dataset.pending === 'true');
  const sent = await look();
  check(
    words(sent) === 'Rillaboom | Wood Hammer | → Sandaconda // Starmie | MEGA | Liquidation | → Inteleon' &&
      sent.cells[1].type === 'Water' &&
      boxes(sent) === boxes(first) &&
      !wrong(sent).length,
    `Once your right Pokémon's choice is complete its cell shows beside the first, with "MEGA" when it Mega Evolves; the row stands in the message box's place and under it, inside the field between the side panels, and covers no HP bar and not the Turn badge: ${words(sent)} / ${wrong(sent)} / ${sent.row} / ${sent.bar}`,
  );
  // Nothing moves a cell: the cursor on a Pokémon of your bench, their team row, your own row again, and the clock,
  // which draws the view again once a second.
  const moved = [];
  for (const [what, keys] of [
    ['the cursor on your bench', ['ArrowDown', 'ArrowRight', 'ArrowRight']],
    ['their team row', ['2', 'ArrowRight']],
    ['your own row again', ['1']],
  ]) {
    await press(...keys);
    const now = await look();
    if (boxes(now) !== boxes(sent) || words(now) !== words(sent) || wrong(now).length)
      moved.push(`${what}: ${words(now)} ${wrong(now)}`);
  }
  await page.waitForTimeout(1200);
  const afterClock = await look();
  if (boxes(afterClock) !== boxes(sent) || words(afterClock) !== words(sent)) moved.push('the clock');
  check(
    moved.length === 0,
    `Both cells keep their words and their places while the cursor goes to your bench, their team row shows, your own row shows again and the clock ticks: ${moved.join(' ; ') || 'nothing moved'}`,
  );
  // Names too long for a cell are cut with dots: the cell keeps its box, and every part stays inside it.
  await page.evaluate(() => {
    const cell = document.querySelector('#locked-choices .locked-cell[data-slot="1"]');
    cell.querySelector('.locked-user .mon-name').textContent = 'Urshifu-Rapid-Strike-Gmax';
    cell.querySelector('.locked-move').textContent = 'Kinesis Thunderous Parabolic Charge';
    cell.querySelector('.locked-target .mon-name').textContent = 'Crabominable-Gigantamax-Longest';
  });
  const long = await look();
  check(
    boxes(long) === boxes(sent) && !wrong(long).length && long.cells[1].words.includes('Urshifu-Rapid-Strike-Gmax'),
    `A cell whose names are too long keeps its box and holds every part inside it: ${wrong(long)}`,
  );
  // Other screens: the row is drawn with the field, so it stays in the message box's place at every size.
  const sizes = [];
  for (const [width, height] of [
    [1024, 650],
    [1366, 1024],
    [844, 390],
  ]) {
    const scaleBefore = await page.evaluate(() => document.querySelector('#arena').style.transform);
    await page.setViewportSize({width, height});
    await page.waitForFunction(was => document.querySelector('#arena').style.transform !== was, scaleBefore);
    const now = await look();
    if (wrong(now).length || now.cells.some(cell => !cell.shown)) sizes.push(`${width}x${height}: ${wrong(now)}`);
  }
  check(
    sizes.length === 0,
    `At 1024 by 650, 1366 by 1024 and 844 by 390 the row still stands in the message box's place, inside the field, with both cells inside it: ${sizes.join(' ; ') || 'all in place'}`,
  );
  const scaleSmall = await page.evaluate(() => document.querySelector('#arena').style.transform);
  await page.setViewportSize({width: 1180, height: 820});
  await page.waitForFunction(was => document.querySelector('#arena').style.transform !== was, scaleSmall);
  // The server answers: the turn is played, the next turn's choices are asked for, and both cells go.
  await page.evaluate(() => window.releaseAnswer());
  await page.waitForFunction(() => document.querySelector('#choices').dataset.pending === 'false');
  await stepIs('move');
  await page.waitForFunction(() =>
    [...document.querySelectorAll('#locked-choices .locked-cell')].every(cell => cell.dataset.empty === 'true'),
  );
  const nextTurn = await look();
  // A switch, and a move whose target is not picked: your left Pokémon goes out for the first Pokémon of your bench
  // that can come in, and Starmie uses Protect.
  await page.evaluate(() => {
    window.holdAnswer = true;
  });
  await press('ArrowDown');
  const comesIn = await page.evaluate(
    () => document.querySelector('#roster button[data-unavailable="false"] .mon-name')?.textContent || '',
  );
  for (
    let presses = 0;
    presses < 4 && !(await page.evaluate(() => document.activeElement?.dataset.unavailable === 'false'));
    presses++
  )
    await press('ArrowRight');
  await press('Enter');
  await page.waitForFunction(
    () => document.querySelector('#locked-choices .locked-cell[data-slot="0"]')?.dataset.empty === 'false',
  );
  await stepIs('move');
  const switched = await look();
  await press('ArrowRight', 'ArrowRight', 'ArrowRight', 'Enter');
  if ((await stepNow()) === 'target') await press('Enter');
  await page.waitForFunction(() => document.querySelector('#choices').dataset.pending === 'true');
  const second = await look();
  check(
    words(nextTurn) === ' // ' &&
      comesIn !== '' &&
      words(switched) === `Rillaboom | Switch | → ${comesIn} // ` &&
      /^Rillaboom \| Switch \| → \S+ \/\/ Starmie(-Mega)? \| Protect$/.test(words(second)) &&
      boxes(second) === boxes(sent) &&
      !wrong(second).length,
    `The next turn starts with no cell; a switch reads "Switch" and the Pokémon that comes in, and a move whose target is not picked reads the move alone, with no arrow: ${words(nextTurn)} / ${words(switched)} / ${words(second)} / ${wrong(second)}`,
  );
  // A random battle (v1.107.0; Martin, 2026-12-31: "YES" to a random battle printing the locked move too) has the
  // same row and fills its left cell alone: your Pokémon's name, "TERA" when it Terastallizes, and the move; or
  // "Switch" and the Pokémon that comes in. The test page (test/cancel.html) keeps a sent choice waiting.
  const single = await openPage({viewport: {width: 1180, height: 820}});
  await gamepad(single);
  single.on('pageerror', error => errors.push(String(error)));
  const pendingIs = wanted =>
    single.waitForFunction(now => document.querySelector('#choices').dataset.pending === now, String(wanted));
  await single.goto(`${base}/test/cancel.html`);
  await single.waitForSelector('#switch-1');
  await single.keyboard.press('Space');
  await single.locator('#primary').click();
  await single.waitForFunction(() => document.querySelector('#arena-wrap').dataset.room.includes('12345'));
  await single.waitForFunction(() => document.querySelector('#test-commands').textContent.includes('/timer on'));
  // The cells are drawn and not seen until a choice is sent.
  await single.waitForSelector('#locked-choices .locked-cell', {state: 'attached'});
  const singleStart = await look(single);
  const yours = await single.evaluate(() => ({
    name: document.querySelector('#roster button[data-active="true"] .mon-name').textContent,
    move: document.querySelector('#move-2 strong').textContent,
    type: document.querySelector('#move-2').dataset.type,
    comesIn: document.querySelector('#roster button[data-unavailable="false"] .mon-name').textContent,
    comesInId: document.querySelector('#roster button[data-unavailable="false"]').id,
  }));
  // The second move is sent. The cell stays while the cursor goes to the bench, their team row shows and your own
  // row shows again, where the cursor lands on the sent move and B takes it back.
  await single.locator('#move-2').focus();
  await single.keyboard.press('Enter');
  await pendingIs(true);
  const singleSent = await look(single);
  const singleMoved = [];
  for (const keys of [['ArrowDown', 'ArrowRight'], ['2'], ['1']]) {
    for (const key of keys) await single.keyboard.press(key);
    const now = await look(single);
    if (boxes(now) !== boxes(singleSent) || words(now) !== words(singleSent) || wrong(now).length)
      singleMoved.push(`${keys.join('+')}: ${words(now)} ${wrong(now)}`);
  }
  await single.keyboard.press('Escape');
  await pendingIs(false);
  const singleBack = await look(single);
  // The same move with Tera, then a switch.
  await single.locator('#tera').click();
  await single.locator('#move-2').focus();
  await single.keyboard.press('Enter');
  await pendingIs(true);
  const singleTera = await look(single);
  await single.keyboard.press('Escape');
  await pendingIs(false);
  await single.locator(`#${yours.comesInId}`).focus();
  await single.keyboard.press('Enter');
  await pendingIs(true);
  const singleSwitch = await look(single);
  await single.keyboard.press('Escape');
  await pendingIs(false);
  const singleEnd = await look(single);
  check(
    words(singleStart) === ' // ' &&
      !wrong(singleStart).length &&
      words(singleSent) === `${yours.name} | ${yours.move} // ` &&
      singleSent.cells[0].type === yours.type &&
      yours.type !== '' &&
      !wrong(singleSent).length &&
      boxes(singleSent) === boxes(singleStart) &&
      boxes(singleSent) === boxes(sent) &&
      singleMoved.length === 0 &&
      words(singleBack) === ' // ',
    `In a random battle the sent move shows in the row's left cell, in the place a VGC battle's left cell has, with your Pokémon's name and the move in its type's box; it stays while the cursor goes to the bench and their team row shows, and B takes it back: ${words(singleSent)} / ${singleSent.cells[0].type} / ${wrong(singleSent)} / ${singleMoved.join(' ; ')} / ${boxes(singleSent)} / ${boxes(sent)}`,
  );
  check(
    words(singleTera) === `${yours.name} | TERA | ${yours.move} // ` &&
      words(singleSwitch) === `${yours.name} | Switch | → ${yours.comesIn} // ` &&
      boxes(singleTera) === boxes(singleSent) &&
      boxes(singleSwitch) === boxes(singleSent) &&
      !wrong(singleTera).length &&
      !wrong(singleSwitch).length &&
      words(singleEnd) === ' // ',
    `In a random battle a move sent with Tera reads "TERA" before the move, and a switch reads "Switch" and the Pokémon that comes in, each in the same cell; taking it back empties the cell: ${words(singleTera)} / ${words(singleSwitch)} / ${words(singleEnd)}`,
  );
  check(!errors.length, `The row of locked-in choices raises no error: ${errors.join(' ; ')}`);
}
