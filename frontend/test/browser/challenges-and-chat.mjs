// A signed-in session with no battle yet (test/cancel.html?lobby): Find Battle, Challenge a user, incoming challenges,
// the chat and sending chat, the Options view, and the Forfeit press.
import {base, openPage, check, settled, startLayout, fit, pad, gamepad} from './support.mjs';

export default async function () {
  const lobby = await openPage();
  await gamepad(lobby);
  await lobby.goto(`${base}/test/cancel.html?lobby`);
  await lobby.waitForSelector('#switch-1');
  await lobby.setViewportSize({width: 1000, height: 622});
  const commands = async () => (await lobby.locator('#test-commands').innerText()).split('\n').filter(Boolean);
  // With no battle the damage calc's button does nothing and opens no view (v1.90.0; Martin, 2026-12-27: "ignore dmg
  // calc button outside of in progress battles. ie do not show no move selected modal just fail quietly"). Before,
  // the view opened and said "Move not selected.".
  // v1.95.0: the bottom left trigger (ZL, button 6) is the damage calc's button again, and the bottom right one (ZR,
  // button 7) puts both rings back, which opens nothing either.
  await lobby.keyboard.press('d');
  await pad(lobby, 6);
  const openedByCalc = await lobby.locator('dialog[open]').count();
  await pad(lobby, 7);
  check(
    openedByCalc === 0 && (await lobby.locator('dialog[open]').count()) === 0,
    'With no battle, the key D and the bottom left trigger open nothing, and neither does the bottom right trigger',
  );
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
      (await lobby.locator('.start-grid > button').allInnerTexts()).join(',') ===
        'Find Battle,Challenge User,Format: Random Battle' &&
      (await lobby.evaluate(() => document.activeElement.id)) === 'primary' &&
      (await lobby.locator('#challenge').isEnabled()) &&
      (await lobby.locator('#forfeit').count()) === 0 &&
      (await startLayout(lobby)),
    'Connect to Showdown signs in, searches for nothing, and opens the Start menu on Find Battle beside Challenge User and Format',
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
    (await commands()).slice(-2).join(' ') ===
      '|/utm null |/challenge Rival, gen9randombattle@@@Timer Starting = 150,Timer Max Per Turn = 150,Timer Max First Turn = 150' &&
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
  // v1.83.0 (Martin, 2026-12-26: "Pressing b during rematch or challenge does not cancel search and bring you back to
  // start menu like doing so on initial find battle button does"): B on the battle view takes the sent challenge back
  // and opens the Start menu with the cursor on Find Battle, as it does for a search. Before, B did nothing to it.
  await lobby.keyboard.press('Escape');
  const afterB = await lobby.evaluate(() => ({
    view: document.querySelector('#modal').open ? document.querySelector('#modal').dataset.view : '',
    focus: document.activeElement.id,
    second: document.querySelector('#challenge')?.textContent,
    findOn: !document.querySelector('#primary')?.disabled,
    waiting: !document.querySelector('#challenge-overlay').hidden,
  }));
  check(
    (await commands()).at(-1) === '|/cancelchallenge Rival' &&
      afterB.view === 'battle' &&
      afterB.focus === 'primary' &&
      afterB.second === 'Challenge User' &&
      afterB.findOn &&
      !afterB.waiting,
    `B on the battle view while a challenge waits for its answer takes it back and opens the Start menu on Find Battle, which can be pressed again: ${JSON.stringify(afterB)}`,
  );
  await privately(
    ' mepc36363636',
    ' Rival',
    '/log mepc36363636 cancelled the challenge.\n|pm| mepc36363636| Rival|/challenge',
  );
  // The challenge is sent again, for the Start menu's own Cancel challenge button below.
  await lobby.locator('#challenge').click();
  await lobby.locator('#recent-1').click();
  await privately(' mepc36363636', ' Rival', challengeLine);
  await lobby.waitForFunction(() => !document.querySelector('#challenge-overlay').hidden);
  // While the challenge waits, the Start menu offers to cancel it and Find Battle is off.
  await lobby.keyboard.press('Space');
  check(
    (await lobby.locator('.start-grid > button').allInnerTexts()).join(',') ===
      'Find Battle,Cancel challenge,Format: Random Battle' &&
      (await lobby.locator('#primary').isDisabled()) &&
      (await lobby.locator('#format').isDisabled()) &&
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
  const challengesToRival = async () =>
    (await commands()).filter(
      line =>
        line ===
        '|/challenge Rival, gen9randombattle@@@Timer Starting = 150,Timer Max Per Turn = 150,Timer Max First Turn = 150',
    ).length;
  const challengesBefore = await challengesToRival();
  await lobby.keyboard.press('Enter');
  check(
    (await challengesToRival()) === challengesBefore + 1 && (await lobby.locator('#recent-1').isDisabled()),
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
      (await lobby.evaluate(() => document.activeElement.id)) === 'challenge' &&
      (await lobby.locator('#challenge-overlay').isHidden()),
    'B in the challenge view returns to the Start menu with the cursor on Challenge User, the button that opened the view (v1.84.0; on Find Battle before), and the rejected notice is gone',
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
        row.focus === 'send-chat' &&
        !(await fit(lobby)).length,
      `The chat ends with the text box and, to its right on the same row, the Send button, at the bottom of the view; the cursor starts on Send: ${JSON.stringify(row)}`,
    );
    // v1.65.0 (Martin, 2026-12-09: "The cursor should not focus by default on the x in top right. It should focus on
    // send instead", and Right and Left moving the cursor between the × and Send is removed "completely"). The cursor
    // stays on Send: Right and Left do not move it, and Up and Down still turn the turns.
    await pad(lobby, 15);
    const afterRight = await lobby.evaluate(() => document.activeElement.id);
    await pad(lobby, 14);
    const afterLeft = await lobby.evaluate(() => document.activeElement.id);
    // A on Send with nothing typed sends nothing and gives no reason.
    const sentWhileEmpty = (await commands()).length;
    await pad(lobby, 1);
    const emptySend = await chatRow();
    await lobby.locator('#chat-text').fill('   ');
    await lobby.locator('#send-chat').focus();
    await pad(lobby, 1);
    const blankSend = await chatRow();
    await lobby.locator('#chat-text').fill('');
    await pad(lobby, 14);
    await pad(lobby, 12);
    const turnedTitle = await lobby.locator('#modal-title').innerText(),
      turnedRow = await chatRow();
    check(
      afterRight === 'send-chat' &&
        afterLeft === 'send-chat' &&
        (await commands()).length === sentWhileEmpty &&
        emptySend.noticeText === '' &&
        emptySend.focus === 'send-chat' &&
        blankSend.noticeText === '' &&
        (await lobby.evaluate(() => document.querySelector('#modal').dataset.view)) === 'chat' &&
        turnedTitle !== 'Turn 16' &&
        turnedRow.focus === 'send-chat' &&
        turnedRow.box === row.box &&
        turnedRow.send === row.send &&
        turnedRow.notice === row.notice,
      `Right and Left leave the cursor on Send; A on Send with nothing typed, or only spaces, sends nothing and shows no reason; Up still turns to the turn before (${turnedTitle}), and the row keeps its place: ${afterRight}, ${afterLeft}`,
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
    const cursorForSend = await lobby.evaluate(() => document.activeElement.id);
    await pad(lobby, 1);
    await lobby.waitForFunction(() => document.querySelector('#chat-notice').textContent !== '');
    const refused = await chatRow();
    check(
      cursorForSend === 'chat-text' &&
        (await commands()).includes('battle-gen9randombattle-12345|hello?') &&
        refused.noticeText === 'You are muted and cannot talk in this room.' &&
        refused.value === '' &&
        !(await chatLines()).includes('hello?') &&
        refused.box === row.box &&
        refused.send === row.send &&
        refused.notice === row.notice &&
        refused.turn === row.turn,
      `A sends the typed message while the typing cursor is in the text box, and the server's reason for not posting it shows over the row with nothing moving: ${refused.noticeText}`,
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
    // The controller's cursor goes back to Send, so the next key is a shortcut again and not text.
    await pad(lobby, 14);
    const outOfTheBox = await lobby.evaluate(() => document.activeElement.id);
    await pad(lobby, 15);
    check(
      outOfTheBox === 'send-chat' && (await lobby.evaluate(() => document.activeElement.id)) === 'send-chat',
      'Left or Right takes the cursor out of the text box and puts it on Send, where it stays',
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
  // v1.105.0 (Martin, 2026-12-30: "lets put inputs on right, labels on left. sort them into columns so they look more
  // orderly"): every row's words, and the line under a row, start at one left edge; the check boxes and the timer's
  // field stand at the right, one under the other, right of every row's words.
  const optionColumns = await lobby.evaluate(() => {
    // Where an element's own words start and end: its box without its padding.
    const edges = selector =>
      [...document.querySelectorAll(selector)].map(element => {
        const box = element.getBoundingClientRect(),
          style = getComputedStyle(element);
        const left = box.left + parseFloat(style.paddingLeft),
          right = box.right - parseFloat(style.paddingRight);
        return {left: Math.round(left), right: Math.round(right), middle: Math.round((box.left + box.right) / 2)};
      });
    const once = list => [...new Set(list)];
    const words = edges('.options-list .option-label'),
      notes = edges('.options-list .option-note'),
      inputs = edges('.options-list .option-check, #option-challenge-timer');
    return {
      rows: words.length,
      inputs: inputs.length,
      wordLefts: once([...words, ...notes].map(edge => edge.left)),
      inputMiddles: once(inputs.map(edge => edge.middle)),
      wordsEnd: Math.max(...[...words, ...notes].map(edge => edge.right)),
      inputsStart: Math.min(...inputs.map(edge => edge.left)),
    };
  });
  check(
    optionColumns.rows === 5 &&
      optionColumns.inputs === 5 &&
      optionColumns.wordLefts.length === 1 &&
      optionColumns.inputMiddles.length === 1 &&
      optionColumns.wordsEnd <= optionColumns.inputsStart,
    `The Options view reads as two columns: the five rows' words and the lines under them start at one left edge, and the four check boxes and the timer's field stand at the right with their middles in one line: ${JSON.stringify(optionColumns)}`,
  );
  await lobby.keyboard.press('Enter');
  const optionOn = await optionState();
  check(
    optionOn.checked === 'true' &&
      optionOn.mark === '✓' &&
      optionOn.saved === '{"hideFoeChat":true,"damageCalc":true,"music":true,"blockBots":true,"challengeTimer":150}' &&
      optionOn.focus === 'option-hideFoeChat' &&
      (await modalBox()) === optionsBox &&
      (await checkBox()) === checkOff,
    `A switches the option on, saves it, keeps the cursor on it, and moves nothing: ${JSON.stringify(optionOn)}`,
  );
  await lobby.keyboard.press('Escape');
  check(
    (await lobby.locator('#modal-title').innerText()) === 'Menu' &&
      (await lobby.evaluate(() => document.activeElement.id)) === 'options',
    'B in Options returns to the Select menu, with the cursor on the Options button (v1.83.0; on Ladder stats before)',
  );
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
  check(
    (await optionState()).saved ===
      '{"hideFoeChat":false,"damageCalc":true,"music":true,"blockBots":true,"challengeTimer":150}',
    'Switching the option off saves that too',
  );
  // v1.96.0 (Martin, 2026-12-28: "lets set a default. lets mk it 150 seconds default. Allow us yp change that default in
  // the options section of the select menu. Make it an input field we type in. Do validation like no negative
  // numbers, and niothing above 300 seconds, and no letters, etc."). The Options view has a text field under its
  // switches for the clock of a Random Battle challenge this app sends. It is typed into, with the iPad's own
  // keyboard, and the controller's cursor never lands on it. Whole seconds from 10 to 300 are saved as they are
  // typed; anything else is not saved and turns the line under the field red; leaving the field shows the saved
  // number again. The view never changes size.
  const timerField = () =>
    lobby.evaluate(() => {
      const field = document.querySelector('#option-challenge-timer'),
        note = document.querySelector('#option-challenge-timer-note'),
        modal = document.querySelector('#modal').getBoundingClientRect();
      return {
        value: field.value,
        note: note.textContent,
        bad: note.dataset.bad,
        red: getComputedStyle(note).color,
        saved: JSON.parse(localStorage.getItem('ps-mve-options') || '{}').challengeTimer,
        box: [modal.left, modal.top, modal.width, modal.height].map(Math.round).join(),
        focus: document.activeElement.id,
      };
    });
  const timerAtFirst = await timerField();
  // The d-pad walks the four switches (the music's, v1.100.0, and the bots', v1.102.0, are the last two) and goes from
  // the last one back to the first. It never lands on the field, because the field is not a place for the cursor.
  const cursorPastSwitches = [];
  for (let press = 0; press < 4; press++) {
    await lobby.keyboard.press('ArrowDown');
    cursorPastSwitches.push(await lobby.evaluate(() => document.activeElement.id));
  }
  const typed = {};
  for (const text of ['90', 'abc', '-150', '9', '301', '15.5', '', '300', '10']) {
    await lobby.locator('#option-challenge-timer').fill(text);
    typed[text] = await timerField();
  }
  await lobby.locator('#option-challenge-timer').fill('12x');
  const badBeforeLeaving = await timerField();
  await lobby.locator('#option-challenge-timer').press('Enter');
  const afterLeaving = await timerField();
  check(
    timerAtFirst.value === '150' &&
      timerAtFirst.note === 'Whole seconds from 10 to 300.' &&
      timerAtFirst.bad === 'false' &&
      cursorPastSwitches.join() === 'option-damageCalc,option-music,option-blockBots,option-hideFoeChat' &&
      (await fit(lobby)).length === 0,
    `The Options view has a field for the clock of a Random Battle challenge, 150 seconds by default, with a line under it that says which numbers are taken; Down walks the four switches and goes from the last back to the first, and the cursor never lands on the field: ${JSON.stringify(timerAtFirst)} ${cursorPastSwitches}`,
  );
  check(
    ['90', '300', '10'].every(text => typed[text].saved === Number(text) && typed[text].bad === 'false') &&
      ['abc', '-150', '9', '301', '15.5', ''].every(
        text => typed[text].saved === 90 && typed[text].bad === 'true' && typed[text].red === 'rgb(156, 30, 38)',
      ) &&
      Object.values(typed).every(state => state.box === timerAtFirst.box && state.note === timerAtFirst.note),
    `Whole seconds from 10 to 300 are saved as they are typed; letters, a minus sign, a decimal point, an empty field, 9 and 301 are not saved and turn the line under the field red; the view never changes size: ${JSON.stringify(Object.fromEntries(Object.entries(typed).map(([text, state]) => [text, `${state.saved}:${state.bad}`])))}`,
  );
  check(
    badBeforeLeaving.bad === 'true' &&
      badBeforeLeaving.saved === 10 &&
      afterLeaving.value === '10' &&
      afterLeaving.bad === 'false' &&
      afterLeaving.focus !== 'option-challenge-timer' &&
      afterLeaving.box === timerAtFirst.box,
    `Enter in the field leaves it, and the field shows the saved number again with its line no longer red: ${JSON.stringify(afterLeaving)}`,
  );
  // The next test sends challenges with the default clock again.
  await lobby.locator('#option-challenge-timer').fill('150');
  await lobby.locator('#option-hideFoeChat').focus();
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
  // v1.60.0 (Martin, 2026-12-07). Two things in the chat view.
  // The other player leaves the room: the chat gets the line "Name left the room." in the turn it happened in, also
  // while their chat is hidden in Options. The unread mark does not show for it (Martin, 2026-12-07: "no dont show
  // this"). A spectator who leaves adds nothing.
  // The empty line that Showdown's log puts between two Pokémon's actions is 8px tall, not a line of text, and the one
  // that opens a turn is gone, so a turn's last lines stay inside the view.
  const left = await openPage({viewport: {width: 1080, height: 810}});
  await left.goto(`${base}/test/cancel.html`);
  await left.waitForSelector('#switch-1');
  await left.keyboard.press('Space');
  await left.locator('#primary').click();
  await left.waitForFunction(() => document.querySelector('#arena-wrap').dataset.room.includes('12345'));
  await left.waitForFunction(() => document.querySelector('#test-commands').textContent.includes('/timer on'));
  const says = data =>
    left.evaluate(packet => window.testSocket.onmessage({data: `>battle-gen9randombattle-12345\n${packet}`}), data);
  await says(
    [
      '|',
      '|move|p1a: Grumpig|Psyshock|p2a: Landorus',
      '|-supereffective|p2a: Landorus',
      '|-crit|p2a: Landorus',
      '|-damage|p2a: Landorus|20/100',
      '|-unboost|p2a: Landorus|spd|1',
      '|-boost|p1a: Grumpig|spa|2|[from] ability: Competitive',
      '|',
      '|move|p2a: Landorus|Earth Power|p1a: Grumpig',
      '|-resisted|p1a: Grumpig',
      '|-damage|p1a: Grumpig|200/297',
      '|',
      '|-heal|p1a: Grumpig|218/297|[from] item: Leftovers',
      '|upkeep',
    ].join('\n'),
  );
  await says('|l|+Spectator');
  const quiet = await left.locator('#chat-unread').isHidden();
  await says('|l|☆Offline preview');
  // The app redraws while it reads the server's message, before `says` returns. Two more frames are waited for all the
  // same, so the mark is read after anything the redraw put off.
  await settled(left, () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const mark = await left.evaluate(() => (document.querySelector('#chat-unread').hidden ? '' : 'shown'));
  await left.keyboard.press('c');
  await left.waitForFunction(
    () =>
      // The log has the turn's last line, so everything the server sent has been written, and the chat has drawn the
      // turn's row with the first Pokémon's lines under it.
      document.querySelector('#hidden-log').textContent.includes('Leftovers') &&
      // The battle has read "upkeep" too, which says where the end of the turn started.
      document.querySelector('#hidden-log [data-spot="end"]') &&
      document.querySelectorAll('#chat-spots .chat-spot').length === 3 &&
      [...document.querySelectorAll('#chat-turn .battle-history')].some(line =>
        line.textContent.includes('Sp. Atk rose sharply'),
      ) &&
      document.querySelector('#chat-turn .chat-message[data-left="true"]'),
    null,
    {timeout: 30000},
  );
  await settled(left, () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  // v1.67.0 (Martin, 2026-12-10 and 2026-12-14). The chat shows a turn as a row of spots with the picked spot's
  // lines under it: "The sprites of the Pokémon on the field stand in a row across the top of the chat view, from left
  // to right in order of fastest to slowest", with a last spot for the end of the turn.
  const chatNow = () =>
    left.evaluate(() => {
      const turn = document.querySelector('#chat-turn'),
        strip = document.querySelector('#chat-spots'),
        view = turn.getBoundingClientRect(),
        stripBox = strip.getBoundingClientRect();
      const cells = [...strip.querySelectorAll('.chat-spot')];
      const rows = [...turn.querySelectorAll('.battle-history:not(.spacer)')].map(row => ({
        text: row.textContent.trim(),
        level: row.dataset.level,
        bullet: getComputedStyle(row, '::before').content,
        left: Math.round(row.getBoundingClientRect().left),
        top: row.getBoundingClientRect().top,
      }));
      const shown = [...turn.children].filter(node => getComputedStyle(node).display !== 'none');
      return {
        title: document.querySelector('#modal-title').textContent,
        row: cells
          .map(
            cell =>
              `${cell.querySelector('.spot-name')?.textContent || cell.textContent.trim()}${cell.getAttribute('aria-pressed') === 'true' ? '*' : ''}`,
          )
          .join(' | '),
        // v1.105.0: the order mark and the priority mark of each cell, as "1st" or "1st +4", and "-" for none.
        marks: cells
          .map(
            cell =>
              [cell.querySelector('.spot-nth')?.textContent, cell.querySelector('.spot-bracket')?.textContent]
                .filter(Boolean)
                .join(' ') || '-',
          )
          .join(),
        // "You" or "Foe" stands over the icon, and the name under it.
        sides: cells.map(cell => cell.querySelector('.spot-side')?.textContent || '-').join(),
        stacked: cells
          .filter(cell => cell.querySelector('.picon'))
          .every(cell => {
            const [side, icon, name] = ['.spot-side', '.picon', '.spot-name'].map(part =>
              cell.querySelector(part).getBoundingClientRect(),
            );
            const box = cell.getBoundingClientRect();
            return (
              side.bottom <= icon.top + 0.5 &&
              icon.bottom <= name.top + 0.5 &&
              name.bottom <= box.bottom + 0.5 &&
              side.top >= box.top - 0.5
            );
          }),
        fills: cells.map(cell => getComputedStyle(cell).backgroundColor).join(' | '),
        icons: cells.filter(cell => cell.querySelector('.picon')).length,
        // Each cell is a fifth of the row wide, and the cells stand in the middle of the row as a group.
        fifths: cells.every(cell => Math.abs(cell.getBoundingClientRect().width - (stripBox.width - 40) / 5) < 1),
        centered:
          Math.abs(
            cells[0].getBoundingClientRect().left -
              stripBox.left -
              (stripBox.right - cells.at(-1).getBoundingClientRect().right),
          ) < 1,
        rowBox: [stripBox.top, stripBox.height].map(Math.round).join(),
        rowHidden: strip.hidden,
        lines: rows.map(row => row.text),
        rows,
        gaps: shown
          .filter(node => node.matches('.spacer'))
          .map(node => Math.round(node.getBoundingClientRect().height)),
        messages: [...turn.querySelectorAll('.chat-message')].map(line => line.textContent).join(' / '),
        messageBullet: turn.querySelector('.chat-message')
          ? getComputedStyle(turn.querySelector('.chat-message'), '::before').content
          : '',
        bold: [...new Set([...turn.querySelectorAll('.battle-history strong')].map(name => name.textContent))].sort(),
        // No name has a color: every bold word has the color of the line's other words.
        plainColors: [...turn.querySelectorAll('.battle-history strong')].every(
          name => getComputedStyle(name).color === getComputedStyle(turn).color,
        ),
        size: Number(turn.dataset.size),
        letters: getComputedStyle(turn).fontSize,
        // Every line is inside the view, and nothing runs on below it or to its side.
        fits:
          turn.scrollHeight <= turn.clientHeight + 1 &&
          turn.scrollWidth <= turn.clientWidth + 1 &&
          shown.every(node => node.getBoundingClientRect().bottom <= view.bottom + 0.5),
        focus: document.activeElement.id,
        // Their six Pokémon in their side panel belong to a VGC battle; a random battle has none.
        six: document.querySelector('#foe-six').hidden,
        markHidden: document.querySelector('#chat-unread').hidden,
      };
    });
  const first = await chatNow();
  check(
    quiet &&
      mark === '' &&
      first.title === 'Turn 16' &&
      first.messages === 'Offline preview left the room.' &&
      first.markHidden,
    `When the other player leaves the room the chat says so in that turn and the unread mark stays away; a spectator who leaves adds nothing: ${JSON.stringify({quiet, mark, messages: first.messages})}`,
  );
  check(
    first.row === 'Grumpig* | Landorus | End of turn' &&
      first.sides === 'You,Foe,-' &&
      // v1.105.0: Grumpig acted first and Landorus second, both in bracket 0; the end of the turn has no mark.
      first.marks === '1st,2nd,-' &&
      first.stacked &&
      // The picked spot has the pressed look's blue, and the cursor is on Send.
      first.fills.startsWith('rgb(95, 157, 240) | ') &&
      first.icons === 2 &&
      first.fifths &&
      first.centered &&
      !first.rowHidden &&
      first.focus === 'send-chat' &&
      first.six,
    `A random battle's turn is a row of three spots, each a fifth of the row wide and the group in the middle: the two Pokémon in the order they acted, each with "You" or "Foe" over its icon and its name under it, then "End of turn"; the first spot is picked and the cursor stays on Send: ${JSON.stringify({...first, rows: undefined})}`,
  );
  // Under the picked spot stand that Pokémon's lines, every one of them in Showdown's own words. v1.63.0 to v1.66.1
  // left out the lines that say how effective a hit was and the ones for a stat that rose or fell; they are back
  // (Martin, 2026-12-14: "yes bring them back", "be sure we are not manually rm-ing any lines").
  const line = (shown, text) => shown.rows.find(row => row.text.includes(text));
  check(
    JSON.stringify(first.lines) ===
      JSON.stringify([
        'Grumpig used Psyshock!',
        "It's super effective!",
        'A critical hit!',
        '(The opposing Landorus lost 11% of its health!)',
        "The opposing Landorus's Sp. Def fell!",
        "[Grumpig's Competitive]",
        "Grumpig's Sp. Atk rose sharply!",
      ]) && first.fits,
    `Under Grumpig's spot stand the lines of Grumpig's move and nothing else, with "It's super effective!" and the lines for a stat that fell or rose among them: ${JSON.stringify(first.lines)}`,
  );
  // v1.65.0 (Martin, 2026-12-09: "could we bold the pokemon name too", "indent everything that happened because of a
  // move", "put bulletpoints at the start of each line. use different bulletpoints for top level moves and for results
  // of thsose moves underneath"). The chat only adds the bold, the bullet and the indent. v1.67.0: no name has a color
  // ("get rid of colorization of fonts too"); v1.66.0 had his own names green and theirs red.
  const move = line(first, 'Grumpig used Psyshock!'),
    results = ["It's super effective!", 'A critical hit!', 'of its health!)', "[Grumpig's Competitive]"].map(text =>
      line(first, text),
    );
  check(
    move.level === 'top' &&
      move.bullet === '"●"' &&
      results.every(row => row?.level === 'result' && row.bullet === '"○"' && row.left === move.left + 28) &&
      // A line and the line under it start 24.4px apart (18px letters, 1.3 tall, 1px between).
      Math.abs(results[0].top - move.top - 24.4) < 1 &&
      Math.abs(results[1].top - results[0].top - 24.4) < 1 &&
      ['Grumpig', 'Landorus', 'Psyshock'].every(name => first.bold.includes(name)) &&
      first.plainColors &&
      first.messageBullet === 'none' &&
      first.size === 18 &&
      first.letters === '18px',
    `In the chat a Pokémon's name is bold like a move's and no name has a color, a move has a filled bullet, what the move caused stands indented under it with a hollow one, a player's message has no bullet, and the letters are 18px: ${JSON.stringify({move, results, bold: first.bold, plain: first.plainColors})}`,
  );
  // Right and Left pick the spot at the right or the left; the first and the last spot are ends. The cursor stays on
  // Send. Until v1.66.1 they turned the pages of a long turn (Martin, 2026-12-14: "we want to get rid of the sideways
  // paging entirely").
  const picked = [first];
  for (const key of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft']) {
    await left.keyboard.press(key);
    picked.push(await chatNow());
  }
  check(
    picked.map(shown => shown.row).join(' / ') ===
      [
        'Grumpig* | Landorus | End of turn',
        'Grumpig | Landorus* | End of turn',
        'Grumpig | Landorus | End of turn*',
        'Grumpig | Landorus | End of turn*',
        'Grumpig | Landorus* | End of turn',
        'Grumpig* | Landorus | End of turn',
        'Grumpig* | Landorus | End of turn',
      ].join(' / ') &&
      JSON.stringify(picked[1].lines) ===
        JSON.stringify([
          'The opposing Landorus used Earth Power!',
          "It's not very effective...",
          '(Grumpig lost 32.7% of its health!)',
        ]) &&
      // What happens after the moves stands under "End of turn", each line by itself with a filled bullet. The app
      // writes no line of its own there any more.
      JSON.stringify(picked[2].lines) === JSON.stringify(['Grumpig restored a little HP using its Leftovers!']) &&
      picked[2].rows[0].level === 'top' &&
      picked[2].rows[0].bullet === '"●"' &&
      JSON.stringify(picked[6].lines) === JSON.stringify(first.lines) &&
      picked.every(
        shown =>
          shown.focus === 'send-chat' &&
          shown.title === 'Turn 16' &&
          shown.rowBox === first.rowBox &&
          shown.fits &&
          // What a player wrote, and the line that they left, show under every spot of the turn.
          shown.messages === 'Offline preview left the room.',
      ),
    `Right and Left pick the next spot and stop at the ends, each spot shows its own Pokémon's lines and the end of the turn its own, the row never moves, and the cursor stays on Send: ${JSON.stringify(picked.map(shown => ({row: shown.row, lines: shown.lines, focus: shown.focus})))}`,
  );
  // A click or a tap on a spot picks it, and the cursor stays on Send. Another turn opens on its first spot.
  await left.locator('#chat-spot-end').click();
  const tapped = await chatNow();
  await left.keyboard.press('ArrowUp');
  await left.keyboard.press('ArrowDown');
  const reopened = await chatNow();
  check(
    tapped.row === 'Grumpig | Landorus | End of turn*' &&
      tapped.focus === 'send-chat' &&
      reopened.row === 'Grumpig* | Landorus | End of turn' &&
      reopened.title === 'Turn 16',
    `A click on a spot picks it without taking the cursor from Send, and a turn opens on its first spot: ${JSON.stringify({tapped: tapped.row, focus: tapped.focus, reopened: reopened.row})}`,
  );
  // No turn has pages. A spot with more lines than fit under the row gets smaller letters, as small as it needs
  // (Martin, 2026-12-14: "we either delete lines, or mk the font/margin/etc. smaller"). The room under the row is
  // made low here, so that Grumpig's seven lines need it.
  const low = await left.addStyleTag({
    content: "dialog[data-view='chat'] .chat-turn{flex:none!important;height:110px}",
  });
  await left.keyboard.press('ArrowUp');
  await left.keyboard.press('ArrowDown');
  const small = await chatNow();
  await left.keyboard.press('ArrowRight');
  const smallNext = await chatNow();
  await low.evaluate(style => style.remove());
  await left.keyboard.press('ArrowUp');
  await left.keyboard.press('ArrowDown');
  const roomy = await chatNow();
  check(
    small.size < 18 &&
      small.size >= 8 &&
      small.letters === `${small.size}px` &&
      small.fits &&
      small.lines.length === 7 &&
      // The bullets and the indent shrink with the letters.
      line(small, 'A critical hit!').left - line(small, 'Grumpig used Psyshock!').left < 28 &&
      // Landorus's three lines fit in the same room at 18px: only a spot that needs it gets smaller letters.
      smallNext.size === 18 &&
      smallNext.fits &&
      roomy.size === 18 &&
      roomy.fits,
    `A spot with more lines than fit under the row gets smaller letters and stays whole, with no page to turn; a spot that fits keeps 18px: ${JSON.stringify({small: small.size, lines: small.lines.length, next: smallNext.size, roomy: roomy.size})}`,
  );
  // The battle's first lines, before turn 1, have a row too: the leads in the order they came out, and nothing ends
  // there, so the last cell is empty (Martin, 2026-12-14).
  for (let turns = 0; turns < 20 && (await left.locator('#modal-title').innerText()) !== 'Battle start'; turns++)
    await left.keyboard.press('ArrowUp');
  const start = await chatNow();
  await left.keyboard.press('ArrowRight');
  const startNext = await chatNow();
  await left.keyboard.press('ArrowRight');
  const startEnd = await chatNow();
  check(
    start.title === 'Battle start' &&
      /^\S.*\* \| [^|*]+ \| —$/.test(start.row) &&
      start.lines.some(text => text.startsWith('Go! ')) &&
      startNext.lines.length >= 1 &&
      startNext.lines.every(text => !text.startsWith('Go! ')) &&
      startEnd.row === startNext.row &&
      start.fits,
    `"Battle start" has a row of the two leads and an empty last cell that cannot be picked; each lead's spot holds its own lines: ${JSON.stringify({row: start.row, lines: start.lines, next: startNext.row, nextLines: startNext.lines})}`,
  );
  await left.keyboard.press('c');
  await left.keyboard.press('c');
  await left.waitForSelector('#chat-turn');
  // Their chat hidden in Options hides what they wrote, and the line that they left still shows.
  await says('|c|☆Offline preview|hello');
  await left.waitForFunction(() => document.querySelectorAll('#chat-turn .chat-message').length === 2);
  await settled(left, async () => {
    const {app} = await import('/src/app-state.js');
    app.options = {...app.options, hideFoeChat: true};
  });
  await left.keyboard.press('c');
  await left.keyboard.press('c');
  await left.waitForSelector('#chat-turn');
  const whileHidden = (await left.locator('#chat-turn .chat-message').allInnerTexts()).join(' / ');
  check(
    whileHidden === 'Offline preview left the room.',
    `With the other player's chat hidden in Options, the line that they left the room still shows: ${whileHidden}`,
  );
  await left.close();

  // v1.105.0 (Martin, 2026-12-30: "Add ordinal nubmers 1st 2nd 3rd etc. above sprites in caht so we drive home. Can we
  // also indicate priroity bracket?", and "I like option A"): their Landorus uses Protect, a move of bracket +4, before
  // Grumpig's Shadow Ball. Its cell stands first with "1st" in the top left corner and "+4" in the top right corner;
  // Grumpig's has "2nd" and no bracket. The marks lie over the cell: the words, the icon and the name keep their places.
  const ordered = await openPage({viewport: {width: 1080, height: 672}});
  await ordered.goto(`${base}/test/cancel.html`);
  await ordered.waitForSelector('#switch-1');
  await ordered.keyboard.press('Space');
  await ordered.locator('#primary').click();
  await ordered.waitForFunction(() => document.querySelector('#arena-wrap').dataset.room.includes('12345'));
  await ordered.waitForFunction(() => document.querySelector('#test-commands').textContent.includes('/timer on'));
  await ordered.evaluate(() =>
    window.testSocket.onmessage({
      data: [
        '>battle-gen9randombattle-12345',
        '|',
        '|move|p2a: Landorus|Protect|p2a: Landorus',
        '|-singleturn|p2a: Landorus|Protect',
        '|',
        '|move|p1a: Grumpig|Shadow Ball|p2a: Landorus',
        '|-activate|p2a: Landorus|move: Protect',
        '|',
        '|upkeep',
      ].join('\n'),
    }),
  );
  await ordered.keyboard.press('c');
  await ordered.waitForFunction(
    () =>
      document.querySelector('#hidden-log [data-spot="end"], #hidden-log')?.textContent.includes('protected itself') &&
      document.querySelectorAll('#chat-spots .chat-spot .spot-nth').length === 2,
    null,
    {timeout: 30000},
  );
  const orderMarks = await ordered.evaluate(() => {
    const cells = [...document.querySelectorAll('#chat-spots .chat-spot')];
    const box = element => element?.getBoundingClientRect();
    return cells.map(cell => {
      const [whole, nth, bracket, side, icon, name] = [
        cell,
        cell.querySelector('.spot-nth'),
        cell.querySelector('.spot-bracket'),
        cell.querySelector('.spot-side'),
        cell.querySelector('.picon'),
        cell.querySelector('.spot-name'),
      ].map(box);
      return {
        name: cell.querySelector('.spot-name')?.textContent || cell.textContent.trim(),
        nth: cell.querySelector('.spot-nth')?.textContent || '',
        bracket: cell.querySelector('.spot-bracket')?.textContent || '',
        // The order mark is in the top left corner and the bracket in the top right, both inside the cell.
        corners:
          !nth ||
          (nth.left - whole.left < 12 &&
            nth.top - whole.top < 12 &&
            (!bracket ||
              (whole.right - bracket.right < 12 && bracket.top - whole.top < 12 && bracket.left > nth.right))),
        // The side's word, the icon and the name are in the cell's middle, one under the other, as without marks.
        stacked:
          !side ||
          (Math.abs((side.left + side.right) / 2 - (whole.left + whole.right) / 2) < 1 &&
            side.bottom <= icon.top + 0.5 &&
            icon.bottom <= name.top + 0.5),
        // No mark covers the side's word.
        clear: !side || !nth || (nth.right <= side.left && (!bracket || bracket.left >= side.right)),
      };
    });
  });
  check(
    JSON.stringify(orderMarks.map(cell => [cell.name, cell.nth, cell.bracket])) ===
      JSON.stringify([
        ['Landorus', '1st', '+4'],
        ['Grumpig', '2nd', ''],
        ['End of turn', '', ''],
      ]) && orderMarks.every(cell => cell.corners && cell.stacked && cell.clear),
    `The chat's row marks the order the Pokémon acted in and the bracket of a priority move: their Landorus that used Protect is "1st" with "+4", your Grumpig is "2nd" with no bracket, the end of the turn has no mark, and the marks sit in the cell's top corners over nothing else: ${JSON.stringify(orderMarks)}`,
  );
  await ordered.close();
}
