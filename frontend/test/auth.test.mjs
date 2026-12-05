import test from 'node:test';
import assert from 'node:assert/strict';
import {ShowdownAuth} from '../src/auth.mjs';

// The sign-in code talks to the browser: the values the browser saves, fetch, and a popup window. Each test gets
// stand-ins for those, and they are taken away again when the test ends. The browser checks run the same code against
// a real popup (test/browser-checks.mjs, "Signing in with Showdown"); these tests cover what a browser check cannot
// reach quickly: a blocked popup, a message that is not Showdown's answer, and the three minute limit.
const KEY = 'ps-mve-auth';
function browser(t, {saved, answers = {}} = {}) {
  const values = new Map(saved ? [[KEY, typeof saved === 'string' ? saved : JSON.stringify(saved)]] : []);
  const asked = [],
    listeners = new Set();
  const popup = {
    closed: false,
    close() {
      this.closed = true;
    },
  };
  const stand = {
    localStorage: {
      getItem: key => (values.has(key) ? values.get(key) : null),
      setItem: (key, value) => values.set(key, String(value)),
      removeItem: key => values.delete(key),
    },
    fetch: async (url, options) => {
      const name = url.pathname.split('/').pop();
      asked.push({name, url, options, ...Object.fromEntries(url.searchParams)});
      const answer = answers[name];
      return {ok: answer !== undefined && answer !== false, text: async () => answer};
    },
    document: {baseURI: 'https://app.example/battle/'},
    location: {origin: 'https://app.example'},
    window: {
      opened: [],
      blocked: false,
      open(...args) {
        this.opened.push(args);
        return this.blocked ? null : popup;
      },
      addEventListener: (type, listener) => {
        if (type === 'message') listeners.add(listener);
      },
      removeEventListener: (type, listener) => {
        if (type === 'message') listeners.delete(listener);
      },
    },
  };
  const before = Object.fromEntries(
    Object.keys(stand).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]),
  );
  for (const [name, value] of Object.entries(stand))
    Object.defineProperty(globalThis, name, {value, configurable: true, writable: true});
  t.after(() => {
    for (const [name, descriptor] of Object.entries(before)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  return {
    asked,
    popup,
    listeners,
    window: stand.window,
    saved: () => JSON.parse(stand.localStorage.getItem(KEY)),
    // A message arriving at the app's window, as the return page in the popup would post it.
    message(event) {
      for (const listener of [...listeners]) listener({origin: 'https://app.example', source: popup, ...event});
    },
  };
}
const fresh = () => ({token: 'token-1', user: 'mepc36363636', created: Date.now()});
// The state the app put into the address of its return page, read back from the address the popup was opened with.
const stateOf = page =>
  new URL(new URL(page.window.opened[0][0]).searchParams.get('redirect_uri')).searchParams.get('state');

test('the saved sign-in is read, counted as a token only with an application ID, and forgotten', t => {
  const page = browser(t, {saved: fresh()});
  const auth = new ShowdownAuth('app-id');
  assert.equal(auth.read().token, 'token-1');
  assert.equal(auth.hasToken(), true);
  assert.equal(new ShowdownAuth('').hasToken(), false);
  auth.forget();
  assert.equal(page.saved(), null);
  assert.equal(auth.hasToken(), false);
});

test('a saved value that is not JSON reads as no sign-in', t => {
  browser(t, {saved: '{not json'});
  const auth = new ShowdownAuth('app-id');
  assert.equal(auth.read(), null);
  assert.equal(auth.hasToken(), false);
});

test('a question to Showdown carries the application ID, sends no cookies, and reads a "]" answer as JSON', async t => {
  const page = browser(t, {answers: {refreshtoken: ']{"success":"token-2"}', getassertion: 'plain text'}});
  const auth = new ShowdownAuth('app-id');
  assert.deepEqual(await auth.api('refreshtoken', {token: 'token-1'}), {success: 'token-2'});
  assert.equal(await auth.api('getassertion', {challenge: '4|abc', token: 'token-1'}), 'plain text');
  assert.equal(
    page.asked[1].url.href,
    'https://play.pokemonshowdown.com/api/oauth/api/getassertion?client_id=app-id&challenge=4%7Cabc&token=token-1',
  );
  assert.deepEqual(page.asked[1].options, {credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer'});
});

test('an answer that is not OK is reported as the service being unavailable', async t => {
  browser(t, {answers: {getassertion: false}});
  await assert.rejects(
    new ShowdownAuth('app-id').api('getassertion', {}),
    /login service is unavailable or this origin is not registered/,
  );
});

test('signing in without an application ID, or without a saved sign-in, asks Showdown nothing', async t => {
  const page = browser(t);
  await assert.rejects(
    new ShowdownAuth('').assertion('4|abc', false),
    /Add your registered Showdown application ID in Setup/,
  );
  await assert.rejects(
    new ShowdownAuth('').assertion('4|abc', true),
    /Add your registered Showdown application ID in Setup/,
  );
  await assert.rejects(new ShowdownAuth('app-id').assertion('4|abc', false), /Tap Sign in to authorize this app/);
  assert.equal(page.asked.length, 0);
  assert.equal(page.window.opened.length, 0);
});

test('a saved sign-in under a week old is used as it is; the assertion comes back trimmed with the account', async t => {
  const page = browser(t, {saved: fresh(), answers: {getassertion: '  good-assertion \n'}});
  assert.deepEqual(await new ShowdownAuth('app-id').assertion('4|abc', false), {
    assertion: 'good-assertion',
    user: 'mepc36363636',
  });
  assert.deepEqual(
    page.asked.map(entry => entry.name),
    ['getassertion'],
  );
  assert.equal(page.asked[0].token, 'token-1');
  assert.equal(page.asked[0].challenge, '4|abc');
});

test('a saved sign-in over a week old is renewed first; a renewal Showdown does not grant leaves the old one in use', async t => {
  const old = {...fresh(), created: Date.now() - 8 * 24 * 60 * 60 * 1000};
  const renewed = browser(t, {saved: old, answers: {refreshtoken: ']{"success":"token-2"}', getassertion: 'good'}});
  await new ShowdownAuth('app-id').assertion('4|abc', false);
  assert.deepEqual(
    renewed.asked.map(entry => `${entry.name} ${entry.token}`),
    ['refreshtoken token-1', 'getassertion token-2'],
  );
  assert.equal(renewed.saved().token, 'token-2');
  assert.ok(Date.now() - renewed.saved().created < 60000);
  const refused = browser(t, {saved: old, answers: {refreshtoken: ']{"error":"no"}', getassertion: 'good'}});
  await new ShowdownAuth('app-id').assertion('4|abc', false);
  assert.deepEqual(
    refused.asked.map(entry => `${entry.name} ${entry.token}`),
    ['refreshtoken token-1', 'getassertion token-1'],
  );
  assert.equal(refused.saved().created, old.created);
});

test('an answer that is not an assertion forgets the saved sign-in', async t => {
  for (const answer of ['', ';;expired', '<html>Sign in</html>', ']{"error":"bad token"}']) {
    const page = browser(t, {saved: fresh(), answers: {getassertion: answer}});
    await assert.rejects(
      new ShowdownAuth('app-id').assertion('4|abc', false),
      /Your authorization expired\. Tap Sign in again/,
      `answer ${JSON.stringify(answer)}`,
    );
    assert.equal(page.saved(), null, `answer ${JSON.stringify(answer)}`);
  }
});

test('the popup goes to Showdown with the application ID, the challenge and the address of the return page', t => {
  const page = browser(t);
  // The promise stays open in this test: nothing answers the popup, and the timers are stand-ins that never fire.
  t.mock.timers.enable({apis: ['setInterval', 'setTimeout']});
  void new ShowdownAuth('app-id').assertion('4|abc', true);
  const [address, name, features] = page.window.opened[0],
    url = new URL(address),
    back = new URL(url.searchParams.get('redirect_uri'));
  assert.equal(`${url.origin}${url.pathname}`, 'https://play.pokemonshowdown.com/api/oauth/authorize');
  assert.equal(url.searchParams.get('client_id'), 'app-id');
  assert.equal(url.searchParams.get('challenge'), '4|abc');
  assert.equal(`${back.origin}${back.pathname}`, 'https://app.example/battle/auth-callback.html');
  assert.match(back.searchParams.get('state'), /^[0-9a-f-]{36}$/);
  assert.equal(name, 'showdown-login');
  assert.equal(features, 'popup,width=560,height=700');
});

test('a blocked popup is reported at once', async t => {
  const page = browser(t);
  page.window.blocked = true;
  await assert.rejects(new ShowdownAuth('app-id').assertion('4|abc', true), /Allow the sign-in popup, then try again/);
  assert.equal(page.listeners.size, 0);
});

test("only the popup's own answer for this sign-in is taken; it is saved and the popup is closed", async t => {
  const page = browser(t);
  t.mock.timers.enable({apis: ['setInterval', 'setTimeout']});
  const signedIn = new ShowdownAuth('app-id').assertion('4|abc', true);
  const answer = {
    type: 'ps-oauth',
    state: stateOf(page),
    assertion: 'good-assertion',
    token: 'token-1',
    user: 'mepc36363636',
  };
  page.message({origin: 'https://evil.example', data: answer});
  page.message({source: {closed: false}, data: answer});
  page.message({data: {...answer, type: 'something-else'}});
  page.message({data: {...answer, state: 'another-sign-in'}});
  page.message({data: null});
  assert.equal(page.saved(), null);
  assert.equal(page.popup.closed, false);
  assert.equal(page.listeners.size, 1);
  page.message({data: answer});
  assert.deepEqual(await signedIn, {assertion: 'good-assertion', user: 'mepc36363636'});
  assert.equal(page.saved().token, 'token-1');
  assert.equal(page.saved().user, 'mepc36363636');
  assert.equal(page.popup.closed, true);
  assert.equal(page.listeners.size, 0);
});

test('an answer with a part missing saves nothing', async t => {
  for (const missing of ['assertion', 'token', 'user']) {
    const page = browser(t);
    t.mock.timers.enable({apis: ['setInterval', 'setTimeout']});
    const signedIn = new ShowdownAuth('app-id').assertion('4|abc', true);
    page.message({
      data: {
        type: 'ps-oauth',
        state: stateOf(page),
        assertion: 'good-assertion',
        token: 'token-1',
        user: 'mepc36363636',
        [missing]: null,
      },
    });
    await assert.rejects(signedIn, /Authorization was incomplete/, `missing ${missing}`);
    assert.equal(page.saved(), null);
    assert.equal(page.popup.closed, true);
    t.mock.timers.reset();
  }
});

test('an answer for another account than the app is set up for is refused and saves nothing', async t => {
  const answerFor = (page, user) => ({
    data: {type: 'ps-oauth', state: stateOf(page), assertion: 'good-assertion', token: 'token-9', user},
  });
  const other = browser(t);
  t.mock.timers.enable({apis: ['setInterval', 'setTimeout']});
  const refused = new ShowdownAuth('app-id').assertion('4|abc', true, 'mepc36363636');
  other.message(answerFor(other, 'someoneelse'));
  await assert.rejects(refused, /Choose the mepc36363636 account on Showdown\./);
  assert.equal(other.saved(), null);
  assert.equal(other.popup.closed, true);
  assert.equal(other.listeners.size, 0);
  t.mock.timers.reset();
  // Showdown may write the same account's name with capitals and spaces.
  const same = browser(t);
  t.mock.timers.enable({apis: ['setInterval', 'setTimeout']});
  const signedIn = new ShowdownAuth('app-id').assertion('4|abc', true, 'mepc36363636');
  same.message(answerFor(same, 'MEPC 36363636'));
  assert.deepEqual(await signedIn, {assertion: 'good-assertion', user: 'MEPC 36363636'});
  assert.equal(same.saved().token, 'token-9');
});

test('a popup the person closes ends the sign-in at the next look, 600 ms apart', async t => {
  const page = browser(t);
  t.mock.timers.enable({apis: ['setInterval', 'setTimeout']});
  const signedIn = new ShowdownAuth('app-id').assertion('4|abc', true);
  t.mock.timers.tick(600);
  assert.equal(page.listeners.size, 1);
  page.popup.closed = true;
  t.mock.timers.tick(600);
  await assert.rejects(signedIn, /Sign-in window closed/);
  assert.equal(page.listeners.size, 0);
  assert.equal(page.saved(), null);
});

test('a popup left open is closed after three minutes and the sign-in ends', async t => {
  const page = browser(t);
  t.mock.timers.enable({apis: ['setInterval', 'setTimeout']});
  const signedIn = new ShowdownAuth('app-id').assertion('4|abc', true);
  t.mock.timers.tick(179999);
  assert.equal(page.popup.closed, false);
  t.mock.timers.tick(1);
  await assert.rejects(signedIn, /Sign-in timed out\. Try again/);
  assert.equal(page.popup.closed, true);
  assert.equal(page.listeners.size, 0);
});
