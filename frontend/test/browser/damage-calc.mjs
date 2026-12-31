// The damage calc view (v1.82.0; Martin, 2026-12-21 and 2026-12-22): ZL or the key D opens it for the move under
// the cursor, into the Pokémon the other side's ring is on.
import {base, openPage, check, fit, gamepad, pad} from './support.mjs';

// What the view shows right now, read in one step.
const calcView = page =>
  page.evaluate(() => {
    const modal = document.querySelector('#modal');
    // The words as they read on the screen, with one space between two parts.
    const text = selector => document.querySelector(selector)?.innerText.replace(/\s+/g, ' ').trim() ?? null;
    const box = element => {
      const found = element.getBoundingClientRect();
      return [found.left, found.top, found.width, found.height].map(value => Math.round(value * 10) / 10).join();
    };
    const table = side => {
      const found = document.querySelectorAll('.calc-table')[side];
      if (!found) return null;
      const row = at => [...found.rows[at].cells].slice(1).map(cell => cell.textContent);
      return {
        name: found.parentElement.querySelector('h4').textContent,
        head: row(0),
        rows: [...found.rows].slice(1).map(line => line.cells[0].textContent),
        first: row(1),
        second: row(2),
        read: [...found.rows[0].cells].filter(cell => cell.dataset.read === 'true').map(cell => cell.textContent),
        up: [...found.rows[2].cells].findIndex(cell => cell.dataset.way === 'up'),
        down: [...found.rows[2].cells].findIndex(cell => cell.dataset.way === 'down'),
        // Every column of a row that the calc reads is marked, in all three rows.
        marked: [...found.rows].every(
          line =>
            [...line.cells]
              .slice(1)
              .filter(cell => cell.dataset.read === 'true' || cell.dataset.way)
              .map(cell => cell.cellIndex).length >= 0,
        ),
      };
    };
    return {
      open: modal.open,
      view: modal.open ? modal.dataset.view : '',
      title: text('#modal-title'),
      focus: document.activeElement?.id || '',
      pair: text('.calc-pair'),
      result: text('.calc-result strong'),
      kos: [...document.querySelectorAll('.calc-kos span')].map(found => found.textContent),
      lines: [...document.querySelectorAll('.calc-line')].map(found => found.textContent),
      note: text('.calc-note'),
      sets: [...document.querySelectorAll('#calc-sets button')].map(button => button.textContent),
      attacker: table(0),
      defender: table(1),
      // Where everything under the result stands, to see that nothing moves from one set button to the next.
      places: [
        '.calc-pair',
        '.calc-result',
        '.calc-kos',
        '.calc-tables',
        '.calc-lines',
        '#calc-sets',
        '#calc-sets button',
      ]
        .flatMap(selector => [...document.querySelectorAll(selector)].map(box))
        .join(' | '),
      tablesAlike:
        document.querySelectorAll('.calc-table').length === 2 &&
        box(document.querySelectorAll('.calc-table')[0]).split(',').slice(2).join() ===
          box(document.querySelectorAll('.calc-table')[1]).split(',').slice(2).join(),
      warning: !document.querySelector('#warning-mark').hidden,
    };
  });
const opened = page =>
  page.waitForFunction(
    () =>
      document.querySelector('#modal').open &&
      document.querySelector('#modal').dataset.view === 'calc' &&
      (document.querySelector('.calc-note') || document.querySelector('.calc-result')),
  );
const shut = page => page.waitForFunction(() => !document.querySelector('#modal').open);
const RANGE = /^\d+(\.\d)? – \d+(\.\d)?%$|^\d+(\.\d)?%$/;

