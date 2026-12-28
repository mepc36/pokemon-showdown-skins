// The finger on the iPad's screen (v1.61.0; src/touch.mjs and src/finger.js): taps, long presses and swipes in the
// offline preview, in a live battle, and in a VGC battle and its team list.
// A tap is a real one (Playwright's tap), so the browser makes its own click after it, as on the iPad. A long press and
// a swipe are sent as the touch events a finger makes, which is the one way to hold or move a finger in both browsers.
import {base, openPage, check, settled, fit, pad, gamepad} from './support.mjs';

// What the iPad does after a tap, done for the browsers that do not (v1.62.0). After a finger leaves, a browser makes
// a mousedown, a mouseup and a click by itself. On the iPad that mousedown takes the cursor off whichever button has
// it, because a tap never gives a button the cursor there. Chromium and Playwright's WebKit give the tapped button the
// cursor instead, which is why v1.61.0 passed every test here and still chose no move on the iPad. So each page of
// this part takes the cursor off at the mouseup that follows a mousedown nobody cancelled, as the iPad would.
const likeTheIpad = page =>
  page.addInitScript(() => {
    let uncancelled = false;
    document.addEventListener('mousedown', event => {
      uncancelled = !event.defaultPrevented;
    });
    document.addEventListener(
      'mouseup',
      () => {
        if (uncancelled) document.activeElement?.blur();
        uncancelled = false;
      },
      true,
    );
  });

// Where an element is, found and measured in the page in one step, once it is there (v1.62.1).
// Why not Playwright's boundingBox: it finds the element and then measures it, in two steps. The battle view is drawn
// again at every step of the field's animation, and a VGC battle's target cells are written anew each time, so the
// element it found can be gone before it is measured, and the answer is then null. CI run #309 failed that way at the
// "Using" cell, while the run for the same code's pull request had passed: it depended on whether the field was still
// animating. With the battle view redrawn all the time, boundingBox answered null 300 times out of 300 for that cell,
// and this never did.
const boxOf = async (page, selector) =>
  (
    await page.waitForFunction(wanted => {
      const found = document.querySelector(wanted)?.getBoundingClientRect();
      return found?.width ? {x: found.x, y: found.y, width: found.width, height: found.height} : null;
    }, selector)
  ).jsonValue();
// The middle of an element, as one finger of a touch event.
const fingerOn = async (page, selector, across = 0, down = 0) => {
  const box = await boxOf(page, selector);
  return {identifier: 1, clientX: box.x + box.width / 2 + across, clientY: box.y + box.height / 2 + down};
};
// A finger comes down on an element, moves `across` and `down` pixels, and leaves.
async function swipe(page, selector, across, down) {
  const from = await fingerOn(page, selector),
    to = await fingerOn(page, selector, across, down);
  const target = page.locator(selector);
  await target.dispatchEvent('touchstart', {touches: [from], changedTouches: [from], targetTouches: [from]});
  await target.dispatchEvent('touchmove', {touches: [to], changedTouches: [to], targetTouches: [to]});
  await target.dispatchEvent('touchend', {touches: [], changedTouches: [to], targetTouches: []});
}
// A finger comes down on an element and stays. `lift` takes it off again; by then a view may lie over the element.
async function hold(page, selector) {
  const at = await fingerOn(page, selector);
  await page.locator(selector).dispatchEvent('touchstart', {touches: [at], changedTouches: [at], targetTouches: [at]});
  return () => page.locator('body').dispatchEvent('touchend', {touches: [], changedTouches: [at], targetTouches: []});
}
const cursor = page => page.evaluate(() => document.activeElement?.id || '');
const view = page => page.evaluate(() => document.querySelector('dialog[open]')?.dataset.view || '');
const title = page => page.locator('#modal-title').innerText();
const fingerMode = page => page.evaluate(() => document.body.classList.contains('finger'));
// Presses a button of the battle view with the finger: one tap to put the cursor on it, unless it is there, and one to press.
async function press(page, selector) {
  if ((await cursor(page)) !== selector.slice(1)) await page.locator(selector).tap();
  await page.locator(selector).tap();
}

