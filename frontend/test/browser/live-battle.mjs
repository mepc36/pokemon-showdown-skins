// A live battle on the simulated server (test/cancel.html): sounds, choosing and cancelling moves and switches, Tera,
// waiting and locked rows, the opponent's pages, Ladder stats, the replay after the battle, and the next battle.
import {base, engineName, openPage, check, settled, startLayout, fit, flip, pad, gamepad} from './support.mjs';

export default async function () {
  const cancel = await openPage();
  await gamepad(cancel);
  // Sound checks: every page answers a tune with 200 seconds of silence and a cry with one second of it (fromBucket in
  // support.mjs), so music can start without the real MP3s. This page records each time a tune starts or stops and from
  // which second it starts. A tune is the looping sound; a sound that does not loop is a cry, recorded with the moment
  // on the audio clock it is set to start at. `window.testAudio` is that clock, so a check can read the time when it
  // sends a switch.
  await cancel.addInitScript(() => {
    window.tuneLog = {playing: false, starts: []};
    window.cryLog = [];
    const start = AudioBufferSourceNode.prototype.start,
      stop = AudioBufferSourceNode.prototype.stop;
    AudioBufferSourceNode.prototype.start = function (when, offset) {
      window.testAudio = this.context;
      if (!this.loop) {
        window.cryLog.push(when);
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
    (await cancel.locator('#test-commands').innerText()).match(/\/timer on/g).length === 1,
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
  // v1.95.0 (Martin, 2026-12-28: "Each button does only one thing u know p-- top bumpers move side to side, b undoes
  // move selection, zr resets cursors, pressing a button multiple times either does nothing or the same thing"). B
  // takes the sent move back only while your own row shows and the cursor is on your own moves. On their side, and
  // on a Pokémon of your own bench, B does nothing. Until v1.94.0 B from their row went to your own row.
  const undone = async () => (await cancel.locator('#test-commands').innerText()).includes('/undo |1');
  const where = () =>
    cancel.evaluate(
      () =>
        `${document.querySelector('.team-row[data-side="own"]').hidden ? 'theirs' : 'own'}:${document.activeElement.id}`,
    );
  const bWalk = [];
  await flip(cancel);
  await cancel.locator('#opponent-2').focus();
  await cancel.keyboard.press('Escape');
  await cancel.keyboard.press('Escape');
  bWalk.push(`${await where()}:${await undone()}`);
  // The top bumper (the key 1) shows your own row, and the cursor lands on the sent move.
  await cancel.keyboard.press('1');
  bWalk.push(`${await where()}:${await undone()}`);
  // On a Pokémon of your bench B does nothing; ZR (the key R) puts the cursor back on the sent move.
  const benchId = await cancel.evaluate(
    () => document.querySelector('#roster button[data-active="false"][data-fainted="false"]').id,
  );
  await cancel.locator(`#${benchId}`).focus();
  await cancel.keyboard.press('Escape');
  bWalk.push(`${(await where()) === `own:${benchId}` ? 'own:bench' : await where()}:${await undone()}`);
  await cancel.keyboard.press('r');
  bWalk.push(`${await where()}:${await undone()}`);
  check(
    bWalk.join() === 'theirs:opponent-2:false,own:move-1:false,own:bench:false,own:move-1:false',
    `With a move sent, B on their side does nothing, twice; the top bumper shows your own row with the cursor on the sent move; B on a Pokémon of your bench does nothing; ZR puts the cursor back on the sent move; nothing is taken back yet: ${bWalk.join()}`,
  );
  await cancel.keyboard.press('Escape');
  check(
    (await undone()) && (await where()) === 'own:move-1',
    'B with the cursor on your own moves invokes Showdown undo and leaves the cursor on the first move',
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
  // v1.95.0 (Martin, 2026-12-28: "With a move sent, the cursor lands on that move ... yes i like this"): with the
  // second move sent, the top bumper back from their row and ZR from a Pokémon of your bench both put the cursor on
  // the second move, not on the first. B there takes it back, and the cursor goes to the first move.
  await cancel.locator('#move-2').focus();
  await cancel.keyboard.press('Enter');
  await cancel.waitForFunction(() => document.querySelector('#choices').dataset.pending === 'true');
  const sentLandings = [];
  await cancel.keyboard.press('2');
  await cancel.keyboard.press('1');
  sentLandings.push(await cancel.evaluate(() => document.activeElement.id));
  await cancel
    .locator(
      `#${await cancel.evaluate(() => document.querySelector('#roster button[data-active="false"][data-fainted="false"]').id)}`,
    )
    .focus();
  await cancel.keyboard.press('r');
  sentLandings.push(await cancel.evaluate(() => document.activeElement.id));
  // v1.96.0 (Martin, 2026-12-28: "pressing zr when cursor is in active mon's move slot should jump cursor to a
  // selected move if a move has been selected, and to its first move otherwise"). With the second move sent and the
  // cursor on the fourth move, the bottom right trigger (button 7) puts the cursor on the second move; pressed again
  // it changes nothing. Until v1.95.0 the cursor stayed on the move it was on.
  await cancel.locator('#move-4').focus();
  await pad(cancel, 7);
  sentLandings.push(await cancel.evaluate(() => document.activeElement.id));
  await pad(cancel, 7);
  sentLandings.push(await cancel.evaluate(() => document.activeElement.id));
  await cancel.keyboard.press('Escape');
  await cancel.waitForFunction(() => document.querySelector('#choices').dataset.pending === 'false');
  sentLandings.push(await cancel.evaluate(() => document.activeElement.id));
  // With no move sent, the trigger takes the cursor from the third move to the first, and from the Tera button too.
  await cancel.locator('#move-3').focus();
  await pad(cancel, 7);
  sentLandings.push(await cancel.evaluate(() => document.activeElement.id));
  await cancel.locator('#tera').focus();
  await cancel.keyboard.press('r');
  sentLandings.push(await cancel.evaluate(() => document.activeElement.id));
  check(
    sentLandings.join() === 'move-2,move-2,move-2,move-2,move-1,move-1,move-1',
    `With the second move sent, the top bumper and the bottom right trigger land the cursor on that move, from a Pokémon of your bench and from another move, and B there takes it back and puts the cursor on the first move; with no move sent the trigger takes the cursor from the third move and from the Tera button to the first move: ${sentLandings.join()}`,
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
      (await cancel.locator('#battle-timer .timer-row:not([hidden]) .timer-who').allInnerTexts()).join(' ') ===
        'You: Them:' &&
      (await cancel.locator('#total-timer-row').isHidden()) &&
      (await cancel.locator('#arena-wrap').getAttribute('data-total-clock')) === 'false',
    'The opponent timer shows a dash until the server warns about them, and a random battle has the two rows "You:" and "Them:"',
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
  // The rows that show. The row "Total:" is a VGC battle's (v1.108.0) and is hidden in a random battle.
  const timerRows = await cancel.evaluate(() =>
    [...document.querySelector('#battle-timer').children]
      .filter(child => !child.hidden)
      .map(child => child.textContent.trim()),
  );
  check(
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
  // v1.55.8: every event draws the whole battle view again (redraw), and a part that reads the same is not written
  // again. A timer warning changes the Them clock and nothing else, so every button is the element it was before, and
  // the cursor is still on its own. Before, each message from the server made new buttons and put the cursor back.
  const keptIds = ['move-1', 'switch-1', 'opponent-1', 'tera'];
  const kept = await cancel.evaluate(ids => {
    const before = ids.map(id => document.getElementById(id)),
      cursor = document.activeElement;
    window.testSocket.onmessage({
      data: '>battle-gen9randombattle-12345\n|inactive|Offline preview has 19 seconds left.',
    });
    return {
      clock: document.querySelector('#foe-timer-value').textContent,
      same: ids.map((id, at) => document.getElementById(id) === before[at]),
      cursor: document.activeElement === cursor ? cursor.id : '',
    };
  }, keptIds);
  check(
    kept.clock === '0:19' && kept.same.every(Boolean) && kept.cursor === 'move-1',
    `A message that changes only the Them clock leaves every button in place and the cursor on its move: ${JSON.stringify(kept)}`,
  );
  // The same holds for an open view: the Select menu is shown again after the message, with the buttons it had.
  await cancel.keyboard.press('Tab');
  const keptMenu = await cancel.evaluate(() => {
    const before = document.getElementById('stats'),
      cursor = document.activeElement;
    window.testSocket.onmessage({
      data: '>battle-gen9randombattle-12345\n|inactive|Offline preview has 18 seconds left.',
    });
    return {
      view: document.querySelector('#modal').dataset.view,
      clock: document.querySelector('#foe-timer-value').textContent,
      same: document.getElementById('stats') === before,
      cursor: document.activeElement === cursor ? cursor.id : '',
    };
  });
  await cancel.keyboard.press('Tab');
  check(
    keptMenu.view === 'menu' &&
      keptMenu.clock === '0:18' &&
      keptMenu.same &&
      !!keptMenu.cursor &&
      (await cancel.evaluate(() => !document.querySelector('#modal').open && document.activeElement.id)) === 'move-1',
    `With the Select menu open, the same message leaves the menu's buttons in place and the cursor on its button; closing the menu puts the cursor back on the move: ${JSON.stringify(keptMenu)}`,
  );
  await cancel.setViewportSize({width: 1024, height: 540});
  // The time on the audio clock when the switch reaches the app. The cry is measured from here, not from the moment
  // its file was ready: that moment depends on how busy the machine is, and made this check fail when other tests
  // ran beside it (v1.55.7). The Pokémon leaves its ball 0.3 seconds into its animation, so the cry never starts
  // before that, and the app drops a cry that would be more than a second late.
  const switchSentAt = await cancel.evaluate(() => {
    const at = window.testAudio?.currentTime ?? null;
    window.testSocket.onmessage({
      data: '>battle-gen9randombattle-12345\n|switch|p2a: Raichu|Raichu, L88, M|100/100\n|turn|17',
    });
    return at;
  });
  await cancel.waitForFunction(() => document.querySelector('#opponent-4')?.textContent.includes('Raichu'));
  if (engineName === 'chromium') {
    await cancel.waitForFunction(() => window.cryLog.length > 0, null, {timeout: 15000});
    const cryDelays = (await cancel.evaluate(() => [...window.cryLog])).map(when => when - switchSentAt);
    check(
      cries.join() === 'raichu' && cryDelays.length === 1 && cryDelays[0] >= 0.29 && cryDelays[0] < 3,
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
    sectionNames.join('|') === '✅ Definitely has|❓ Could have' &&
      roleRows.length === 2 &&
      roleRows[0].length >= 1 &&
      roleRows[1].length >= 2 &&
      new Set(roleRows.flat()).size === roleRows.flat().length,
    `An opponent's page lists its moves once each, under "Definitely has" and "Could have", with no heading per role: ${sectionNames.join(' | ')}: ${roleRows.map(row => row.join(',')).join(' / ')}`,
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
    '✅ Definitely has|❓ Could have'.startsWith(identifiedPage.headings) &&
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
            '✅ Definitely has|❓ Could have',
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
    'On an opponent\'s page a seen move and an unseen move that every remaining set has stand under "Definitely has", and every other unseen move under "Could have"',
  );
  // v1.101.0 (Martin, 2026-12-29): each section stands in the order of move-order.mjs, so a seen move no longer stands
  // before an unseen one that every remaining set has. The check that seen moves come first is gone with that; the
  // Ninetales checks below read the order itself.
  check(
    await cancel.evaluate(() => {
      const sections = [...document.querySelectorAll('.compact-move:not(.unknown-move)')].map(
        li => li.closest('[data-section]')?.dataset.section,
      );
      return (
        sections.includes('always') &&
        (!sections.includes('could') || sections.lastIndexOf('always') < sections.indexOf('could'))
      );
    }),
    'On an opponent\'s page every move under "Definitely has" stands before every move under "Could have"',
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
      roleLines: document.querySelectorAll('.matchup .matchup-role').length,
      name: panel.querySelector('.matchup-names span').textContent,
      text,
    };
  });
  // v1.70.0 (Martin, 2026-12-18): the role line is hidden behind a feature flag, so the panel names no role. The
  // title of their page still names it (checked above).
  check(
    knownPanel.roleLines === 0 && knownPanel.text.includes('✅') && knownPanel.text.includes('❓'),
    `With the cursor on an opponent whose role is identified, their panel has no role line, and marks the types of the role's other moves ❓: ${JSON.stringify(knownPanel)}`,
  );
  // ✅ and ❓ come last on a row, after the box of the type's or the move's name, and inside the panel. Your own panel has none.
  const marked = await cancel.evaluate(() =>
    [...document.querySelectorAll('#matchup-foe .move-line')].map(line => {
      const cues = line.querySelector('.row-cues'),
        label = line.querySelector('.move-chip');
      return {
        text: line.textContent.trim(),
        typed: !!line.querySelector('.type-chip'),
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
    marked.filter(row => row.typed && /^[✅❓]$/u.test(row.marks)).length >= 1 &&
      marked.some(row => !row.typed && /^[✅❓]$/u.test(row.marks)) &&
      marked.every(row => row.placed) &&
      (await cancel.evaluate(
        () =>
          !/✅|❓/u.test(document.querySelector('#matchup-own').textContent) &&
          [...document.querySelectorAll('#matchup-foe .status-name, #matchup-foe .panel-move')].every(
            name => name.scrollWidth <= name.clientWidth,
          ),
      )),
    `In their panel ✅ and ❓ stand after a move's type or a status move's name, inside the panel; every status move's name fits; your own panel has no mark: ${JSON.stringify(marked)}`,
  );
  // v1.84.0 (Martin, 2026-12-26): the Start menu has three buttons. During a battle "Forfeit battle" stands where Find
  // Battle stands, drawn like it with a red fill, and the cursor is on it; Challenge User and Format are off.
  await cancel.keyboard.press('Space');
  check(
    (await cancel.evaluate(() => document.activeElement.id)) === 'forfeit' &&
      (await cancel.locator('#primary').count()) === 0 &&
      (await cancel.evaluate(() =>
        [...document.querySelectorAll('.start-grid > button')]
          .map(button => `${button.textContent}${button.disabled ? '(off)' : ''}`)
          .join(','),
      )) === 'Forfeit battle,Challenge User(off),Format: Random Battle(off)' &&
      (await startLayout(cancel)) &&
      (await cancel.evaluate(() => {
        const look = id => getComputedStyle(document.getElementById(id));
        return (
          look('forfeit').backgroundImage === 'linear-gradient(rgb(208, 74, 82), rgb(161, 40, 59))' &&
          look('forfeit').color === 'rgb(255, 255, 255)'
        );
      })),
    'Mid-battle the Start menu has "Forfeit battle" in Find Battle\'s place, red where Find Battle is blue, with the cursor on it; Challenge User and Format are off',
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
      teraFree.gem === 'none',
    `Tera available: type tint, no strike: ${JSON.stringify(teraFree)}`,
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
      (await cancel.locator('#tera').isDisabled()),
    `Tera already used: gray button, type struck through, gray gem: ${JSON.stringify(teraSpent)}`,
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
        // The row the Tera type shares with the item (v1.71.0): it keeps its size whatever the Tera type's part shows.
        size: (held => `${held.width}x${held.height}`)(row.closest('.matchup-held').getBoundingClientRect()),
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
      JSON.stringify(['Rotom-Wash', 'Landorus', 'Raichu', 'Unknown', 'Unknown', 'Corviknight']),
    `After a switch the opponent's active Pokémon is first, then alive in reveal order, then not revealed, then fainted: ${foeNames}`,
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
          ? 2
          : el.dataset.fainted === 'true'
            ? 3
            : 1,
    ),
  );
  // No opponent is on the field here: their active Pokémon just fainted, and it keeps the first cell until the replacement comes in.
  check(
    !foeOrder.includes(0) &&
      foeOrder[0] === 3 &&
      foeOrder.slice(1).includes(3) &&
      foeOrder.slice(1).every((group, at, rest) => at === 0 || rest[at - 1] <= group),
    `The Pokémon that just fainted on the field stays first; after it come alive, not revealed, then fainted: ${foeOrder.join('')}`,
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
    // Both sections stand in the order of move-order.mjs (v1.101.0): an Ice and Fairy Pokémon's two STAB moves, the
    // stronger Blizzard first, then Aurora Veil; and Freeze-Dry, a damaging move, before Encore before Nasty Plot.
    beforeFourth.always === 'blizzard,moonblast,auroraveil' &&
      beforeFourth.could === 'freezedry?,encore?,nastyplot?' &&
      (await cancel.locator('#modal-title').innerText()).includes('❓ 2 possible roles'),
    `With three moves known, their Ninetales lists them under "Definitely has" and its three possible fourth moves under "Could have": ${JSON.stringify(beforeFourth)}`,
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
    fullRow.moves === 'Blizzard,Moonblast,Encore,Aurora Veil' &&
      fullRow.candidates === 0 &&
      fullRow.more === 0 &&
      fullRow.panel.includes('✅') &&
      !fullRow.panel.includes('❓') &&
      // Their side panel keeps its multipliers on top and lists the status moves in the same order (v1.101.0).
      fullRow.panel.endsWith('🌀Encore✅ / 🌀Aurora Veil✅'),
    `With four moves known, the move buttons along the bottom show those four in their order (v1.101.0: the two STAB moves, the stronger first, then Encore, then Aurora Veil) with no ❓ and no count of further moves, and their side panel has no ❓ row and lists its status moves the same way: ${JSON.stringify(fullRow)}`,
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
    afterFourth.always === 'blizzard,moonblast,encore,auroraveil' &&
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
  // Their row reads Blizzard, Moonblast, Encore, Aurora Veil (v1.101.0), so Encore is the third button.
  await cancel.locator('#preview-move-3').focus();
  await cancel.keyboard.press('i');
  await cancel.waitForFunction(() => document.querySelector('dialog[open] #modal-title')?.textContent === 'Encore');
  const encorePP = await ppShown(cancel);
  // Right does nothing on a move's page (v1.61.0), so their next move's page is opened from its own button.
  await cancel.keyboard.press('ArrowRight');
  const afterRight = await cancel.locator('dialog[open] #modal-title').innerText();
  await cancel.keyboard.press('i');
  await cancel.locator('#preview-move-4').focus();
  await cancel.keyboard.press('i');
  await cancel.waitForFunction(
    () => document.querySelector('dialog[open] #modal-title')?.textContent === 'Aurora Veil',
  );
  const veilPP = await ppShown(cancel);
  check(
    afterRight === 'Encore' &&
      encorePP === '7/8' &&
      veilPP === '32/32' &&
      !/base PP/.test(await cancel.locator('#info-content').innerText()),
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
  // v1.100.0 (Martin, 2026-12-29: "add option to turn off music. add it into options menu ins select menu"). The
  // Options view of the Select menu has a third switch, "Play battle music", on by default. Switched off during a
  // battle, the tune stops at once; switched on again, it starts again, and not from its beginning. The view never
  // changes size.
  const musicOption = () =>
    cancel.evaluate(() => {
      const button = document.querySelector('#option-music'),
        view = document.querySelector('#modal').getBoundingClientRect();
      return {
        label: button.querySelector('.option-label').textContent.trim(),
        checked: button.getAttribute('aria-checked'),
        mark: button.querySelector('.option-check').textContent,
        saved: JSON.parse(localStorage.getItem('ps-mve-options') || 'null')?.music,
        order: [...document.querySelectorAll('.options-list button')].map(option => option.id).join(),
        focus: document.activeElement.id,
        box: [view.left, view.top, view.width, view.height].map(Math.round).join(),
        playing: window.tuneLog.playing,
        starts: window.tuneLog.starts.length,
      };
    });
  await cancel.keyboard.press('Tab');
  await cancel.locator('#options').click();
  await cancel.locator('#option-music').focus();
  const musicOn = await musicOption(),
    musicFits = (await fit(cancel)).length === 0;
  await cancel.keyboard.press('Enter');
  const musicOff = await musicOption();
  await cancel.keyboard.press('Escape');
  await cancel.keyboard.press('Escape');
  const musicOffInBattle = engineName === 'chromium' ? await tune() : null;
  await cancel.keyboard.press('Tab');
  await cancel.locator('#options').click();
  await cancel.locator('#option-music').focus();
  await cancel.keyboard.press('Enter');
  if (engineName === 'chromium') await cancel.waitForFunction(() => window.tuneLog.playing, null, {timeout: 15000});
  const musicBack = await musicOption(),
    musicBackTune = engineName === 'chromium' ? await tune() : null;
  await cancel.keyboard.press('Escape');
  await cancel.keyboard.press('Escape');
  check(
    musicOn.label === 'Play battle music' &&
      musicOn.order === 'option-hideFoeChat,option-damageCalc,option-music,option-blockBots' &&
      musicOn.checked === 'true' &&
      musicOn.mark === '✓' &&
      musicOn.saved === undefined &&
      musicFits &&
      musicOff.checked === 'false' &&
      musicOff.mark === '' &&
      musicOff.saved === false &&
      musicOff.focus === 'option-music' &&
      musicOff.box === musicOn.box &&
      musicBack.checked === 'true' &&
      musicBack.saved === true &&
      musicBack.box === musicOn.box,
    `The Options view has a third switch, "Play battle music", on by default; A switches it off and on, saves it, keeps the cursor on it, and moves nothing: ${JSON.stringify({musicOn, musicOff, musicBack})}`,
  );
  if (engineName === 'chromium')
    check(
      musicOn.playing &&
        !musicOff.playing &&
        !musicOffInBattle.playing &&
        musicOffInBattle.starts.length === duringBattle.starts.length &&
        musicBackTune.playing &&
        musicBackTune.starts.length === duringBattle.starts.length + 1 &&
        musicBackTune.starts.at(-1) > 0,
      `With the music switched off the tune stops at once and stays off during the battle; switched on again, it goes on from where it stopped: ${JSON.stringify({musicOn: musicOn.playing, musicOff: musicOff.playing, musicOffInBattle, musicBackTune})}`,
    );
  await cancel.evaluate(() => window.testSocket.onmessage({data: '>battle-gen9randombattle-12345\n|win|Opponent'}));
  await cancel.waitForSelector('.replay-row #replay');
  // Once the battle is over the damage calc still opens for the move under the cursor (v1.105.0; Martin, 2026-12-30:
  // "bug == cant run dmg calcs during replays"). v1.90.0 to v1.104.0 opened nothing there.
  await cancel.locator('#move-1').focus();
  await cancel.keyboard.press('d');
  await cancel.waitForFunction(
    () => document.querySelector('#modal').open && document.querySelector('#modal').dataset.view === 'calc',
  );
  await cancel.waitForSelector('.calc-pair, .calc-note');
  const calcOnceOver = await cancel.evaluate(
    () => document.querySelector('.calc-pair, .calc-note')?.innerText.replace(/\s+/g, ' ').trim() || '',
  );
  await cancel.keyboard.press('Escape');
  await cancel.waitForFunction(() => !document.querySelector('#modal').open);
  check(
    /^Grumpig .+ → Landorus \d+% HP$/.test(calcOnceOver) ||
      / is a status move\. It deals no damage\.$/.test(calcOnceOver),
    `Once a battle is over, the key D on a move opens the damage calc for it: ${calcOnceOver}`,
  );
  // v1.84.0 (Martin, 2026-12-26: "Can we also put rematch functiuonality udner challenge user? And just list the most
  // recent user under thgere? But we shouldn't kep track of every recent user if we haven't successfully rematched
  // them, or asked for them by name"): after a battle the Start menu has its three buttons and no Rematch button. The
  // Challenge view lists the player of the battle that just ended first, with the cursor on the name, so a rematch
  // is A on it. The name is only shown: it is saved with the recent users once the server confirms the challenge,
  // like a name that was typed. (v1.54.0 to v1.83.0 had a "Rematch Name" button in the Start menu.)
  await cancel.keyboard.press('Space');
  await cancel.waitForSelector('#primary');
  const afterBattleMenu = await cancel.evaluate(() => ({
    buttons: [...document.querySelectorAll('.start-grid > button')].map(button => button.textContent).join(','),
    focus: document.activeElement.id,
    forfeit: !!document.getElementById('forfeit'),
    rematch: !!document.getElementById('rematch'),
  }));
  const savedUsers = () => cancel.evaluate(() => localStorage.getItem('ps-mve-recent-users') || '[]');
  const savedBefore = await savedUsers();
  await cancel.locator('#challenge').click();
  await cancel.waitForSelector('#recent-1');
  const lastFirst = await cancel.evaluate(() => ({
    first: document.querySelector('#recent-1').textContent,
    focus: document.activeElement.id,
  }));
  check(
    afterBattleMenu.buttons === 'Find Battle,Challenge User,Format: Random Battle' &&
      afterBattleMenu.focus === 'primary' &&
      !afterBattleMenu.forfeit &&
      !afterBattleMenu.rematch &&
      !JSON.parse(savedBefore).includes('Offline preview') &&
      lastFirst.first === 'Offline preview' &&
      lastFirst.focus === 'recent-1' &&
      (await savedUsers()) === savedBefore,
    `After a battle the Start menu has Find Battle, Challenge User and Format, with no Rematch button, and the Challenge view lists the player of that battle first under the cursor without saving the name: ${JSON.stringify(afterBattleMenu)} ${JSON.stringify(lastFirst)} saved ${savedBefore}`,
  );
  await cancel.keyboard.press('Enter');
  // The challenge and the line before it. Another command can follow them at any moment (the app asks for the
  // account's rating now and then), so the test finds the challenge by its text and never by its place at the end.
  const sentByRematch = async () => {
    const sent = (await cancel.locator('#test-commands').innerText()).split('\n').filter(Boolean),
      at = sent.lastIndexOf(
        '|/challenge Offline preview, gen9randombattle@@@Timer Starting = 150,Timer Max Per Turn = 150,Timer Max First Turn = 150',
      );
    return at < 1 ? sent.slice(-2) : sent.slice(at - 1, at + 1);
  };
  check(
    (await sentByRematch()).join(' ') ===
      '|/utm null |/challenge Offline preview, gen9randombattle@@@Timer Starting = 150,Timer Max Per Turn = 150,Timer Max First Turn = 150' &&
      (await savedUsers()) === savedBefore,
    `A on that name challenges the player of the battle that just ended, and the name is not saved before the server answers: ${(await sentByRematch()).join(' ')}`,
  );
  await cancel.evaluate(() =>
    window.testSocket.onmessage({
      data: '|pm| mepc36363636| Offline preview|/challenge gen9randombattle|gen9randombattle|||',
    }),
  );
  await cancel.waitForFunction(() => !document.querySelector('#challenge-overlay').hidden);
  check(
    (await cancel.locator('#challenge-status').innerText()) === 'Waiting for Offline preview' &&
      (await cancel.locator('dialog[open]').count()) === 0 &&
      (await cancel.evaluate(() => JSON.parse(localStorage.getItem('ps-mve-recent-users'))[0])) === 'Offline preview',
    'Once the server confirms the rematch, the view closes, the field shows "Waiting for" and their name, and the name is on top of the recent users',
  );
  // v1.83.0 (Martin, 2026-12-26: "Pressing b during rematch or challenge does not cancel search and bring you back to
  // start menu like doing so on initial find battle button does"): B on the battle view takes a sent challenge back
  // and opens the Start menu with the cursor on Find Battle, as it does for a search. Before, B did nothing to it.
  const cancelsSent = async () =>
    (await cancel.locator('#test-commands').innerText())
      .split('\n')
      .filter(line => line === '|/cancelchallenge Offline preview').length;
  const cancelsBeforeB = await cancelsSent();
  await cancel.keyboard.press('Escape');
  await cancel.waitForFunction(
    () => document.querySelector('#modal').open && document.querySelector('#modal').dataset.view === 'battle',
  );
  const afterBOnChallenge = await cancel.evaluate(() => ({
    focus: document.activeElement.id,
    second: document.querySelector('#challenge').textContent,
    waiting: !document.querySelector('#challenge-overlay').hidden,
  }));
  check(
    (await cancelsSent()) === cancelsBeforeB + 1 &&
      afterBOnChallenge.focus === 'primary' &&
      afterBOnChallenge.second === 'Challenge User' &&
      !afterBOnChallenge.waiting,
    `B on the battle view while a rematch waits for its answer takes the challenge back and opens the Start menu on Find Battle, with Challenge User live again and no "Waiting for" on the field: ${JSON.stringify(afterBOnChallenge)}`,
  );
  await cancel.evaluate(() => window.testSocket.onmessage({data: '|pm| mepc36363636| Offline preview|/challenge'}));
  // The rematch is sent again, for the Start menu's own Cancel challenge button below.
  await cancel.locator('#challenge').click();
  await cancel.locator('#recent-1').click();
  await cancel.evaluate(() =>
    window.testSocket.onmessage({
      data: '|pm| mepc36363636| Offline preview|/challenge gen9randombattle|gen9randombattle|||',
    }),
  );
  await cancel.waitForFunction(() => !document.querySelector('#challenge-overlay').hidden);
  await cancel.keyboard.press('Space');
  await cancel.waitForSelector('#challenge');
  check(
    (await cancel.locator('#primary').isDisabled()) &&
      (await cancel.locator('#challenge').innerText()) === 'Cancel challenge',
    'While the rematch waits for its answer, Find Battle is off and the second button reads Cancel challenge',
  );
  await cancel.locator('#challenge').click();
  check(
    (await cancel.locator('#test-commands').innerText()).split('\n').includes('|/cancelchallenge Offline preview'),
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
  // v1.92.0 (Martin, 2026-12-27: "Should we save a certain amount of recent games' replays automatically?"): the link
  // the server just reported is kept with the saved replays, once, with both names, the format, how the battle went
  // and when it ended.
  const keptReplays = await cancel.evaluate(() => JSON.parse(localStorage.getItem('ps-mve-replays') || '[]'));
  check(
    keptReplays.length === 1 &&
      keptReplays[0].url === 'https://replay.pokemonshowdown.com/gen9randombattle-2711033563' &&
      keptReplays[0].own === 'mepc36363636' &&
      !!keptReplays[0].foe &&
      keptReplays[0].foe !== 'mepc36363636' &&
      keptReplays[0].format === 'Random Battle' &&
      keptReplays[0].team === '' &&
      keptReplays[0].game === 0 &&
      keptReplays[0].pokemon.length === 6 &&
      keptReplays[0].pokemon.every(name => typeof name === 'string' && /^[A-Z]/.test(name)) &&
      ['won', 'lost', 'tied'].includes(keptReplays[0].result) &&
      Math.abs(Date.now() - keptReplays[0].time) < 600000,
    `The replay's link is kept with the saved replays once the server reports it, with both names, the format, no team's name (v1.103.0: a random battle has none), the names of your six Pokémon (v1.93.0), the result and the time: ${JSON.stringify(keptReplays)}`,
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
      finished.foe[3] === 'Unknown::0' &&
      finished.foe[4] === 'Corviknight:F:0' &&
      finished.foe[5] === 'Rotom-Wash:F:0',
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
  // v1.104.0: what the battle view shows of this ended battle, at its last turn and at its first, read here so the
  // same battle played again from the saved replays can be compared with it (further down). Both rings are put
  // back first (ZR), your own row shows, and the cursor is on a replay button, so nothing but the battle decides it.
  const battleView = async () => {
    const read = () =>
      cancel.evaluate(() => ({
        room: document.querySelector('#arena-wrap').dataset.room,
        turn: document.querySelector('#arena .turn')?.innerText || '',
        own: [...document.querySelectorAll('#roster button')]
          .map(button => `${button.innerText.trim()}[${button.dataset.active},${button.dataset.fainted}]`)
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
    await cancel.keyboard.press('1');
    await pad(cancel, 7);
    await cancel.locator('#end-turn').click();
    await cancel.waitForTimeout(500);
    const last = await read();
    await cancel.locator('#first-turn').click();
    await cancel.waitForTimeout(500);
    const first = await read();
    await cancel.locator('#end-turn').click();
    await cancel.waitForTimeout(500);
    return {last, first};
  };
  const liveView = await battleView();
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
  // v1.75.0 (Martin, 2026-12-21: "pressing b when searching for an opponent should cancel the search. i shouldnt have
  // to press start and opress cancel search. get rid of that button"). During a search the Start menu's first button
  // still reads "Find Battle" and cannot be pressed; B on the battle view cancels the search.
  await cancel.keyboard.press('Space');
  await cancel.waitForFunction(() => document.querySelector('#modal').open && !!document.querySelector('#primary'));
  const whileSearching = await cancel.evaluate(() => ({
    first: `${document.querySelector('#primary').textContent}${document.querySelector('#primary').disabled ? '(off)' : ''}`,
    all: [...document.querySelectorAll('.start-grid button')].map(button => button.textContent).join(' | '),
  }));
  await cancel.keyboard.press('Escape');
  await cancel.waitForFunction(() => !document.querySelector('#modal').open);
  const stillSearching = await cancel.locator('#search-overlay').isVisible();
  await cancel.keyboard.press('Escape');
  await cancel.waitForFunction(() => document.querySelector('#search-overlay').hidden);
  // v1.77.0 (Martin, 2026-12-21: "pressing b or screen during find an opponent should bring u back to start menu not
  // to empty battle screen"): the Start menu opens once the search is cancelled, with the cursor on Find Battle.
  const menuAfterCancel = await cancel.evaluate(() => ({
    view: document.querySelector('dialog[open]')?.dataset.view || '',
    focus: document.activeElement?.id || '',
    first: `${document.querySelector('#primary')?.textContent}${document.querySelector('#primary')?.disabled ? '(off)' : ''}`,
  }));
  const afterCancel = (await cancel.locator('#test-commands').innerText()).trim().split('\n');
  check(
    whileSearching.first === 'Find Battle(off)' &&
      !/Cancel search/.test(whileSearching.all) &&
      stillSearching &&
      afterCancel.at(-1) === '|/cancelsearch',
    `During a search the Start menu has no "Cancel search" button and its first button is off; B closes the menu and leaves the search running, and B on the battle view then cancels it: ${JSON.stringify(whileSearching)}, last command ${afterCancel.at(-1)}`,
  );
  check(
    menuAfterCancel.view === 'battle' && menuAfterCancel.focus === 'primary' && menuAfterCancel.first === 'Find Battle',
    `B that cancels a search opens the Start menu, with the cursor on Find Battle, which can be pressed again: ${JSON.stringify(menuAfterCancel)}`,
  );
  // v1.104.0 (Martin, 2026-12-30: "I want to be able to rewatch old replays within our UI ... watchable in our UI just
  // like replays right after a battle has ended can be watched", then "build it" to the app saving each battle's log
  // in the browser when the battle ends). The battle above was kept when the server reported its replay's link. A on
  // its row of the Replays view plays it again in the app; A on a replay with no battle kept, like one saved before
  // v1.104.0, opens it on Showdown's site as before. Such a replay is added by hand here, as the second row.
  await cancel.keyboard.press('Escape');
  await cancel.waitForFunction(() => !document.querySelector('#modal').open);
  await cancel.evaluate(() => {
    const list = JSON.parse(localStorage.getItem('ps-mve-replays'));
    list.push({
      ...list[0],
      url: 'https://replay.pokemonshowdown.com/gen9randombattle-1',
      foe: 'Older',
      time: list[0].time - 60000,
    });
    localStorage.setItem('ps-mve-replays', JSON.stringify(list));
    window.openedLinks = [];
    window.realOpen = window.open;
    window.open = link => window.openedLinks.push(link);
  });
  const savedThings = () => cancel.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));
  const commandsSent = async () => (await cancel.locator('#test-commands').innerText()).trim();
  const storedBefore = await savedThings(),
    commandsBefore = await commandsSent();
  await cancel.keyboard.press('Tab');
  await cancel.waitForSelector('#modal #replays');
  await cancel.locator('#replays').focus();
  await pad(cancel, 1);
  await cancel.waitForSelector('#replay-list');
  const replayRows = await cancel.locator('#replay-list > button[id^="replay-"]').allInnerTexts();
  await pad(cancel, 13);
  await pad(cancel, 1);
  const afterOlder = await cancel.evaluate(() => ({
    view: document.querySelector('#modal').open ? document.querySelector('#modal').dataset.view : '',
    opened: window.openedLinks.join(),
  }));
  await pad(cancel, 12);
  await pad(cancel, 1);
  await cancel.waitForFunction(() => !document.querySelector('#modal').open && !!document.querySelector('.replay-row'));
  const watched = await cancel.evaluate(() => ({
    // The replay plays from the battle's start at once ("Shouldnt A just start the replay playing from turn 0?"):
    // the field is not at the battle's last turn, and it is not paused.
    turn: document.querySelector('#arena .turn')?.innerText || '',
    opened: window.openedLinks.join(),
    focus: document.activeElement?.id || '',
    buttons: document.querySelectorAll('.replay-row > button').length,
    openReplayOff: document.querySelector('#open-replay').disabled,
    overlay: !document.querySelector('#search-overlay').hidden,
  }));
  const watchedView = await battleView();
  check(
    replayRows.join() === 'Offline preview,Older' &&
      afterOlder.view === 'replays' &&
      afterOlder.opened === 'https://replay.pokemonshowdown.com/gen9randombattle-1' &&
      watched.opened === afterOlder.opened &&
      watched.focus === 'replay' &&
      watched.turn !== liveView.last.turn &&
      watched.buttons === 7 &&
      !watched.openReplayOff &&
      !watched.overlay,
    `In the Replays view A on a replay with no battle kept opens it on Showdown's site and leaves the view open; A on the replay of the battle that was kept opens no tab, closes the view and plays that battle on the battle view from its start, with the replay's row, Open replay on and the cursor on Replay battle: rows ${replayRows.join()}, ${JSON.stringify(afterOlder)}, ${JSON.stringify(watched)}`,
  );
  check(
    JSON.stringify(watchedView) === JSON.stringify(liveView) &&
      liveView.first.turn !== liveView.last.turn &&
      liveView.last.moves.length > 0 &&
      liveView.last.own.length > 0,
    `A saved battle that is played again shows what the battle view showed right after the battle, at its last turn and at its first: the turn, your team's buttons, your move row, both side panels, the names and the number of log lines: live ${JSON.stringify(liveView)}, played again ${JSON.stringify(watchedView)}`,
  );
  // Open replay opens the played battle on Showdown's site, which is the page to share. The chat cannot be written
  // in, nothing is saved or counted again, and no command goes to the server.
  await cancel.locator('#open-replay').click();
  await cancel.keyboard.press('c');
  await cancel.waitForSelector('#send-chat');
  const watchedChat = await cancel.evaluate(
    () => document.querySelector('#send-chat').disabled && document.querySelector('#chat-text').disabled,
  );
  await cancel.keyboard.press('c');
  const openedWhileWatching = await cancel.evaluate(() => {
    const links = window.openedLinks.join();
    window.open = window.realOpen;
    return links;
  });
  check(
    openedWhileWatching ===
      'https://replay.pokemonshowdown.com/gen9randombattle-1,https://replay.pokemonshowdown.com/gen9randombattle-2711033563' &&
      watchedChat &&
      (await savedThings()) === storedBefore &&
      (await commandsSent()) === commandsBefore,
    `While a saved battle is played again, Open replay opens its link on Showdown's site, the chat's text box and Send are off, nothing saved in the browser changed and no command went to the server: ${openedWhileWatching}, chat off ${watchedChat}`,
  );
  // The damage calc opens on a saved battle that is played again, as on any battle that is over (v1.105.0), and it
  // saves nothing and sends nothing either.
  await cancel.locator('#choices .moves > button[id^="move-"]').first().focus();
  await cancel.keyboard.press('d');
  await cancel.waitForFunction(
    () => document.querySelector('#modal').open && document.querySelector('#modal').dataset.view === 'calc',
  );
  await cancel.waitForSelector('.calc-pair, .calc-note');
  const calcWhileWatching = await cancel.evaluate(
    () => document.querySelector('.calc-pair, .calc-note')?.innerText.replace(/\s+/g, ' ').trim() || '',
  );
  await cancel.keyboard.press('Escape');
  await cancel.waitForFunction(() => !document.querySelector('#modal').open);
  const afterCalc = {saved: await savedThings(), sent: await commandsSent()};
  check(
    (/ → .+ \d+% HP$/.test(calcWhileWatching) || / is a status move\. It deals no damage\.$/.test(calcWhileWatching)) &&
      afterCalc.saved === storedBefore &&
      afterCalc.sent === commandsBefore,
    `While a saved battle is played again, the key D on a move opens the damage calc for it, and nothing is saved or sent: ${JSON.stringify({calcWhileWatching, saved: afterCalc.saved === storedBefore ? 'same' : afterCalc.saved, sent: afterCalc.sent === commandsBefore ? 'same' : afterCalc.sent})}`,
  );
  // Find Battle still works from the Start menu, and a battle of your own puts the saved battle away (the checks of
  // the next battle below).
  await cancel.keyboard.press('Space');
  await cancel.waitForFunction(() => document.querySelector('#modal').open && !!document.querySelector('#primary'));
  const menuWhileWatching = await cancel.evaluate(
    () =>
      `${document.querySelector('#primary').textContent}${document.querySelector('#primary').disabled ? '(off)' : ''}`,
  );
  check(
    menuWhileWatching === 'Find Battle',
    `While a saved battle is played again the Start menu's first button is Find Battle and can be pressed: ${menuWhileWatching}`,
  );
  await cancel.locator('#primary').click();
  await cancel.waitForFunction(() => !document.querySelector('#search-overlay').hidden);
  check(
    (await cancel.locator('.replay-row').count()) === 0,
    "A search puts a saved battle that is being played again away, as it puts a finished battle away: the replay's row is gone under the words that say the app is finding an opponent",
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
    // v1.104.0: the saved battle that was being played again is gone: no replay's row, and the new battle's room.
    replayRow: document.querySelectorAll('.replay-row').length,
    room: document.querySelector('#arena-wrap').dataset.room,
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
      nextBattle.replayRow === 0 &&
      nextBattle.room === 'battle-gen9randombattle-67890' &&
      nextBattle.moves.join(',') === 'Nasty Plot,Shadow Ball,Dazzling Gleam,Psyshock' &&
      nextBattle.panel === 'Grumpig' &&
      nextBattle.cursor === 'move-1',
    `A new battle starts with the cursor on the active Pokémon's first move, not on the slot or preview left from the last battle, and it puts a saved battle that was being played again away (v1.104.0): ${JSON.stringify(nextBattle)}`,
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
  // A Pokémon locked into one move (v1.59.0; Martin, 2026-12-07: his Perrserker was locked into Close Combat by its
  // Choice item, and coming back from their side left no cursor at all). The server marks the other three moves as
  // disabled. Wherever the cursor comes to the move row from, it lands on the one move that can be chosen.
  const locked = await openPage();
  await gamepad(locked);
  await locked.goto(`${base}/test/cancel.html`);
  await locked.waitForSelector('#switch-1');
  await locked.keyboard.press('Space');
  await locked.locator('#primary').click();
  await locked.waitForFunction(() => document.querySelector('#arena-wrap').dataset.room.includes('12345'));
  await locked.waitForFunction(() => document.querySelector('#test-commands').textContent.includes('/timer on'));
  await settled(locked, async () => {
    const {demoRequest} = await import('/src/demo.mjs');
    const moves = demoRequest.active[0].moves.map((move, at) => ({...move, disabled: at !== 2}));
    const request = {...demoRequest, rqid: 2, active: [{moves}]};
    window.testSocket.onmessage({data: `>battle-gen9randombattle-12345\n|request|${JSON.stringify(request)}`});
  });
  await locked.waitForFunction(() => document.querySelector('#move-1').dataset.off === 'true');
  const cursor = () => locked.evaluate(() => document.activeElement.id);
  const landings = {};
  await pad(locked, 5);
  landings.theirSide = await cursor();
  await pad(locked, 4);
  landings.topLeftBumper = await cursor();
  await pad(locked, 13);
  landings.down = await cursor();
  await pad(locked, 12);
  landings.upFromRoster = await cursor();
  // The three moves that cannot be chosen keep the look of a button that is off, but the cursor reaches them: left
  // from the third move is the second. Y opens that move's page, B closes it, and A on it sends nothing.
  await pad(locked, 14);
  const offMove = await locked.evaluate(() => {
    const button = document.activeElement;
    return {
      id: button.id,
      off: button.dataset.off,
      disabled: button.disabled,
      opacity: getComputedStyle(button).opacity,
      usable: getComputedStyle(document.querySelector('#move-3')).opacity,
    };
  });
  await pad(locked, 2);
  offMove.page = await locked.locator('#modal-title').innerText();
  await pad(locked, 0);
  await pad(locked, 1);
  offMove.sent = (await locked.locator('#test-commands').innerText()).includes('/choose move 2');
  offMove.after = await cursor();
  // B on their side does nothing (v1.95.0), so the cursor stays there; the top left bumper goes home.
  await pad(locked, 5);
  await pad(locked, 0);
  landings.bOnTheirSide = await cursor();
  await pad(locked, 4);
  landings.bumperHome = await cursor();
  await pad(locked, 1);
  await locked.waitForFunction(() => document.querySelector('#choices').dataset.pending === 'true');
  await pad(locked, 5);
  await pad(locked, 4);
  landings.whileWaiting = await cursor();
  check(
    /^opponent-\d$/.test(landings.theirSide) &&
      landings.topLeftBumper === 'move-3' &&
      landings.down === 'switch-1' &&
      landings.upFromRoster === 'move-3' &&
      landings.bOnTheirSide === landings.theirSide &&
      landings.bumperHome === 'move-3' &&
      landings.whileWaiting === 'move-3' &&
      (await locked.locator('#test-commands').innerText()).includes('/choose move 3|2'),
    `With three of four moves disabled, the cursor lands on the one that can be chosen: from their side with the top left bumper (B does nothing there), up from the roster, and while the choice waits: ${JSON.stringify(landings)}`,
  );
  check(
    offMove.id === 'move-2' &&
      offMove.off === 'true' &&
      offMove.disabled === false &&
      offMove.opacity === '0.45' &&
      offMove.usable === '1' &&
      offMove.page === 'Shadow Ball' &&
      offMove.sent === false &&
      offMove.after === 'move-2',
    `A move of yours that cannot be chosen looks off, the cursor reaches it, Y opens its page, and A on it sends nothing: ${JSON.stringify(offMove)}`,
  );
  await locked.close();
  // The replay's move row (v1.59.0; Martin, 2026-12-07: the replay showed his Zekrom's row as Outrage alone from its
  // first turn, because the battle's last request listed Outrage alone). Here Grumpig has four moves on turn 16, uses
  // Psyshock, and the request for turn 17 lists Psyshock alone, as the server does for a move a Pokémon is locked
  // into. At the battle's end the row shows that last list. In the replay it shows the list of the turn on screen.
  const replayed = await openPage();
  await replayed.goto(`${base}/test/cancel.html`);
  await replayed.waitForSelector('#switch-1');
  await replayed.keyboard.press('Space');
  await replayed.locator('#primary').click();
  await replayed.waitForFunction(() => document.querySelector('#arena-wrap').dataset.room.includes('12345'));
  await replayed.waitForFunction(() => document.querySelector('#test-commands').textContent.includes('/timer on'));
  const serverSays = text =>
    replayed.evaluate(data => window.testSocket.onmessage({data: `>battle-gen9randombattle-12345\n${data}`}), text);
  await settled(replayed, async () => {
    const {demoRequest} = await import('/src/demo.mjs');
    const moves = demoRequest.active[0].moves.filter(move => move.id === 'psyshock');
    const request = {...demoRequest, rqid: 2, active: [{moves}]};
    window.testSocket.onmessage({data: `>battle-gen9randombattle-12345\n|request|${JSON.stringify(request)}`});
  });
  await serverSays('|move|p1a: Grumpig|Psyshock|p2a: Landorus\n|-damage|p2a: Landorus|12/100\n|turn|17');
  await serverSays('|win|mepc36363636');
  await replayed.waitForSelector('.replay-row #replay');
  const rowAt = async () =>
    replayed.evaluate(() => ({
      turn: document.querySelector('#arena .turn')?.innerText,
      moves: [...document.querySelectorAll('#choices .moves > button[id^="move-"]')]
        .map(button => button.querySelector('strong').textContent)
        .join(','),
    }));
  // The buttons below each jump to a turn and hold there, so no reading depends on how far the field's animation is.
  const rows = {};
  await replayed.locator('#first-turn').click();
  rows.firstTurn = await rowAt();
  await replayed.locator('#next-turn').click();
  rows.nextTurn = await rowAt();
  await replayed.locator('#prev-turn').click();
  rows.prevTurn = await rowAt();
  await replayed.locator('#end-turn').click();
  rows.lastTurn = await rowAt();
  check(
    rows.firstTurn.turn === 'Turn 16' &&
      rows.firstTurn.moves === 'Nasty Plot,Shadow Ball,Dazzling Gleam,Psyshock' &&
      rows.nextTurn.turn === 'Turn 17' &&
      rows.nextTurn.moves === 'Psyshock' &&
      rows.prevTurn.moves === rows.firstTurn.moves &&
      rows.lastTurn.moves === 'Psyshock',
    `In a replay the move row shows the moves as they were at the turn on screen: four on the turn the Pokémon used the move it is then locked into, that move alone from the next turn: ${JSON.stringify(rows)}`,
  );
  // The damage calc in a replay is the calc of the turn on screen (v1.105.0; Martin, 2026-12-30: "bug == cant run dmg
  // calcs during replays"): their Landorus has 31% of its HP on turn 16 and 12% once Psyshock has hit it.
  const calcAt = async turnButton => {
    await replayed.locator(turnButton).click();
    await replayed.locator('#choices .moves > button[id^="move-"]').last().focus();
    await replayed.keyboard.press('d');
    await replayed.waitForFunction(
      () => document.querySelector('#modal').open && document.querySelector('#modal').dataset.view === 'calc',
    );
    await replayed.waitForSelector('.calc-pair');
    const pair = await replayed.evaluate(() =>
      document.querySelector('.calc-pair').innerText.replace(/\s+/g, ' ').trim(),
    );
    await replayed.keyboard.press('Escape');
    await replayed.waitForFunction(() => !document.querySelector('#modal').open);
    return pair;
  };
  const calcFirst = await calcAt('#first-turn'),
    calcLast = await calcAt('#end-turn');
  check(
    calcFirst === 'Grumpig Psyshock → Landorus 31% HP' && calcLast === 'Grumpig Psyshock → Landorus 12% HP',
    `In a replay the damage calc opens and reads the turn on screen: their Pokémon's HP before the hit on the first turn, and after it at the end: ${JSON.stringify([calcFirst, calcLast])}`,
  );
  await replayed.close();

  // The server's whole log of the battle arrives again while a message is starting on the field (v1.73.1; Martin,
  // 2026-12-21, on the iPad: "TypeError: null is not an object (evaluating 'this.battle.messageFadeTime')"). The app
  // builds the battle again from that log and destroys the old one. Showdown's message bar finishes showing a message
  // one moment after it starts, and that step read the old battle, which was gone by then. Both lines below are handed
  // over in one go, as the iPad does with two lines that reach it together, so no moment passes between them.
  const rebuilt = await openPage();
  const rebuiltErrors = [];
  rebuilt.on('pageerror', error => rebuiltErrors.push(error.message));
  await gamepad(rebuilt);
  await rebuilt.goto(`${base}/test/cancel.html`);
  await rebuilt.waitForSelector('#switch-1');
  await rebuilt.keyboard.press('Space');
  await rebuilt.locator('#primary').click();
  await rebuilt.waitForFunction(() => document.querySelector('#arena-wrap').dataset.room.includes('12345'));
  await rebuilt.waitForFunction(() => document.querySelector('#test-commands').textContent.includes('/timer on'));
  const messageShown = await settled(rebuilt, async () => {
    const {demoLines, demoRequest} = await import('/src/demo.mjs');
    const {app} = await import('/src/app-state.js');
    // Once the battle's first lines have finished playing, the next line starts its message at once.
    while (!app.arena.battle.atQueueEnd) await new Promise(done => setTimeout(done, 50));
    const room = '>battle-gen9randombattle-12345\n';
    const old = app.arena.battle;
    window.testSocket.onmessage({data: `${room}|-message|The sunlight is strong.`});
    const started = old.scene.$hiddenMessage.children().length;
    window.testSocket.onmessage({
      data: `${room}|init|battle\n|rated|Rated battle\n${demoLines.join('\n')}\n|request|${JSON.stringify(demoRequest)}`,
    });
    return {started, replaced: app.arena.battle !== old};
  });
  // Long enough for the message bar's next step, which comes with the first animation frame.
  await rebuilt.waitForTimeout(400);
  const rebuiltBars = await rebuilt.evaluate(() => document.querySelectorAll('#arena .statbar').length);
  check(
    messageShown.started === 1 && messageShown.replaced && rebuiltErrors.length === 0 && rebuiltBars === 2,
    `A battle that is built again while a message is starting on the field raises no error, and the field shows both Pokémon: message started ${messageShown.started}, battle replaced ${messageShown.replaced}, bars ${rebuiltBars}, errors ${JSON.stringify(rebuiltErrors)}`,
  );
  await rebuilt.close();
}