export default async function () {
  // A random battle: the offline preview's test battle, Grumpig against Landorus at the iPad's size.
  const page = await openPage({viewport: {width: 1080, height: 672}});
  await gamepad(page);
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(String(error)));
  await page.goto(`${base}/`);
  await page.waitForSelector('#move-1');
  // The first press of a direction puts the cursor on the first move, Nasty Plot.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('d');
  await opened(page);
  let view = await calcView(page);
  check(
    view.title === 'Damage calc' &&
      view.note === 'Nasty Plot is a status move. It deals no damage.' &&
      view.result === null &&
      view.sets.length === 0 &&
      view.focus === 'modal',
    `D on a status move opens the damage calc, which says the move deals no damage and shows no numbers, with the cursor on the view itself, which has no button: ${JSON.stringify([view.note, view.focus])}`,
  );
  await page.keyboard.press('d');
  await shut(page);
  check(
    (await page.evaluate(() => document.activeElement?.id)) === 'move-1',
    'D again closes the damage calc, and the cursor is back on the move',
  );
  // v1.94.0 (Martin, 2026-12-27: "add option to enable dmg calc. LEave it enabled by default. But maybe someone
  // wants to turn it off in order to challenge themselves"): the Options view of the Select menu has a second switch,
  // "Open the damage calc with ZL" (v1.95.0; "... with ZR" before), on by default. Switched off, D and ZL do nothing; switched on again, they open
  // the view.
  await page.keyboard.press('Tab');
  await page.locator('#options').click();
  const calcOption = () =>
    page.evaluate(() => ({
      label: document.querySelector('#option-damageCalc .option-label').textContent.trim(),
      checked: document.querySelector('#option-damageCalc').getAttribute('aria-checked'),
      mark: document.querySelector('#option-damageCalc .option-check').textContent,
      saved: JSON.parse(localStorage.getItem('ps-mve-options') || 'null')?.damageCalc,
      order: [...document.querySelectorAll('.options-list button')].map(button => button.id).join(),
    }));
  const calcOptionOn = await calcOption();
  await page.locator('#option-damageCalc').focus();
  await page.keyboard.press('Enter');
  const calcOptionOff = await calcOption();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.locator('#move-1').focus();
  await page.keyboard.press('d');
  await pad(page, 6);
  const openedWhileOff = await page.locator('dialog[open]').count();
  await page.keyboard.press('Tab');
  await page.locator('#options').click();
  await page.locator('#option-damageCalc').focus();
  await page.keyboard.press('Enter');
  const calcOptionBack = await calcOption();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.locator('#move-1').focus();
  await page.keyboard.press('d');
  await opened(page);
  await page.keyboard.press('d');
  await shut(page);
  check(
    calcOptionOn.label === 'Open the damage calc with ZL' &&
      calcOptionOn.order === 'option-hideFoeChat,option-damageCalc,option-music,option-blockBots' &&
      calcOptionOn.checked === 'true' &&
      calcOptionOn.mark === '✓' &&
      calcOptionOn.saved === undefined &&
      calcOptionOff.checked === 'false' &&
      calcOptionOff.mark === '' &&
      calcOptionOff.saved === false &&
      openedWhileOff === 0 &&
      calcOptionBack.checked === 'true' &&
      calcOptionBack.saved === true,
    `The Options view has the switch "Open the damage calc with ZL" under the chat's switch, on by default with nothing saved; switched off, D and ZL open no view, and switched on again D opens the damage calc: ${JSON.stringify({calcOptionOn, calcOptionOff, openedWhileOff, calcOptionBack})}`,
  );
  // Shadow Ball, with the controller's bottom left trigger (ZL, button 6). v1.95.0 (Martin, 2026-12-28: "Move damage
  // calc to zl"), as in v1.83.0 to v1.88.0: the bottom right one (ZR, button 7) puts both rings back on the active
  // Pokémon and opens nothing. In v1.89.0 to v1.94.0 ZR opened the view and ZL did nothing. ZR is pressed before the
  // cursor goes to Shadow Ball, because ZR in the move row puts the cursor back on the first move (v1.96.0).
  await pad(page, 7);
  const openedByRight = await page.locator('dialog[open]').count();
  await page.keyboard.press('ArrowRight');
  await pad(page, 6);
  await opened(page);
  view = await calcView(page);
  check(
    openedByRight === 0 &&
      view.pair === 'Grumpig Shadow Ball → Landorus 31% HP' &&
      RANGE.test(view.result) &&
      // v1.106.0: the damage is a share of their Landorus's full HP, though it has 31% left. This hit takes about 26
      // to 31% of its full HP; v1.105.0 alone showed that as about 84 to 100% of what was left.
      parseFloat(view.result) > 20 &&
      parseFloat(view.result) < 35 &&
      view.kos.length >= 1 &&
      view.kos.every(Boolean) &&
      view.focus === 'calc-set-1',
    `The bottom right trigger opens nothing, and the bottom left trigger opens the damage calc for the move under the cursor: the pair, the HP their Pokémon has now, the damage as a share of its full HP, and the knockout, with the cursor on the first set button: ${JSON.stringify([view.pair, view.result, view.kos, view.focus])}`,
  );
  check(
    view.attacker.name === 'Grumpig' &&
      view.defender.name === 'Landorus' &&
      [view.attacker, view.defender].every(
        table =>
          table.head.join() === 'HP,Atk,Def,SpA,SpD,Spe' &&
          table.rows.join() === 'EVs,IVs' &&
          table.first.length === 6 &&
          table.second.length === 6,
      ) &&
      view.tablesAlike &&
      view.attacker.read.join() === 'SpA' &&
      view.defender.read.join() === 'HP,SpD' &&
      view.defender.first.join() === '85,85,85,85,85,85' &&
      view.defender.second.join() === '31,31,31,31,31,31',
    `A random battle's two tables are the same shape, six stats across with a row of EVs and a row of IVs, and the stats the calc reads stand out: Grumpig's SpA, Landorus's HP and SpD: ${JSON.stringify([view.attacker, view.defender])}`,
  );
  check(
    view.lines.length >= 1 &&
      view.lines.every(line => /Grumpig Shadow Ball vs\. Lvl 76 85 HP \/ 85 SpD .*Landorus: \d+-\d+ \(/.test(line)) &&
      view.sets.length >= 1 &&
      view.sets.every(Boolean),
    `Showdown's own line stands under the tables, and each role Landorus can still have is a set button: ${JSON.stringify([view.lines, view.sets])}`,
  );
  check(!(await fit(page)).length, `The damage calc fits the iPad's screen without scrolling: ${await fit(page)}`);
  check(!view.warning, "The offline preview's made-up stats raise no warning");
  // The cursor never leaves the set buttons: the first and the last are ends, and Up and Down do nothing.
  for (const key of ['ArrowLeft', 'ArrowUp', 'ArrowDown']) await page.keyboard.press(key);
  for (let at = 0; at < view.sets.length + 1; at++) await page.keyboard.press('ArrowRight');
  for (const key of ['ArrowUp', 'ArrowDown']) await page.keyboard.press(key);
  const atEnd = await calcView(page);
  check(
    atEnd.focus === `calc-set-${view.sets.length}` && atEnd.view === 'calc',
    `Left on the first set button, Right on the last, and Up and Down leave the cursor on the set buttons: ${atEnd.focus}`,
  );
  // The bottom right trigger does nothing while the view is open; the bottom left one closes it again.
  await pad(page, 7);
  const stillOpen = (await calcView(page)).view;
  await pad(page, 6);
  await shut(page);
  check(
    stillOpen === 'calc' && (await page.evaluate(() => document.activeElement?.id)) === 'move-2',
    'The bottom right trigger leaves the open damage calc alone, the bottom left trigger closes it, and the cursor is back on the move',
  );
  // The bottom left trigger opens it again, and B closes it.
  await pad(page, 6);
  await opened(page);
  const byLeft = await calcView(page);
  await page.keyboard.press('Escape');
  await shut(page);
  check(
    byLeft.pair === view.pair && (await page.evaluate(() => document.activeElement?.id)) === 'move-2',
    'The bottom left trigger opens the same view again, and B closes it',
  );
  // The cursor on a Pokémon's team button is on no move.
  await page.keyboard.press('ArrowDown');
  const onTeam = await page.evaluate(() => document.activeElement?.id || '');
  await page.keyboard.press('d');
  await opened(page);
  view = await calcView(page);
  check(
    /^switch-\d$/.test(onTeam) &&
      view.note === 'Move not selected. Put the cursor on a move, then open the damage calc.' &&
      view.result === null &&
      view.sets.length === 0,
    `With the cursor on a team button the view says "Move not selected." and shows no numbers: ${JSON.stringify([onTeam, view.note])}`,
  );
  await page.keyboard.press('Escape');
  await shut(page);
  // One of their moves: the top right bumper's key shows their row, and Up goes to their move row.
  await page.keyboard.press('2');
  await page.keyboard.press('ArrowUp');
  const theirMove = await page.evaluate(() => ({
    id: document.activeElement?.id || '',
    name: document.activeElement?.querySelector('strong')?.textContent || '',
  }));
  await page.keyboard.press('d');
  await opened(page);
  view = await calcView(page);
  check(
    /^preview-move-\d$/.test(theirMove.id) &&
      (view.note
        ? view.note === `${theirMove.name} is a status move. It deals no damage.`
        : view.pair.startsWith(`Landorus ${theirMove.name} → Grumpig `) &&
          view.attacker.name === 'Landorus' &&
          view.defender.name === 'Grumpig' &&
          RANGE.test(view.result)),
    `On one of their moves the calc is their Pokémon into yours: ${JSON.stringify([theirMove, view.pair, view.note])}`,
  );
  await page.keyboard.press('Escape');
  await shut(page);
  // v1.107.0 (Martin, 2026-12-31: "allow me to do dmg calcs against fainted pokemon"): a Pokémon that has fainted
  // can be the one a move is calculated into. It is calculated at full HP, and the top line says "Fainted · 100% HP".
  // A Pokémon that has fainted still attacks nobody: on one of its moves the view says that it has fainted.
  // Before, the view said that for either Pokémon.
  // Puts the cursor on the first fainted Pokémon of the team row that shows, and answers its name.
  const toFainted = async row => {
    const wanted = await page.evaluate(
      found => document.querySelector(`${found} button[data-fainted="true"]`)?.id || '',
      row,
    );
    for (let presses = 0; presses < 6 && (await page.evaluate(() => document.activeElement?.id)) !== wanted; presses++)
      await page.keyboard.press('ArrowRight');
    return page.evaluate(() => document.activeElement?.querySelector('.mon-name')?.textContent || '');
  };
  // Their ring goes on their fainted Pokémon, and one of your moves is calculated into it.
  await page.keyboard.press('2');
  const theirFainted = await toFainted('#opponent-roster');
  await page.keyboard.press('1');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('d');
  await opened(page);
  const intoTheirFainted = await calcView(page);
  await page.keyboard.press('Escape');
  await shut(page);
  // Your ring goes on your fainted Pokémon. Their ring is still on their fainted one, so the bumper lands on it, and
  // its moves calculate nothing. The bumper again goes to their Pokémon on the field, whose move is calculated into
  // your fainted one.
  await page.keyboard.press('ArrowDown');
  const ownFainted = await toFainted('#roster');
  await page.keyboard.press('2');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('d');
  await opened(page);
  const fromTheirFainted = await calcView(page);
  await page.keyboard.press('Escape');
  await shut(page);
  await page.keyboard.press('2');
  await page.keyboard.press('ArrowUp');
  const moveIntoFainted = await page.evaluate(() => document.activeElement?.querySelector('strong')?.textContent || '');
  await page.keyboard.press('d');
  await opened(page);
  const intoOwnFainted = await calcView(page);
  await page.keyboard.press('Escape');
  await shut(page);
  check(
    theirFainted === 'Corviknight' &&
      intoTheirFainted.pair === 'Grumpig Shadow Ball → Corviknight Fainted · 100% HP' &&
      RANGE.test(intoTheirFainted.result) &&
      intoTheirFainted.defender.name === 'Corviknight',
    `One of your moves is calculated into their Pokémon that has fainted, at full HP, and the top line says so: ${JSON.stringify([theirFainted, intoTheirFainted.pair, intoTheirFainted.result, intoTheirFainted.note])}`,
  );
  check(
    fromTheirFainted.note === 'Corviknight has fainted.' && fromTheirFainted.result === null,
    `On a move of their Pokémon that has fainted the view says that it has fainted and shows no numbers: ${JSON.stringify([fromTheirFainted.pair, fromTheirFainted.note])}`,
  );
  // The offline preview's Breloom is fainted from the battle's first line, so the app never saw its full HP and
  // cannot calculate into it: the view says its stats are not known, and no longer that it has fainted. A Pokémon of
  // yours that faints during a battle keeps the full HP the app saw, and is calculated like their fainted one.
  check(
    ownFainted === 'Breloom' &&
      moveIntoFainted !== '' &&
      intoOwnFainted.result === null &&
      ['The stats of Breloom are not known yet.', `${moveIntoFainted} is a status move. It deals no damage.`].includes(
        intoOwnFainted.note,
      ),
    `One of their moves into your Pokémon that has fainted is not refused for the faint; the offline preview's Breloom has no known full HP, so the view says its stats are not known: ${JSON.stringify([ownFainted, moveIntoFainted, intoOwnFainted.pair, intoOwnFainted.note])}`,
  );
  check(pageErrors.length === 0, `The damage calc raises no page error in a random battle: ${pageErrors.join(' | ')}`);
  await page.close();

  // A VGC battle, against the test page that stands in for Showdown's server. Their left Pokémon is Sandaconda, which
  // Smogon lists no set for, so the test hands the app sets data of its own with two sets for it.
  const sets = {
    schemaVersion: 1,
    kind: 'vgc-sets',
    source: {
      url: 'https://github.com/smogon/damage-calc',
      path: 'src/js/data/sets/champions.js',
      commit: 'a'.repeat(40),
      updatedAt: '2026-12-20T00:00:00Z',
      retrievedAt: '2026-12-22T00:00:00Z',
      sha256: 'b'.repeat(64),
    },
    pokemon: {
      Sandaconda: [
        {
          label: 'Coil Sweeper',
          year: 2026,
          letters: 'mc',
          nature: 'Adamant',
          points: {hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32},
          item: 'Lum Berry',
          ability: 'Sand Spit',
          moves: ['Coil', 'High Horsepower', 'Rock Slide', 'Protect'],
        },
        {
          label: 'Bulky Coil',
          year: 2026,
          letters: 'mc',
          nature: 'Impish',
          points: {hp: 32, atk: 0, def: 20, spa: 0, spd: 14, spe: 0},
          item: 'Leftovers',
          ability: 'Shed Skin',
          moves: ['Coil', 'High Horsepower', 'Rest', 'Protect'],
        },
      ],
    },
  };
  // Plays the test battle up to its first turn. `sheets` is what the Sheets button is set to.
  const battle = async sheetsSetting => {
    const doubles = await openPage({viewport: {width: 1080, height: 672}});
    const errors = [];
    doubles.on('pageerror', error => errors.push(String(error)));
    await doubles.route('**/data/champions-vgc-sets.json', route => route.fulfill({json: sets}));
    await doubles.goto(`${base}/test/doubles.html`);
    await doubles.waitForSelector('#switch-1');
    await doubles.evaluate(setting => {
      localStorage.setItem('ps-mve-format', 'vgc');
      localStorage.setItem(
        'ps-mve-vgc-team',
        JSON.stringify({id: 2097516, title: "Rilla & Starmie's team", format: 'gen9championsvgc2026regmc'}),
      );
      localStorage.setItem('ps-mve-vgc-sheets', setting);
    }, sheetsSetting);
    await doubles.keyboard.press('Space');
    await doubles.locator('#primary').click();
    await doubles.waitForFunction(
      () => document.querySelector('#modal').open && document.querySelector('#primary')?.textContent === 'Find Battle',
    );
    await doubles.locator('#primary').click();
    const stepIs = name =>
      doubles.waitForFunction(wanted => document.querySelector('#choices .moves')?.dataset.step === wanted, name);
    await stepIs('team');
    for (const pick of ['#switch-1', '#switch-2', '#switch-3', '#switch-4']) await doubles.locator(pick).click();
    await doubles.locator('#preview-start').click();
    await stepIs('move');
    await doubles.waitForFunction(() => document.activeElement?.id === 'move-1');
    return {doubles, errors};
  };
  const open = await battle('open');
  const doubles = open.doubles;
  await doubles.keyboard.press('d');
  await opened(doubles);
  view = await calcView(doubles);
  check(
    view.pair === 'Rillaboom Grassy Glide → Sandaconda 100% HP' &&
      view.sets.join() === 'Coil Sweeper,Bulky Coil,0 points,32 points' &&
      view.focus === 'calc-set-1' &&
      RANGE.test(view.result) &&
      view.kos.length === 1,
    `In a VGC battle the set buttons are Smogon's sets for their Pokémon and then "0 points" and "32 points": ${JSON.stringify([view.pair, view.sets, view.result, view.kos])}`,
  );
  check(
    [view.attacker, view.defender].every(
      table => table.head.join() === 'HP,Atk,Def,SpA,SpD,Spe' && table.rows.join() === 'Points,Nature',
    ) &&
      view.tablesAlike &&
      view.attacker.name === 'Rillaboom' &&
      view.defender.name === 'Sandaconda' &&
      view.attacker.read.join() === 'Atk' &&
      view.defender.read.join() === 'HP,Def' &&
      view.defender.first.join() === '2,32,0,0,0,32',
    `A VGC battle's two tables are the same shape, with a row of stat points and a row called "Nature", and the first set's points fill their table: ${JSON.stringify([view.attacker, view.defender])}`,
  );
  // Open sheets told Sandaconda's nature, Jolly: more Speed, less SpA. A set changes the stat points alone.
  check(
    view.defender.up === 6 &&
      view.defender.down === 4 &&
      view.defender.second.join('') === '−+' &&
      !/Jolly|Adamant|Impish/.test(JSON.stringify([view.attacker, view.defender])) &&
      view.lines.length === 1 &&
      /Rillaboom Grassy Glide vs\. 2 HP \/ 0 Def Sandaconda/.test(view.lines[0]),
    `With open sheets the nature is the sheet's: a "+" under Spe and a "−" under SpA, with no nature's name anywhere, and Showdown's line names the set's points: ${JSON.stringify([view.defender, view.lines])}`,
  );
  const first = view;
  await doubles.keyboard.press('ArrowRight');
  view = await calcView(doubles);
  check(
    view.focus === 'calc-set-2' &&
      view.defender.first.join() === '32,0,20,0,14,0' &&
      view.defender.up === 6 &&
      view.result !== first.result &&
      /vs\. 32 HP \/ 20 Def Sandaconda/.test(view.lines[0]),
    `Right puts the cursor on the next set button, and the calc becomes that set's, with no press of A: ${JSON.stringify([view.focus, view.defender.first, view.result])}`,
  );
  check(
    view.places === first.places,
    `Nothing in the view moves when the calc changes from one set to the next: ${view.places} against ${first.places}`,
  );
  await doubles.keyboard.press('ArrowRight');
  const least = await calcView(doubles);
  await doubles.keyboard.press('ArrowRight');
  const most = await calcView(doubles);
  const top = text => Number(text.match(/([\d.]+)%$/)[1]);
  check(
    least.focus === 'calc-set-3' &&
      most.focus === 'calc-set-4' &&
      least.defender.first.join() === '0,—,0,—,—,—' &&
      most.defender.first.join() === '32,—,32,—,—,—' &&
      top(least.result) > top(first.result) &&
      top(most.result) < top(view.result) &&
      least.places === first.places &&
      most.places === first.places,
    `"0 points" and "32 points" fill only the stats the calc reads, HP and Def, and give the most and the least damage: ${JSON.stringify([least.defender.first, least.result, most.defender.first, most.result])}`,
  );
  for (const key of ['ArrowRight', 'ArrowUp', 'ArrowDown']) await doubles.keyboard.press(key);
  check(
    (await calcView(doubles)).focus === 'calc-set-4',
    'Right on the last set button, Up and Down leave the cursor where it is',
  );
  // A press on a set button with the mouse, or a finger's tap, picks it.
  await doubles.locator('#calc-set-1').click();
  view = await calcView(doubles);
  check(
    view.focus === 'calc-set-1' && view.result === first.result && view.defender.first.join() === '2,32,0,0,0,32',
    `A tap on a set button puts the cursor on it and shows its calc: ${JSON.stringify([view.focus, view.result])}`,
  );
  check(!(await fit(doubles)).length, `A VGC battle's damage calc fits the iPad's screen: ${await fit(doubles)}`);
  await doubles.keyboard.press('d');
  await shut(doubles);
  // Among a move's targets the calc is the picked move into the Pokémon under the cursor.
  await doubles.keyboard.press('Enter');
  await doubles.waitForFunction(() => /^target-\d$/.test(document.activeElement?.id || ''));
  const target = await doubles.evaluate(() => document.activeElement.querySelector('.mon-name')?.textContent || '');
  await doubles.keyboard.press('d');
  await opened(doubles);
  view = await calcView(doubles);
  check(
    target === 'Sandaconda' && view.pair === 'Rillaboom Grassy Glide → Sandaconda 100% HP' && RANGE.test(view.result),
    `On a target button the calc is the picked move into that target: ${JSON.stringify([target, view.pair])}`,
  );
  await doubles.keyboard.press('Escape');
  await shut(doubles);
  check(
    await doubles.evaluate(() => /^target-\d$/.test(document.activeElement?.id || '')),
    'B closes the damage calc and leaves the picked move picked',
  );
  await doubles.keyboard.press('Escape');
  // One of their moves, from the open sheet: their row, then Up to their move row, whose first move is High
  // Horsepower, their Sandaconda's STAB move (v1.101.0: their moves stand in the order of move-order.mjs; before, it
  // was the sheet's second move, one press to the right).
  await doubles.keyboard.press('2');
  await doubles.waitForFunction(() => /^opponent-\d$/.test(document.activeElement?.id || ''));
  await doubles.keyboard.press('ArrowUp');
  const theirs = await doubles.evaluate(() => ({
    id: document.activeElement?.id || '',
    name: document.activeElement?.querySelector('strong')?.textContent || '',
  }));
  await doubles.keyboard.press('d');
  await opened(doubles);
  view = await calcView(doubles);
  check(
    theirs.name === 'High Horsepower' &&
      view.pair.startsWith('Sandaconda High Horsepower → Rillaboom ') &&
      view.attacker.name === 'Sandaconda' &&
      view.attacker.read.join() === 'Atk' &&
      view.attacker.first.join() === '2,32,0,0,0,32' &&
      view.defender.name === 'Rillaboom' &&
      view.defender.read.join() === 'HP,Def' &&
      view.sets.join() === 'Coil Sweeper,Bulky Coil,0 points,32 points' &&
      /^32 Atk .*Sandaconda High Horsepower vs\./.test(view.lines[0]),
    `On one of their moves the calc is their Pokémon into yours, and the set buttons are still their sets: ${JSON.stringify([theirs, view.pair, view.attacker, view.lines])}`,
  );
  await doubles.keyboard.press('ArrowRight');
  await doubles.keyboard.press('ArrowRight');
  const weakest = await calcView(doubles);
  check(
    weakest.focus === 'calc-set-3' &&
      weakest.attacker.first.join() === '—,0,—,—,—,—' &&
      top(weakest.result) < top(view.result) &&
      /^0 Atk .*Sandaconda High Horsepower vs\./.test(weakest.lines[0]),
    `"0 points" on their move gives their Pokémon no Atk points: ${JSON.stringify([weakest.attacker.first, weakest.result, weakest.lines])}`,
  );
  await doubles.keyboard.press('Escape');
  await shut(doubles);
  check(!weakest.warning, 'The damage calc raises no warning in a VGC battle');
  check(open.errors.length === 0, `The damage calc raises no page error in a VGC battle: ${open.errors.join(' | ')}`);
  await doubles.close();

  // Closed sheets: nothing tells their nature, item or ability, so a set brings its own, and the two bounds take the
  // nature that lowers or raises the stat.
  const closed = await battle('closed');
  await closed.doubles.keyboard.press('d');
  await opened(closed.doubles);
  await closed.doubles.keyboard.press('ArrowRight');
  const bulky = await calcView(closed.doubles);
  await closed.doubles.keyboard.press('ArrowRight');
  const none = await calcView(closed.doubles);
  await closed.doubles.keyboard.press('ArrowRight');
  const all = await calcView(closed.doubles);
  check(
    bulky.sets.join() === 'Coil Sweeper,Bulky Coil,0 points,32 points' &&
      bulky.defender.first.join() === '32,0,20,0,14,0' &&
      // Impish: more Def, less SpA.
      bulky.defender.up === 3 &&
      bulky.defender.down === 4 &&
      /vs\. 32 HP \/ 20\+ Def Sandaconda/.test(bulky.lines[0]),
    `With closed sheets a set brings its own nature: ${JSON.stringify([bulky.defender, bulky.lines])}`,
  );
  check(
    none.defender.first.join() === '0,—,0,—,—,—' &&
      none.defender.down === 3 &&
      none.defender.up === -1 &&
      /vs\. 0 HP \/ 0- Def Sandaconda/.test(none.lines[0]) &&
      all.defender.first.join() === '32,—,32,—,—,—' &&
      all.defender.up === 3 &&
      all.defender.down === -1 &&
      /vs\. 32 HP \/ 32\+ Def Sandaconda/.test(all.lines[0]) &&
      all.places === bulky.places &&
      none.places === bulky.places,
    `With closed sheets "0 points" takes a nature that lowers the stat and "32 points" one that raises it, so they are the least and the most any spread can do: ${JSON.stringify([none.defender, none.lines, all.defender, all.lines])}`,
  );
  // v1.105.0 (Martin, 2026-12-30: "bug == cant run dmg calcs during replays"): once a VGC battle is over the damage
  // calc still opens for the move under the cursor, here on the replay's first turn.
  await closed.doubles.keyboard.press('Escape');
  await shut(closed.doubles);
  await closed.doubles.evaluate(() =>
    window.testSocket.onmessage({data: '>battle-gen9championsvgc2026regmc-12345\n|win|mepc36363636'}),
  );
  await closed.doubles.waitForSelector('.replay-row #replay');
  await closed.doubles.locator('#first-turn').click();
  await closed.doubles.locator('[id$="move-1"]').first().focus();
  const replayMove = await closed.doubles.evaluate(() => document.activeElement?.id || '');
  await closed.doubles.keyboard.press('d');
  await opened(closed.doubles);
  const inVgcReplay = await calcView(closed.doubles);
  check(
    /move-1$/.test(replayMove) &&
      inVgcReplay.pair === 'Rillaboom Grassy Glide → Sandaconda 100% HP' &&
      RANGE.test(inVgcReplay.result),
    `Once a VGC battle is over, D on a move of its replay opens the damage calc: ${JSON.stringify([replayMove, inVgcReplay.pair, inVgcReplay.result])}`,
  );
  check(closed.errors.length === 0, `Closed sheets raise no page error: ${closed.errors.join(' | ')}`);
  await closed.doubles.close();
}
