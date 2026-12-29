// Signing in with Showdown, the Setup view and the Controller check's Save.
import {base, openPage, check, readFile, rowCentered, fit} from './support.mjs';

export default async function () {
  // Signing in with Showdown (src/auth.mjs and public/auth-callback.html), the Setup view, and Save in the Controller check
  // (v1.55.1). Until this block no test ran the sign-in code at all. The page test/sign-in.html stands in for the battle
  // server as it meets a visitor who is not signed in. Showdown's sign-in service (play.pokemonshowdown.com/api/oauth/) is
  // answered here: `showdown` holds how it answers, and `asked` lists what the app asked it.
  const signIn = await openPage({viewport: {width: 1000, height: 622}});
  const signInErrors = [];
  signIn.on('pageerror', error => signInErrors.push(String(error)));
  const {clientId} = JSON.parse(await readFile(new URL('../../public/config.json', import.meta.url), 'utf8'));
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
    await signIn.waitForFunction(() => document.querySelector('#modal').open && !!document.querySelector('#primary'));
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
      () => document.querySelector('#modal').open && document.querySelector('#primary')?.textContent === 'Find Battle',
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
        (document.querySelector('#modal').open && document.querySelector('#primary')?.textContent === 'Find Battle') ||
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
      (await rowCentered(signIn, 'primary')) &&
      !asked.length &&
      !(await renames()).length &&
      (await saved()) === null,
    `With no saved sign-in, connecting asks Showdown nothing and renames nothing, and the Start menu's one button reads "Sign in with Showdown" and stands in the middle: asked ${names() || 'nothing'}`,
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

  // Any account can sign in (v1.88.0): the app plays as the one that did. Until then it refused every account but the
  // one named in public/config.json ("Choose the mepc36363636 account on Showdown.").
  const closeViews = async () => {
    for (let presses = 0; presses < 3 && (await signIn.locator('dialog[open]').count()); presses++)
      await signIn.keyboard.press('Escape');
  };
  const setupAccount = async () => {
    await closeViews();
    await signIn.keyboard.press('Tab');
    await signIn.locator('#admin').click();
    await signIn.locator('#setup').click();
    return signIn.locator('#modal-body .small').innerText();
  };
  // v1.102.0 (Martin, 2026-12-29: "How can we be sure it's working?", then "move the bots option to the options
  // section of the select menu", "Block them by default"): the Options view has a switch "Block bots on the ladder",
  // on by default, and under it a line with what Showdown's server itself reports about the signed-in account, read
  // from the settings of the server's own line.
  const botsOption = () =>
    signIn.evaluate(() => {
      const line = document.querySelector('#bots-blocked'),
        button = document.querySelector('#option-blockBots'),
        view = document.querySelector('#modal').getBoundingClientRect();
      return {
        line: `${line.dataset.blocked}|${line.textContent.replace(/\s+/g, ' ').trim()}`,
        label: button.querySelector('span:last-child').textContent.trim(),
        checked: button.getAttribute('aria-checked'),
        saved: JSON.parse(localStorage.getItem('ps-mve-options') || 'null')?.blockBots,
        order: [...document.querySelectorAll('.options-list button')].map(option => option.id).join(),
        // The line stands right under its switch and above the timer's field.
        under:
          line.getBoundingClientRect().top >= button.getBoundingClientRect().bottom - 1 &&
          line.getBoundingClientRect().bottom <=
            document.querySelector('.option-field').getBoundingClientRect().top + 1,
        box: [view.left, view.top, view.width, view.height].map(Math.round).join(),
        focus: document.activeElement.id,
      };
    });
  const openOptions = async () => {
    await closeViews();
    await signIn.keyboard.press('Tab');
    await signIn.locator('#options').click();
    return botsOption();
  };
  const beforeAnyone = await setupAccount();
  const botsBeforeAnyone = await openOptions();
  await closeViews();
  showdown.grant = {assertion: 'good-1', token: 'token-9', user: 'someoneelse'};
  await startMenu();
  popup = await pressSignIn();
  await signedIn();
  const otherSaved = await saved();
  const botsSignedIn = await openOptions();
  const optionsFit = !(await fit(signIn)).length;
  check(
    botsBeforeAnyone.label === 'Block bots on the ladder' &&
      botsBeforeAnyone.order === 'option-hideFoeChat,option-damageCalc,option-music,option-blockBots' &&
      botsBeforeAnyone.checked === 'true' &&
      botsBeforeAnyone.saved === undefined &&
      botsBeforeAnyone.under &&
      botsBeforeAnyone.line === 'unknown|Showdown reports this once you are signed in.' &&
      botsSignedIn.checked === 'true' &&
      botsSignedIn.line === 'yes|Showdown reports: bots are blocked.' &&
      optionsFit &&
      (await sentToServer()).includes('|/noreply /blockbots') &&
      !(await sentToServer()).includes('|/noreply /allowbots') &&
      (await signIn.locator('#modal #setup').count()) === 0,
    `The Options view has a fourth switch, "Block bots on the ladder", on by default, and a line under it that reads what Showdown's server reports about the signed-in account: "bots are blocked" once signed in, and before that that the server reports it after the sign-in; the view still fits: ${JSON.stringify([botsBeforeAnyone, botsSignedIn, optionsFit])}`,
  );
  // A on the switch allows bots: the app tells the server at once, and the line follows the server's answer while the
  // view stays open. A again blocks them again. Nothing in the view moves.
  await signIn.locator('#option-blockBots').focus();
  await signIn.keyboard.press('Enter');
  await signIn.waitForFunction(() => document.querySelector('#bots-blocked')?.dataset.blocked === 'no');
  const botsAllowed = await botsOption();
  const sentAllow = (await sentToServer()).at(-1);
  await signIn.keyboard.press('Enter');
  await signIn.waitForFunction(() => document.querySelector('#bots-blocked')?.dataset.blocked === 'yes');
  const botsBlockedAgain = await botsOption();
  check(
    botsAllowed.checked === 'false' &&
      botsAllowed.saved === false &&
      botsAllowed.line === 'no|Showdown reports: bots are allowed.' &&
      botsAllowed.focus === 'option-blockBots' &&
      botsAllowed.box === botsSignedIn.box &&
      sentAllow === '|/noreply /allowbots' &&
      botsBlockedAgain.checked === 'true' &&
      botsBlockedAgain.saved === true &&
      botsBlockedAgain.line === 'yes|Showdown reports: bots are blocked.' &&
      botsBlockedAgain.box === botsSignedIn.box &&
      (await sentToServer()).at(-1) === '|/noreply /blockbots',
    `A on "Block bots on the ladder" switches it off and sends Showdown /allowbots, and the line under it then reads "bots are allowed" from the server's answer; A again sends /blockbots and the line reads "bots are blocked"; the cursor stays on the switch and nothing moves: ${JSON.stringify([botsAllowed, sentAllow, botsBlockedAgain])}`,
  );
  // Setup is opened last, because the next step presses its "Clear saved sign-in".
  const otherAccount = await setupAccount();
  check(
    (await renames()).at(-1) === '|/trn someoneelse,0,good-1' &&
      otherSaved?.token === 'token-9' &&
      otherSaved.user === 'someoneelse' &&
      (await closed(popup)) &&
      beforeAnyone.startsWith('No account is signed in.') &&
      otherAccount.startsWith('Signed-in account: someoneelse.'),
    `Another account than the one the tests use signs in like any: the connection is signed in under its name, the sign-in is saved, and Setup names it, where it said "No account is signed in." before: ${JSON.stringify([otherSaved, beforeAnyone, otherAccount])}`,
  );
  // Clear saved sign-in, so that the next account can sign in.
  await signIn.locator('#sign-out').click();
  const clearedMenu = await startMenu();
  const afterClear = await setupAccount();
  await closeViews();
  check(
    clearedMenu === 'Connect to Showdown' &&
      (await saved()) === null &&
      afterClear.startsWith('No account is signed in.'),
    `Clear saved sign-in leaves the app with no account: ${clearedMenu} / ${afterClear}`,
  );
  await startMenu();
  await signIn.locator('#primary').click();
  await noticeIs('Sign in required');

  // The Setup view of the Select menu. Save with another application ID forgets the saved sign-in and disconnects.
  showdown.grant = {assertion: 'good-1', token: 'token-1', user: 'mepc36363636'};
  await startMenu();
  await pressSignIn();
  await signedIn();
  await closeMenu();
  await signIn.keyboard.press('Tab');
  await signIn.locator('#admin').click();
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
  await pressSignIn();
  await signedIn();
  check(
    names() === 'authorize' && asked[0].client_id === 'another-app-id' && (await saved())?.token === 'token-1',
    `The next sign-in goes to Showdown with the new application ID: ${asked[0]?.client_id}`,
  );

  // Clear saved sign-in.
  await closeMenu();
  await signIn.keyboard.press('Tab');
  await signIn.locator('#admin').click();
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
  await signIn.locator('#admin').click();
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
    !asked.length && (await signIn.locator('#client-id').inputValue()) === '' && signIn.context().pages().length === 1,
    'With no application ID, Sign in with Showdown opens the Setup view and no popup, and asks Showdown nothing',
  );

  // The Controller check's Save keeps the listed button numbers in this browser and drops everything that is not a button number.
  // B closes the view: it has no × for the controller (v1.87.0). B from Setup goes back to the Select menu first.
  for (let presses = 0; presses < 3 && (await signIn.locator('dialog[open]').count()); presses++)
    await signIn.keyboard.press('Escape');
  await signIn.keyboard.press('Tab');
  await signIn.locator('#admin').click();
  await signIn.locator('#diagnostics').click();
  await signIn.locator('#ignored-buttons').fill('4, 5, x, 99, -1, 5, 2.5');
  await signIn.locator('#save-ignored').click();
  const ignoredSaved = await signIn.evaluate(() => localStorage.getItem('ps-mve-ignored'));
  const ignoredClosed = (await signIn.locator('dialog[open]').count()) === 0;
  await signIn.keyboard.press('Tab');
  await signIn.locator('#admin').click();
  await signIn.locator('#diagnostics').click();
  const ignoredShown = await signIn.locator('#ignored-buttons').inputValue();
  await signIn.goto(`${base}/test/sign-in.html`);
  await signIn.waitForSelector('#switch-1');
  await signIn.keyboard.press('Tab');
  await signIn.locator('#admin').click();
  await signIn.locator('#diagnostics').click();
  check(
    ignoredSaved === '[4,5]' &&
      ignoredClosed &&
      ignoredShown === '4, 5' &&
      (await signIn.locator('#ignored-buttons').inputValue()) === '4, 5',
    `Save ignored buttons keeps only whole button numbers from 0 to 63, once each, closes the view, and the list is still there after the page is loaded again: ${ignoredSaved}, shown "${ignoredShown}"`,
  );
  check(!signInErrors.length, `Signing in, Setup and the Controller check raise no error: ${signInErrors.join(' ; ')}`);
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
