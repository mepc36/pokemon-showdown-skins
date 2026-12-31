// Best-of-three VGC (v1.73.0): the format, the series score, the Ready button between two games, and the two Forfeit
// buttons. The server is simulated (test/doubles.html): a series is a room of its own, and each game is the recorded
// VGC battle in a battle room of its own.
import {base, openPage, check, startLayout, gamepad} from './support.mjs';

export default async function () {
  const page = await openPage({viewport: {width: 1180, height: 820}});
  await gamepad(page);
  const errors = [];
  page.on('pageerror', error => errors.push(String(error)));
  const BO3 = 'gen9championsvgc2026regmcbo3',
    SERIES = `game-bestof3-${BO3}-500`,
    game = number => `battle-${BO3}-50${number}`;
  const press = async (...keys) => {
    for (const key of keys) await page.keyboard.press(key);
  };
  const stepIs = name =>
    page.waitForFunction(wanted => document.querySelector('#choices .moves')?.dataset.step === wanted, name);
  const sent = () => page.evaluate(() => document.querySelector('#test-commands').textContent.trim().split('\n'));
  const focus = () => page.evaluate(() => document.activeElement?.id || '');
  // The Start menu's buttons, the top row and then the bottom row, each with "(off)" when it cannot be pressed.
  // Each button has one fixed place (v1.83.0): Find Battle, Challenge User and Forfeit, Forfeit game or Rematch in the
  // top row; Format, the team and Sheets or Forfeit series in the bottom row. startLayout checks the places.
  const startButtons = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.start-grid button')]
        .map(button => `${button.id}:${button.textContent}${button.disabled ? '(off)' : ''}`)
        .join(' | '),
    );
  const openStart = async () => {
    await press('Space');
    await page.waitForFunction(
      () => document.querySelector('#modal').open && document.querySelector('#modal-title').textContent === 'Battle',
    );
  };
  // The name lines at the bottom of their side panel, and where they stand.
  const names = () =>
    page.evaluate(() => {
      const mark = document.querySelector('#foe-name'),
        box = mark.getBoundingClientRect();
      return {
        lines: [...mark.children].map(line => line.textContent).join(' / '),
        wins: [...mark.querySelectorAll('.series-wins')].map(wins => wins.textContent).join('–'),
        winsShown: [...mark.querySelectorAll('.series-wins, .series-colon')].every(wins => {
          const found = wins.getBoundingClientRect();
          return found.width > 0 && found.right <= box.right + 0.5;
        }),
        count: mark.children.length,
        // Where the lines stand in the field: from its left edge and up from its bottom edge, and how tall they are.
        // (After a game the replay row takes room from the field, so the place on the screen is not compared.)
        place: (field => [box.left - field.left, field.bottom - box.bottom, box.height])(
          document.querySelector('#arena-wrap').getBoundingClientRect(),
        )
          .map(value => Math.round(value))
          .join(),
      };
    });
  // The overlay over the field between two games.
  const overlay = () =>
    page.evaluate(() => {
      const node = document.querySelector('#series-overlay');
      if (!node || node.hidden) return {shown: false};
      const box = element => element.getBoundingClientRect(),
        field = box(document.querySelector('#arena-wrap')),
        own = box(node),
        ready = document.querySelector('#series-ready'),
        waiting = document.querySelector('#series-waiting'),
        next = box(document.querySelector('.series-next'));
      return {
        shown: true,
        result: document.querySelector('#series-result').textContent,
        button: ready.hidden ? '' : ready.textContent,
        waiting: waiting.hidden ? '' : waiting.textContent,
        clock: document.querySelector('#series-clock').textContent,
        overField:
          Math.abs(own.left - field.left) < 1 &&
          Math.abs(own.top - field.top) < 1 &&
          Math.abs(own.right - field.right) < 1 &&
          Math.abs(own.bottom - field.bottom) < 1,
        next: [next.left, next.top, next.width, next.height].map(value => Math.round(value)).join(),
        clockAt: Math.round(box(document.querySelector('#series-clock')).left),
        // v1.107.0: which of the side panels' parts the dark cover lies over ('' when it lies over none), and whether
        // it lies over the middle of the field. A part is under the cover when the cover is what stands at the part's
        // middle point, or when the part's layer is not above the cover's.
        covered: ['#matchup-own', '#matchup-foe', '#battle-timer', '#app-version', '#foe-name', '#foe-six']
          .filter(selector => {
            const found = document.querySelector(selector),
              part = box(found);
            return (
              !!document
                .elementFromPoint(part.left + part.width / 2, part.top + part.height / 2)
                ?.closest('#series-overlay') ||
              !(Number(getComputedStyle(found).zIndex) > Number(getComputedStyle(node).zIndex))
            );
          })
          .join(),
        fieldDark: !!document
          .elementFromPoint(field.left + field.width / 2, field.top + field.height / 2)
          ?.closest('#series-overlay'),
        focus: document.activeElement?.id || '',
      };
    });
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
  // v1.107.0 (Martin, 2026-12-31: "We also need to standardize the appearance of the roster buttons before games
  // start. right now my side are hyphens and their side are question marks", then "yes" to both rows as dark buttons
  // with one large "?"): connected with no battle, each of your six empty team buttons looks exactly like each of
  // their six. Before, yours were light buttons that read "Unknown" over a small "?".
  const emptyRows = await page.evaluate(() => {
    const look = button => {
      const css = getComputedStyle(button),
        mark = button.querySelector('.unknown-pokemon'),
        name = button.querySelector('strong');
      return [
        css.backgroundColor,
        css.borderTopColor,
        css.paddingTop,
        css.paddingLeft,
        name ? getComputedStyle(name).display : 'no name',
        mark ? `${getComputedStyle(mark).color} ${getComputedStyle(mark).fontSize} ${mark.textContent}` : 'no mark',
      ].join(' / ');
    };
    return {
      own: [...document.querySelectorAll('#roster button')].map(look),
      foe: [...document.querySelectorAll('#opponent-roster button')].map(look),
    };
  });
  check(
    emptyRows.own.length === 6 &&
      emptyRows.foe.length === 6 &&
      new Set([...emptyRows.own, ...emptyRows.foe]).size === 1 &&
      emptyRows.own[0] === 'rgb(74, 85, 96) / rgb(57, 66, 76) / 0px / 0px / none / rgb(255, 255, 255) 44px ?',
    `Before a game each of your six team buttons looks like each of theirs: a dark button with one large white "?" and no "Unknown" word: ${emptyRows.own[0]} // ${emptyRows.foe[0]} (${new Set([...emptyRows.own, ...emptyRows.foe]).size} looks)`,
  );
  // The Format view (v1.84.0): the format, the team and the sheets, the same three buttons in every format.
  await page.locator('#format').click();
  await page.waitForSelector('#pick-format');
  const bestOfOne = await startButtons();
  // The list of formats has the best-of-three format as an entry of its own, right after its regulation.
  await page.locator('#pick-format').click();
  await page.waitForSelector('#format-1');
  const formats = (await page.locator('#format-list button:not(.recent-empty)').allInnerTexts()).join();
  await press('ArrowDown', 'Enter');
  const chosen = await page.evaluate(() => document.querySelector('#format-list [data-chosen="true"]')?.textContent);
  await press('Escape');
  await page.waitForSelector('#pick-format');
  const bestOfThree = await startButtons();
  const formatLaidOut = await startLayout(page);
  await press('Escape');
  await page.waitForSelector('#primary');
  check(
    formats === 'Random Battle,VGC Reg M-C,VGC Reg M-C Bo3' &&
      chosen === 'VGC Reg M-C Bo3' &&
      (await page.evaluate(() => localStorage.getItem('ps-mve-format'))) === 'vgcbo3',
    `The list of formats holds best-of-three as its own entry, "VGC Reg M-C Bo3", and A picks it: ${formats} / ${chosen}`,
  );
  check(
    bestOfOne === "pick-format:Format: VGC Reg M-C | vgc-team:Team: Rilla & Starmie's team | sheets:Sheets: Closed" &&
      bestOfThree ===
        "pick-format:Format: VGC Reg M-C Bo3 | vgc-team:Team: Rilla & Starmie's team | sheets:Sheets: Open(off)" &&
      formatLaidOut &&
      (await startButtons()) === 'primary:Find Battle | challenge:Challenge User | format:Format: VGC Reg M-C Bo3' &&
      (await startLayout(page)),
    `In best-of-three the Format view keeps its three buttons, and the Sheets button reads "Sheets: Open" and is off, because its sheets are always open; best-of-one can flip it. The Start menu has its three buttons: ${bestOfOne} // ${bestOfThree}`,
  );
  // Find Battle searches in the best-of-three format. The series room opens, then game 1 with both team sheets.
  await page.locator('#primary').click();
  await stepIs('team');
  await press('2');
  await page.waitForFunction(() => document.querySelectorAll('#opponent-roster .roster-item').length === 6);
  await press('1');
  let commands = await sent();
  let shown = await names();
  const single = 'mepc36363636 / Opponent';
  check(
    commands.includes(`|/search ${BO3}`) &&
      !commands.some(line => /openteamsheets/.test(line)) &&
      (await page.evaluate(() => localStorage.getItem('ps-mve-room'))) === game(1),
    `Find Battle searches in the best-of-three format, game 1 opens in a battle room of its own with both team sheets shown, and the app is never asked about sheets: ${commands.slice(-3).join(' ; ')}`,
  );
  check(
    shown.lines === 'Set: / mepc36363636:0 / Opponent:0' &&
      !/vs\.|Game/.test(shown.lines) &&
      shown.wins === '0–0' &&
      shown.winsShown &&
      shown.count === 3 &&
      shown.lines !== single,
    `In a game of a series the three name lines read "Set:", then your name, a colon and your won games, then their name, a colon and their won games, with no "vs." and no game number (v1.81.0); the colons and the numbers show whole: ${JSON.stringify(shown)}`,
  );
  const namesPlace = shown.place;
  // The Start menu during a game of a series (v1.84.0; Martin, 2026-12-26: "Let's combine forfeit game and forfeit
  // series into a single forfeit button. Hitting it opens a new menu, to forfeit game or forfeit series. Slecting one
  // of those takes you tyo a confirmation screen"): "Forfeit battle" in Find Battle's place, and nothing else can be
  // started. A on it opens the choice between the game and the series.
  await openStart();
  const duringGame = await startButtons();
  const duringGameLaidOut = await startLayout(page);
  const duringGameFocus = await focus();
  await press('Enter');
  await page.waitForSelector('#forfeit-game');
  const choice = {
    title: await page.locator('#modal-title').innerText(),
    buttons: await startButtons(),
    focus: await focus(),
    laidOut: await startLayout(page),
  };
  // B goes back to the Start menu with the cursor on "Forfeit battle"; A opens the choice again.
  await press('Escape');
  const backFromChoice = `${await page.locator('#modal-title').innerText()}:${await focus()}`;
  await press('Enter');
  await page.waitForSelector('#forfeit-game');
  check(
    duringGame === 'forfeit:Forfeit battle | challenge:Challenge User(off) | format:Format: VGC Reg M-C Bo3(off)' &&
      duringGameLaidOut &&
      duringGameFocus === 'forfeit' &&
      choice.title === 'Forfeit' &&
      choice.buttons === 'forfeit-game:Forfeit game | forfeit-series:Forfeit series' &&
      choice.focus === 'forfeit-game' &&
      choice.laidOut &&
      backFromChoice === 'Battle:forfeit',
    `During a game of a series the Start menu has "Forfeit battle" in Find Battle's place under the cursor; A opens a view with "Forfeit game" and "Forfeit series", the cursor on the first, and B goes back to the Start menu on "Forfeit battle": ${duringGame} // ${JSON.stringify(choice)} // ${backFromChoice}`,
  );
  // Forfeit game asks once more, then gives up this game only.
  await press('Enter');
  const askGame = await page.evaluate(() => ({
    title: document.querySelector('#modal-title').textContent,
    words: document.querySelector('#modal-body p').textContent,
    focus: document.activeElement?.id,
  }));
  await press('ArrowRight', 'Enter');
  await page.waitForFunction(
    () => document.querySelector('#series-overlay') && !document.querySelector('#series-overlay').hidden,
  );
  commands = await sent();
  let between = await overlay();
  shown = await names();
  check(
    askGame.title === 'Forfeit this game?' &&
      /series goes on/.test(askGame.words) &&
      askGame.focus === 'keep-playing' &&
      commands.includes(`${game(1)}|/forfeit`) &&
      !commands.includes(`${SERIES}|/forfeit`),
    `"Forfeit game" asks once more with the cursor on "Keep playing", and Forfeit then gives up the game in its own room and not the series: ${JSON.stringify(askGame)}`,
  );
  check(
    between.shown &&
      between.result === 'You lost game 1. Series 0–1.' &&
      between.button === 'Ready for game 2' &&
      between.waiting === '' &&
      /^0:(40|3\d)$/.test(between.clock) &&
      between.overField &&
      between.covered === '' &&
      between.fieldDark &&
      between.focus === 'series-ready' &&
      shown.wins === '0–1' &&
      shown.place === namesPlace,
    `After a game that does not end the series, an overlay over the field says how the game went and the series score, with the button "Ready for game 2" under the cursor and the seconds left; its dark cover lies over the field and over no part of the two side panels (v1.107.0); the name lines show the new score in the same place: ${JSON.stringify(between)} ${JSON.stringify(shown)}`,
  );
  // v1.92.0 (Martin, 2026-12-27: "Allow us to navigate to the replay buttons when in between games of a bo3
  // fortmat"): while the question waits, Down goes from the Ready button to the replay button right under it, Left
  // and Right move along the replay buttons, A presses a replay button, a new drawing of the view leaves the cursor
  // where it is, and Up goes back to the Ready button. Before, the d-pad did nothing.
  const replayWalk = [];
  for (const key of ['ArrowDown', 'ArrowLeft', 'ArrowLeft']) {
    await press(key);
    replayWalk.push(await focus());
  }
  await page.evaluate(() => {
    window.firstTurnPresses = 0;
    document.querySelector('#first-turn').addEventListener('click', () => window.firstTurnPresses++);
  });
  await press('Enter');
  const replayPresses = await page.evaluate(() => window.firstTurnPresses);
  // The clock draws the view again once a second.
  await page.waitForTimeout(1200);
  replayWalk.push(await focus());
  await press('ArrowLeft', 'ArrowLeft');
  replayWalk.push(await focus());
  await press('ArrowUp');
  replayWalk.push(await focus());
  check(
    replayWalk.join() === 'play,prev-turn,first-turn,first-turn,end-turn,series-ready' &&
      replayPresses === 1 &&
      (await page.evaluate(() => !document.querySelector('#series-overlay').hidden)) &&
      !(await sent()).some(line => line.endsWith('|/confirmready')),
    `While the question waits, Down goes to the replay button under the Ready button, Left and Right move along the replay buttons and round their ends, A presses the one under the cursor once (${replayPresses}) and the cursor stays on it through the clock's ticks, and Up goes back to the Ready button, with nothing sent: ${replayWalk.join()}`,
  );
  // v1.107.0 (Martin, 2026-12-31: "i should be able to sdwitch bw their roster btns and my roster side when in bw
  // games in bo3 format", and "yes" to every button working as it does after any finished battle): while the
  // question waits, the top bumpers show their team row and his own, the d-pad moves along the rows, Y opens a
  // Pokémon's page, and the cursor stays where it was put through the clock's ticks. The Ready button is one stop
  // above the replay buttons. Before, the bumpers and Y did nothing and Down from the replay buttons went nowhere.
  // Where the cursor is, and which team row shows: "ready", "replay", "moves", "team" (his own team row) or the id
  // of their Pokémon's button, then the row.
  const spot = () =>
    page.evaluate(() => {
      const active = document.activeElement,
        row = [...document.querySelectorAll('.team-row')].find(found => !found.hidden)?.dataset.side || '';
      const place =
        active?.id === 'series-ready'
          ? 'ready'
          : active?.closest?.('.replay-row')
            ? 'replay'
            : active?.closest?.('#choices .moves')
              ? 'moves'
              : active?.closest?.('#roster')
                ? 'team'
                : active?.id || '';
      return `${place}/${row}`;
    });
  const theirPanel = () =>
    page.evaluate(() => document.querySelector('#matchup-foe .matchup-names')?.textContent.trim() || '');
  const rowsWalk = [];
  const walk = async (...keys) => {
    for (const key of keys) {
      await press(key);
      rowsWalk.push(await spot());
    }
  };
  // The top right bumper, then Right along their team row.
  await walk('2');
  const firstOfTheirs = await theirPanel();
  await walk('ArrowRight');
  const secondOfTheirs = await theirPanel();
  await page.waitForTimeout(1200);
  rowsWalk.push(await spot());
  // Y opens the page of their Pokémon under the cursor, and Y again closes it with the cursor back on that Pokémon.
  await press('i');
  await page.waitForFunction(
    () => document.querySelector('#modal').open && document.querySelector('#modal').dataset.view === 'pokemon',
  );
  const pageTitle = await page.locator('#modal-title').innerText();
  await press('i');
  await page.waitForFunction(() => !document.querySelector('#modal').open);
  rowsWalk.push(await spot());
  // The top left bumper, Down to his own team row, then Up through the moves and the replay buttons to the Ready
  // button.
  await walk('1', 'ArrowDown', 'ArrowUp', 'ArrowUp', 'ArrowUp');
  // On the Ready button Up, Left and Right do nothing. Down from the replay buttons goes to the move row.
  await walk('ArrowUp', 'ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowUp');
  check(
    rowsWalk.join() ===
      [
        'opponent-1/opponent',
        'opponent-2/opponent',
        'opponent-2/opponent',
        'opponent-2/opponent',
        'moves/own',
        'team/own',
        'moves/own',
        'replay/own',
        'ready/own',
        'ready/own',
        'ready/own',
        'ready/own',
        'replay/own',
        'moves/own',
        'replay/own',
        'ready/own',
      ].join() &&
      firstOfTheirs !== '' &&
      secondOfTheirs !== '' &&
      firstOfTheirs !== secondOfTheirs &&
      pageTitle.startsWith(secondOfTheirs) &&
      (await page.evaluate(() => !document.querySelector('#series-overlay').hidden)) &&
      (await page.evaluate(() => !document.querySelector('#series-ready').hidden)) &&
      !(await sent()).some(line => line.endsWith('|/confirmready')),
    `While the question waits, the top right bumper shows their team row with the cursor on their Pokémon, Right moves along it and their side panel follows (${firstOfTheirs}, then ${secondOfTheirs}), the cursor stays there through the clock's ticks, Y opens that Pokémon's page (${pageTitle}) and closes it, the top left bumper goes to his own moves, Down to his team row, and Up through the moves and the replay buttons back to the Ready button, where Up, Left and Right do nothing; Down from the replay buttons goes to the moves; nothing is sent: ${rowsWalk.join()}`,
  );
  // B does nothing while the question waits; the chat and the Start menu still open.
  await press('Escape');
  const stayed = await focus();
  await press('c');
  await page.waitForFunction(
    () => document.querySelector('#modal').open && document.querySelector('#modal').dataset.view === 'chat',
  );
  await press('Escape');
  await page.waitForFunction(() => !document.querySelector('#modal').open);
  const afterChat = await focus();
  await openStart();
  const betweenGames = await startButtons();
  await press('Enter');
  await page.waitForSelector('#forfeit-series');
  const betweenChoice = `${await startButtons()} / ${await focus()}`;
  await press('Escape', 'Escape');
  await page.waitForFunction(() => !document.querySelector('#modal').open);
  check(
    stayed === 'series-ready' &&
      afterChat === 'series-ready' &&
      (await focus()) === 'series-ready' &&
      !(await sent()).some(line => line.endsWith('|/confirmready')),
    `While the question waits, B leaves the cursor on the Ready button; the chat and the Start menu open, and closing them puts the cursor back on it: ${stayed}, ${afterChat}`,
  );
  check(
    betweenGames === 'forfeit:Forfeit battle | challenge:Challenge User(off) | format:Format: VGC Reg M-C Bo3(off)' &&
      betweenChoice === 'forfeit-game:Forfeit game(off) | forfeit-series:Forfeit series / forfeit-series',
    `Between two games the Start menu still has "Forfeit battle", and its choice has "Forfeit game" off, with no game to give up, and the cursor on "Forfeit series": ${betweenGames} // ${betweenChoice}`,
  );
  // A on the button answers once. The opponent has not answered yet: the button's place reads "Waiting for Opponent…".
  await page.evaluate(() => {
    window.foeWaits = true;
  });
  await press('Enter');
  await page.waitForFunction(() => document.querySelector('#series-ready').hidden);
  await press('Enter');
  const waitingFor = await overlay();
  check(
    (await sent()).filter(line => line === `${SERIES}|/confirmready`).length === 1 &&
      waitingFor.shown &&
      waitingFor.button === '' &&
      waitingFor.waiting === 'Waiting for Opponent…' &&
      waitingFor.result === between.result &&
      waitingFor.next === between.next &&
      waitingFor.clockAt === between.clockAt &&
      waitingFor.covered === '' &&
      waitingFor.fieldDark &&
      waitingFor.focus !== 'series-ready' &&
      waitingFor.focus !== '',
    `A on the Ready button answers the server once; its place then reads "Waiting for Opponent…" in a line of the same size, the seconds stay where they were, and the cursor goes back to the controls: ${JSON.stringify(waitingFor)}`,
  );
  // The opponent answers: game 2 opens in a new battle room, and the overlay goes away.
  await page.evaluate(() => window.nextGame());
  await page.waitForFunction(() => document.querySelector('#series-overlay').hidden);
  const seriesMarkGone = await page.evaluate(() => document.querySelector('#arena-wrap').dataset.series);
  await stepIs('team');
  await page.waitForFunction(room => localStorage.getItem('ps-mve-room') === room, game(2));
  await page.waitForFunction(() => document.querySelector('#foe-name')?.textContent.includes('Opponent:1'));
  shown = await names();
  check(
    (await page.evaluate(() => localStorage.getItem('ps-mve-room'))) === game(2) &&
      shown.lines === 'Set: / mepc36363636:0 / Opponent:1' &&
      shown.place === namesPlace &&
      seriesMarkGone === 'false' &&
      (await sent()).includes(`${game(1)}|/leave`),
    `When both are ready, game 2 opens in its own battle room with a new team preview, the overlay goes away, the room of game 1 is left, and the name lines show the series score under "Set:": ${JSON.stringify(shown)}`,
  );
  // Game 2 is won: the series stands at 1–1 and the question is about game 3. This time the opponent answers at once.
  await page.evaluate(() => {
    window.foeWaits = false;
    window.endGame('mepc36363636');
  });
  await page.waitForFunction(() => document.querySelector('#series-result')?.textContent.includes('game 2'));
  between = await overlay();
  check(
    between.result === 'You won game 2. Series 1–1.' &&
      between.button === 'Ready for game 3' &&
      between.focus === 'series-ready',
    `A won game reads "You won game 2. Series 1–1." with the button for game 3: ${JSON.stringify(between)}`,
  );
  await press('Enter');
  await page.waitForFunction(room => localStorage.getItem('ps-mve-room') === room, game(3));
  await stepIs('team');
  // Game 3 is won: the series is over at 2–1. No overlay shows, and the Start menu offers Rematch again.
  await page.evaluate(() => window.endGame('mepc36363636'));
  await page.waitForFunction(() => document.querySelector('#foe-name .series-wins')?.textContent === '2');
  shown = await names();
  await openStart();
  const afterSeries = await startButtons();
  await press('Escape');
  check(
    shown.lines === 'Set: / mepc36363636:2 / Opponent:1' &&
      !(await overlay()).shown &&
      (await sent()).includes(`${SERIES}|/leave`) &&
      (await page.evaluate(() => localStorage.getItem('ps-mve-series'))) === null &&
      afterSeries === 'primary:Find Battle | challenge:Challenge User | format:Format: VGC Reg M-C Bo3',
    `When a player has two wins the series is over: the name lines keep the final score, no overlay shows, the series room is left, and the Start menu offers Find Battle again: ${JSON.stringify(shown)} // ${afterSeries}`,
  );
  // A new series, given up as a whole with "Forfeit series…".
  await openStart();
  await page.locator('#primary').click();
  await page.waitForFunction(() => /mepc36363636:0.*Opponent:0/.test(document.querySelector('#foe-name')?.textContent));
  await stepIs('team');
  const fresh = await names();
  await openStart();
  await page.locator('#forfeit').click();
  await page.locator('#forfeit-series').click();
  const askSeries = await page.evaluate(() => ({
    title: document.querySelector('#modal-title').textContent,
    words: document.querySelector('#modal-body p').textContent,
  }));
  await press('ArrowRight', 'Enter');
  await page.waitForFunction(() => document.querySelector('#foe-name .their-name .series-wins')?.textContent === '1');
  commands = await sent();
  await openStart();
  const afterForfeit = await startButtons();
  await press('Escape');
  check(
    fresh.wins === '0–0' &&
      askSeries.title === 'Forfeit the series?' &&
      /whole series/.test(askSeries.words) &&
      commands.filter(line => line === `${SERIES}|/forfeit`).length === 1 &&
      !(await overlay()).shown &&
      /^primary:Find Battle \|/.test(afterForfeit) &&
      !/forfeit/.test(afterForfeit),
    `"Forfeit series" asks once more and then gives up the whole series in the series room; no question about a next game follows, and the Forfeit buttons are gone: ${JSON.stringify(askSeries)} // ${afterForfeit}`,
  );
  // Ladder stats has the best-of-three format too, with its own numbers.
  await press('Tab');
  await page.waitForFunction(() => document.querySelector('#modal-title').textContent === 'Menu');
  await page.locator('.menu-grid button', {hasText: 'Ladder stats'}).click();
  await page.waitForSelector('#stats-format');
  const statsFormat = await page.locator('#stats-format').innerText();
  await press('Escape', 'Escape');
  check(
    statsFormat === 'Format: VGC Reg M-C Bo3',
    `Ladder stats opens on the best-of-three format while it is the Start menu's format: ${statsFormat}`,
  );
  check(!errors.length, `A best-of-three series raises no error: ${errors.join(' ; ')}`);
  await page.close();
}
