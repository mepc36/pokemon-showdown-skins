// VGC doubles.
import {base, openPage, appVersion, check, settled, startLayout, rowCentered, fit, gamepad, pad} from './support.mjs';

export default async function () {
  // VGC doubles (v1.40.0). The server is simulated with messages a real Showdown server sent (test/doubles-fixture.json).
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
  // The places a VGC battle shares with a random battle: everything in `places` but the cells of the move row. From
  // v1.67.0 a VGC battle's moves stand over its four Pokémon, where a random battle's five cells fill the row.
  // v1.108.0: the version badge is compared on its own (clockRoom below), because a VGC battle's timer box has a third
  // row and the badge stands over the box.
  const sharedPlaces = found =>
    JSON.stringify(
      Object.fromEntries(Object.entries(found).filter(([selector]) => !/#tera|nth-child|#app-version/.test(selector))),
    );
  // v1.67.0: where the move row's cells and the team row's buttons stand from left to right, each as "left,right".
  const overTeam = () =>
    doubles.evaluate(() => {
      const across = node => {
        const box = node.getBoundingClientRect();
        return [box.left, box.right].map(value => Math.round(value * 10) / 10).join();
      };
      const mega = document.querySelector('#tera').getBoundingClientRect(),
        move = document.querySelector('#choices .moves > button').getBoundingClientRect();
      return {
        moves: [...document.querySelectorAll('#choices .moves > button:not(#tera)')].map(across),
        team: [...document.querySelectorAll('#roster > button')].map(across),
        megaAtRowEnd:
          Math.abs(mega.right - document.querySelector('#roster').getBoundingClientRect().right) < 0.5 &&
          Math.abs(mega.width - move.width) < 0.5 &&
          Math.abs(mega.top - move.top) < 0.5 &&
          Math.abs(mega.height - move.height) < 0.5,
        megaAfterMoves:
          Math.round(
            (mega.left -
              [...document.querySelectorAll('#choices .moves > button:not(#tera)')].at(-1).getBoundingClientRect()
                .right) *
              10,
          ) / 10,
      };
    });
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
  // v1.108.0 (Martin, 2027-01-01: "No i want them on different rows", "only show 2 rows for random battle", and "yes"
  // to the picture): a VGC battle's timer box has the row "Total:" between "Turn:" and "Them:". The box stands where a
  // random battle's stands and is one row taller (22.4px), and the version badge stands 23px higher, with its left
  // edge, width and height as in a random battle.
  const clockRoom = (found, timer, random, randomTimer) => {
    const at = (text, index) => Number(text.split(',')[index]);
    const grew = at(timer, 2) - at(randomTimer, 2);
    return (
      at(timer, 0) === at(randomTimer, 0) &&
      at(timer, 1) === at(randomTimer, 1) &&
      grew >= 22 &&
      grew <= 23 &&
      at(random['#app-version'], 1) - at(found['#app-version'], 1) === 23 &&
      [0, 2, 3].every(index => at(found['#app-version'], index) === at(random['#app-version'], index))
    );
  };
  const sent = () => doubles.evaluate(() => document.querySelector('#test-commands').textContent.trim().split('\n'));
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
      // Every button of the view that is open, in its order: the Start menu, the Format view, or the choice between
      // a game and a series (v1.84.0: each is one row of buttons in fixed places).
      buttons: [...document.querySelectorAll('.start-grid button')]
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
      () => document.querySelector('#modal').open && document.querySelector('#modal-title').textContent === 'Battle',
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
                  `${line.querySelector('.factor').textContent} ${line.querySelector('.move-chip')?.textContent || ''}`.trim(),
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
    () => document.querySelector('#modal').open && document.querySelector('#primary')?.textContent === 'Find Battle',
  );
  let shownMenu = await menu();
  check(
    shownMenu.buttons === 'Find Battle,Challenge User,Format: Random Battle' &&
      shownMenu.focus === 'primary' &&
      (await startLayout(doubles)),
    `The Start menu has three buttons in one row: Find Battle, Challenge User and Format, with no Forfeit outside a battle (v1.84.0): ${JSON.stringify(shownMenu)}`,
  );
  // v1.84.0 (Martin, 2026-12-26: "I also think we should handle all format questions, like open/closed, and team
  // selection, udner a menu brought up when you click "Format: VGC Reg M-C" or whatever"; on the mockup he took "try
  // 2"): the Format view has the same three buttons in every format. In Random Battle the team and the sheets are
  // decided by the format, so their buttons are off and say the answer.
  await doubles.locator('#format').click();
  await doubles.waitForFunction(() => document.querySelector('#modal').dataset.view === 'formatmenu');
  let formatView = await menu();
  check(
    formatView.title === 'Format' &&
      formatView.buttons === 'Format: Random Battle,Team: Random(off),Sheets: Closed(off)' &&
      formatView.focus === 'pick-format' &&
      (await startLayout(doubles)),
    `Format opens the Format view: the format, the team and the sheets in one row, and in Random Battle the team reads "Random" and the sheets "Closed", both off: ${JSON.stringify(formatView)}`,
  );
  await doubles.locator('#pick-format').click();
  await doubles.waitForSelector('#format-1');
  check(
    (await doubles.locator('#modal-title').innerText()) === 'Format' &&
      (await doubles.locator('#format-list button:not(.recent-empty)').allInnerTexts()).join() ===
        'Random Battle,VGC Reg M-C,VGC Reg M-C Bo3' &&
      (await doubles.locator('#format-list button').count()) === 10 &&
      (await doubles.evaluate(
        () => document.activeElement.id === 'format-1' && document.querySelector('#format-1').dataset.chosen === 'true',
      )) &&
      !(await fit(doubles)).length,
    'A on Format opens the list of formats in ten fixed cells: Random Battle, the VGC regulation the server lists and its best-of-three, with the cursor on the current one',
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
  formatView = await menu();
  await press('Escape');
  shownMenu = await menu();
  check(
    formatView.title === 'Format' &&
      formatView.buttons === 'Format: VGC Reg M-C,Team: Pick a team,Sheets: Closed' &&
      formatView.focus === 'pick-format' &&
      shownMenu.title === 'Battle' &&
      shownMenu.buttons === 'Find Battle(off),Challenge User(off),Format: VGC Reg M-C' &&
      shownMenu.focus === 'format',
    `B in the list of formats goes back to the Format view, now for VGC, with the cursor on the Format button: the team reads "Pick a team" and the sheets can be flipped. B again goes back to the Start menu with the cursor on Format, where Find Battle and Challenge User wait for a team: ${JSON.stringify(formatView)} ${JSON.stringify(shownMenu)}`,
  );
  // A challenge the app cannot accept is declined at once and adds one warning (v1.86.0). Here no team is picked yet.
  const warnings = () =>
    doubles.evaluate(() => {
      const mark = document.querySelector('#warning-mark');
      return mark.hidden ? 0 : Number(mark.querySelector('strong').textContent);
    });
  const warningsBefore = await warnings();
  await doubles.evaluate(() =>
    window.testSocket.onmessage({
      data: '|pm| Tester| mepc36363636|/challenge gen9championsvgc2026regmc|gen9championsvgc2026regmc|||',
    }),
  );
  const afterNoTeam = await menu();
  check(
    (await sent()).at(-1) === '|/reject Tester' &&
      (await doubles.locator('#challenge-incoming').isHidden()) &&
      (await warnings()) === warningsBefore + 1 &&
      afterNoTeam.title === 'Battle' &&
      afterNoTeam.focus === 'format',
    `A VGC challenge that arrives while no team is picked is declined at once, shows no question, adds one warning to the ⚠️ mark, and leaves the Start menu and its cursor alone: ${(await sent()).at(-1)} ${await warnings()} ${JSON.stringify(afterNoTeam)}`,
  );
  // The line itself is read in the Errors view, which takes the ⚠️ mark away; then the Start menu opens again as it was.
  const declinedLines = () =>
    doubles.evaluate(() =>
      [...document.querySelectorAll('.error-entry')]
        .filter(entry => entry.querySelector('small').textContent.includes('warning'))
        .map(entry => entry.querySelector('p').textContent)
        .filter(text => / challenged you to /.test(text)),
    );
  const closeViews = async () => {
    for (let presses = 0; presses < 3 && (await doubles.locator('dialog[open]').count()); presses++)
      await press('Escape');
  };
  await closeViews();
  await press('Tab');
  await doubles.locator('#admin').click();
  await doubles.locator('#errors').click();
  const noTeamLines = await declinedLines();
  const marksLeft = await warnings();
  await closeViews();
  await startMenu();
  shownMenu = await menu();
  check(
    noTeamLines.join('|') ===
      'Tester challenged you to VGC Reg M-C. No team is picked, so the app declined the challenge.' &&
      marksLeft === 0 &&
      shownMenu.focus === 'format',
    `The Errors view has the warning as one line that names the challenger, the format as the Start menu names it, and the reason; opening it takes the ⚠️ mark away: ${JSON.stringify(noTeamLines)} ${marksLeft} ${JSON.stringify(shownMenu)}`,
  );
  await press('Enter');
  await doubles.locator('#vgc-team').click();
  await doubles.waitForSelector('#team-1');
  check(
    (await doubles.locator('#modal-title').innerText()) === 'VGC team' &&
      (await doubles.locator('#team-list button:not(.recent-empty) .team-title').allInnerTexts()).join('|') ===
        "old reg team|Rilla & Starmie's team" &&
      (await doubles.locator('#team-list button').count()) === 5 &&
      (await doubles.evaluate(() => document.activeElement.id)) === 'team-1' &&
      (await sent()).includes('|/join view-teams-all-mepc36363636-200') &&
      !(await fit(doubles)).length,
    "Pick a team lists the account's uploaded VGC teams in five fixed cells, in alphabetical order while none was ever used, whatever the case of the first letter, with the cursor on the first",
  );
  check(
    await doubles.evaluate(() =>
      ['::before', '::after'].every(
        side => getComputedStyle(document.querySelector('#teams-status'), side).visibility === 'hidden',
      ),
    ),
    'A team list of one page shows no arrow on its page line',
  );
  // v1.67.0 (Martin, 2026-12-14: "Most recently used at top"): A marks a team, which makes it the most recently used
  // one. It goes to the top of the list, and the cursor goes with it.
  await press('ArrowDown', 'Enter');
  check(
    (await doubles.locator('#modal-title').innerText()) === 'VGC team' &&
      (await doubles.locator('#team-list button:not(.recent-empty) .team-title').allInnerTexts()).join('|') ===
        "Rilla & Starmie's team|old reg team" &&
      (await doubles.evaluate(
        () => document.activeElement.id === 'team-1' && document.querySelector('#team-1').dataset.chosen === 'true',
      )),
    'A marks a team and stays in the list, and the marked team goes to the top with the cursor on it',
  );
  await press('Escape');
  formatView = await menu();
  await press('Escape');
  shownMenu = await menu();
  check(
    formatView.title === 'Format' &&
      formatView.buttons === "Format: VGC Reg M-C,Team: Rilla & Starmie's team,Sheets: Closed" &&
      formatView.focus === 'vgc-team' &&
      shownMenu.title === 'Battle' &&
      shownMenu.buttons === 'Find Battle,Challenge User,Format: VGC Reg M-C' &&
      shownMenu.focus === 'format',
    `B in the team list goes back to the Format view with the cursor on the team button, which now reads the team's name; B again goes back to the Start menu, where both buttons are live: ${JSON.stringify(formatView)} ${JSON.stringify(shownMenu)}`,
  );
  await press('ArrowLeft', 'ArrowLeft', 'Enter');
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
  // At team preview no move row is drawn, so the damage calc's button does nothing and opens no view (v1.90.0).
  await press('d');
  check(
    (await doubles.locator('dialog[open]').count()) === 0,
    'At team preview the key D opens no damage calc and no "Move not selected."',
  );
  let shown = await row();
  // v1.64.0 (Martin, 2026-12-07): their six Pokémon from the team preview stand in their side panel in two rows of
  // three, right above the names. All six start gray; a Pokémon gets its color when it comes onto the field.
  // `side` is 'foe' for their six and 'own' for your own six (v1.92.0), which stand in your side panel.
  const sixOf = (side = 'foe') =>
    doubles.evaluate(side => {
      const six = document.querySelector(`#${side}-six`),
        box = element => {
          const found = element.getBoundingClientRect();
          return [found.left, found.top, found.right, found.bottom].map(value => Math.round(value * 10) / 10);
        };
      const cells = [...six.querySelectorAll('.six-cell')];
      return {
        hidden: six.hidden,
        states: cells.map(cell => `${cell.getAttribute('aria-label')}`).join(' | '),
        // Each cell's column and row, read off the screen: "11" is the left column's upper cell.
        places: cells
          .map(cell => {
            const lefts = [...new Set(cells.map(found => Math.round(found.getBoundingClientRect().left)))],
              tops = [...new Set(cells.map(found => Math.round(found.getBoundingClientRect().top)))];
            const at = (list, value) => list.sort((first, second) => first - second).indexOf(Math.round(value)) + 1;
            return `${at(lefts, cell.getBoundingClientRect().left)}${at(tops, cell.getBoundingClientRect().top)}`;
          })
          .join(),
        ringed: cells
          .filter(cell => cell.dataset.ring === 'true')
          .map(cell => cell.getAttribute('aria-label'))
          .join(),
        icons: cells.every(cell => /url\(/.test(cell.querySelector('.picon').getAttribute('style') || '')),
        rows: [...new Set(cells.map(cell => Math.round(cell.getBoundingClientRect().top)))].length,
        // How wide a cell is, and how far the middle of the cells is from the middle of the six's own box.
        cell: Math.round(cells[0]?.getBoundingClientRect().width || 0),
        offMiddle: cells.length
          ? Math.round(
              (Math.min(...cells.map(cell => cell.getBoundingClientRect().left)) +
                Math.max(...cells.map(cell => cell.getBoundingClientRect().right))) /
                2 -
                (six.getBoundingClientRect().left + six.getBoundingClientRect().right) / 2,
            )
          : null,
        columns: [...new Set(cells.map(cell => Math.round(cell.getBoundingClientRect().left)))].length,
        box: box(six),
        panel: box(document.querySelector(`#matchup-${side}`)),
        names: box(document.querySelector('#foe-name')),
        rowsEnd: Math.max(
          0,
          ...[...document.querySelector(`#matchup-${side}`).children].map(
            child => child.getBoundingClientRect().bottom,
          ),
        ),
      };
    }, side);
  // `columns`: three while one of theirs is not seen yet, and two once the two they left behind are gone (v1.102.0).
  const sixInPlace = (six, columns = 3) =>
    six.rows === 2 &&
    six.columns === columns &&
    six.icons &&
    six.box[0] >= six.panel[0] + 7 &&
    six.box[2] <= six.panel[2] - 7 &&
    six.box[3] <= six.names[1] &&
    six.box[1] >= six.rowsEnd;
  let six = await sixOf();
  const cellAmongSix = six.cell;
  check(
    !six.hidden &&
      six.states ===
        'Inteleon, not seen yet | Sandaconda, not seen yet | Farfetch’d, not seen yet | Rampardos, not seen yet | Malamar, not seen yet | Wyrdeer, not seen yet' &&
      six.places === '11,21,31,12,22,32' &&
      sixInPlace(six),
    `At team preview their six Pokémon stand in their side panel in two rows of three above the names, in the team's order, all of them not seen yet: ${JSON.stringify(six)}`,
  );
  const sixAtPreview = JSON.stringify(six.box);
  // v1.92.0 (Martin, 2026-12-27: "render my 6 mons underneath my moves in vgc doubles format"): your own six stand in
  // your side panel, under the list of moves and above the place of a finger's Select, Start and Chat (126px up from
  // the battle view's bottom edge), in cells as wide as theirs. At team preview nobody is picked yet.
  // `columns`: three at team preview, and two during a battle, when only the four you brought show (v1.102.0).
  const ownSixInPlace = (own, columns = 3) =>
    own.rows === 2 &&
    own.columns === columns &&
    own.icons &&
    own.cell === cellAmongSix &&
    own.box[0] >= own.panel[0] + 7 &&
    own.box[2] <= own.panel[2] - 7 &&
    own.box[1] >= own.rowsEnd &&
    own.box[3] <= own.panel[3] - 126;
  let ownSix = await sixOf('own');
  check(
    !ownSix.hidden &&
      ownSix.states ===
        'Rillaboom, not picked yet | Wyrdeer, not picked yet | Hawlucha, not picked yet | Feraligatr, not picked yet | Infernape, not picked yet | Starmie, not picked yet' &&
      ownSix.places === '11,21,31,12,22,32' &&
      ownSixInPlace(ownSix),
    `At team preview your own six stand in your side panel under the list of moves, in the team's order, all of them not picked yet: ${JSON.stringify(ownSix)}`,
  );
  const ownSixAtPreview = JSON.stringify(ownSix.box);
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
    sharedPlaces(await places()) === sharedPlaces(randomPlaces) &&
      clockRoom(await places(), await timerPlace(), randomPlaces, randomTimer) &&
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
    `At team preview the field and both side panels sit where a random battle has them, the timer box stands in a random battle's place one row taller with the version badge 23px higher, the hidden move row keeps its room, and the team row holds seven equal cells in the same band: ${previewCells.join(' ')}`,
  );
  // v1.79.0 (Martin, 2026-12-21: "i should be able to review both their and my own pokemon's moves items etc. info in
  // the side panels during team preview too"). The two rings work at team preview: at rest they are on the first
  // Pokémon of each team, and the cursor on a team button moves that side's ring. Until then both panels held dashes.
  const ringOnSix = () =>
    doubles.evaluate(() =>
      [...document.querySelectorAll('#foe-six .six-cell[data-ring="true"]')]
        .map(cell => cell.getAttribute('aria-label').split(',')[0])
        .join(),
    );
  const atPreview = {panels: await panelSays(), ring: await ringOnSix()};
  await press('2');
  shown = await row();
  look = await previewLook();
  check(
    shown.foe.join() === 'Inteleon,Sandaconda,Farfetch’d,Rampardos,Malamar,Wyrdeer' &&
      shown.focus === 'opponent-1' &&
      !look.colors.includes(YELLOW),
    'The top right bumper shows their six Pokémon at team preview, with no color either',
  );
  await press('ArrowRight');
  const previewSecond = {panels: await panelSays(), ring: await ringOnSix()};
  await press('ArrowLeft');
  check(
    atPreview.panels.own.names === 'Rillaboom' &&
      atPreview.panels.foe.names === 'Inteleon' &&
      atPreview.panels.own.rows.split('|').length >= 2 &&
      atPreview.panels.own.stats === '' &&
      atPreview.ring === 'Inteleon' &&
      previewSecond.panels.own.names === 'Rillaboom' &&
      previewSecond.ring === 'Sandaconda',
    `At team preview the side panels compare your ringed Pokémon with their ringed Pokémon: the first of each team at the start, and the Pokémon under the cursor in their row after the bumper: ${JSON.stringify(atPreview.panels.own)} ${atPreview.ring} / ${previewSecond.panels.own.names} ${previewSecond.ring}`,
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
      sharedPlaces(await places()) === sharedPlaces(randomPlaces) &&
      JSON.stringify(await teamCells()) === JSON.stringify(previewCells),
    'The fourth pick enables Start and moves the cursor onto it, and nothing on the screen has moved',
  );
  await press('Enter');
  await stepIs('move');
  shown = await row();
  commands = await sent();
  // v1.70.1: a VGC battle writes a part of its controls only when the part changed, as a random battle does. The
  // battle view is drawn again (a chat line arrives), and the named buttons must be the same nodes with the cursor
  // where it was. Returns what was replaced, or '' when nothing was.
  const redrawKeeps = selectors =>
    doubles.evaluate(selectors => {
      const before = selectors.map(selector => document.querySelector(selector)),
        cursorBefore = document.activeElement;
      window.testSocket.onmessage({data: '>battle-gen9championsvgc2026regmc-12345\n|c|+Spectator|hello'});
      const replaced = selectors.filter(
        (selector, at) => !before[at] || document.querySelector(selector) !== before[at],
      );
      if (document.activeElement !== cursorBefore) replaced.push('the cursor');
      return replaced.join(', ');
    }, selectors);
  const movesKept = await redrawKeeps(['#move-1', '#move-4', '#tera', '#switch-1', '#opponent-1']);
  check(
    movesKept === '',
    `A redraw that changes nothing leaves the move buttons, Mega, the team buttons and the cursor of a VGC battle in place${movesKept ? `; replaced: ${movesKept}` : ''}`,
  );
  // Their two Pokémon on the field have their color; the other four are still gray. The six have not moved.
  await doubles.waitForFunction(
    () => document.querySelectorAll('#foe-six .six-cell[data-state="active"]').length === 2,
  );
  six = await sixOf();
  const sixLooks = await doubles.evaluate(() => {
    const cell = document.querySelector('#foe-six .six-cell'),
      kept = cell.dataset.state;
    const looks = ['active', 'inactive', 'fainted', 'possible'].map(state => {
      cell.dataset.state = state;
      const look = getComputedStyle(cell),
        picture = getComputedStyle(cell.querySelector('.picon'));
      return [
        look.backgroundColor,
        look.borderTopColor,
        look.borderTopStyle,
        picture.filter,
        picture.opacity,
        getComputedStyle(cell, '::after').content,
      ].join(' ');
    });
    cell.dataset.state = kept;
    return looks;
  });
  // v1.92.0 (Martin, 2026-12-27: "the unbrought pokemon should always be far right column, the active pokemon should be
  // in far left column. pokemon in back in middle column. make sure rules for their 6 are the same"): the two on the
  // field stand in the left column, and the four nobody has seen fill the middle and the right.
  // v1.102.0 (Martin, 2026-12-29: "I want to just delete their sprites entirely. Some only show 4 not 6. Do same for my
  // side", "make my active pokemon appear in far right column not far left. And my bench pokemon in left column"): of
  // your own, only the four you brought show, as the mirror of theirs: the two in the back in the left column, the two
  // on the field in the right one. The four stand in the middle of the six's box, each cell as wide as among six.
  const ownCellAtPreview = ownSix.cell;
  ownSix = await sixOf('own');
  check(
    ownSix.states ===
      'Rillaboom, on the field | Starmie, on the field | Wyrdeer, not on the field | Feraligatr, not on the field' &&
      ownSix.places === '21,22,11,12' &&
      ownSix.columns === 2 &&
      ownSix.offMiddle === 0 &&
      ownSix.cell === ownCellAtPreview &&
      ownSix.ringed === 'Rillaboom, on the field' &&
      ownSixInPlace(ownSix, 2) &&
      JSON.stringify(ownSix.box) === ownSixAtPreview &&
      (await doubles.evaluate(() =>
        ['on the field', 'not on the field']
          .map(words => {
            const cell = [...document.querySelectorAll('#own-six .six-cell')].find(found =>
              found.getAttribute('aria-label').endsWith(`, ${words}`),
            );
            return getComputedStyle(cell).backgroundColor;
          })
          .join(' '),
      )) === 'rgb(201, 237, 214) rgb(251, 238, 181)',
    `In the battle only the four you brought show in your side panel, the two in the back at the left in yellow and the two on the field at the right in green, in the middle of the place the six had at team preview and each as wide as then, with your ring round the one that is choosing: ${JSON.stringify(ownSix)}`,
  );
  check(
    six.states ===
      'Sandaconda, on the field | Inteleon, on the field | Farfetch’d, not seen yet | Rampardos, not seen yet | Malamar, not seen yet | Wyrdeer, not seen yet' &&
      six.places === '11,12,21,22,31,32' &&
      sixInPlace(six) &&
      JSON.stringify(six.box) === sixAtPreview &&
      new Set(sixLooks).size === 4 &&
      sixLooks[0].startsWith('rgb(201, 237, 214) rgb(29, 78, 137) solid none 1') &&
      sixLooks[1].startsWith('rgb(251, 238, 181) rgb(224, 201, 106) solid none 1') &&
      sixLooks[2].startsWith('rgb(243, 196, 196) rgb(220, 154, 154) solid grayscale(1) 0.45') &&
      sixLooks[3].startsWith('rgb(231, 235, 239) rgb(196, 205, 213) solid grayscale(1) 0.45'),
    `In the battle their two Pokémon on the field are in color in the left column and the other four gray, the six keep their place, and each of the four states a cell can show has a look of its own: ${JSON.stringify({six, sixLooks})}`,
  );
  // v1.54.0: their name shows in a VGC battle too. v1.58.0: your name, "vs." and their name, on three lines in their side panel.
  // v1.81.0 (Martin, 2026-12-21: "get rid of the "vs." part in the bototm of opponent side panel"): two lines, with no "vs.".
  check(
    await doubles.evaluate(() => {
      const name = document.querySelector('#foe-name');
      return !name.hidden && [...name.children].map(line => line.textContent).join('|') === 'mepc36363636|Opponent';
    }),
    'A VGC battle shows your name and their name on two lines at the bottom of their side panel, with no "vs."',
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
    turnLook.choosing === PRESSED && /inset/.test(turnLook.shadow) && turnLook.partner !== PRESSED && turnLook.sameSize,
    `The team button of the Pokémon that is choosing has the pressed look, not a ring, and keeps its size: ${JSON.stringify(turnLook)}`,
  );
  const battlePlaces = JSON.stringify(await places());
  const panelText = await doubles.evaluate(() =>
    ['#matchup-own', '#matchup-foe']
      .map(selector => document.querySelector(selector).innerText.replace(/\s+/g, ' ').trim())
      .join(' | '),
  );
  // v1.74.0 (Martin, 2026-12-21: "why arent our side panels displayinfg our moves and items"): the panels are filled
  // on the move row too. Before, they were filled only while a target was picked.
  check(
    JSON.stringify(await panels()) === JSON.stringify(randomPanels) &&
      panelText ===
        'Rillaboom Grassy Surge Nature: Neutral 2x Grassy Glide 2x Wood Hammer 1x Fake Out 1x U-turn | Sandaconda Sand Spit / Shed Skin / Sand Veil',
    `In a doubles battle both side panels show at the size a random battle gives them; on the move row they compare the Pokémon that is choosing with their left Pokémon. Each panel reads, from the top, its own Pokémon's name, its ability (every ability theirs can have, while closed sheets tell none), the word "Nature:" before your nature, one Speed box, and the moves at the bottom (v1.85.0): ${panelText}`,
  );
  check(
    sharedPlaces(JSON.parse(battlePlaces)) === sharedPlaces(randomPlaces) &&
      clockRoom(JSON.parse(battlePlaces), await timerPlace(), randomPlaces, randomTimer) &&
      (await doubles.locator('#app-version').innerText()) === appVersion,
    "In the battle the move row as a whole and the team row sit exactly where a random battle has them; the timer box stands in a random battle's place one row taller, and the version badge 23px higher",
  );
  // v1.67.0 (Martin, 2026-12-10: "center the moves over the mon roster btns in dobules format"): each of the four
  // moves stands right over one of his four Pokémon, which stand in the middle four of the team row's six cells, and
  // the cell of Mega Evolution, hidden here, is the sixth, at the row's right end. Before, the moves started at the
  // far left. It holds at every screen size the app is tested at.
  const overTeamAt = [];
  for (const [width, height] of [
    [1180, 820],
    [1180, 700],
    [1024, 650],
    [1000, 622],
    [1024, 540],
    [1180, 820],
  ]) {
    await doubles.setViewportSize({width, height});
    // Two frames, so the page has laid itself out at the new size.
    await settled(
      doubles,
      () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))),
    );
    const found = await overTeam();
    overTeamAt.push({
      size: `${width}x${height}`,
      ...found,
      right:
        found.moves.length === 4 &&
        found.team.length === 4 &&
        found.moves.join(' ') === found.team.join(' ') &&
        found.megaAtRowEnd &&
        found.megaAfterMoves === 5,
    });
  }
  check(
    overTeamAt.every(found => found.right) && JSON.stringify(await places()) === battlePlaces,
    `In a VGC battle each move stands right over one of your four Pokémon and Mega Evolution's cell is the row's last, at every screen size: ${JSON.stringify(overTeamAt)}`,
  );
  check(
    JSON.stringify(await teamCells()) === JSON.stringify(randomCells.slice(1, 5)) &&
      (await doubles.evaluate(
        () => getComputedStyle(document.querySelector('#roster button:nth-child(3)')).backgroundColor,
      )) === YELLOW,
    "Your four Pokémon sit in the middle four of the team row's six cells, each exactly where a random battle has a cell, and the bench is yellow again",
  );
  // v1.108.0 (Martin, 2027-01-01: "in vgc we are showing only one timer, the timer per turn. not the overall timer",
  // then "No i want them on different rows"): a VGC battle's timer box reads "Turn:", "Total:" and "Them:" from the
  // top, each on a row of its own. The test page's server sends "Time left: 45 sec this turn | 420 sec total".
  const clockLook = () =>
    doubles.evaluate(() => {
      const edges = node => {
        const box = node.getBoundingClientRect();
        return {top: box.top, bottom: box.bottom, left: box.left, right: box.right};
      };
      const rows = [...document.querySelectorAll('#battle-timer .timer-row')].filter(row => !row.hidden);
      const fingers = [...document.querySelectorAll('.finger-button')].map(edges);
      return {
        flag: document.querySelector('#arena-wrap').dataset.totalClock,
        labels: rows.map(row => row.querySelector('.timer-who').textContent).join(' '),
        values: rows.map(row => row.lastElementChild.textContent),
        red: rows.map(row => getComputedStyle(row).color === 'rgb(197, 30, 38)'),
        lefts: rows.map(row => Math.round(row.lastElementChild.getBoundingClientRect().left * 10) / 10),
        cut: rows.some(row => row.lastElementChild.scrollWidth > row.lastElementChild.clientWidth),
        box: edges(document.querySelector('#battle-timer')),
        badge: edges(document.querySelector('#app-version')),
        six: edges(document.querySelector('#own-six')),
        panel: edges(document.querySelector('#matchup-own')),
        panelEnd: Math.max(
          ...[...document.querySelector('#matchup-own').children].map(row => row.getBoundingClientRect().bottom),
        ),
        fingerTop: Math.min(...fingers.map(box => box.top)),
        fingerBottom: Math.max(...fingers.map(box => box.bottom)),
      };
    });
  const clockSeconds = text => {
    const [minutes, seconds] = text.split(':').map(Number);
    return minutes * 60 + seconds;
  };
  let clocks = await clockLook();
  check(
    clocks.flag === 'true' &&
      clocks.labels === 'Turn: Total: Them:' &&
      /^0:[34]\d$/.test(clocks.values[0]) &&
      clockSeconds(clocks.values[1]) - clockSeconds(clocks.values[0]) === 375 &&
      clocks.values[2] === '—' &&
      clocks.lefts.every(left => Math.abs(left - clocks.lefts[0]) < 0.5) &&
      !clocks.cut &&
      !clocks.red.includes(true),
    `A VGC battle's timer box has three rows, "Turn:", "Total:" and "Them:", and the total counts down with the turn clock, 375 seconds over it; the three clocks start at one left edge and none is cut: ${JSON.stringify({labels: clocks.labels, values: clocks.values, lefts: clocks.lefts})}`,
  );
  // The third row makes the box grow upward, so what stands over it in your side panel's column stands higher: the
  // version badge, the finger's three buttons and your six. None of them may touch another, or your panel's last row.
  const clockRoomAt = [];
  for (const [width, height] of [
    [1180, 700],
    [1080, 672],
    [1024, 650],
    [1000, 622],
    [1180, 820],
  ]) {
    await doubles.setViewportSize({width, height});
    await settled(
      doubles,
      () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))),
    );
    await doubles.evaluate(() => document.body.classList.add('finger'));
    const found = await clockLook();
    await doubles.evaluate(() => document.body.classList.remove('finger'));
    clockRoomAt.push({
      size: `${width}x${height}`,
      boxUnderBadge: Math.round(found.box.top - found.badge.bottom),
      badgeUnderFingers: Math.round(found.badge.top - found.fingerBottom),
      fingersUnderSix: Math.round(found.fingerTop - found.six.bottom),
      sixUnderMoves: Math.round(found.six.top - found.panelEnd),
      inPanel: found.box.left >= found.panel.left && found.box.right <= found.panel.right && !found.cut,
    });
  }
  check(
    clockRoomAt.every(
      found =>
        found.boxUnderBadge >= 3 &&
        found.badgeUnderFingers >= 3 &&
        found.fingersUnderSix >= 3 &&
        found.sixUnderMoves >= 3 &&
        found.inPanel,
    ) && JSON.stringify(await places()) === battlePlaces,
    `At every screen size the three-row timer box stays inside your side panel's column, and the version badge, the finger's buttons, your six and your panel's rows each keep clear of the next: ${JSON.stringify(clockRoomAt)}`,
  );
  // Each of your two clocks turns red at 30 seconds, as your one clock does in a random battle.
  await doubles.evaluate(() =>
    window.testSocket.onmessage({
      data: '>battle-gen9championsvgc2026regmc-12345\n|inactive|Time left: 55 sec this turn | 30 sec total',
    }),
  );
  clocks = await clockLook();
  const oneRed = {values: clocks.values, red: clocks.red};
  await doubles.evaluate(() =>
    window.testSocket.onmessage({
      data: '>battle-gen9championsvgc2026regmc-12345\n|inactive|Time left: 25 sec this turn | 25 sec total',
    }),
  );
  clocks = await clockLook();
  const bothRed = {values: clocks.values, red: clocks.red};
  await doubles.evaluate(() =>
    window.testSocket.onmessage({
      data: '>battle-gen9championsvgc2026regmc-12345\n|inactive|Time left: 45 sec this turn | 420 sec total',
    }),
  );
  clocks = await clockLook();
  check(
    /^0:5\d$/.test(oneRed.values[0]) &&
      /^0:(30|2\d)$/.test(oneRed.values[1]) &&
      oneRed.red.join() === 'false,true,false' &&
      bothRed.values[0] === bothRed.values[1] &&
      bothRed.red.join() === 'true,true,false' &&
      !clocks.red.includes(true) &&
      JSON.stringify(await places()) === battlePlaces,
    `Your total clock turns red at 30 seconds by itself, your turn clock too at 30, and nothing on the battle view moves: ${JSON.stringify({oneRed, bothRed})}`,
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
  const targetsKept = await redrawKeeps(['#targets .target-cell[data-nav]', '#targets']);
  check(
    targetsKept === '' && (await doubles.evaluate(() => !!document.activeElement?.matches('#targets .target-cell'))),
    `A redraw that changes nothing leaves the target buttons and the cursor on its target in place${targetsKept ? `; replaced: ${targetsKept}` : ''}`,
  );
  let said = await panelSays();
  check(
    said.own.names === 'Rillaboom' &&
      said.own.rows === '0x Sandaconda|2x Inteleon|2x Starmie' &&
      said.own.ally === 'false,false,true' &&
      said.own.chips === `${RED_CHIP}|${GREEN_CHIP}|${RED_CHIP}` &&
      said.foe.names === '—' &&
      said.foe.rows === '' &&
      said.own.stats === '' &&
      said.foe.stats === '' &&
      (await doubles.evaluate(() => !!document.querySelector('#target-user'))),
    `A move that hits everyone next to the user lists each Pokémon it hits in the left panel, with your partner's row colored the other way round, no stat box in either panel, and nothing in the right panel: ${JSON.stringify(said)}`,
  );
  // v1.64.0 (Martin, 2026-12-07): every Pokémon has a target button of its own with its icon, also for a move that
  // hits several ("still render 4 separate buttons. Just select more of them with the cursor"). The cursor stands on
  // the first Pokémon the move hits, and its ring goes round every other one the move hits too.
  const cellsOf = () =>
    doubles.evaluate(() =>
      [...document.querySelectorAll('#targets .target-cell')].map(cell => {
        const look = getComputedStyle(cell),
          box = cell.getBoundingClientRect();
        return {
          id: cell.id,
          name: cell.querySelector('strong').textContent.trim(),
          word: cell.querySelector('small span').textContent,
          icon: /url\(/.test(cell.querySelector(':scope > .picon')?.getAttribute('style') || ''),
          ring: look.outlineStyle === 'solid' && parseFloat(look.outlineWidth) === 4,
          cursor: cell === document.activeElement,
          size: `${Math.round(box.width)}x${Math.round(box.height)}`,
          place: `${Math.round(box.left)},${Math.round(box.top)}`,
        };
      }),
    );
  const cellLine = cells =>
    cells
      .map(
        cell => `${cell.id}:${cell.name}:${cell.word}:${cell.ring ? 'ring' : 'plain'}${cell.cursor ? ':cursor' : ''}`,
      )
      .join(' ');
  const fourApart = cells =>
    cells.every(cell => cell.icon) &&
    new Set(cells.map(cell => cell.size)).size === 1 &&
    new Set(cells.map(cell => cell.place)).size === cells.length;
  let cells = await cellsOf();
  check(
    cellLine(cells) ===
      'target-1:Sandaconda:Foe:ring:cursor target-linked-2:Inteleon:Foe:ring target-linked-4:Starmie:Partner:ring target-user:Rillaboom:Using:plain' &&
      fourApart(cells) &&
      JSON.stringify((await sixOf()).box) === sixAtPreview &&
      sixInPlace(await sixOf()),
    `A move that hits everyone next to the user shows four buttons of one size, each with its Pokémon's icon, and the cursor's ring round the three others; their six stay in their place under the panel's rows while a target is picked: ${JSON.stringify(cells)}`,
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
  cells = await cellsOf();
  check(
    cellLine(cells) ===
      'target-1:Sandaconda:Foe:ring:cursor target-linked-2:Inteleon:Foe:ring target-user:Rillaboom:Using:plain' &&
      fourApart(cells),
    `A move that hits both of theirs rings their two buttons and has none for your partner: ${JSON.stringify(cells)}`,
  );
  // Y on a move that hits several Pokémon opens the move's page, as before.
  await press('i');
  const spreadPage = await doubles.evaluate(() => document.querySelector('#modal-title')?.textContent || '');
  await press('Escape');
  check(spreadPage.includes('Icy Wind'), `Y on a move that hits several Pokémon opens the move's page: ${spreadPage}`);
  // A press on the second Pokémon's button sends the move like a press on the first: the right Pokémon is asked next.
  await doubles.locator('#target-linked-2').click();
  await stepIs('move');
  const afterSpread = await doubles.evaluate(() => document.querySelector('#notice')?.textContent || '');
  await press('Escape');
  await stepIs('move');
  check(
    await doubles.evaluate(() => document.querySelector('#move-1 strong')?.textContent === 'Discharge'),
    `A press on the second button of a move that hits several Pokémon picks the move, and B takes it back: ${afterSpread}`,
  );
  await doubles.evaluate(() =>
    window.testSocket.onmessage({data: `>battle-gen9championsvgc2026regmc-12345\n|request|${window.keptRequest}`}),
  );
  await doubles.waitForFunction(
    () =>
      document.querySelector('#move-1 strong')?.textContent === 'Grassy Glide' &&
      document.activeElement?.id === 'move-1',
  );
  said = await panelSays();
  const panelMarkup = () =>
    doubles.evaluate(() => ['own', 'foe'].map(side => document.querySelector(`#matchup-${side}`).innerHTML).join('|'));
  const onFirstMove = await panelMarkup();
  check(
    said.own.names === 'Rillaboom' &&
      said.own.rows === '2x Grassy Glide|2x Wood Hammer|1x Fake Out|1x U-turn' &&
      said.own.stats === '' &&
      said.foe.names === 'Sandaconda',
    `Back among the moves the panels compare the Pokémon that is choosing with their left Pokémon, with all of its moves: ${JSON.stringify(said.own)} ${said.foe.names}`,
  );
  // The two rings (v1.78.0; Martin, 2026-12-21: "is there a way we can have two cursors? one for my own side, one for
  // their side, to really make comparisons easier?"). The side panels compare your ringed Pokémon with their ringed
  // Pokémon. The cursor on a button of their team row puts their ring there, on the field or not, and the cursor on
  // a button of your team row puts your ring there. Each ring stays where it was left when the other row shows.
  // `rings` reads where both are drawn: the one of their six with the ring, and the team buttons with one.
  const namesNow = async () => {
    const now = await panelSays();
    return `${await doubles.evaluate(() => document.activeElement.id)}=${now.own.names}/${now.foe.names}`;
  };
  const ringsNow = () =>
    doubles.evaluate(() => ({
      six: [...document.querySelectorAll('#foe-six .six-cell[data-ring="true"]')]
        .map(cell => cell.getAttribute('aria-label').split(',')[0])
        .join(),
      sixLook: (cell => (cell ? `${getComputedStyle(cell).outlineStyle} ${getComputedStyle(cell).outlineWidth}` : ''))(
        document.querySelector('#foe-six .six-cell[data-ring="true"]'),
      ),
      buttons: [
        ...document.querySelectorAll('#roster button[data-ring="true"], #opponent-roster button[data-ring="true"]'),
      ]
        .map(button => button.id)
        .join(),
      focus: document.activeElement?.id || '',
    }));
  const ringsAtStart = await ringsNow();
  await press('2');
  await doubles.waitForFunction(() => document.activeElement?.id?.startsWith('opponent-'));
  const overTheirs = [];
  for (let at = 0; at < 6; at++) {
    overTheirs.push(await namesNow());
    await press('ArrowRight');
  }
  check(
    ringsAtStart.six === 'Sandaconda' &&
      ringsAtStart.sixLook === 'solid 4px' &&
      overTheirs.join() ===
        'opponent-2=Rillaboom/Sandaconda,opponent-1=Rillaboom/Inteleon,opponent-3=Rillaboom/Farfetch’d,opponent-4=Rillaboom/Rampardos,opponent-5=Rillaboom/Malamar,opponent-6=Rillaboom/Wyrdeer',
    `Their ring starts on their left Pokémon, drawn round it among their six like the cursor; the bumper to their row lands the cursor on it, and the cursor on each of their six puts the ring there, on the field or not: ${JSON.stringify(ringsAtStart)} ${overTheirs.join()}`,
  );
  // Their ring is left on Inteleon, their right Pokémon, and the bumper goes back to your moves.
  // v1.83.0 (Martin, 2026-12-26: "undo feature where flipping from their side to my side resets cursors to active mons;
  // make ZR reset both side's cursor to active mons"): a ring stays where it was left when the bumper or B goes back
  // to your row, as in v1.78.0 to v1.80.0, and the bottom right trigger (button 7) or the key R puts both rings back
  // to rest. (In v1.81.0 and v1.82.0 the way back to your row did that.)
  await doubles.locator('#opponent-1').focus();
  await press('1');
  await doubles.waitForFunction(() => document.activeElement?.id === 'move-1');
  const ringLeft = {names: await namesNow(), rings: await ringsNow()};
  check(
    ringLeft.names === 'move-1=Rillaboom/Inteleon' &&
      ringLeft.rings.six === 'Inteleon' &&
      ringLeft.rings.buttons === 'opponent-1',
    `Back on your moves their ring stays on the Pokémon it was left on, and the panels keep comparing with it: ${JSON.stringify(ringLeft)}`,
  );
  // Your ring: the cursor on each of your four. Then, from a Pokémon on your bench, the bumper to their row and back:
  // your ring stays on the bench Pokémon while their ring moves, and its team button shows the ring afterwards.
  await press('ArrowDown');
  const overMine = [];
  for (let at = 0; at < 3; at++) {
    overMine.push(await namesNow());
    await press('ArrowRight');
  }
  overMine.push(await namesNow());
  const benchId = await doubles.evaluate(() => document.activeElement.id);
  await press('2');
  await doubles.waitForFunction(() => document.activeElement?.id === 'opponent-1');
  const benchOverTheirs = [await namesNow()];
  await doubles.locator('#opponent-2').focus();
  benchOverTheirs.push(await namesNow());
  await press('1');
  await doubles.waitForFunction(() => document.activeElement?.id === 'move-1');
  const benchKept = {names: await namesNow(), rings: await ringsNow()};
  check(
    overMine.join() ===
      'switch-1=Rillaboom/Inteleon,switch-4=Starmie/Inteleon,switch-2=Wyrdeer/Inteleon,switch-3=Feraligatr/Inteleon' &&
      benchId === 'switch-3' &&
      benchOverTheirs.join() === 'opponent-1=Feraligatr/Inteleon,opponent-2=Feraligatr/Sandaconda' &&
      benchKept.names === 'move-1=Feraligatr/Sandaconda' &&
      benchKept.rings.six === 'Sandaconda' &&
      benchKept.rings.buttons === 'switch-3,opponent-2',
    `The cursor on one of your Pokémon puts your ring there; your ring stays on a bench Pokémon while their row shows and their ring moves, and back on your moves both rings are where they were left: ${overMine.join()} | ${benchOverTheirs.join()} | ${JSON.stringify(benchKept)}`,
  );
  // B on their row does nothing (v1.95.0: B only takes a choice back, from where you choose; until v1.94.0 it went
  // back to your moves). The top bumper to your own row, the key 1, goes back and leaves both rings where they are.
  await press('2');
  await doubles.waitForFunction(() => document.activeElement?.id === 'opponent-2');
  await doubles.locator('#opponent-1').focus();
  const beforeB = await ringsNow();
  await press('Escape');
  const cursorAfterB = await doubles.evaluate(() => document.activeElement.id);
  await press('1');
  await doubles.waitForFunction(() => document.activeElement?.id === 'move-1');
  const afterB = {names: await namesNow(), rings: await ringsNow()};
  check(
    beforeB.six === 'Inteleon' &&
      cursorAfterB === 'opponent-1' &&
      afterB.names === 'move-1=Feraligatr/Inteleon' &&
      afterB.rings.six === 'Inteleon' &&
      afterB.rings.buttons === 'switch-3,opponent-1',
    `B on their row does nothing and the cursor stays on their Pokémon; the top bumper goes back to your moves and leaves both rings where they were: ${JSON.stringify(beforeB)} ${cursorAfterB} ${JSON.stringify(afterB)}`,
  );
  // B on a Pokémon of your own bench that you only look at does nothing (v1.95.0; Martin, 2026-12-28: "i think it
  // should do nothing both on their side and my dside"). The top bumper puts the cursor back on your moves.
  const linesBeforeB = (await sent()).length;
  await doubles.locator('#switch-3').focus();
  await press('Escape');
  await press('Escape');
  const bOnOwnBench = `${await doubles.evaluate(() => document.activeElement.id)}:${(await sent()).length - linesBeforeB}:${await doubles.evaluate(() => document.querySelector('#choices .moves').dataset.step)}`;
  await press('1');
  await doubles.waitForFunction(() => document.activeElement?.id === 'move-1');
  check(
    bOnOwnBench === 'switch-3:0:preview',
    `B on a Pokémon of your own bench does nothing, twice: the cursor stays, nothing is sent, and its moves stay in the move row: ${bOnOwnBench}`,
  );
  // The bottom right trigger (button 7) with the cursor on a move: both rings go back to rest, yours on the Pokémon
  // that is choosing and theirs on their left Pokémon, and the cursor goes to the first move, because no move is
  // picked (v1.96.0; Martin, 2026-12-28: "pressing zr when cursor is in active mon's move slot should jump cursor to a
  // selected move if a move has been selected, and to its first move otherwise"). Until v1.95.0 the cursor stayed.
  await press('ArrowRight');
  const moveBeforeRest = await doubles.evaluate(() => document.activeElement.id);
  await pad(doubles, 7);
  await doubles.waitForFunction(
    () => document.querySelector('#matchup-own .matchup-names > span')?.textContent === 'Rillaboom',
  );
  await doubles.waitForFunction(() => document.activeElement?.id === 'move-1');
  const restOnMove = {
    names: await namesNow(),
    rings: await ringsNow(),
    open: await doubles.locator('dialog[open]').count(),
  };
  await pad(doubles, 7);
  const restOnMoveAgain = await namesNow();
  check(
    moveBeforeRest === 'move-2' &&
      restOnMove.names === 'move-1=Rillaboom/Sandaconda' &&
      restOnMove.rings.six === 'Sandaconda' &&
      restOnMove.rings.buttons === 'opponent-2' &&
      restOnMove.open === 0 &&
      restOnMoveAgain === restOnMove.names,
    `The bottom right trigger puts both rings back to rest, yours on the Pokémon that is choosing and theirs on their left Pokémon, opens nothing, and takes the cursor from the second move to the first, because no move is picked; a second press changes nothing: ${JSON.stringify(restOnMove)} / ${restOnMoveAgain}`,
  );
  // From a Pokémon of your bench the key R, the trigger's key, also takes the cursor home, to the first move.
  await doubles.locator('#switch-3').focus();
  const onBench = await namesNow();
  await press('r');
  await doubles.waitForFunction(() => document.activeElement?.id === 'move-1');
  const restFromBench = {names: await namesNow(), rings: await ringsNow()};
  check(
    onBench === 'switch-3=Feraligatr/Sandaconda' &&
      restFromBench.names === 'move-1=Rillaboom/Sandaconda' &&
      restFromBench.rings.buttons === 'opponent-2',
    `From a Pokémon of your bench the key R puts your ring back on the Pokémon that is choosing and takes the cursor to its first move: ${onBench} / ${JSON.stringify(restFromBench)}`,
  );
  // While their row shows, from their right Pokémon the trigger takes the cursor to their left Pokémon's team button,
  // and their row still shows. Pressed again there, it changes nothing.
  await press('2');
  await doubles.waitForFunction(() => document.activeElement?.id === 'opponent-2');
  await doubles.locator('#opponent-1').focus();
  const onTheirRight = await namesNow();
  await pad(doubles, 7);
  await doubles.waitForFunction(() => document.activeElement?.id === 'opponent-2');
  const restOnTheirRow = {
    names: await namesNow(),
    rings: await ringsNow(),
    theirRow: await doubles.locator('#opponent-roster').isVisible(),
  };
  await pad(doubles, 7);
  const restAgain = await namesNow();
  check(
    onTheirRight === 'opponent-1=Rillaboom/Inteleon' &&
      restOnTheirRow.names === 'opponent-2=Rillaboom/Sandaconda' &&
      restOnTheirRow.rings.six === 'Sandaconda' &&
      restOnTheirRow.theirRow &&
      restAgain === restOnTheirRow.names,
    `While their row shows, the trigger pressed on their right Pokémon puts their ring back on their left Pokémon and the cursor on its team button, their row still shows, and a second press changes nothing: ${onTheirRight} / ${JSON.stringify(restOnTheirRow)} / ${restAgain}`,
  );
  await press('1');
  await doubles.waitForFunction(() => document.activeElement?.id === 'move-1');
  // The cursor on the team button of the Pokémon that is choosing brings your ring back to it.
  await press('ArrowDown');
  await doubles.waitForFunction(() => document.activeElement?.id === 'switch-1');
  const ringHome = {names: await namesNow(), rings: await ringsNow()};
  check(
    ringHome.names === 'switch-1=Rillaboom/Sandaconda' && ringHome.rings.buttons === 'opponent-2',
    `The cursor on the Pokémon that is choosing puts your ring back on it, where the pressed look marks it: ${JSON.stringify(ringHome)}`,
  );
  const backFromTheirs = await panelMarkup();
  check(
    backFromTheirs === onFirstMove,
    'With both rings back where the turn started, the panels read as they did when it started',
  );
  await press('ArrowUp');
  await doubles.waitForFunction(() => document.activeElement?.id === 'move-1');
  await press('ArrowRight');
  const onSecondMove = await panelMarkup();
  await press('Enter');
  shown = await row();
  let aim = await targetLook();
  const onFirstTarget = await panelMarkup();
  check(
    onSecondMove === onFirstMove && onFirstTarget === onFirstMove && shown.focus === 'target-1',
    'The panels read the same on every move of the move row, and nothing in them changes when A opens the targets of a move with one target',
  );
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
  // v1.75.0 (Martin, 2026-12-21: "when i flip from target selection to their side and back, we should still show
  // target selection. right now when doing so it resets to move selection"). The bumper to their team row puts the
  // target buttons away and keeps the picked move; the panels compare with the Pokémon under the cursor there. The
  // bumper back, or B, shows the target buttons again with the cursor on the target it was on.
  // Since v1.78.0 the cursor lands in their row on their ringed Pokémon, which is the target the cursor was on.
  const awayLook = async () => ({
    ...(await doubles.evaluate(() => ({
      focus: document.activeElement?.id || '',
      targets: [...document.querySelectorAll('#targets .target-cell[data-nav]')].map(cell => cell.id).join(),
      step: document.querySelector('#choices .moves').dataset.step,
    }))),
    // Your panel's Pokémon and their panel's Pokémon (v1.85.0: each panel names its own Pokémon alone).
    names: (said => `${said.own.names}>${said.foe.names}`)(await panelSays()),
  });
  await press('2');
  await doubles.waitForFunction(() => document.activeElement?.id?.startsWith('opponent-'));
  const away = await awayLook();
  await press('ArrowRight');
  const awayNext = await awayLook();
  await press('1');
  await doubles.waitForFunction(() => document.activeElement?.id === 'target-2');
  const back = await awayLook();
  await press('2');
  await doubles.waitForFunction(() => document.activeElement?.id?.startsWith('opponent-'));
  // B on their row does nothing there (v1.95.0); the bumper back shows the targets again.
  await press('Escape');
  const bOnTheirRow = await awayLook();
  await press('1');
  await doubles.waitForFunction(() => document.activeElement?.id === 'target-2');
  const backByB = await awayLook();
  check(
    away.targets === '' &&
      away.step === 'preview' &&
      away.focus === 'opponent-1' &&
      away.names === 'Rillaboom>Inteleon' &&
      awayNext.focus === 'opponent-3' &&
      awayNext.names === 'Rillaboom>Farfetch’d' &&
      back.step === 'target' &&
      back.targets === 'target-1,target-2,target-4' &&
      back.names === 'Rillaboom>Inteleon' &&
      bOnTheirRow.step === 'preview' &&
      bOnTheirRow.focus.startsWith('opponent-') &&
      backByB.step === 'target' &&
      backByB.targets === 'target-1,target-2,target-4' &&
      !(await sent()).some(line => /\/choose move/.test(line)),
    `While a target is picked, the bumper to their team row puts the target buttons away and keeps the picked move, B on their row does nothing, and the bumper back shows the targets again with the cursor on the target it was on: ${JSON.stringify({away, awayNext, back, bOnTheirRow, backByB})}`,
  );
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
  // The side panels follow the cursor's target: Rillaboom into Sandaconda, then into Inteleon, then into its own partner.
  // v1.72.0 (Martin, 2026-12-21: "dont forget to render all my moves"): your panel lists every move of the Pokémon that
  // is choosing into the target, not the picked move alone. Since v1.79.0 each move has a row of its own with its
  // name (Martin, 2026-12-21: "instead of type pngs showing GROUND PSYCHIC etc we print the name of the move"); until
  // then Grassy Glide and Wood Hammer shared the row "2x Grass".
  said = await panelSays();
  check(
    said.own.names === 'Rillaboom' &&
      said.own.rows === '2x Grassy Glide|2x Wood Hammer|1x Fake Out|1x U-turn' &&
      said.own.chips === `${GREEN_CHIP}|${GREEN_CHIP}|${NO_CHIP}|${NO_CHIP}` &&
      said.own.stats === '' &&
      said.foe.names === 'Sandaconda' &&
      said.foe.stats === '' &&
      said.foe.rows === '',
    `With the cursor on one of their Pokémon the left panel shows all of your Pokémon's moves into it, and the right panel shows that Pokémon against yours, with no moves while it has used none; neither panel has a stat box (v1.96.0): ${JSON.stringify(said)}`,
  );
  await press('ArrowRight');
  await doubles.waitForFunction(() =>
    document.querySelector('#matchup-foe .matchup-names')?.textContent.includes('Inteleon'),
  );
  const onSecond = await panelSays();
  await press('ArrowDown');
  await doubles.waitForFunction(() => document.querySelector('#matchup-own .move-line')?.dataset.ally === 'true');
  const onPartner = await panelSays();
  await press('ArrowUp', 'ArrowLeft');
  await doubles.waitForFunction(() =>
    document.querySelector('#matchup-foe .matchup-names')?.textContent.includes('Sandaconda'),
  );
  check(
    onSecond.own.names === 'Rillaboom' &&
      onSecond.foe.names === 'Inteleon' &&
      onPartner.own.names === 'Rillaboom' &&
      onPartner.own.rows === '2x Grassy Glide|2x Wood Hammer|2x U-turn|1x Fake Out' &&
      onPartner.own.ally === 'true,true,true,true' &&
      onPartner.own.stats === '' &&
      onPartner.foe.names === '—' &&
      onPartner.foe.rows === '',
    `Moving the cursor to their other Pokémon flips both panels to it; on your own partner the left panel shows your moves into your partner, and the right panel is empty: ${JSON.stringify([onSecond.own, onPartner])}`,
  );
  await press('i');
  await doubles.waitForFunction(() =>
    document.querySelector('dialog[open] #modal-title')?.textContent.startsWith('Sandaconda'),
  );
  check(
    (await panelSays()).own.names === 'Rillaboom',
    "With the Pokémon's page open over the targets, the panels keep showing the target the cursor was on",
  );
  await press('Escape');
  await press('Enter');
  shown = await row();
  check(
    (await panelSays()).own.names === 'Starmie' && (await panelSays()).foe.names === 'Sandaconda',
    'Once the left Pokémon has its target, the panels compare the right Pokémon, which is choosing now, with their left Pokémon',
  );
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
  await doubles.waitForFunction(() => document.querySelector('dialog[open] #modal-title')?.textContent === 'Protect');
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
        document.activeElement.id === 'tera' && document.querySelector('#tera').getAttribute('aria-pressed') === 'true',
    )) && JSON.stringify(await places()) === battlePlaces,
    'A on Mega switches it on and keeps the cursor there',
  );
  // v1.60.0 (Martin, 2026-12-07): B takes Mega back, as it takes Tera back in a random battle. With Mega on and no move
  // picked, B switches Mega off and nothing else: the right Pokémon is still choosing, and the left one keeps its choice.
  await press('Escape');
  shown = await row();
  check(
    shown.step === 'move' &&
      shown.cells[0] === 'move-1:Zen Headbutt' &&
      shown.focus === 'move-1' &&
      (await doubles.locator('#tera').getAttribute('aria-pressed')) === 'false' &&
      JSON.stringify(await places()) === battlePlaces,
    `B with Mega on and no move picked switches Mega off and takes nothing else back: ${JSON.stringify(shown.cells)}`,
  );
  await press('ArrowLeft', 'Enter');
  check(
    await doubles.evaluate(
      () =>
        document.activeElement.id === 'tera' && document.querySelector('#tera').getAttribute('aria-pressed') === 'true',
    ),
    'A on Mega switches it on again',
  );
  await press('ArrowRight', 'ArrowRight', 'Enter');
  await doubles.waitForFunction(() =>
    [...document.querySelectorAll('#matchup-own .move-line .panel-move')].some(name => name.dataset.type === 'Ice'),
  );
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
    document.querySelector('#matchup-foe .matchup-names')?.textContent.includes('Inteleon'),
  );
  const iceSecond = await panelSays();
  await press('ArrowDown');
  await doubles.waitForFunction(() => document.querySelector('#matchup-own .move-line')?.dataset.ally === 'true');
  const icePartner = await panelSays();
  // The color of one row of a panel, found by its words ("2x Ice"); undefined when the panel has no such row.
  const rowOf = (panel, words) => panel.chips.split('|')[panel.rows.split('|').indexOf(words)];
  check(
    said.own.names === 'Starmie' &&
      rowOf(said.own, '2x Ice Spinner') === GREEN_CHIP &&
      rowOf(iceSecond.own, '.5x Ice Spinner') === RED_CHIP &&
      icePartner.own.names === 'Starmie' &&
      rowOf(icePartner.own, '2x Ice Spinner') === RED_CHIP &&
      icePartner.own.ally === 'true,true,true,true' &&
      (await doubles.evaluate(() => document.querySelector('#target-user')?.innerText.replace(/\s+/g, ' ').trim())) ===
        'Starmie Using Ice Spinner',
    `The side panel carries the move's effectiveness against the target under the cursor: Ice Spinner is 2x and green into Sandaconda, .5x and red into Inteleon, and 2x into your own partner Rillaboom is red: ${JSON.stringify([said.own, iceSecond.own, icePartner.own])}`,
  );
  // Pokémon Champions gives a few moves another type than Gen 9 has. No move in the recorded battle is one of them,
  // so Ice Spinner is made Electric by hand here: the side panel and the Pokémon's page must then treat it as Electric.
  await settled(doubles, async () => {
    const data = (await import('/src/champions-moves.json?import')).default;
    window.keptEntry = data.moves.icespinner;
    data.moves.icespinner = {...data.moves.icespinner, type: 'Electric'};
  });
  // Since v1.78.0 the cursor starts among the targets on their ringed Pokémon, which is Inteleon here; Left goes to
  // Sandaconda, their left Pokémon.
  await press('Escape', 'ArrowRight', 'Enter');
  check(
    (await doubles.evaluate(() => document.activeElement?.id)) === 'target-2',
    "Among a move's targets the cursor starts on their ringed Pokémon, Inteleon, and not on their left Pokémon",
  );
  await press('ArrowLeft');
  await doubles.waitForFunction(
    () =>
      [...document.querySelectorAll('#matchup-own .move-line .panel-move')].some(
        name => name.dataset.type === 'Electric' && name.textContent === 'Ice Spinner',
      ) && document.querySelector('#matchup-foe .matchup-names')?.textContent.includes('Sandaconda'),
  );
  const changedFirst = (await panelSays()).own.rows;
  await press('ArrowRight');
  await doubles.waitForFunction(() =>
    document.querySelector('#matchup-foe .matchup-names')?.textContent.includes('Inteleon'),
  );
  // Each panel lists all four moves; the changed move's row is Ice Spinner's, whose box now has the Electric type.
  const electric = rows => rows.split('|').find(row => row.endsWith('Ice Spinner'));
  const changedCues = `${electric(changedFirst)},${electric((await panelSays()).own.rows)}`;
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
    changedCues === '0x Ice Spinner,2x Ice Spinner' && changedPage === 'Electric',
    `A move whose type the format changes is rated by that type in the side panel (Electric: 0x into the Ground type, 2x into the Water type) and colored by it on the Pokémon's page: ${changedCues} ${changedPage}`,
  );
  await press('1', 'ArrowRight', 'Enter');
  await doubles.waitForFunction(() =>
    [...document.querySelectorAll('#matchup-own .move-line .panel-move')].some(name => name.dataset.type === 'Ice'),
  );
  await press('Escape');
  shown = await row();
  check(
    shown.step === 'move' &&
      shown.focus === 'move-1' &&
      shown.own[1] === 'Starmie:AT' &&
      (await doubles.locator('#tera').getAttribute('aria-pressed')) === 'false',
    "B on a target goes back to that Pokémon's moves and takes Mega back with the move",
  );
  await press('Escape');
  shown = await row();
  check(
    shown.step === 'move' && shown.cells[0] === 'move-1:Grassy Glide' && shown.own[0] === 'Rillaboom:AT',
    "B again goes back to the left Pokémon's moves",
  );
  // The left Pokémon's target is their left Pokémon. Their ring is still on Inteleon here, where the cursor left it
  // among the targets above (v1.83.0: a ring stays where it was left), so the targets open with the cursor on it. The
  // key R puts both rings back to rest, and among a move's targets the cursor goes with their ring, to their left
  // Pokémon's target button.
  await press('Enter');
  const targetBeforeRest = await doubles.evaluate(() => document.activeElement?.id);
  await press('r');
  await doubles.waitForFunction(() => document.activeElement?.id === 'target-1');
  said = await panelSays();
  check(
    targetBeforeRest === 'target-2' && said.own.names === 'Rillaboom',
    `A move's targets open with the cursor on their ringed Pokémon, and the key R there takes the cursor to their left Pokémon's target button, where their ring rests: ${targetBeforeRest} / ${said.own.names}`,
  );
  await press('Enter');
  await press('ArrowLeft', 'Enter', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'Enter');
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
    said.own.names === 'Starmie' &&
      said.own.rows === '🌀 Protect' &&
      said.foe.names === '—' &&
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
  said = await panelSays();
  check(
    said.own.names === 'Rillaboom' && said.foe.names === 'Sandaconda',
    `While a sent turn waits, the panels compare your first Pokémon on the field with their ringed Pokémon, which is the target that was picked: ${said.own.names} ${said.foe.names}`,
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
  // v1.93.0 (Martin, 2026-12-27: "CAn we also add a column that lists the icon sprites of the pokemon we used?"): once
  // the server reports the replay's link, the saved replay holds the names of the four Pokémon you brought, with the
  // VGC format's name. The server's line is handed to the app here, as the live battle's test does.
  await doubles.evaluate(() =>
    window.testSocket.onmessage({
      data: '|popup|html <p>Your replay has been uploaded! It\'s available at:</p><p> <a href="https://replay.pokemonshowdown.com/gen9championsvgc2026regmc-4401">https://replay.pokemonshowdown.com/gen9championsvgc2026regmc-4401</a>',
    }),
  );
  await doubles.waitForTimeout(200);
  const vgcReplay = await doubles.evaluate(() => JSON.parse(localStorage.getItem('ps-mve-replays') || '[]')[0]);
  // v1.103.0 (Martin, 2026-12-30: "add a column for the name of my team"): the saved replay also holds the name of
  // the team that was sent for the battle, as the team list shows it.
  const pickedTeam = await doubles.evaluate(() => JSON.parse(localStorage.getItem('ps-mve-vgc-team') || 'null')?.title);
  check(
    vgcReplay?.url === 'https://replay.pokemonshowdown.com/gen9championsvgc2026regmc-4401' &&
      [...vgcReplay.pokemon].sort().join() === 'Feraligatr,Rillaboom,Starmie,Wyrdeer' &&
      vgcReplay.format.startsWith('VGC ') &&
      !!vgcReplay.team &&
      vgcReplay.team === pickedTeam &&
      vgcReplay.game === 0 &&
      ['won', 'lost'].includes(vgcReplay.result),
    `A VGC battle's saved replay holds the names of the four Pokémon you brought, the VGC format's name and the name of the team you sent ("${pickedTeam}"): ${JSON.stringify(vgcReplay)}`,
  );
  // v1.92.0 (Martin, 2026-12-27: "the unbrought pokemon should always be far right column"): once all four they
  // brought have been seen, the two they left behind stand in the right column, in gray. Two of the fainted lie in
  // the left column, where nobody stands any more, and the other two in the middle. (In v1.81.0 to v1.91.0 the two
  // they left behind were gone, and the four stood in two rows of two.)
  // The field is still playing the battle's last turns when the server names the winner, so the replay's Last turn
  // button brings it to the end.
  await doubles.locator('#end-turn').click();
  await doubles.waitForFunction(
    () => document.querySelectorAll('#foe-six .six-cell[data-state="fainted"]').length === 4,
  );
  // v1.102.0 (Martin, 2026-12-29: "I want to just delete their sprites entirely. Some only show 4 not 6"): the two
  // they left behind have no cell any more, so four show, in two columns in the middle of the six's box, each cell
  // as wide as among six. (In v1.92.0 to v1.101.0 those two stood in the right column, in gray.)
  six = await sixOf();
  check(
    six.states === 'Inteleon, fainted | Sandaconda, fainted | Farfetch’d, fainted | Rampardos, fainted' &&
      six.places === '11,12,21,22' &&
      six.columns === 2 &&
      six.offMiddle === 0 &&
      six.cell === cellAmongSix &&
      sixInPlace(six, 2) &&
      (await doubles.locator('#foe-six .six-cell[data-state="out"]').count()) === 0,
    `Once all four they brought have been seen, the two they left behind have no cell: four show in two columns in the middle of the six's box, each as wide as among six: ${JSON.stringify(six)}`,
  );
  // Your own six are not shown once the battle is over: the replay's row takes their room (v1.92.0).
  check(
    await doubles.evaluate(() => {
      const own = document.querySelector('#own-six');
      return own.hidden && !own.children.length && getComputedStyle(own).display === 'none';
    }),
    'Once the battle is over your own six are not shown',
  );
  // v1.91.0 (Martin, 2026-12-27: "as soon. as we know all 4 get rid of the roster btns for the 2 mons they didnt
  // bring"): their team row has a button for each of the four alone, in the middle four of the row's six cells like
  // your own four. "2" shows their team row and "1" yours.
  await press('2');
  const theirFour = await doubles.evaluate(() => {
    const boxOf = element => element.getBoundingClientRect(),
      theirs = [...document.querySelectorAll('#opponent-roster button')],
      row = boxOf(document.querySelector('#opponent-roster'));
    return {
      names: theirs.map(button => button.querySelector('.mon-name')?.textContent).join(),
      offMiddle: Math.round(boxOf(theirs[0]).left - row.left - (row.right - boxOf(theirs.at(-1)).right)),
      cell: Math.round(boxOf(theirs[0]).width),
      sixth: Math.round(
        (row.width - 5 * parseFloat(getComputedStyle(document.querySelector('#opponent-roster')).columnGap)) / 6,
      ),
    };
  });
  await press('1');
  check(
    theirFour.names.split(',').sort().join() === 'Farfetch’d,Inteleon,Rampardos,Sandaconda' &&
      Math.abs(theirFour.offMiddle) <= 1 &&
      Math.abs(theirFour.cell - theirFour.sixth) <= 1,
    `Once all four they brought have been seen, their team row has those four buttons alone, in the middle four of its six cells: ${JSON.stringify(theirFour)}`,
  );
  // v1.67.0 (Martin, 2026-12-10 and 2026-12-14): the chat shows a turn of a VGC battle as a row of five spots, the
  // four Pokémon that stood on the field when the turn started and "End of turn", with the picked spot's lines under
  // it. The battle is at its end here, and the chat reads the whole battle's log.
  const chatRow = () =>
    doubles.evaluate(() => {
      const cells = [...document.querySelectorAll('#chat-spots .chat-spot')],
        strip = document.querySelector('#chat-spots').getBoundingClientRect();
      return {
        title: document.querySelector('#modal-title').textContent,
        row: cells
          .map(cell =>
            `${cell.querySelector('.spot-side')?.textContent || ''} ${cell.querySelector('.spot-name')?.textContent || cell.textContent.trim()}${cell.dataset.fainted === 'true' ? ' (fainted)' : ''}${cell.getAttribute('aria-pressed') === 'true' ? '*' : ''}`.trim(),
          )
          .join(' | '),
        lines: [...document.querySelectorAll('#chat-turn .battle-history:not(.spacer)')].map(line =>
          line.textContent.trim(),
        ),
        // v1.105.0: each cell's place in the order the Pokémon acted in, and the priority bracket of its move.
        order: cells.map(cell => cell.querySelector('.spot-nth')?.textContent || '-').join(),
        brackets: cells.map(cell => cell.querySelector('.spot-bracket')?.textContent || '-').join(),
        // Five cells of one size, a fifth of the row each, that fill the row.
        five:
          cells.length === 5 &&
          cells.every(cell => Math.abs(cell.getBoundingClientRect().width - (strip.width - 40) / 5) < 1) &&
          Math.abs(cells[0].getBoundingClientRect().left - strip.left) < 1 &&
          Math.abs(cells[4].getBoundingClientRect().right - strip.right) < 1,
        fainted: cells
          .filter(cell => cell.dataset.fainted === 'true')
          .map(cell => getComputedStyle(cell).backgroundColor)
          .join(),
        fits: (turn => turn.scrollHeight <= turn.clientHeight + 1)(document.querySelector('#chat-turn')),
        focus: document.activeElement.id,
      };
    });
  const chatTurn = async name => {
    for (let turns = 0; turns < 20 && (await doubles.locator('#modal-title').innerText()) !== name; turns++)
      await press('ArrowUp');
    return chatRow();
  };
  await press('c');
  await doubles.waitForSelector('#chat-spots .chat-spot');
  // Turn 2, as the real server sent it: Feraligatr comes in for Starmie by hand, Inteleon's Protect fails, Rillaboom
  // makes Inteleon faint, Sandaconda uses Coil, and Farfetch’d replaces Inteleon after the end of the turn.
  const turnTwo = [await chatTurn('Turn 2')];
  for (let spot = 0; spot < 5; spot++) {
    await press('ArrowRight');
    turnTwo.push(await chatRow());
  }
  check(
    turnTwo[0].row === 'You Feraligatr* | Foe Inteleon (fainted) | You Rillaboom | Foe Sandaconda | End of turn' &&
      turnTwo[0].five &&
      // v1.105.0: the four cells are numbered in the order their Pokémon acted in, and a move's priority bracket
      // shows in a VGC battle too (Martin, 2026-12-30: "yes"). A switch has none; their Inteleon's Protect is +4;
      // Rillaboom's Grassy Glide is +1, because Grassy Terrain is up; Sandaconda's Coil is in bracket 0.
      turnTwo[0].order === '1st,2nd,3rd,4th,-' &&
      turnTwo[0].brackets === '-,+4,+1,-,-' &&
      // The red of a fainted team button.
      turnTwo[0].fainted === 'rgb(243, 196, 196)' &&
      // A switch by hand: the spot shows the Pokémon coming in, and holds both of Showdown's lines.
      JSON.stringify(turnTwo[0].lines) === JSON.stringify(['Starmie, come back!', 'Go! Feraligatr!']) &&
      // A Pokémon that fainted keeps its spot, and the line that says so ends its own lines.
      JSON.stringify(turnTwo[1].lines) ===
        JSON.stringify(['The opposing Inteleon used Protect!', 'But it failed!', 'The opposing Inteleon fainted!']) &&
      // The line that says it fainted also stands under the move that did it.
      JSON.stringify(turnTwo[2].lines) ===
        JSON.stringify([
          'Rillaboom used Grassy Glide!',
          "It's super effective!",
          '(The opposing Inteleon lost 100% of its health!)',
          'The opposing Inteleon fainted!',
        ]) &&
      // The lines for a stat that rose are shown again.
      JSON.stringify(turnTwo[3].lines) ===
        JSON.stringify([
          'The opposing Sandaconda used Coil!',
          "The opposing Sandaconda's Attack rose!",
          "The opposing Sandaconda's Defense rose!",
          "The opposing Sandaconda's accuracy rose!",
        ]) &&
      // The replacement gets no spot in this turn: its line stands under the end of the turn.
      turnTwo[4].row.endsWith('| End of turn*') &&
      JSON.stringify(turnTwo[4].lines) === JSON.stringify(['Opponent sent out Farfetch’d!']) &&
      turnTwo[5].row === turnTwo[4].row &&
      turnTwo.every(shown => shown.title === 'Turn 2' && shown.focus === 'send-chat' && shown.fits),
    `In a VGC battle the chat shows a turn as five spots, the four Pokémon in the order they acted with "You" or "Foe" over each and then "End of turn"; a switch by hand shows the Pokémon coming in, a Pokémon that fainted is red and keeps its spot, and a replacement's line stands under the end of the turn: ${JSON.stringify(turnTwo.map(shown => ({row: shown.row, lines: shown.lines})))}`,
  );
  // Turn 3 starts with Farfetch’d on Inteleon's place, so Farfetch’d has a spot from then on.
  const turnThree = await chatTurn('Turn 3');
  await press('ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown');
  // The battle's last turn started with nobody on their left position: its cell is drawn with "—" in it.
  const lastTurn = await chatRow();
  // The battle's first lines: the four leads in the order they came out, and nothing ends there. Rillaboom's Grassy
  // Surge works as the leads come out, and its lines stand under Rillaboom's spot.
  const battleStart = await chatTurn('Battle start');
  check(
    turnThree.row.includes('Foe Farfetch’d') &&
      turnThree.five &&
      lastTurn.title === 'Turn 8' &&
      lastTurn.five &&
      /^You \S+\* \| You \S+ \| Foe Sandaconda \(fainted\) \| — \| End of turn$/.test(lastTurn.row) &&
      battleStart.row === 'You Rillaboom* | You Starmie | Foe Inteleon | Foe Sandaconda | —' &&
      battleStart.five &&
      battleStart.lines.includes('Go! Rillaboom!') &&
      battleStart.lines.includes("[Rillaboom's Grassy Surge]") &&
      !battleStart.lines.includes('Go! Starmie!'),
    `A replacement has a spot from the next turn on, a position nobody stood on keeps its cell with "—" in it, and the battle's first lines have the four leads as their row with an empty last cell: ${JSON.stringify({turnThree: turnThree.row, lastTurn: lastTurn.row, battleStart: battleStart.row, lines: battleStart.lines})}`,
  );
  await press('c');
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
      () => document.activeElement.id === 'format-2' && document.querySelector('#format-2').dataset.chosen === 'true',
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
  check((await doubles.locator('#modal-title').innerText()) === 'Menu', 'B in Ladder stats returns to the Select menu');
  await press('Escape');
  // v1.104.0 (Martin, 2026-12-30: "I want to be able to rewatch old replays within our UI"): the VGC battle above was
  // kept when the server reported its replay's link, and A on its row of the Replays view plays it again in the app.
  // The battle view then shows what it showed right after the battle, at its last turn and at its first. Here the
  // saved battle is the one that is still on the battle view, so everything the app had noted from it is thrown away
  // and noted again from the kept messages. (Once a VGC battle is over both side panels hold a dash, played again
  // or not, so they say nothing here about the natures that are kept with the battle.)
  const vgcView = async () => {
    const read = () =>
      doubles.evaluate(() => ({
        room: document.querySelector('#arena-wrap').dataset.room,
        turn: document.querySelector('#arena .turn')?.innerText || '',
        own: [...document.querySelectorAll('#roster button')]
          .map(button => `${button.innerText.trim()}[${button.dataset.active},${button.dataset.fainted}]`)
          .join(' / '),
        theirSix: [...document.querySelectorAll('#foe-six .six-cell')]
          .map(cell => `${cell.getAttribute('aria-label') || ''}:${cell.dataset.state}`)
          .join(' / '),
        moves: [...document.querySelectorAll('#choices .moves > button')]
          .filter(button => button.offsetParent)
          .map(button => button.innerText.trim())
          .join(' / '),
        ownPanel: document.querySelector('#matchup-own').innerText,
        foePanel: document.querySelector('#matchup-foe').innerText,
        names: document.querySelector('#foe-name').innerText,
        lines: document.querySelectorAll('#hidden-log .inner > *').length,
      }));
    const at = async button => {
      await doubles.locator(button).click();
      await doubles.waitForTimeout(500);
      return read();
    };
    await press('1', 'r');
    const last = await at('#end-turn');
    const first = await at('#first-turn');
    await doubles.locator('#end-turn').click();
    await doubles.waitForTimeout(500);
    return {last, first};
  };
  const liveVgc = await vgcView();
  await doubles.evaluate(() => {
    window.openedLinks = [];
    window.realOpen = window.open;
    window.open = link => window.openedLinks.push(link);
  });
  await press('Tab');
  await doubles.waitForSelector('#modal #replays');
  await doubles.locator('#replays').focus();
  await press('Enter');
  await doubles.waitForSelector('#replay-1');
  const sentBeforeWatching = (await sent()).length;
  await press('Enter');
  await doubles.waitForFunction(
    () => !document.querySelector('#modal').open && document.activeElement?.id === 'replay',
  );
  const watchedVgc = await vgcView();
  // The finished battle of your own was put away first, as a search puts it away: the app left its room. The command
  // is looked for among the ones sent since A was pressed, and not as the last one sent: the ladder rating's own
  // request (/cmd userdetails) can be sent at any moment after a battle, and came after /leave in a run on
  // 2026-12-31, which failed this check though the app had left the room.
  const leftRoom =
    (await sent()).slice(sentBeforeWatching).find(command => /\|\/leave$/.test(command)) ||
    `no /leave among: ${(await sent()).slice(sentBeforeWatching).join(' ; ')}`;
  const vgcOpened = await doubles.evaluate(() => {
    const links = window.openedLinks.join();
    window.open = window.realOpen;
    return links;
  });
  check(
    JSON.stringify(watchedVgc) === JSON.stringify(liveVgc) &&
      vgcOpened === '' &&
      /^battle-[\w-]+\|\/leave$/.test(leftRoom) &&
      liveVgc.first.turn !== liveVgc.last.turn &&
      liveVgc.last.moves.length > 0 &&
      liveVgc.last.theirSix.length > 0,
    `A saved VGC battle that is played again opens no tab, leaves the room of the finished battle that was on the battle view (${leftRoom}) and shows what the battle view showed right after the battle, at its last turn and at its first: the turn, your team's buttons, their four or six, your move row, both side panels, the names and the number of log lines: live ${JSON.stringify(liveVgc)}, played again ${JSON.stringify(watchedVgc)}`,
  );
  // Battle 2 starts from a challenge. First this account challenges a user in VGC, then it accepts one.
  await doubles.goto(`${base}/test/doubles.html?battle=2`);
  await doubles.waitForSelector('#switch-1');
  await press('Space');
  await doubles.locator('#primary').click();
  await doubles.waitForFunction(
    () => document.querySelector('#modal').open && document.querySelector('#primary')?.textContent === 'Find Battle',
  );
  shownMenu = await menu();
  check(
    shownMenu.buttons === 'Find Battle,Challenge User,Format: VGC Reg M-C',
    `The format and the team are remembered when the page loads again: Find Battle is live in VGC: ${JSON.stringify(shownMenu)}`,
  );
  await doubles.locator('#challenge').click();
  check(
    (await doubles.locator('#modal-title').innerText()) === 'Challenge a user · VGC Reg M-C',
    'Challenge User in VGC opens the same view, named after the format',
  );
  await doubles.locator('#challenge-name').click();
  await doubles.keyboard.type('Rival');
  await press('Enter');
  await doubles.waitForFunction(() => /\/challenge Rival/.test(document.querySelector('#test-commands').textContent));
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
  const warningsAsked = await warnings();
  check(
    (await doubles.locator('#challenge-incoming').isHidden()) &&
      (await sent()).at(-1) === '|/reject Rival' &&
      warningsAsked >= 1,
    `A challenge in a format this app does not play shows no question and is declined at once: ${(await sent()).at(-1)} ${warningsAsked}`,
  );
  const rejectsBefore = (await sent()).filter(line => line === '|/reject Rival').length;
  await doubles.evaluate(() =>
    window.testSocket.onmessage({data: '|pm| Rival| mepc36363636|/challenge gen9ou|gen9ou|||'}),
  );
  check(
    (await sent()).filter(line => line === '|/reject Rival').length === rejectsBefore + 1 &&
      (await warnings()) === warningsAsked + 1,
    `The same challenge again is declined again and adds a second warning: ${await warnings()}`,
  );
  await press('Tab');
  await doubles.locator('#admin').click();
  await doubles.locator('#errors').click();
  const formatLines = await declinedLines();
  check(
    formatLines.length === 2 &&
      formatLines.every(
        line =>
          line === 'Rival challenged you to gen9ou. The app cannot accept that format, so it declined the challenge.',
      ) &&
      (await warnings()) === 0,
    `The Errors view has one warning line for each of the two declined challenges, with the reason; a format the server does not list keeps its id: ${JSON.stringify(formatLines)}`,
  );
  await closeViews();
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
  check((await sent()).includes(`${room2}|/choose team 1234|2`), 'A format that sets no number brings the whole team');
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
  // The team list has pages of five, turned with Left and Right, and Y on a team shows its Pokémon. "?teams=23" gives
  // the account 23 VGC teams.
  // v1.67.0 (Martin, 2026-12-14): "Relist it in terms of most recently used. Most recently used at top, least recently
  // used at bottom. Also dont have 2 columns, just haev 1. If it runs off the page, use dpad up and down to page
  // through. No wrapping around to start." Until v1.66.1 the list was in alphabetical order in two columns of five.
  await doubles.goto(`${base}/test/doubles.html?teams=23`);
  await doubles.waitForSelector('#switch-1');
  await press('Space');
  await doubles.locator('#primary').click();
  await doubles.waitForFunction(
    () => document.querySelector('#modal').open && document.querySelector('#primary')?.textContent === 'Find Battle',
  );
  await doubles.locator('#format').click();
  await doubles.locator('#vgc-team').click();
  await doubles.waitForFunction(() => document.querySelector('#teams-status')?.textContent === 'Page 1 of 5');
  const teamList = () =>
    doubles.evaluate(() => ({
      title: document.querySelector('#modal-title').textContent,
      status: document.querySelector('#teams-status')?.textContent,
      // The arrows at the two sides of the page line: which of ◀ and ▶ shows, and where the line's words start.
      arrows: ['::before', '::after']
        .map(side => {
          const arrow = getComputedStyle(document.querySelector('#teams-status'), side);
          return arrow.visibility === 'visible' ? arrow.content.replace(/"/g, '') : '';
        })
        .join('|'),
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
  // Rilla & Starmie's team was marked earlier in this browser, so it is the most recently used team: it stands at the
  // top, and the cursor opens on it. The teams that were never used follow in alphabetical order.
  check(
    listed.focus === 'team-1' &&
      listed.chosen === "Rilla & Starmie's team" &&
      // The first page has a page at its right only.
      listed.arrows === '|▶' &&
      listed.names === "Rilla & Starmie's team,old reg team,Team 03,Team 04,Team 05" &&
      listed.cells === 5 &&
      (await sent()).includes('|/join view-teams-all-mepc36363636-200') &&
      !(await fit(doubles)).length,
    `With more than five teams the list shows the first five, the most recently used team at the top and the teams never used after it in alphabetical order, and says "Page 1 of 5": ${JSON.stringify(listed)}`,
  );
  // Each team's row has three columns (Martin, 2026-12-14: "There should be 3 columns. Button should not extend across
  // whole row, just column 1, long enough to print names. Use ellipses if necessary. Maybe first column takes up half,
  // other 2 columns take up 1/4 of modal. middle column is the 6 pokemon, 2 rows if necessary. Last one is date last
  // used"). The Pokémon are the ones the server's list shows for the team, as icons. A team that was never marked
  // says "Never".
  const teamRows = await doubles.evaluate(() => {
    const list = document.querySelector('#team-list'),
      whole = list.getBoundingClientRect(),
      // The room the three columns share: the list's width without the two gaps between them.
      room = whole.width - 2 * parseFloat(getComputedStyle(list).columnGap);
    const today = new Intl.DateTimeFormat('en-US', {month: 'short', day: 'numeric'}).format(new Date());
    const rows = [...list.querySelectorAll('button:not(.recent-empty)')].map(button => {
      const six = button.nextElementSibling,
        used = six.nextElementSibling;
      const [name, icons, day] = [button, six, used].map(part => part.getBoundingClientRect());
      const tops = [...six.querySelectorAll('.picon')].map(icon => Math.round(icon.getBoundingClientRect().top));
      return {
        title: button.querySelector('.team-title').textContent,
        pokemon: [...six.querySelectorAll('.picon')].map(icon => icon.dataset.pokemon).join(),
        icons: [...six.querySelectorAll('.picon')].every(icon => /url\(/.test(icon.getAttribute('style'))),
        iconRows: new Set(tops).size,
        used: used.textContent,
        // The button is the first column and nothing else: the icons and the day stand beside it, not in it.
        beside:
          six.matches('.team-six') && used.matches('.team-used') && !button.contains(six) && !button.contains(used),
        // Half of the room for the button, and a quarter each for the icons and the day.
        shares: [name.width / room, icons.width / room, day.width / room].map(share => Math.round(share * 100)).join(),
        places: [name.left, icons.left, day.left].map(place => Math.round(place - whole.left)).join(),
        inOrder: name.right <= icons.left && icons.right <= day.left && day.right <= whole.right + 0.5,
        level:
          Math.abs(name.top + name.height / 2 - (icons.top + icons.height / 2)) < 1 &&
          Math.abs(name.top + name.height / 2 - (day.top + day.height / 2)) < 1,
      };
    });
    // A name too long for the button is cut with dots and does not widen the button.
    const first = list.querySelector('button .team-title'),
      kept = first.textContent,
      widthBefore = first.closest('button').getBoundingClientRect().width;
    first.textContent = 'a team name far too long for one button to hold in a single line, whatever its size is';
    const long = {
      cut: first.scrollWidth > first.clientWidth && getComputedStyle(first).textOverflow === 'ellipsis',
      sameWidth: first.closest('button').getBoundingClientRect().width === widthBefore,
    };
    first.textContent = kept;
    return {today, rows, long};
  });
  check(
    teamRows.rows.length === 5 &&
      teamRows.rows[0].title === "Rilla & Starmie's team" &&
      teamRows.rows[0].pokemon === 'Rillaboom,Wyrdeer,Hawlucha,Feraligatr,Infernape,Starmie' &&
      teamRows.rows[0].iconRows === 1 &&
      teamRows.rows[0].used === teamRows.today &&
      teamRows.rows[1].title === 'old reg team' &&
      teamRows.rows[1].used === 'Never' &&
      teamRows.rows[2].pokemon === 'Pikachu,Eevee,Garchomp,Tyranitar' &&
      teamRows.rows.every(
        row =>
          row.icons &&
          row.beside &&
          row.inOrder &&
          row.level &&
          row.shares === '50,25,25' &&
          row.places === teamRows.rows[0].places,
      ) &&
      teamRows.long.cut &&
      teamRows.long.sameWidth,
    `A team's row has three columns that line up from one team to the next: the button with the team's name in the first half, the icons of its Pokémon in the third quarter and the day it was last used, or "Never", in the last; only the name is in the button, and a long name is cut with dots: ${JSON.stringify(teamRows)}`,
  );
  const column = await doubles.evaluate(() =>
    Array.from({length: 5}, (_, at) => {
      const box = document.querySelector(`#team-${at + 1}`).getBoundingClientRect();
      return {x: Math.round(box.left), y: Math.round(box.top), width: Math.round(box.width)};
    }),
  );
  check(
    column.every(
      (cell, at) => cell.x === column[0].x && cell.width === column[0].width && (!at || cell.y > column[at - 1].y),
    ),
    `The list is one column of buttons: its five buttons stand under each other, all of one width: ${JSON.stringify(column)}`,
  );
  // On a narrower screen the icons are three quarters of their size, so the six still stand in their quarter.
  await doubles.setViewportSize({width: 1000, height: 622});
  const narrow = await doubles.evaluate(() => {
    const six = document.querySelector('#team-list .team-six'),
      box = six.getBoundingClientRect(),
      icons = [...six.querySelectorAll('.picon')].map(icon => icon.getBoundingClientRect());
    return {
      count: icons.length,
      width: Math.round(icons[0].width),
      inside: icons.every(
        icon => icon.left >= box.left - 0.5 && icon.right <= box.right + 0.5 && icon.bottom <= box.bottom + 0.5,
      ),
      rowTall: Math.round(box.height) === Math.round(document.querySelector('#team-1').getBoundingClientRect().height),
    };
  });
  await doubles.setViewportSize({width: 1180, height: 820});
  check(
    narrow.count === 6 && narrow.width === 30 && narrow.inside && narrow.rowTall && !(await fit(doubles)).length,
    `On a narrower screen a team's six icons are smaller and all stand inside their column, which is as tall as the team's button: ${JSON.stringify(narrow)}`,
  );
  // Nothing wraps round. The view has no × for the controller (v1.87.0), so the first team is its first button, and Up
  // there goes nowhere.
  const closeShown = await doubles.evaluate(() => document.querySelector('#modal-close').getClientRects().length);
  await press('ArrowUp');
  const onFirst = (await teamList()).focus;
  await press('ArrowUp');
  const stillOnFirst = await teamList();
  await press('ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown');
  listed = await teamList();
  check(
    closeShown === 0 &&
      onFirst === 'team-1' &&
      stillOnFirst.focus === 'team-1' &&
      stillOnFirst.status === 'Page 1 of 5' &&
      listed.focus === 'team-5' &&
      listed.status === 'Page 1 of 5',
    `The team list shows no × for the controller, Up on the first team goes nowhere, and the d-pad moves down the page's five teams: ${JSON.stringify({closeShown, onFirst, still: stillOnFirst.focus, focus: listed.focus})}`,
  );
  // v1.68.0 (Martin, 2026-12-14: "should this screen be paged through right to left? Otherwise we cant get to
  // refresh"). Left and Right turn the page; Up and Down stay on it. So Down from a page's last team goes to Refresh
  // on every page, not only on the last one, and Up from Refresh comes back. In v1.67.0 Down there turned the page.
  await press('ArrowDown');
  const refreshFromFirstPage = await teamList();
  await press('ArrowDown');
  const stillOnRefresh = await teamList();
  await press('ArrowUp');
  const backFromRefresh = await teamList();
  check(
    refreshFromFirstPage.focus === 'team-refresh' &&
      refreshFromFirstPage.status === 'Page 1 of 5' &&
      stillOnRefresh.focus === 'team-refresh' &&
      stillOnRefresh.status === 'Page 1 of 5' &&
      backFromRefresh.focus === 'team-5' &&
      backFromRefresh.names === listed.names,
    `Down from a page's last team goes to Refresh on the first page too, Down on Refresh goes nowhere, and Up comes back to the last team: ${JSON.stringify({first: refreshFromFirstPage.focus, still: stillOnRefresh.focus, back: backFromRefresh.focus})}`,
  );
  await press('ArrowLeft');
  const pastTheStart = await teamList();
  await press('ArrowRight');
  listed = await teamList();
  check(
    pastTheStart.status === 'Page 1 of 5' &&
      pastTheStart.focus === 'team-5' &&
      listed.status === 'Page 2 of 5' &&
      // A page between the first and the last shows both arrows: "◀ Page 2 of 5 ▶".
      listed.arrows === '◀|▶' &&
      listed.focus === 'team-5' &&
      listed.names === 'Team 06,Team 07,Team 08,Team 09,Team 10' &&
      listed.cells === 5 &&
      listed.box === listBox,
    `Right shows the next five with the cursor on the same row, Left on the first page goes nowhere, and nothing moves: ${JSON.stringify(listed)}`,
  );
  // The page line's words stand in one place on every page: each arrow keeps its room while it is not shown.
  const wordsStart = () =>
    doubles.evaluate(() => {
      const words = document.createRange();
      words.selectNodeContents(document.querySelector('#teams-status'));
      return Math.round(words.getBoundingClientRect().left);
    });
  const wordsOnSecondPage = await wordsStart();
  await press('ArrowLeft');
  const wordsOnFirstPage = await wordsStart();
  await press('ArrowRight');
  check(
    wordsOnFirstPage === wordsOnSecondPage &&
      wordsOnFirstPage >
        (await doubles.evaluate(() => document.querySelector('#teams-status').getBoundingClientRect().left)),
    `The page line's words start at the same place with and without the ◀ arrow, which keeps its room: ${wordsOnFirstPage}, ${wordsOnSecondPage}`,
  );
  await press('ArrowRight', 'ArrowRight', 'ArrowRight');
  listed = await teamList();
  check(
    listed.status === 'Page 5 of 5' &&
      // The last page has a page at its left only.
      listed.arrows === '◀|' &&
      listed.focus === 'team-3' &&
      listed.names === 'Team 21,Team 22,Team 23' &&
      listed.cells === 5 &&
      listed.box === listBox &&
      !(await fit(doubles)).length,
    'The last page keeps its five cells, two of them empty, and the cursor goes to its last team when its own row is empty',
  );
  // The last page is an end: Right turns no page and does not go back to the first. Down from its last team goes
  // to Refresh, and from Refresh Left and Right still turn the page, with the cursor staying on Refresh.
  await press('ArrowRight');
  const pastTheEnd = await teamList();
  await press('ArrowDown');
  const onRefresh = await teamList();
  await press('ArrowLeft');
  const pageFromRefresh = await teamList();
  await press('ArrowRight');
  const backOnLastPage = await teamList();
  check(
    pastTheEnd.status === 'Page 5 of 5' &&
      pastTheEnd.focus === 'team-3' &&
      onRefresh.focus === 'team-refresh' &&
      pageFromRefresh.focus === 'team-refresh' &&
      pageFromRefresh.status === 'Page 4 of 5' &&
      backOnLastPage.focus === 'team-refresh' &&
      backOnLastPage.status === 'Page 5 of 5' &&
      backOnLastPage.names === 'Team 21,Team 22,Team 23',
    `Right on the last page turns no page, and Left and Right turn the page from Refresh too, with the cursor staying on Refresh: ${JSON.stringify({past: pastTheEnd.status, onRefresh: onRefresh.focus, from: pageFromRefresh.status, back: backOnLastPage.status})}`,
  );
  // v1.60.0 (Martin, 2026-12-07). Refresh stands under the list, in the middle. Down from the last team goes to it.
  // A reads the teams from the account again: the list shows a team that was uploaded since, and the cursor stays on
  // Refresh.
  const refresh = () =>
    doubles.evaluate(() => {
      const box = selector => document.querySelector(selector).getBoundingClientRect();
      const modal = box('#modal'),
        list = box('#team-list'),
        button = box('#team-refresh');
      return {
        focus: document.activeElement?.id,
        label: document.querySelector('#team-refresh').textContent,
        box: [button.left, button.top, button.width, button.height].map(Math.round).join(),
        centered: Math.abs(button.left + button.width / 2 - (list.left + list.width / 2)) <= 1,
        under: button.top >= list.bottom && button.bottom <= modal.bottom,
        reads: document.querySelector('#test-commands').textContent.split('|/join view-teams-all-').length - 1,
      };
    });
  const beforeRefresh = await refresh();
  await doubles.evaluate(() => {
    window.testTeams = 24;
    window.holdTeams = true;
  });
  await press('Enter');
  await doubles.waitForFunction(() => document.querySelector('#team-refresh').textContent === 'Refreshing…');
  const whileRefreshing = await refresh();
  await doubles.evaluate(() => window.releaseTeams());
  await doubles.waitForFunction(() => document.querySelector('#team-4 .team-title')?.textContent === 'Team 24');
  const afterRefresh = await refresh();
  listed = await teamList();
  check(
    beforeRefresh.focus === 'team-refresh' &&
      beforeRefresh.label === 'Refresh' &&
      beforeRefresh.centered &&
      beforeRefresh.under &&
      whileRefreshing.focus === 'team-refresh' &&
      whileRefreshing.box === beforeRefresh.box &&
      afterRefresh.label === 'Refresh' &&
      afterRefresh.box === beforeRefresh.box &&
      afterRefresh.focus === 'team-refresh' &&
      afterRefresh.reads === beforeRefresh.reads + 1 &&
      listed.names === 'Team 21,Team 22,Team 23,Team 24' &&
      listed.status === 'Page 5 of 5' &&
      listed.box === listBox &&
      !(await fit(doubles)).length,
    `Refresh stands under the team list in the middle, down from the last team reaches it, and A reads the teams again: the button reads "Refreshing…" at the same size until they arrive, then the list shows a new team with the cursor still on Refresh: ${JSON.stringify({beforeRefresh, whileRefreshing, afterRefresh, listed})}`,
  );
  await press('ArrowUp');
  check((await teamList()).focus === 'team-4', 'Up from Refresh goes back to the last row that holds a team');
  await press('ArrowLeft');
  listed = await teamList();
  check(
    listed.status === 'Page 4 of 5' &&
      listed.focus === 'team-4' &&
      listed.names === 'Team 16,Team 17,Team 18,Team 19,Team 20' &&
      listed.box === listBox,
    'Left shows the five before, with the cursor on the same row',
  );
  // A on a team of a later page marks it. It is now the most recently used team, so it goes to the top of the first
  // page, over the team marked before it, and the cursor goes with it.
  await press('ArrowUp', 'ArrowUp', 'Enter');
  listed = await teamList();
  check(
    listed.focus === 'team-1' &&
      listed.chosen === 'Team 17' &&
      listed.status === 'Page 1 of 5' &&
      listed.names === "Team 17,Rilla & Starmie's team,old reg team,Team 03,Team 04" &&
      listed.box === listBox,
    `A marks a team on a later page: it goes to the top of the list, over the team used before it, and the cursor goes with it: ${JSON.stringify(listed)}`,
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
    shownTeam.title === 'Team 17' &&
      shownTeam.status === 'VGC Reg M-C' &&
      shownTeam.cells === 6 &&
      shownTeam.species === 'Rillaboom,Wyrdeer,Hawlucha,Feraligatr,Infernape,Starmie' &&
      shownTeam.first.startsWith('Rillaboom|Item Miracle Seed|Ability Grassy Surge|') &&
      shownTeam.first.endsWith('|Grassy Glide|Fake Out|Wood Hammer|U-turn') &&
      shownTeam.types === 'Grass,Normal,Grass,Bug' &&
      commands.length === commandsBefore + 1 &&
      commands.at(-1) === '|/join view-team-3017' &&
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
      listed.status === 'Page 1 of 5' &&
      listed.focus === 'team-1' &&
      listed.box === listBox,
    'Y again goes back to the list, on the same page with the cursor on the same team',
  );
  await press('ArrowDown', 'i');
  await doubles.waitForFunction(() => document.querySelector('#modal-title').textContent === "Rilla & Starmie's team");
  await press('Escape');
  listed = await teamList();
  check(
    listed.title === 'VGC team' &&
      listed.focus === 'team-2' &&
      listed.chosen === 'Team 17' &&
      listed.names === "Team 17,Rilla & Starmie's team,old reg team,Team 03,Team 04",
    'B goes back to the list the same way, and looking at a team neither marks it nor moves it',
  );
  await press('Escape');
  shownMenu = await menu();
  check(
    shownMenu.title === 'Format' &&
      shownMenu.buttons === 'Format: VGC Reg M-C,Team: Team 17,Sheets: Closed' &&
      shownMenu.focus === 'vgc-team',
    `B from the list returns to the Format view with the marked team's name on the team button and the cursor on it: ${JSON.stringify(shownMenu)}`,
  );
  await doubles.locator('#vgc-team').click();
  await doubles.waitForFunction(() => document.activeElement?.id === 'team-1');
  listed = await teamList();
  check(
    listed.status === 'Page 1 of 5' && listed.chosen === 'Team 17',
    'The list opens on its first page with the cursor on the marked team, which is the most recently used one',
  );
  // Every button of the Format view and of the Start menu is the size of a Select menu button: same width, height,
  // padding and type.
  await press('Escape');
  await doubles.waitForFunction(() => document.querySelector('#modal-title').textContent === 'Format');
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
  const startSizes = await sizes('.start-grid button'),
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
  // B goes back to the Start menu with the cursor on Format, and A opens the Format view again, with the long name.
  await press('Escape', 'Enter');
  await doubles.waitForFunction(() => document.querySelector('#vgc-team')?.textContent.startsWith('Team: a team name'));
  const longSizes = await sizes('.start-grid button'),
    longLaidOut = await startLayout(doubles),
    noOverflow = !(await fit(doubles)).length;
  await press('Escape');
  await doubles.waitForFunction(() => document.querySelector('#modal-title').textContent === 'Battle');
  const menuSizes = await sizes('.start-grid button'),
    menuLaidOut = await startLayout(doubles);
  await press('Escape', 'Tab');
  await doubles.waitForFunction(() => document.querySelector('#modal-title').textContent === 'Menu');
  const selectSizes = await sizes('.menu-grid button');
  check(
    laidOut &&
      longLaidOut &&
      menuLaidOut &&
      noOverflow &&
      startSizes.length === 3 &&
      longSizes.length === 3 &&
      menuSizes.length === 3 &&
      selectSizes.length === 6 &&
      new Set([...startSizes, ...longSizes, ...menuSizes, ...selectSizes]).size === 1,
    `Every button of the Format view and of the Start menu is exactly the size of a Select menu button and stands in its own fixed place, and a long team name is cut and never widens its button: ${[...new Set([...startSizes, ...longSizes, ...menuSizes, ...selectSizes])].join(' / ')}`,
  );
  await press('Escape');
  check(!doublesErrors.length, `The team list and the team view raise no error: ${doublesErrors.join(' ; ')}`);
  // v1.72.0 (Martin, 2026-12-21): open team sheets. The Start menu has a Sheets button in VGC, a toggle. With "Sheets:
  // Open" the app accepts when the server asks at team preview; the simulated opponent accepts too, and both sheets
  // arrive. The side panels then show their four moves, their item, their nature and their Speed as a range.
  await doubles.goto(`${base}/test/doubles.html`);
  await doubles.waitForSelector('#switch-1');
  await doubles.evaluate(() => {
    localStorage.setItem(
      'ps-mve-vgc-team',
      JSON.stringify({id: 2097516, title: "Rilla & Starmie's team", format: 'gen9championsvgc2026regmc'}),
    );
    localStorage.removeItem('ps-mve-vgc-sheets');
  });
  const openStart = async () => {
    await press('Space');
    await doubles.locator('#primary').click();
    await doubles.waitForFunction(
      () => document.querySelector('#modal').open && document.querySelector('#primary')?.textContent === 'Find Battle',
    );
  };
  await openStart();
  // The Sheets button stands in the Format view (v1.84.0; in the Start menu before).
  await doubles.locator('#format').click();
  await doubles.waitForSelector('#sheets');
  const sheetsButton = () =>
    doubles.evaluate(() => {
      const button = document.querySelector('#sheets'),
        size = element => `${element.offsetWidth}x${element.offsetHeight}`,
        box = element => element.getBoundingClientRect();
      return {
        text: button.textContent,
        off: button.disabled,
        label: button.getAttribute('aria-label'),
        focus: document.activeElement?.id,
        kept: localStorage.getItem('ps-mve-vgc-sheets'),
        order: [...document.querySelectorAll('.start-grid button')].map(found => found.id).join(),
        sameSize: size(button) === size(document.querySelector('#vgc-team')),
        beside:
          Math.abs(box(button).top - box(document.querySelector('#vgc-team')).top) < 1 &&
          box(button).left > box(document.querySelector('#vgc-team')).right,
        open: document.querySelector('#modal').open && document.querySelector('#modal-title').textContent === 'Format',
      };
    });
  let sheets = await sheetsButton();
  check(
    sheets.text === 'Sheets: Closed' &&
      !sheets.off &&
      sheets.label === 'Open team sheets: decline' &&
      sheets.kept === null &&
      sheets.order === 'pick-format,vgc-team,sheets' &&
      sheets.focus === 'pick-format' &&
      sheets.sameSize &&
      sheets.beside &&
      (await startLayout(doubles)),
    `In VGC the Format view has a Sheets button right beside the team button, the size of the other buttons, and it reads "Sheets: Closed" until he changes it: ${JSON.stringify(sheets)}`,
  );
  // The d-pad reaches it: Right goes along the row, from the Format button to the team button and then to Sheets.
  await press('ArrowRight');
  const underFind = await doubles.evaluate(() => document.activeElement?.id);
  await press('ArrowRight');
  const reached = await doubles.evaluate(() => document.activeElement?.id);
  await press('Enter');
  sheets = await sheetsButton();
  check(
    underFind === 'vgc-team' &&
      reached === 'sheets' &&
      sheets.text === 'Sheets: Open' &&
      sheets.label === 'Open team sheets: accept' &&
      sheets.kept === 'open' &&
      sheets.focus === 'sheets' &&
      sheets.open &&
      sheets.sameSize &&
      sheets.beside,
    `A on the Sheets button flips it to "Sheets: Open" in place: the menu stays open, the cursor stays on the button, and nothing moves: ${JSON.stringify(sheets)}`,
  );
  await press('Enter');
  const flippedBack = await sheetsButton();
  await press('Enter');
  sheets = await sheetsButton();
  check(
    flippedBack.text === 'Sheets: Closed' &&
      flippedBack.kept === 'closed' &&
      flippedBack.focus === 'sheets' &&
      sheets.text === 'Sheets: Open' &&
      sheets.kept === 'open',
    `A again flips it back to "Sheets: Closed", and once more to "Sheets: Open": ${flippedBack.text}, ${sheets.text}`,
  );
  // B goes back to the Start menu with the cursor on Format; Find Battle is two presses to the left.
  await press('Escape');
  await doubles.locator('#primary').click();
  await stepIs('team');
  // Both sheets have arrived when each of their six team buttons shows an item. "2" shows their team row.
  await press('2');
  await doubles.waitForFunction(() => document.querySelectorAll('#opponent-roster .roster-item').length === 6);
  const atSheetPreview = await doubles.evaluate(() => ({
    sent: document.querySelector('#test-commands').textContent.trim().split('\n'),
    items: [...document.querySelectorAll('#opponent-roster .roster-item')].map(icon => icon.title).join(),
    abilities: [...document.querySelectorAll('#opponent-roster .roster-ability')]
      .map(small => small.textContent)
      .join(),
    six: [...document.querySelectorAll('#foe-six .six-cell')].map(cell => cell.getAttribute('aria-label')).join(' | '),
    off: document.querySelector('#modal').open,
  }));
  await press('1');
  check(
    atSheetPreview.sent.filter(line => line.endsWith('|/acceptopenteamsheets')).length === 1 &&
      !atSheetPreview.sent.some(line => line.endsWith('|/rejectopenteamsheets')) &&
      atSheetPreview.items === 'Focus Sash,Sitrus Berry,Leek,Choice Scarf,Mental Herb,Assault Vest' &&
      atSheetPreview.abilities === 'Torrent,Sand Spit,Scrappy,Sheer Force,Contrary,Intimidate' &&
      atSheetPreview.six ===
        'Inteleon, not seen yet | Sandaconda, not seen yet | Farfetch’d, not seen yet | Rampardos, not seen yet | Malamar, not seen yet | Wyrdeer, not seen yet',
    `With "Sheets: Open" the app accepts open team sheets once and never declines; at team preview each of their six team buttons then shows its item and its ability, and their six in the side panel are still all not seen yet: ${JSON.stringify({...atSheetPreview, sent: atSheetPreview.sent.slice(-3)})}`,
  );
  // v1.84.0: during a battle "Forfeit battle" stands where Find Battle stands, red where Find Battle is blue, with the
  // cursor on it; Challenge User and Format are off, so nothing about the format can change, the sheets neither.
  await startMenu();
  const duringBattle = {
    ...(await menu()),
    laidOut: await startLayout(doubles),
    fill: await doubles.evaluate(() => {
      const look = getComputedStyle(document.querySelector('#forfeit'));
      return `${look.backgroundImage} | ${look.color}`;
    }),
  };
  await press('Escape');
  check(
    duringBattle.buttons === 'Forfeit battle,Challenge User(off),Format: VGC Reg M-C(off)' &&
      duringBattle.focus === 'forfeit' &&
      duringBattle.laidOut &&
      duringBattle.fill === 'linear-gradient(rgb(208, 74, 82), rgb(161, 40, 59)) | rgb(255, 255, 255)',
    `During a battle the Start menu has "Forfeit battle" in Find Battle's place, with a red fill and white letters, under the cursor, and Challenge User and Format are off: ${JSON.stringify(duringBattle)}`,
  );
  await press('Enter', 'ArrowRight', 'Enter', 'ArrowRight', 'Enter', 'ArrowRight', 'Enter');
  await doubles.waitForFunction(() => document.activeElement?.id === 'preview-start');
  await press('Enter');
  await stepIs('move');
  await press('Enter');
  await stepIs('target');
  await doubles.waitForFunction(() => document.querySelectorAll('#matchup-foe .move-line').length === 4);
  // What a VGC battle's panels hold under the names: the parts in order, the rows, the marks, the item, the nature
  // and the rows of stat boxes, how large their letters are, and how far apart the parts are.
  const sheetPanels = () =>
    doubles.evaluate(() =>
      Object.fromEntries(
        ['own', 'foe'].map(side => {
          const panel = document.querySelector(`#matchup-${side}`),
            held = panel.querySelector('.matchup-held'),
            natureRow = panel.querySelector('.matchup-held.nature-line'),
            list = panel.querySelector('.matchup-moves'),
            box = element => element.getBoundingClientRect();
          return [
            side,
            {
              order: [...panel.children]
                .map(part => (part.classList.contains('nature-line') ? 'nature-line' : part.className.split(' ')[0]))
                .join(),
              rows: [...list.querySelectorAll('.move-line')]
                .map(line =>
                  `${line.querySelector('.factor').textContent} ${line.querySelector('.move-chip')?.textContent || ''}`.trim(),
                )
                .join('|'),
              marks: [...list.querySelectorAll('.row-cues')].map(cue => cue.textContent).join(''),
              // v1.80.0 (Martin, 2026-12-21: "we dont need question marka nd checkmark emojis gor moves in open sheet
              // formats right? rm those"): no mark stands anywhere in a VGC battle's panel.
              noMarks: !/[✅❓]/u.test(panel.textContent),
              // Each damaging move's name with its type, its background and its border width, as
              // "name:type:background:border": plain text with no box (v1.79.0).
              nameBoxes: [...list.querySelectorAll('.panel-move')]
                .map(
                  name =>
                    `${name.textContent}:${name.dataset.type}:${getComputedStyle(name).backgroundColor}:${getComputedStyle(name).borderTopWidth}`,
                )
                .join(),
              namesFit: [...list.querySelectorAll('.panel-move')].every(
                name => name.scrollWidth <= name.clientWidth && box(name).right <= box(panel).right,
              ),
              noTypePictures: !list.querySelector('.type-label'),
              item: held.querySelector('.item-icon')?.title || '',
              itemSize: (icon => (icon ? `${Math.round(box(icon).width)}x${Math.round(box(icon).height)}` : ''))(
                held.querySelector('.item-icon'),
              ),
              // The nature has a row of its own under the item's row (v1.80.0; Martin, 2026-12-21: "nature is on row
              // after item, not on same row"). Until then it stood beside the item.
              nature: [...natureRow.querySelectorAll('.matchup-nature b')]
                .map(mark => `${mark.textContent}:${mark.dataset.way}`)
                .join(),
              natureWords: natureRow.querySelector('.matchup-nature')?.getAttribute('aria-label') || '',
              natureColors: [...natureRow.querySelectorAll('.matchup-nature b')]
                .map(mark => getComputedStyle(mark).backgroundColor)
                .join('|'),
              // The item's row holds the item alone, and the nature's row stands right under it.
              itemAlone: !held.querySelector('.matchup-nature') && !natureRow.querySelector('.matchup-item'),
              // The ability's row stands right under the item's row, and the nature's row right under that (v1.85.0).
              ability: panel.querySelector('.matchup-ability').textContent,
              abilityGap: Math.round(box(panel.querySelector('.matchup-ability')).top - box(held).bottom),
              natureGap: Math.round(box(natureRow).top - box(panel.querySelector('.matchup-ability')).bottom),
              natureHeight: Math.round(box(natureRow).height),
              inside: [...panel.querySelectorAll('.item-icon, .matchup-nature b')].every(
                part => box(part).left >= box(panel).left - 0.5 && box(part).right <= box(panel).right + 0.5,
              ),
              // v1.81.0 (Martin, 2026-12-21: "add Nature: label to start of nature row"): the word, and whether it
              // stands before the first mark on the marks' own line.
              natureLabel: natureRow.querySelector('.nature-label')?.textContent || '',
              labelFirst: (label =>
                !!label &&
                [...natureRow.querySelectorAll('.matchup-nature b')].every(
                  mark => box(label).right <= box(mark).left + 0.5 && box(label).top < box(mark).bottom,
                ))(natureRow.querySelector('.nature-label')),
              // v1.81.0 ("hide the speed row for now, but ONLY in doubles formats"): the labels of every stat box.
              statLabels: [...panel.querySelectorAll('.stat-box small')].map(label => label.textContent).join(),
              // v1.81.0 ("make the move names in side panels bigger ... Also make speed/atk/def/etc. boxes smaller.
              // The mvoes are most important thing so they should be biggest and easiest to read"): the sizes of the
              // list's letters, of a multiplier, of the largest number in a stat box and of the largest letters of
              // the nature's row, and how tall a row of stat boxes is.
              listFont: getComputedStyle(list).fontSize,
              compact: list.dataset.compact,
              nameFonts: [...list.querySelectorAll('.panel-move, .status-name')]
                .map(name => getComputedStyle(name).fontSize)
                .join(),
              factorFont: (factor => (factor ? getComputedStyle(factor).fontSize : ''))(list.querySelector('.factor')),
              natureFont: Math.max(
                0,
                ...[...natureRow.querySelectorAll('.matchup-nature *')].map(part =>
                  parseFloat(getComputedStyle(part).fontSize),
                ),
              ),
              heldHeight: Math.round(box(held).height),
              // The list of moves stands right under the nature's row, at the bottom (v1.96.0: a VGC battle's panels
              // have no stat box; v1.85.0 to v1.95.0 had the Speed row between the two).
              listGap: Math.round(box(list).top - box(natureRow).bottom),
              // How many rows of stat boxes and how many stat boxes the panel holds: none (v1.96.0).
              stats: panel.querySelectorAll('.stat-pair').length,
              statBoxes: panel.querySelectorAll('.stat-box, .speed-badge').length,
            },
          ];
        }),
      ),
    );
  let withSheets = await sheetPanels();
  // v1.96.0 (Martin, 2026-12-28: "In general we want VGC formats to simulate as much as poossible real life
  // circumstances"; about the boxes of Atk, Def, SpA, SpD and Speed: "do not show those either. Dont show a speed one
  // Either. If its showing now, get rid of it"): a VGC battle's panels hold no stat box at all. v1.81.0 to v1.95.0
  // showed one Speed box in each: your exact Speed, and theirs as the range an open sheet's nature allows.
  const ORDER = 'matchup-names,matchup-held,matchup-ability,nature-line,matchup-moves';
  check(
    ['own', 'foe'].every(
      side =>
        withSheets[side].order === ORDER &&
        withSheets[side].stats === 0 &&
        withSheets[side].statBoxes === 0 &&
        withSheets[side].statLabels === '' &&
        withSheets[side].heldHeight === 40 &&
        withSheets[side].natureHeight === 30 &&
        withSheets[side].listGap >= 0 &&
        withSheets[side].listGap <= 8 &&
        withSheets[side].abilityGap >= 0 &&
        withSheets[side].abilityGap <= 8 &&
        withSheets[side].natureGap >= 0 &&
        withSheets[side].natureGap <= 8 &&
        withSheets[side].itemAlone &&
        withSheets[side].inside,
    ) &&
      withSheets.own.ability === 'Grassy Surge' &&
      withSheets.foe.ability === 'Sand Spit',
    `A VGC battle's side panels hold, from the top, their own Pokémon's name, the item's row, the ability's row, the nature's row and the moves at the bottom, each right under the one before, and no stat box: no row of Atk, Def, SpA or SpD and no Speed (v1.96.0; Martin, 2026-12-28: "we want to simulate real life abttle conditions"). A sheet tells their ability: ${withSheets.own.order} / ${withSheets.foe.order} / ${withSheets.own.ability} / ${withSheets.foe.ability}`,
  );
  check(
    // Their moves stand in the order of move-order.mjs and not by multiplier (v1.101.0; Martin, 2026-12-29): the STAB
    // move High Horsepower, then Rock Slide, then Coil, which raises its damage, then Protect, which is always last.
    // Before v1.101.0 the 1x row stood above the .5x row.
    withSheets.foe.rows === '.5x High Horsepower|1x Rock Slide|🌀 Coil|🌀 Protect' &&
      withSheets.foe.nameBoxes ===
        'High Horsepower:Ground:rgb(214, 181, 90):2px,Rock Slide:Rock:rgb(189, 165, 90):2px' &&
      withSheets.foe.namesFit &&
      withSheets.foe.marks === '' &&
      withSheets.foe.noMarks &&
      withSheets.foe.item === 'Sitrus Berry' &&
      withSheets.foe.itemSize === '34x34' &&
      withSheets.foe.nature === '+Spe:up,−SpA:down' &&
      withSheets.foe.natureWords === 'Jolly nature: more Spe, less SpA' &&
      withSheets.foe.natureColors === `${GREEN_CHIP}|${RED_CHIP}`,
    `With open sheets their panel lists all four of their Pokémon's moves into yours before it has used one, each by its name in a box of its type's color (v1.85.0), with no ✅ and no ❓ anywhere in the panel (v1.80.0), then its item and its nature as the stat it raises in green and the stat it lowers in red: ${JSON.stringify(withSheets.foe)}`,
  );
  // v1.81.0 (Martin, 2026-12-21: "make the move names in side panels bigger ... Also make speed/atk/def/etc. boxes
  // smaller. The mvoes are most important thing so they should be biggest and easiest to read"). The list's letters
  // are 18px (14px before) and nothing else in the panel under the names is as large: a multiplier is 12px (v1.85.0; 14px before), and the nature's
  // marks are 14px at most. A name too wide for the panel still steps its own letters down (High Horsepower).
  check(
    ['own', 'foe'].every(
      side =>
        withSheets[side].listFont === '18px' &&
        withSheets[side].compact === 'false' &&
        withSheets[side].factorFont === '12px' &&
        withSheets[side].natureFont <= 14,
    ) &&
      withSheets.own.nameFonts === '18px,18px,18px,18px' &&
      withSheets.foe.nameFonts.split(',').filter(size => size === '18px').length === 3,
    `The move names are 18px, larger than the multipliers and the nature's marks: ${JSON.stringify(['own', 'foe'].map(side => [withSheets[side].listFont, withSheets[side].nameFonts, withSheets[side].factorFont, withSheets[side].natureFont]))}`,
  );
  // What he reported on 2026-12-21 with a picture of v1.80.0 on the iPad ("look at top right of screenshot, moves are
  // so small"): once a battle is over the replay's row takes 50px from the panels, and their four moves went to their
  // compact form at 8px, cut off, above the item, the nature, three rows of stat boxes and their six. The iPad's size
  // less those 50px is 1080 by 622. With one-line boxes and no Speed row both lists keep their full 18px there.
  const before = doubles.viewportSize();
  const panelsAt = async (height, ownSixShown) => {
    // Once a battle is over your own six are not shown (v1.92.0), which the check at the battle's end reads. This
    // battle is still under way and draws its view again by itself, so here a rule of the test's own takes the six
    // and the room they keep away, as the stylesheet does for six that are not shown.
    await doubles.evaluate(shown => {
      document.querySelector('#test-no-own-six')?.remove();
      if (shown) return;
      const rule = document.createElement('style');
      rule.id = 'test-no-own-six';
      rule.textContent = '#own-six { display: none !important; } #matchup-own { padding-bottom: 88px !important; }';
      document.head.append(rule);
    }, ownSixShown);
    await doubles.setViewportSize({width: 1080, height});
    await doubles.waitForFunction(
      wanted => Math.abs(document.querySelector('#matchup-foe').getBoundingClientRect().height - wanted) < 60,
      height - 163,
    );
    await settled(doubles, () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    return doubles.evaluate(() =>
      Object.fromEntries(
        ['own', 'foe'].map(side => {
          const panel = document.querySelector(`#matchup-${side}`),
            list = panel.querySelector('.matchup-moves'),
            last = panel.lastElementChild.getBoundingClientRect(),
            six = document.querySelector(`#${side}-six`);
          return [
            side,
            {
              font: getComputedStyle(list).fontSize,
              compact: list.dataset.compact,
              whole: list.scrollHeight <= list.clientHeight,
              rows: list.querySelectorAll('.move-line').length,
              clearOfSix: !six.getClientRects().length || last.bottom <= six.getBoundingClientRect().top,
            },
          ];
        }),
      ),
    );
  };
  const fullSize = sizes =>
    ['own', 'foe'].every(
      side =>
        sizes[side].font === '18px' &&
        sizes[side].compact === 'false' &&
        sizes[side].whole &&
        sizes[side].rows === 4 &&
        sizes[side].clearOfSix,
    );
  // v1.92.0: during a battle on the iPad (1080 by 672) your own six stand under your four moves, and the moves keep
  // their full size.
  const duringBattleSize = await panelsAt(672, true);
  check(
    fullSize(duringBattleSize),
    `At the iPad's size during a battle (1080 by 672), with your own six under your moves, both lists of four moves keep their full 18px, one move a line, whole, and each panel's rows end above its six: ${JSON.stringify(duringBattleSize)}`,
  );
  const afterBattleSize = await panelsAt(622, false);
  await doubles.evaluate(() => document.querySelector('#test-no-own-six')?.remove());
  await doubles.setViewportSize(before);
  await settled(doubles, () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  check(
    fullSize(afterBattleSize),
    `At the room the iPad leaves the panels once a battle is over (1080 by 622), both lists of four moves keep their full 18px, one move a line, whole, and their panel's rows end above their six: ${JSON.stringify(afterBattleSize)}`,
  );
  // v1.81.0 (Martin, 2026-12-21: "add Nature: label to start of nature row (i.e., +def -spe in this one)").
  check(
    ['own', 'foe'].every(side => withSheets[side].natureLabel === 'Nature:' && withSheets[side].labelFirst),
    `The nature's row starts with the word "Nature:" in both panels, on the marks' own line: ${withSheets.own.natureLabel} / ${withSheets.foe.natureLabel}`,
  );
  // The team's own text says "Serious Nature" for Rillaboom, a nature that changes no stat.
  check(
    withSheets.own.rows === '2x Grassy Glide|2x Wood Hammer|1x Fake Out|1x U-turn' &&
      withSheets.own.marks === '' &&
      withSheets.own.item === 'Miracle Seed' &&
      withSheets.own.noTypePictures &&
      withSheets.foe.noTypePictures &&
      withSheets.own.nature === 'Neutral:none' &&
      withSheets.own.natureWords === 'Serious nature: no stat changed',
    `Your panel lists all of your Pokémon's moves, with no mark, then your item and your nature from the team you sent; a nature that changes no stat reads "Neutral": ${JSON.stringify(withSheets.own)}`,
  );
  await press('ArrowRight');
  await doubles.waitForFunction(() =>
    document.querySelector('#matchup-foe .matchup-names')?.textContent.startsWith('Inteleon'),
  );
  withSheets = await sheetPanels();
  check(
    withSheets.foe.item === 'Focus Sash' &&
      withSheets.foe.nature === '+Spe:up,−Atk:down' &&
      withSheets.foe.statBoxes === 0 &&
      withSheets.foe.marks === '' &&
      withSheets.foe.noMarks &&
      withSheets.foe.rows.split('|').length >= 3 &&
      withSheets.foe.order === ORDER,
    `Moving the cursor to their other Pokémon shows that one's moves, item and nature, and still no stat box: ${JSON.stringify(withSheets.foe)}`,
  );
  // The opponent declines: the app still accepts, no sheet arrives, and their panel shows what closed sheets show.
  // The battle above is still running; the page must not come back into it.
  await doubles.evaluate(() => localStorage.removeItem('ps-mve-room'));
  await doubles.goto(`${base}/test/doubles.html?sheets=declined`);
  await doubles.waitForSelector('#switch-1');
  await openStart();
  await doubles.locator('#primary').click();
  await stepIs('team');
  await press('Enter', 'ArrowRight', 'Enter', 'ArrowRight', 'Enter', 'ArrowRight', 'Enter');
  await doubles.waitForFunction(() => document.activeElement?.id === 'preview-start');
  await press('Enter');
  await stepIs('move');
  await press('Enter');
  await stepIs('target');
  await doubles.waitForFunction(() => document.querySelectorAll('#matchup-own .move-line').length === 4);
  const declined = await sheetPanels();
  check(
    (await sent()).filter(line => line.endsWith('|/acceptopenteamsheets')).length === 1 &&
      declined.foe.order === ORDER &&
      declined.foe.rows === '' &&
      declined.foe.item === '' &&
      declined.foe.nature === '' &&
      declined.foe.natureLabel === '' &&
      declined.foe.statBoxes === 0 &&
      declined.foe.ability === 'Sand Spit / Shed Skin / Sand Veil' &&
      declined.foe.heldHeight === 40 &&
      declined.foe.natureHeight === 30 &&
      declined.own.nature === 'Neutral:none' &&
      declined.own.item === 'Miracle Seed',
    `When the opponent declines, no sheet arrives: their panel has no moves, no item, no nature, no word "Nature:" and no stat box, in rows of the same size, and yours still shows your own item and nature: ${JSON.stringify(declined.foe)}`,
  );
  check(!doublesErrors.length, `Open team sheets raise no error: ${doublesErrors.join(' ; ')}`);
  await doubles.close();
}