export default async function () {
  // The offline preview: the app's own page with its test battle.
  const page = await openPage({viewport: {width: 1180, height: 700}, hasTouch: true, isMobile: true});
  await gamepad(page);
  await likeTheIpad(page);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base);
  await page.waitForSelector('#move-1');
  await page.waitForFunction(() => document.querySelectorAll('#matchup-foe .move-line').length > 1);
  const notice = () => page.locator('#notice').innerText();
  const shownRow = () => page.evaluate(() => document.querySelector('.team-row:not([hidden])').dataset.side);
  // Select, Start and Chat show from the start on a device whose browser reports a touch screen, and go away at the
  // first press on the controller (Martin, 2026-12-07). Whether the test browser reports one is read from it, so the
  // test says the same in every browser.
  const touchScreen = await page.evaluate(() => window.matchMedia('(any-pointer: coarse)').matches);
  const threeShow = async target =>
    (await target.locator('#finger-select').isVisible()) &&
    (await target.locator('#finger-start').isVisible()) &&
    (await target.locator('#finger-chat').isVisible());
  const threeHidden = async target =>
    (await target.locator('#finger-select').isHidden()) &&
    (await target.locator('#finger-start').isHidden()) &&
    (await target.locator('#finger-chat').isHidden());
  check(
    (await fingerMode(page)) === touchScreen && (touchScreen ? await threeShow(page) : await threeHidden(page)),
    `When the page loads, Select, Start and Chat show on a device with a touch screen and on no other: the browser reports ${touchScreen ? 'one' : 'none'}`,
  );
  await pad(page, 13);
  const padCursor = await cursor(page);
  check(
    !(await fingerMode(page)) && (await threeHidden(page)) && (await page.locator('#chat-unread').isHidden()),
    'After a press on the controller, Select, Start and Chat are not there and 💬 shows only for an unread message',
  );
  await page.locator('#move-3').tap();
  check(
    /^move-\d$/.test(padCursor) &&
      padCursor !== 'move-3' &&
      (await cursor(page)) === 'move-3' &&
      !(await notice()).includes('selected'),
    `A tap on a move the cursor is not on puts the cursor on it and chooses nothing: the cursor was on ${padCursor}`,
  );
  check(
    (await fingerMode(page)) && (await threeShow(page)) && (await page.locator('#chat-unread').isHidden()),
    'A touch brings Select, Start and Chat back, and 💬 still shows only for an unread message',
  );
  // The two marks in the field's bottom right corner: ⚠️ at the left of 💬. Each keeps its place and width whatever it
  // holds, and both are one height (Martin, 2026-12-07: "they arent moved when the turn numbers change in chat bubble,
  // their row has same vertical height").
  const marksOf = () =>
    page.evaluate(() => {
      const warning = document.querySelector('#warning-mark'),
        chatMark = document.querySelector('#chat-unread');
      const boxes = () =>
        [warning, chatMark].map(mark => {
          const box = mark.getBoundingClientRect();
          return [box.left, box.top, box.width, box.height].map(value => Math.round(value * 10) / 10);
        });
      const kept = {
        hidden: warning.hidden,
        warning: warning.innerHTML,
        chat: chatMark.innerHTML,
        chatHidden: chatMark.hidden,
      };
      warning.hidden = false;
      warning.innerHTML = '⚠️<strong>1</strong>';
      chatMark.hidden = false;
      chatMark.innerHTML = '💬<strong>1</strong>';
      const first = boxes();
      warning.innerHTML = '⚠️<strong>50</strong>';
      chatMark.innerHTML = '💬<strong>Start</strong>';
      const full = boxes();
      // What a mark holds must lie inside its border.
      const spill = [warning, chatMark].some(mark => {
        const words = document.createRange();
        words.selectNodeContents(mark);
        const inner = words.getBoundingClientRect(),
          outer = mark.getBoundingClientRect();
        return inner.left < outer.left + 2 || inner.right > outer.right - 2;
      });
      chatMark.innerHTML = '💬<strong>7</strong>';
      const turn = boxes();
      warning.hidden = true;
      const chatAlone = boxes()[1];
      warning.hidden = kept.hidden;
      warning.innerHTML = kept.warning;
      chatMark.innerHTML = kept.chat;
      chatMark.hidden = kept.chatHidden;
      const field = document.querySelector('#arena-wrap').getBoundingClientRect();
      return {
        first,
        full,
        turn,
        chatAlone,
        spill,
        field: [field.left, field.top, field.right, field.bottom],
      };
    });
  const marks = await marksOf();
  const same = (one, other) => JSON.stringify(one) === JSON.stringify(other);
  check(
    same(marks.first, marks.full) &&
      same(marks.first, marks.turn) &&
      same(marks.chatAlone, marks.first[1]) &&
      !marks.spill,
    `⚠️ and 💬 each keep their place and width when a warning arrives, when the count grows and when 💬 names a turn: ${JSON.stringify(marks)}`,
  );
  check(
    marks.first.every(box => box[1] === marks.first[0][1] && box[3] === 36) &&
      Math.abs(marks.first[1][0] - (marks.first[0][0] + marks.first[0][2]) - 10) < 0.2 &&
      marks.first[0][2] === 84 &&
      marks.first[1][2] === 104 &&
      marks.first[1][0] + marks.first[1][2] <= marks.field[2] &&
      marks.first[0][1] + 36 <= marks.field[3],
    `⚠️ stands at the left of 💬 in one row inside the field, both 36px tall and 10px apart: ${JSON.stringify(marks.first)}`,
  );
  // Select, Start and Chat stand in one row at the bottom of his own side panel, right above the version line, off the
  // field (v1.64.0; Martin, 2026-12-07: "I dont like the location of the select start and chat btns for ipad. Find a
  // new one"). The row covers none of the panel's own rows.
  const fingerRow = target =>
    target.evaluate(() => {
      const box = element => {
        const found = element.getBoundingClientRect();
        return [found.left, found.top, found.right, found.bottom].map(value => Math.round(value * 10) / 10);
      };
      const panel = document.querySelector('#matchup-own');
      return {
        buttons: ['#finger-select', '#finger-start', '#finger-chat'].map(selector =>
          box(document.querySelector(selector)),
        ),
        words: ['#finger-select', '#finger-start', '#finger-chat'].map(selector => {
          const button = document.querySelector(selector),
            words = document.createRange();
          words.selectNodeContents(button);
          const inner = words.getBoundingClientRect(),
            outer = button.getBoundingClientRect();
          return inner.left >= outer.left + 2 && inner.right <= outer.right - 2;
        }),
        panel: box(panel),
        version: box(document.querySelector('#app-version')),
        rowsEnd: Math.max(0, ...[...panel.children].map(child => child.getBoundingClientRect().bottom)),
      };
    });
  const inPanel = row =>
    row.buttons[0][0] >= row.panel[0] + 7 &&
    row.buttons[0][2] < row.buttons[1][0] &&
    row.buttons[1][2] < row.buttons[2][0] &&
    row.buttons[2][2] <= row.panel[2] - 7 &&
    row.buttons.every(
      box =>
        box[1] === row.buttons[0][1] && box[3] - box[1] === 38 && box[2] - box[0] >= 44 && box[3] <= row.version[1],
    ) &&
    row.buttons[0][1] >= row.rowsEnd &&
    row.words.every(Boolean);
  const row = await fingerRow(page);
  check(
    inPanel(row),
    `Select, Start and Chat stand in one row inside his side panel, above the version line and under the panel's rows, each 38px tall with its word inside it: ${JSON.stringify(row)}`,
  );
  await page.locator('#move-3').tap();
  check(
    (await notice()).startsWith('Dazzling Gleam selected') && (await cursor(page)) === 'move-3',
    `A second tap on the move, which now has the cursor, chooses it: ${await notice()}`,
  );
  await page.locator('#move-1').tap();
  check(
    (await cursor(page)) === 'move-1' && (await notice()).startsWith('Dazzling Gleam selected'),
    'A tap on another move only moves the cursor there',
  );
  // A bench Pokémon: the first tap is the cursor, which shows its moves in the move row, as the d-pad does.
  await page.locator('#switch-3').tap();
  const benchName = await page.locator('#switch-3 .mon-name').innerText();
  check(
    (await cursor(page)) === 'switch-3' &&
      (await page.locator('#choices .move-preview').count()) === 4 &&
      (await notice()).startsWith('Dazzling Gleam selected'),
    `A tap on a bench Pokémon puts the cursor on it and shows its moves, and switches nothing: ${benchName}`,
  );
  await page.locator('#switch-3').tap();
  check(
    (await notice()).startsWith(`${benchName} selected`),
    `A second tap on the bench Pokémon switches to it: ${await notice()}`,
  );
  // The move row holds the bench Pokémon's moves now. A tap on your Pokémon on the field brings your own moves back.
  await page.locator('#switch-1').tap();
  check(
    (await cursor(page)) === 'switch-1' && (await page.locator('#move-2').isVisible()),
    'A tap on your Pokémon on the field brings its own moves back into the move row',
  );
  await page.locator('#move-2').tap();
  const teraPressed = () => page.locator('#tera').getAttribute('aria-pressed');
  await page.locator('#tera').tap();
  const teraAfterOne = await teraPressed();
  await page.locator('#tera').tap();
  const teraAfterTwo = await teraPressed();
  await page.locator('#tera').tap();
  check(
    teraAfterOne === 'false' && teraAfterTwo === 'true' && (await teraPressed()) === 'false',
    'Tera takes the cursor on the first tap, switches on with the second and off again with the third',
  );
  // A long press is Y: the page of the move or Pokémon under the finger.
  const before = await notice();
  let lift = await hold(page, '#move-2');
  await page.waitForSelector('dialog[open][data-view="move"]');
  const heldTitle = await title(page);
  await lift();
  check(
    heldTitle === 'Shadow Ball' && (await view(page)) === 'move' && (await notice()) === before,
    'A long press on a move opens its page, and lifting the finger chooses nothing and leaves the page open',
  );
  await page.locator('#modal-close').tap();
  check(
    (await view(page)) === '' && (await cursor(page)) === 'move-2',
    'One tap on × closes the page, and the cursor is on the move that was pressed',
  );
  lift = await hold(page, '#switch-2');
  await page.waitForSelector('dialog[open][data-view="pokemon"]');
  await lift();
  const pageOf = () => page.locator('.inspection-footer').innerText();
  const ownTitle = await title(page);
  await swipe(page, '#info-content', 0, -90);
  const afterUp = await pageOf();
  await swipe(page, '#info-content', 0, -90);
  const afterUpAgain = await pageOf();
  await swipe(page, '#info-content', 0, 90);
  check(
    ownTitle.includes('Palossand') &&
      afterUp.includes('Page 2 / 2') &&
      (await page.locator('.ability-entry').count()) === 0 &&
      afterUpAgain.includes('Page 2 / 2') &&
      (await pageOf()).includes('Page 1 / 2'),
    'A long press on a Pokémon opens its page; a swipe up turns it to the ability, a second one goes nowhere, and a swipe down turns it back',
  );
  await swipe(page, '#info-content', -120, 0);
  await swipe(page, '#info-content', 120, 0);
  check(
    (await title(page)) === ownTitle && (await pageOf()).includes('Page 1 / 2'),
    "A swipe left or right on a Pokémon's page does nothing",
  );
  await page.locator('#next-info-page').tap();
  check((await pageOf()).includes('Page 2 / 2'), 'One tap on ↓ at the bottom of the page turns it too');
  await page.locator('#modal-close').tap();
  // A sideways swipe anywhere in the battle view is the top bumpers: it shows the other team's row.
  await swipe(page, '#arena', -160, 0);
  const theirActive = await page.evaluate(() => document.querySelector('#opponent-roster [data-active="true"]')?.id);
  check(
    (await shownRow()) === 'opponent' &&
      (await cursor(page)) === theirActive &&
      (await page.locator('#choices .move-preview').count()) === 4,
    `A swipe on the field shows their row, with the cursor on their Pokémon on the field and its moves in the move row: ${theirActive}`,
  );
  await swipe(page, '#matchup-foe', -160, 0);
  const afterPanel = await shownRow(),
    homeCursor = await cursor(page);
  await swipe(page, '#roster', 160, 0);
  const afterRoster = await shownRow();
  check(
    afterPanel === 'own' && /^move-\d$/.test(homeCursor) && afterRoster === 'opponent',
    'A swipe on a side panel shows your row again, with the cursor on one of your moves, and a swipe on the team row shows theirs: either way, left or right',
  );
  const hiddenMoves = () =>
    page.evaluate(() => [...document.querySelectorAll('#choices .more-mark')].map(mark => mark.textContent).join(' '));
  const moveNames = () => page.locator('#choices .move-preview strong').allInnerTexts();
  const startMarks = await hiddenMoves(),
    firstFour = await moveNames();
  await swipe(page, '#preview-move-2', -120, 0);
  const slidMarks = await hiddenMoves(),
    lastFour = await moveNames();
  check(
    startMarks === '+3▶' &&
      slidMarks === '◀3' &&
      lastFour.every(name => !firstFour.slice(0, 3).includes(name)) &&
      (await shownRow()) === 'opponent' &&
      (await cursor(page)) === theirActive,
    `A swipe left on their move row uncovers their hidden moves; their row stays and the cursor does not move: ${firstFour.join()} then ${lastFour.join()}`,
  );
  // Their moves are marked as not selectable, so Playwright is told to tap one all the same, as a finger would.
  await page.locator('#preview-move-4').tap({force: true});
  check(
    (await cursor(page)) === 'preview-move-4' && (await hiddenMoves()) === '◀3',
    'A tap on one of their moves puts the cursor on it, and the row stays where it was slid to',
  );
  lift = await hold(page, '#preview-move-4');
  await page.waitForSelector('dialog[open][data-view="move"]');
  const theirMoveTitle = await title(page);
  await lift();
  await page.locator('#modal-close').tap();
  check(
    theirMoveTitle.startsWith(lastFour[3].replace(/ [✅❓]$/u, '')),
    `A long press on one of their moves opens that move's page: ${theirMoveTitle}`,
  );
  await swipe(page, '#preview-move-2', 120, 0);
  const backMarks = await hiddenMoves(),
    backRow = await shownRow();
  await swipe(page, '#preview-move-2', 120, 0);
  check(
    backMarks === '+3▶' && backRow === 'opponent' && (await shownRow()) === 'own',
    'A swipe right on their move row slides it back to their first moves, and with none left to uncover the next swipe shows your row',
  );
  await swipe(page, '#roster', -160, 0);
  lift = await hold(page, `#${theirActive}`);
  await page.waitForSelector('dialog[open][data-view="pokemon"]');
  const theirTitle = await title(page);
  await lift();
  await page.locator('#modal-close').tap();
  check(theirTitle.startsWith('Landorus'), `A long press on their Pokémon opens its page: ${theirTitle}`);
  await swipe(page, '#opponent-roster', 120, 0);
  check(
    (await shownRow()) === 'own' && /^move-\d$/.test(await cursor(page)),
    `A swipe on their team row shows your row, with the cursor on one of your moves: ${await cursor(page)}`,
  );
  const quiet = await cursor(page);
  await swipe(page, '#roster', 0, -120);
  await swipe(page, '#arena', 0, 120);
  check(
    (await shownRow()) === 'own' && (await view(page)) === '' && (await cursor(page)) === quiet,
    'A swipe up or down in the battle view does nothing',
  );
  // The two menus and the chat: one tap each.
  await page.locator('#finger-start').tap();
  const startView = await view(page),
    startCursor = await cursor(page);
  await page.locator('#modal-close').tap();
  check(
    startView === 'battle' && startCursor === 'primary' && (await view(page)) === '' && (await cursor(page)) === quiet,
    'One tap on Start opens the Start menu; the cursor goes into the menu, and × puts it back where it was',
  );
  await page.locator('#finger-select').tap();
  const selectView = await view(page);
  await page.locator('#controls').tap();
  check(
    selectView === 'menu' && (await view(page)) === 'controls',
    'One tap on Select opens the Select menu, and one tap on a button of a view presses it',
  );
  check(!(await fit(page)).length, `Nothing is off the screen with Select and Start showing: ${await fit(page)}`);
  await page.locator('#modal-close').tap();
  // The Errors view's pages (v1.87.0): a swipe up shows the next page and a swipe down the one before. For a finger
  // the view has its ×, which a controller never sees.
  await settled(page, async () => {
    const {reportWarning} = await import('/src/views/errors.js');
    for (let line = 1; line <= 5; line++) reportWarning(`touch-page-${line}`, `Line ${line} of five.`);
  });
  await page.locator('#finger-select').tap();
  await page.locator('#admin').tap();
  await page.locator('#errors').tap();
  const errorsPage = () => page.locator('#errors-page').innerText();
  const closeShows = await page.locator('#modal-close').isVisible();
  const firstPage = await errorsPage();
  await swipe(page, '#errors-list', 0, -120);
  const nextPage = await errorsPage();
  await swipe(page, '#errors-list', 0, -120);
  const endPage = await errorsPage();
  await swipe(page, '#errors-list', 0, 120);
  const backPage = await errorsPage();
  await page.locator('#clear-errors').tap();
  const cleared = await page.locator('.error-entry').count();
  await page.locator('#modal-close').tap();
  check(
    closeShows &&
      firstPage === 'Page 1 of 2' &&
      nextPage === 'Page 2 of 2' &&
      endPage === 'Page 2 of 2' &&
      backPage === 'Page 1 of 2' &&
      cleared === 0 &&
      (await view(page)) === '',
    `In the Errors view a swipe up shows the next page, a swipe down the page before, and the last page is an end; a tap on Clear empties it, and the × that shows for a finger closes it: ${[closeShows, firstPage, nextPage, endPage, backPage, cleared].join()}`,
  );
  await page.locator('#finger-chat').tap();
  check((await view(page)) === 'chat', 'One tap on Chat opens the chat');
  await page.locator('#modal-close').tap();
  // The controller after the finger: Select and Start go away, and A is never taken for a tap.
  await page.locator('#move-1').tap();
  await pad(page, 1);
  check(
    (await notice()).startsWith('Nasty Plot selected') && !(await fingerMode(page)) && (await threeHidden(page)),
    `A on the controller right after a tap presses the move under the cursor, and Select, Start and Chat go away: ${await notice()}`,
  );
  // The mouse is not the finger: a click presses at once, as it always did.
  await page.locator('#move-4').click();
  check(
    (await notice()).startsWith('Psyshock selected') && !(await fingerMode(page)),
    'A mouse click on a move the cursor is not on still chooses it at once, and brings up no Select or Start',
  );
  // No view has a × for the controller, and every view has one for the finger (v1.87.0). The view's header and
  // what stands under it are in one place either way.
  const header = () =>
    page.evaluate(() => {
      const top = element => Math.round(element.getBoundingClientRect().top);
      return {
        close: document.querySelector('#modal-close').getClientRects().length > 0,
        header: Math.round(document.querySelector('.modal-header').getBoundingClientRect().height),
        body: top(document.querySelector('#modal-body')) - top(document.querySelector('#modal')),
      };
    });
  await pad(page, 8);
  await pad(page, 1);
  const statsView = await view(page);
  const byController = await header();
  await page.locator('#modal-title').tap();
  const byFinger = await header();
  await page.locator('#modal-close').tap();
  check(
    !byController.close &&
      byFinger.close &&
      byController.header === byFinger.header &&
      byController.body === byFinger.body &&
      statsView === 'stats' &&
      (await view(page)) === '',
    `A view opened with the controller shows no ×; after a touch on it the × shows, and the header is as tall and the view's content as low as before: ${JSON.stringify([byController, byFinger])}`,
  );
  check(errors.length === 0, `The finger raises no error in the offline preview: ${errors.join(' | ')}`);
  await page.close();

  // A live battle on the simulated server: the sent choice, taking it back, and the chat's turns.
  const live = await openPage({viewport: {width: 1180, height: 700}, hasTouch: true});
  await likeTheIpad(live);
  const liveErrors = [];
  live.on('pageerror', error => liveErrors.push(error.message));
  await live.goto(`${base}/test/cancel.html`);
  await live.waitForSelector('#switch-1');
  const sent = async () => (await live.locator('#test-commands').innerText()).split('\n').filter(Boolean);
  const field = await boxOf(live, '#arena');
  await live.touchscreen.tap(field.x + field.width / 2, field.y + field.height / 3);
  check(
    (await view(live)) === '' && (await live.locator('#finger-start').isVisible()),
    'A tap on the field opens nothing, and Select and Start are there',
  );
  await live.locator('#finger-start').tap();
  await live.locator('#primary').tap();
  await live.waitForFunction(() => document.querySelector('#arena-wrap').dataset.room.includes('12345'));
  await live.waitForFunction(() => document.querySelector('#test-commands').textContent.includes('/timer on'));
  check((await view(live)) === '', 'Start and then one tap on Find Battle start a battle with the finger alone');
  await live.waitForFunction(() => /^move-\d$/.test(document.activeElement?.id || ''));
  const landedOn = await cursor(live);
  const other = landedOn === 'move-2' ? 'move-3' : 'move-2',
    otherNumber = other.slice(-1);
  await live.locator(`#${other}`).tap();
  check(
    (await cursor(live)) === other && !(await sent()).some(line => line.includes('/choose')),
    `In a live battle the first tap on a move sends nothing: the cursor went from ${landedOn} to ${other}`,
  );
  await live.locator(`#${other}`).tap();
  await live.waitForFunction(() => document.querySelector('#choices').dataset.pending === 'true');
  check(
    (await sent()).at(-1).endsWith(`/choose move ${otherNumber}|1`) &&
      (await live.locator(`#${other}`).getAttribute('data-chosen')) === 'true',
    `The second tap sends the move, which then looks pressed: ${(await sent()).at(-1)}`,
  );
  const third = ['move-1', 'move-4'].find(id => id !== landedOn && id !== other) || 'move-4';
  await live.locator(`#${third}`).tap();
  await live.locator(`#${third}`).tap();
  check(
    (await cursor(live)) === third && (await sent()).at(-1).endsWith(`/choose move ${otherNumber}|1`),
    'While the sent move waits, taps on another move move the cursor and send nothing',
  );
  await live.locator(`#${other}`).tap();
  const afterCursorTap = (await sent()).at(-1);
  await live.locator(`#${other}`).tap();
  await live.waitForFunction(() => document.querySelector('#choices').dataset.pending === 'false');
  check(
    afterCursorTap.endsWith(`/choose move ${otherNumber}|1`) &&
      (await sent()).at(-1).endsWith('/undo |1') &&
      (await live.locator('#choices [data-chosen="true"]').count()) === 0,
    `A tap on the pressed move, once the cursor is on it, takes the move back as B does: ${(await sent()).at(-1)}`,
  );
  await press(live, '#switch-2');
  await live.waitForFunction(() => document.querySelector('#choices').dataset.pending === 'true');
  const switchLine = (await sent()).at(-1);
  await live.locator('#switch-2').tap();
  await live.waitForFunction(() => document.querySelector('#choices').dataset.pending === 'false');
  check(
    /\/choose switch \d\|1$/.test(switchLine) && (await sent()).at(-1).endsWith('/undo |1'),
    `Two taps on a bench Pokémon send the switch, and a tap on the pressed Pokémon takes it back: ${switchLine}`,
  );
  // The chat: a swipe down shows the turn before, a swipe up the turn after, as a page moves under a finger.
  // The other player writes on turn 16, so the chat has two turns to show: the battle's start and turn 16.
  const selectBox = async () => JSON.stringify(await boxOf(live, '#finger-select'));
  const selectBefore = await selectBox();
  await live.evaluate(() =>
    window.testSocket.onmessage({data: '>battle-gen9randombattle-12345\n|c|☆Offline preview|gl hf'}),
  );
  await live.waitForFunction(() => document.querySelector('#chat-unread').textContent === '💬16');
  check(
    (await selectBox()) === selectBefore,
    'An unread message puts its turn number into 💬, and Select does not move',
  );
  await live.locator('#chat-unread').tap();
  const chatTitle = await title(live);
  await swipe(live, '#chat-turn', 0, 120);
  const turnBefore = await title(live);
  await swipe(live, '#chat-turn', 0, -120);
  const turnAfter = await title(live);
  await swipe(live, '#chat-text', 0, 120);
  await swipe(live, '#chat-turn', -120, 0);
  check(
    (await view(live)) === 'chat' &&
      chatTitle === 'Turn 16' &&
      turnBefore === 'Battle start' &&
      turnAfter === chatTitle &&
      (await title(live)) === chatTitle,
    `In the chat a swipe down shows the turn before and a swipe up the turn after; a swipe on the text box does nothing, and one to the side stays on the turn: ${chatTitle}, ${turnBefore}, ${turnAfter}`,
  );
  // v1.67.0 (Martin, 2026-12-14): a turn is a row of spots, and a sideways swipe picks the next one. The spots follow
  // the finger: a swipe to the left picks the spot at the right. The first and the last spot are ends, and a tap on a
  // spot picks it. Until v1.66.1 a sideways swipe turned the pages of a long turn.
  // Which spot is picked, counted from 1, and how many spots can be picked.
  const pickedSpot = () =>
    live.evaluate(() => {
      const spots = [...document.querySelectorAll('#chat-spots .chat-spot[data-key]')];
      return `${spots.findIndex(spot => spot.getAttribute('aria-pressed') === 'true') + 1} of ${spots.length}`;
    });
  // Another turn and back: the turn opens on its first spot.
  await swipe(live, '#chat-turn', 0, 120);
  await swipe(live, '#chat-turn', 0, -120);
  const spotAtFirst = await pickedSpot(),
    spots = Number(spotAtFirst.split(' of ')[1]);
  await swipe(live, '#chat-turn', 120, 0);
  const spotPastTheStart = await pickedSpot();
  const spotsAfterLeft = [];
  for (let swipes = 0; swipes < spots; swipes++) {
    await swipe(live, '#chat-turn', -120, 0);
    spotsAfterLeft.push(await pickedSpot());
  }
  await swipe(live, '#chat-turn', 120, 0);
  const spotAfterRight = await pickedSpot();
  const cursorBeforeTap = await live.evaluate(() => document.activeElement.id);
  await live.locator('#chat-spots .chat-spot[data-key]').first().tap();
  const spotAfterTap = await pickedSpot();
  check(
    spots >= 2 &&
      spotAtFirst === `1 of ${spots}` &&
      spotPastTheStart === spotAtFirst &&
      // Each swipe to the left picks the next spot, and the last swipe, past the last spot, changes nothing.
      spotsAfterLeft.join() ===
        Array.from({length: spots}, (_none, at) => `${Math.min(at + 2, spots)} of ${spots}`).join() &&
      spotAfterRight === `${spots - 1} of ${spots}` &&
      spotAfterTap === spotAtFirst &&
      (await live.evaluate(() => document.activeElement.id)) === cursorBeforeTap &&
      (await title(live)) === chatTitle,
    `In the chat a swipe to the left picks the next spot of the turn's row and a swipe to the right the one before, the first and the last spot are ends, and a tap on a spot picks it and leaves the cursor where it is: ${JSON.stringify({spotAtFirst, spotPastTheStart, spotsAfterLeft, spotAfterRight, spotAfterTap})}`,
  );
  await live.locator('#modal-close').tap();
  check(liveErrors.length === 0, `The finger raises no error in a live battle: ${liveErrors.join(' | ')}`);
  await live.close();

  // A VGC battle: the team list, team preview, targets, and taking a picked move and a sent choice back.
  const doubles = await openPage({viewport: {width: 1180, height: 820}, hasTouch: true});
  await likeTheIpad(doubles);
  const doublesErrors = [];
  doubles.on('pageerror', error => doublesErrors.push(error.message));
  await doubles.goto(`${base}/test/doubles.html?teams=23`);
  await doubles.waitForSelector('#switch-1');
  const commands = () =>
    doubles.evaluate(() => document.querySelector('#test-commands').textContent.trim().split('\n'));
  const stepIs = name =>
    doubles.waitForFunction(wanted => document.querySelector('#choices .moves')?.dataset.step === wanted, name);
  await doubles.keyboard.press('Space');
  await doubles.locator('#primary').click();
  await doubles.waitForFunction(
    () => document.querySelector('#modal').open && document.querySelector('#primary')?.textContent === 'Find Battle',
  );
  // The format and the team are picked in the Format view (v1.84.0): Format, then its list; B comes back to the view.
  await doubles.locator('#format').click();
  await doubles.locator('#pick-format').click();
  await doubles.locator('#format-2').click();
  await doubles.keyboard.press('Escape');
  await doubles.locator('#vgc-team').click();
  // v1.67.0: the list is one column of five teams a page, so 23 teams have five pages.
  await doubles.waitForFunction(() => document.querySelector('#teams-status')?.textContent === 'Page 1 of 5');
  const teamsPage = () => doubles.locator('#teams-status').innerText();
  const pages = [];
  // v1.68.0: the pages turn sideways, as Left and Right turn them for the controller. They follow the finger: a
  // swipe to the left shows the next five teams. A swipe up or down turns no page.
  for (const across of [-120, -120, -120, -120, -120, 120, 120, 120, 120, 120]) {
    await swipe(doubles, '#team-3', across, 0);
    pages.push((await teamsPage()).replace('Page ', '').replace(' of 5', ''));
  }
  await swipe(doubles, '#team-3', 0, -120);
  await swipe(doubles, '#team-3', 0, 120);
  check(
    pages.join() === '2,3,4,5,5,4,3,2,1,1' &&
      (await teamsPage()) === 'Page 1 of 5' &&
      (await doubles.locator('#team-list button').count()) === 5,
    `On the VGC team list a swipe to the left shows the next five teams and a swipe to the right the five before, each stops at the last and the first page, and a swipe up or down turns no page: ${pages.join()}`,
  );
  // A tap on a team picks it, which makes it the most recently used team: it goes to the top of the list.
  const tappedTeam = await doubles.locator('#team-2 .team-title').innerText();
  await doubles.locator('#team-2').tap();
  check(
    (await doubles.locator('#team-1').getAttribute('data-chosen')) === 'true' &&
      (await doubles.locator('#team-1 .team-title').innerText()) === tappedTeam &&
      tappedTeam === "Rilla & Starmie's team" &&
      (await view(doubles)) === 'teams',
    `One tap on a team picks it, and the picked team goes to the top of the list: ${tappedTeam}`,
  );
  lift = await hold(doubles, '#team-1');
  await doubles.waitForSelector('dialog[open][data-view="teamdetail"]');
  const detailTitle = await title(doubles);
  await lift();
  check(
    detailTitle === "Rilla & Starmie's team" && (await view(doubles)) === 'teamdetail',
    `A long press on a team shows its Pokémon, as Y does: ${detailTitle}`,
  );
  await doubles.locator('#modal-close').tap();
  await doubles.keyboard.press('Space');
  await doubles.locator('#primary').click();
  await stepIs('team');
  for (const id of ['#switch-1', '#switch-6', '#switch-4', '#switch-2']) await press(doubles, id);
  const picked = await doubles.locator('#roster .pick-badge').allInnerTexts();
  await press(doubles, '#preview-start');
  await stepIs('move');
  check(
    picked.length === 4 && /\/choose team \d{4}\|/.test((await commands()).at(-1)),
    `At team preview the finger picks four Pokémon and presses Start, which sends them as the team: ${(await commands()).at(-1)}`,
  );
  // A VGC battle has two of their Pokémon's names at the top, so Select and Start are narrower there and still stand
  // clear of the Turn badge and of both names.
  await doubles.waitForFunction(() => document.querySelectorAll('#arena .statbar.lstatbar').length === 2);
  const vgcRow = await fingerRow(doubles);
  check(
    inPanel(vgcRow) && (await threeShow(doubles)),
    `In a VGC battle Select, Start and Chat stand in the same row of his side panel: ${JSON.stringify(vgcRow)}`,
  );
  // The battle view is drawn again while a finger is down, as it is at every step of the field's animation. Until
  // v1.70.0 a VGC battle wrote its move row anew each time, so the button that was touched was gone when the finger
  // left, and the tap counted for the button that took its place (v1.62.1). From v1.70.1 a VGC battle writes a row
  // only when it changed, as a random battle does, so the touched button stays, and the tap counts as before.
  const redrawUnderFinger = async selector => {
    const at = await fingerOn(doubles, selector);
    await doubles
      .locator(selector)
      .dispatchEvent('touchstart', {touches: [at], changedTouches: [at], targetTouches: [at]});
    const replaced = await doubles.evaluate(wanted => {
      const before = document.querySelector(wanted);
      window.testSocket.onmessage({data: '>battle-gen9championsvgc2026regmc-12345\n|c|+Spectator|hello'});
      return before !== document.querySelector(wanted);
    }, selector);
    await doubles.locator('body').dispatchEvent('touchend', {touches: [], changedTouches: [at], targetTouches: []});
    return replaced;
  };
  const replacedOnce = await redrawUnderFinger('#move-2');
  const cursorAfterOne = await cursor(doubles),
    stepAfterOne = await doubles.evaluate(() => document.querySelector('#choices .moves').dataset.step);
  const replacedTwice = await redrawUnderFinger('#move-2');
  await stepIs('target');
  check(
    !replacedOnce && !replacedTwice && cursorAfterOne === 'move-2' && stepAfterOne === 'move',
    'A redraw under the finger leaves the touched move button in place, and the tap still counts: the first puts the cursor on the move and the second picks it',
  );
  const backFrom = await boxOf(doubles, '#target-user');
  await doubles.touchscreen.tap(backFrom.x + backFrom.width / 2, backFrom.y + backFrom.height / 2);
  await stepIs('move');
  await press(doubles, '#move-1');
  await stepIs('target');
  const lineBefore = (await commands()).at(-1);
  const using = await boxOf(doubles, '#target-user');
  await doubles.touchscreen.tap(using.x + using.width / 2, using.y + using.height / 2);
  await stepIs('move');
  check(
    (await commands()).at(-1) === lineBefore && (await doubles.locator('#targets').count()) === 0,
    'Among the targets, a tap on the pressed cell that names your Pokémon and its move takes the move back, as B does',
  );
  await press(doubles, '#move-1');
  await stepIs('target');
  await press(doubles, '#target-2');
  await stepIs('move');
  await doubles.evaluate(() => {
    window.holdAnswer = true;
  });
  await press(doubles, '#move-1');
  await stepIs('target');
  await press(
    doubles,
    `#${await doubles.evaluate(() => document.querySelector('#targets .target-cell[data-nav][data-foe="true"]').id)}`,
  );
  await doubles.waitForFunction(() => document.querySelector('#choices').dataset.pending === 'true');
  const doublesLine = (await commands()).at(-1);
  const pressedId = await doubles.evaluate(
    () => document.querySelector('#choices .moves > button[data-chosen="true"]')?.id || '',
  );
  await press(doubles, `#${pressedId}`);
  await doubles.waitForFunction(() => document.querySelector('#choices').dataset.pending === 'false');
  check(
    /\/choose move 1 \d, move 1 \d\|/.test(doublesLine) && /\/undo \|/.test((await commands()).at(-1)),
    `In a VGC battle the finger picks a move and a target for both Pokémon, and a tap on the pressed move takes the sent choice back: ${doublesLine}`,
  );
  await doubles.evaluate(() => window.releaseAnswer());
  check(doublesErrors.length === 0, `The finger raises no error in a VGC battle: ${doublesErrors.join(' | ')}`);
  await doubles.close();

  // A search for an opponent (v1.75.0; Martin, 2026-12-21, yes to "a tap on the words 'Finding an opponent…' over the
  // field cancels the search for a finger"). The Start menu has no "Cancel search" button any more, and B has no
  // other gesture on the battle view. The page signs in with no battle, and its server is kept from answering the
  // search, so the search stays open.
  const searching = await openPage({viewport: {width: 1180, height: 700}, hasTouch: true});
  await likeTheIpad(searching);
  const searchErrors = [];
  searching.on('pageerror', error => searchErrors.push(error.message));
  await searching.goto(`${base}/test/cancel.html?lobby`);
  await searching.waitForSelector('#switch-1');
  await searching.locator('#finger-start').tap();
  await searching.locator('#primary').tap();
  await searching.waitForFunction(
    () => document.querySelector('#modal').open && document.querySelector('#primary')?.textContent === 'Find Battle',
  );
  await searching.evaluate(() => {
    window.testSocket.send = message => {
      document.querySelector('#test-commands').textContent += `${message}\n`;
    };
  });
  await searching.locator('#primary').tap();
  await searching.waitForFunction(() => !document.querySelector('#search-overlay').hidden);
  const searchSent = async () => (await searching.locator('#test-commands').innerText()).split('\n').filter(Boolean);
  const overlay = await boxOf(searching, '#search-overlay'),
    words = await boxOf(searching, '#search-overlay > div:first-child');
  // A tap on the darkened field, away from the words, does nothing.
  await searching.touchscreen.tap(overlay.x + overlay.width / 2, overlay.y + overlay.height / 6);
  await searching.waitForTimeout(200);
  const afterStray = {shown: await searching.locator('#search-overlay').isVisible(), last: (await searchSent()).at(-1)};
  await searching.touchscreen.tap(words.x + words.width / 2, words.y + words.height / 2);
  await searching.waitForFunction(() => document.querySelector('#search-overlay').hidden);
  check(
    afterStray.shown &&
      afterStray.last === '|/search gen9randombattle' &&
      (await searchSent()).at(-1) === '|/cancelsearch' &&
      (await view(searching)) === 'battle' &&
      searchErrors.length === 0,
    `During a search a tap on the darkened field does nothing, and a tap on the words "Finding an opponent…" cancels the search and opens the Start menu: ${JSON.stringify(afterStray)}, then ${(await searchSent()).at(-1)}; errors: ${searchErrors.join(' | ')}`,
  );
  // v1.83.0: a sent challenge that waits for its answer is taken back the same way. B cancels it on the battle view
  // (Martin, 2026-12-26), and the finger's B there is a tap on the words "Waiting for NAME" over the field; the Start
  // menu then opens. A tap anywhere else on the field does not cancel it.
  await searching.locator('#challenge').tap();
  await searching.locator('#challenge-name').fill('Rival');
  await searching.locator('#send-challenge').tap();
  await searching.evaluate(() =>
    window.testSocket.onmessage({data: '|pm| mepc36363636| Rival|/challenge gen9randombattle|gen9randombattle|||'}),
  );
  await searching.waitForFunction(
    () => !document.querySelector('#challenge-overlay').hidden && !document.querySelector('#modal').open,
  );
  const waitingOverlay = await boxOf(searching, '#challenge-overlay'),
    waitingWords = await boxOf(searching, '#challenge-status');
  await searching.touchscreen.tap(
    waitingOverlay.x + waitingOverlay.width / 2,
    waitingOverlay.y + waitingOverlay.height / 6,
  );
  await searching.waitForTimeout(200);
  const afterStrayTap = {
    shown: await searching.locator('#challenge-overlay').isVisible(),
    last: (await searchSent()).at(-1),
    view: await view(searching),
  };
  await searching.touchscreen.tap(waitingWords.x + waitingWords.width / 2, waitingWords.y + waitingWords.height / 2);
  await searching.waitForFunction(() => document.querySelector('#challenge-overlay').hidden);
  check(
    afterStrayTap.shown &&
      afterStrayTap.last ===
        '|/challenge Rival, gen9randombattle@@@Timer Starting = 150,Timer Max Per Turn = 150,Timer Max First Turn = 150' &&
      afterStrayTap.view !== 'battle' &&
      (await searchSent()).at(-1) === '|/cancelchallenge Rival' &&
      (await view(searching)) === 'battle' &&
      searchErrors.length === 0,
    `While a sent challenge waits, a tap elsewhere on the field does nothing, and a tap on the words "Waiting for Rival" takes the challenge back and opens the Start menu: ${JSON.stringify(afterStrayTap)}, then ${(await searchSent()).at(-1)}; errors: ${searchErrors.join(' | ')}`,
  );
  await searching.close();
}
