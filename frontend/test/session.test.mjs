import test from 'node:test';
import assert from 'node:assert/strict';
import {ShowdownSession, botsBlockedIn} from '../src/session.mjs';
import {choiceCommand, availableChoices, parsePacket, isBattleEvent} from '../src/protocol.mjs';
import {risingEdges} from '../src/controller.mjs';
import {demoRequest} from '../src/demo.mjs';

const room = 'battle-gen9randombattle-12345';
const request = () => structuredClone(demoRequest);
function fixture(options = {}) {
  const sockets = [],
    timers = new Map(),
    values = new Map();
  class Socket {
    readyState = 0;
    sent = [];
    constructor() {
      sockets.push(this);
    }
    open() {
      this.readyState = 1;
      this.onopen?.();
    }
    send(message) {
      assert.equal(this.readyState, 1);
      this.sent.push(message);
    }
    close() {
      this.readyState = 3;
      this.onclose?.();
    }
    receive(message) {
      this.onmessage?.({data: message});
    }
  }
  const auth = options.auth || {
    hasToken: () => false,
    assertion: async () => ({assertion: 'signed-assertion', user: 'mepc36363636'}),
  };
  const snapshots = [];
  const session = new ShowdownSession({
    url: 'wss://test.invalid',
    username: 'mepc36363636',
    Socket,
    auth,
    storage: {
      getItem: key => values.get(key),
      setItem: (key, value) => values.set(key, value),
      removeItem: key => values.delete(key),
    },
    schedule: callback => {
      const key = Symbol();
      timers.set(key, callback);
      return key;
    },
    cancel: key => timers.delete(key),
    onState: state => snapshots.push(state),
    ...options,
  });
  session.connect();
  const socket = sockets.at(-1);
  socket.open();
  socket.receive('|challstr|4|challenge');
  return {
    session,
    socket,
    sockets,
    snapshots,
    timers,
    values,
    authenticate() {
      socket.receive('|updateuser|mepc36363636|1|1');
    },
    // A ladder battle: the server marks it as rated. `rated: false` is a battle from a challenge.
    battle(extra = '', {rated = true, id = room} = {}) {
      socket.receive(
        `>${id}\n|init|battle\n|player|p1|mepc36363636|1|\n|player|p2|Opponent|2|${rated ? '\n|rated|Rated battle' : ''}\n|request|${JSON.stringify(request())}${extra}`,
      );
    },
  };
}

test('room routing preserves payload pipes', () => {
  assert.deepEqual(parsePacket(`>${room}\n|request|{}\n|sentchoice|move 1`), {
    room,
    lines: ['|request|{}', '|sentchoice|move 1'],
  });
});
test('timer toggle follows server acknowledgement and ignores duplicate requests', () => {
  const f = fixture();
  f.authenticate();
  f.battle();
  f.session.toggleTimer();
  f.session.toggleTimer();
  assert.equal(f.socket.sent.filter(value => value.endsWith('|/timer on')).length, 1);
  assert.equal(f.session.state.timerOn, false);
  f.socket.receive(`>${room}\n|inactive|Time left: 150 sec this turn | 150 sec total`);
  assert.equal(f.session.state.timerOn, true);
  assert.equal(f.session.state.timerPending, false);
  assert.equal(f.session.timerRemaining(f.session.state.timerAt + 20000), 130);
  f.session.toggleTimer();
  assert.equal(f.socket.sent.at(-1), `${room}|/timer off`);
  f.socket.receive(`>${room}\n|inactiveoff|Battle timer is OFF.`);
  assert.equal(f.session.state.timerOn, false);
  assert.equal(f.session.timerRemaining(), null);
});
// v1.108.0 (Martin, 2027-01-01: "in vgc we are showing only one timer, the timer per turn. not the overall timer").
test('your total time is read from the line that starts a turn and counts down with the turn clock', () => {
  const f = fixture();
  f.authenticate();
  f.battle();
  assert.equal(f.session.timerTotalRemaining(), null, 'no total before the server names one');
  // Team preview in a VGC battle: 90 seconds of grace, which are spent before the total.
  f.socket.receive(`>${room}\n|inactive|Time left: 90 sec this turn | 420 sec total | 90 sec grace`);
  const preview = f.session.state.timerAt;
  assert.equal(f.session.timerTotalRemaining(preview), 420);
  assert.equal(f.session.timerTotalRemaining(preview + 60000), 420, 'grace seconds leave the total alone');
  assert.equal(f.session.timerRemaining(preview + 60000), 30);
  // A turn of the battle: 55 seconds a turn out of 420.
  f.socket.receive(`>${room}\n|inactive|Time left: 55 sec this turn | 420 sec total`);
  const turn = f.session.state.timerAt;
  assert.equal(f.session.timerRemaining(turn + 20000), 35);
  assert.equal(f.session.timerTotalRemaining(turn + 20000), 400, 'both clocks lose the same seconds');
  // The server's own word on the turn clock moves the total with it.
  f.socket.receive(`>${room}\n|inactive|mepc36363636 has 30 seconds left.`);
  assert.equal(f.session.timerTotalRemaining(f.session.state.timerAt), 395);
  // With less grace than the seconds gone, only the rest comes off the total.
  f.socket.receive(`>${room}\n|inactive|Time left: 150 sec this turn | 150 sec total | 60 sec grace`);
  assert.equal(f.session.timerTotalRemaining(f.session.state.timerAt + 100000), 110);
  // A line of another shape leaves the total unknown and the turn clock as it is.
  f.socket.receive(`>${room}\n|inactiveoff|Battle timer is OFF.`);
  f.socket.receive(`>${room}\n|inactive|Time left: 55 sec this turn`);
  assert.equal(f.session.timerRemaining(f.session.state.timerAt), 55);
  assert.equal(f.session.timerTotalRemaining(), null);
  f.socket.receive(`>${room}\n|inactive|Time left: 55 sec this turn | 300 sec total`);
  assert.equal(f.session.timerTotalRemaining(f.session.state.timerAt), 300);
  f.socket.receive(`>${room}\n|inactiveoff|Battle timer is OFF.`);
  assert.equal(f.session.timerTotalRemaining(), null, 'the timer switched off drops the total');
});
test('their clock shows only what the server announced this turn', () => {
  const start = fixture();
  start.authenticate();
  start.battle();
  assert.equal(start.session.state.foeTimerSeconds, null);
  start.socket.receive(`>${room}\n|inactive|Time left: 150 sec this turn | 150 sec total`);
  assert.equal(start.session.state.foeTimerSeconds, null, 'our own clock says nothing about theirs');
  start.socket.receive(`>${room}\n|inactive|Opponent has 120 seconds left.`);
  start.socket.receive(`>${room}\n|inactive|Time left: 150 sec this turn | 160 sec total`);
  assert.equal(
    start.session.state.foeTimerSeconds,
    120,
    'a later message about our clock leaves their announced value alone',
  );
  start.socket.receive(`>${room}\n|turn|4`);
  assert.equal(start.session.state.foeTimerSeconds, null, "a new turn drops last turn's value");
  start.socket.receive(`>${room}\n|turn|5\n|inactive|Opponent has 25 seconds left this turn.`);
  assert.equal(start.session.state.foeTimerSeconds, 25, 'a low clock is announced again right after the turn line');
  start.socket.receive(`>${room}\n|-message|mepc36363636 lost due to inactivity.`);
  assert.equal(start.session.state.foeTimerSeconds, 25, 'our own timeout leaves their clock alone');
  start.socket.receive(`>${room}\n|-message|Opponent lost due to inactivity.`);
  assert.equal(start.session.state.foeTimerSeconds, 0, 'their timeout shows 0');
});
test('opponent timer warnings never replace our clock and new rooms reset it', () => {
  const f = fixture();
  f.authenticate();
  f.battle();
  f.socket.receive(`>${room}\n|inactive|Time left: 120 sec this turn | 150 sec total`);
  assert.equal(f.session.state.foeTimerSeconds, null);
  f.socket.receive(`>${room}\n|inactive|Opponent has 15 seconds left.`);
  assert.equal(f.session.state.timerSeconds, 120);
  assert.equal(f.session.state.foeTimerSeconds, 15);
  f.socket.receive(`>${room}\n|inactive|mepc36363636 has 30 seconds left.`);
  assert.equal(f.session.state.timerSeconds, 30);
  f.session.choose('move', 1);
  assert.equal(f.session.state.timerRunning, false);
  f.session.undo();
  assert.equal(f.session.state.timerRunning, true);
  f.socket.receive(`>${room}\n|win|mepc36363636`);
  f.session.search();
  assert.equal(f.session.state.timerOn, false);
  assert.equal(f.session.state.foeTimerSeconds, null);
});
test('a silently ignored timer-off request remains on and allows retry', () => {
  const f = fixture();
  f.authenticate();
  f.battle();
  f.socket.receive(`>${room}\n|inactive|Battle timer is ON (requested by Opponent).`);
  f.session.toggleTimer();
  assert.equal(f.session.state.timerPending, true);
  [...f.timers.values()].at(-1)();
  assert.equal(f.session.state.timerPending, false);
  assert.equal(f.session.state.timerOn, true);
  f.session.toggleTimer();
  assert.equal(f.socket.sent.filter(value => value.endsWith('|/timer off')).length, 2);
});
test('search is gated on server-confirmed identity and blocks registered bots first', async () => {
  const f = fixture();
  await f.session.login();
  assert.throws(() => f.session.search());
  assert.equal(f.socket.sent[0], '|/trn mepc36363636,0,signed-assertion');
  f.authenticate();
  f.session.search();
  assert.deepEqual(f.socket.sent.slice(-3), ['|/noreply /blockbots', '|/utm null', '|/search gen9randombattle']);
});
// v1.102.0 (Martin, 2026-12-29: "How can we be sure it's working?"): the app keeps what Showdown's server itself says
// about registered bots, from the settings at the end of its |updateuser| line (getUpdateuserText in server/users.ts).
test("the server's own word on registered bots is read from the settings of its updateuser line", () => {
  const line = settings => `mepc36363636|1|1|${JSON.stringify(settings)}`;
  assert.equal(botsBlockedIn(line({blockChallenges: false, allowLadderBots: false, language: null})), true);
  assert.equal(botsBlockedIn(line({allowLadderBots: true})), false);
  // A line with no settings, with settings that do not say, or with broken settings tells nothing.
  assert.equal(botsBlockedIn('mepc36363636|1|1'), null);
  assert.equal(botsBlockedIn(line({blockPMs: true})), null);
  assert.equal(botsBlockedIn('mepc36363636|1|1|{not json'), null);
  // A status message with a bar in the settings does not cut them short.
  assert.equal(botsBlockedIn(line({statusNote: 'a|b', allowLadderBots: false})), true);
  const f = fixture();
  assert.equal(f.session.state.botsBlocked, null, 'nothing is known before the server has said');
  f.socket.receive(`|updateuser|${line({allowLadderBots: true})}`);
  assert.equal(f.session.state.botsBlocked, false);
  assert.equal(f.session.state.authenticated, true, 'the settings do not get in the way of the sign-in');
  // The app opts out on sign-in, and the server answers with the changed settings.
  assert.ok(f.socket.sent.includes('|/noreply /blockbots'));
  f.socket.receive(`|updateuser|${line({allowLadderBots: false})}`);
  assert.equal(f.session.state.botsBlocked, true);
  f.socket.receive('|updateuser|mepc36363636|1|1');
  assert.equal(f.session.state.botsBlocked, null, 'a later line with no settings is not taken for a yes');
});
// v1.102.0 (Martin, 2026-12-29: "move the bots option to the options section of the select menu", "Block them by
// default"): the Options view's switch decides which of Showdown's two commands the app sends.
test('the app opts out of bots by default, and opts in when the option is switched off', () => {
  const blocked = fixture();
  blocked.authenticate();
  assert.equal(blocked.socket.sent.filter(line => line.includes('bots')).join(), '|/noreply /blockbots');
  blocked.session.search();
  assert.deepEqual(blocked.socket.sent.slice(-3), ['|/noreply /blockbots', '|/utm null', '|/search gen9randombattle']);
  // Switched off before signing in: the sign-in and every search send /allowbots.
  const allowed = fixture();
  allowed.values.set('ps-mve-options', JSON.stringify({blockBots: false}));
  allowed.authenticate();
  assert.equal(allowed.socket.sent.filter(line => line.includes('bots')).join(), '|/noreply /allowbots');
  allowed.session.search();
  assert.deepEqual(allowed.socket.sent.slice(-3), ['|/noreply /allowbots', '|/utm null', '|/search gen9randombattle']);
  // The switch pressed while signed in tells the server at once.
  allowed.values.set('ps-mve-options', JSON.stringify({blockBots: true}));
  allowed.session.applyBotsOption();
  assert.equal(allowed.socket.sent.at(-1), '|/noreply /blockbots');
  // Signed out, the switch sends nothing: the next sign-in does.
  const signedOut = fixture();
  signedOut.session.applyBotsOption();
  assert.equal(signedOut.socket.sent.filter(line => line.includes('bots')).length, 0);
});
test('a name the server gives that is not the signed-in account does not unlock matchmaking', () => {
  const f = fixture();
  f.socket.receive('|updateuser|someoneelse|1|1');
  assert.throws(() => f.session.search());
});
test('the app plays as whichever account signs in, with no account set up beforehand (v1.88.0)', async () => {
  const f = fixture({
    username: '',
    auth: {hasToken: () => false, assertion: async () => ({assertion: 'signed-assertion', user: 'Someone Else'})},
  });
  assert.equal(f.session.state.user, '', 'nobody has signed in on this browser yet');
  f.socket.receive('|updateuser| Guest 12|0|1');
  f.socket.receive('|updateuser||1|1');
  assert.equal(f.session.state.authenticated, false, 'a guest or an empty name is nobody');
  await f.session.login(true);
  assert.equal(f.socket.sent[0], '|/trn Someone Else,0,signed-assertion');
  assert.equal(f.session.state.user, 'Someone Else');
  assert.equal(f.snapshots.at(-1).user, 'Someone Else', 'the views are told the account');
  f.socket.receive('|updateuser|mepc36363636|1|1');
  assert.equal(f.session.state.authenticated, false, 'another name than the one that signed in is not this account');
  f.socket.receive('|updateuser| Someone Else|1|1');
  assert.equal(f.session.state.authenticated, true);
  f.session.search();
  assert.equal(f.socket.sent.at(-1), '|/search gen9randombattle');
  // Its own battles, challenges and teams go by that account.
  f.socket.receive(pm(' Rival', ' Someone Else', '/challenge gen9randombattle|gen9randombattle|||'));
  assert.deepEqual(f.session.state.challengers, ['Rival']);
  f.session.forgetUser();
  assert.equal(f.session.state.user, '', 'clearing the saved sign-in leaves the app with no account');
});
test('a sign-in that names no account, or a name that could break the server line, signs nothing in', async () => {
  for (const user of ['', ' ', 'a|b', 'a,b', 'a\nb']) {
    const f = fixture({
      username: '',
      auth: {hasToken: () => false, assertion: async () => ({assertion: 'signed-assertion', user})},
    });
    await f.session.login(true);
    assert.deepEqual(f.socket.sent, [], JSON.stringify(user));
    assert.equal(f.session.state.user, '');
    assert.equal(f.session.state.notice, 'Showdown did not return a valid account name.');
  }
});
test('legal moves use current rqid; duplicate press cannot submit twice', () => {
  const f = fixture();
  f.authenticate();
  f.battle();
  f.session.choose('move', 1, true);
  assert.equal(f.socket.sent.at(-1), `${room}|/choose move 1 terastallize|1`);
  assert.throws(() => f.session.choose('move', 2));
});
test('forced switches, trapping, fainting, and revival restrict available choices', () => {
  const r = request();
  r.active[0].trapped = true;
  assert.equal(
    availableChoices(r).switches.some(p => p.enabled),
    false,
  );
  delete r.active;
  r.forceSwitch = [true];
  assert.equal(availableChoices(r).moves.length, 0);
  r.side.pokemon[1].condition = '0 fnt';
  assert.throws(() => choiceCommand(r, 'switch', 2));
  r.side.pokemon[0].reviving = true;
  assert.equal(choiceCommand(r, 'switch', 2), '/choose switch 2|1');
});
test('wait requests and disabled moves cannot be selected', () => {
  const r = request();
  r.active[0].moves[0].disabled = true;
  assert.throws(() => choiceCommand(r, 'move', 1));
  r.wait = true;
  assert.throws(() => choiceCommand(r, 'move', 2));
});
test('restored request + sentchoice is exposed atomically as pending', () => {
  const f = fixture();
  f.authenticate();
  const before = f.snapshots.length;
  f.battle('\n|sentchoice|move 2');
  assert.equal(f.snapshots.length, before + 1);
  assert.equal(f.snapshots.at(-1).pending, true);
  assert.throws(() => f.session.choose('move', 1));
});
test('the chosen move or switch is kept while the choice is pending, and read back after a reconnect', () => {
  const live = fixture();
  live.authenticate();
  live.battle();
  live.session.choose('move', 2);
  assert.deepEqual(live.session.state.chosen, {kind: 'move', index: 2});
  const chosenAfterReconnect = sentchoice => {
    const restored = fixture();
    restored.authenticate();
    restored.battle(`\n|sentchoice|${sentchoice}`);
    return restored.session.state.chosen;
  };
  assert.deepEqual(chosenAfterReconnect('move 2 terastallize'), {kind: 'move', index: 2});
  assert.deepEqual(chosenAfterReconnect('move thunderbolt'), {kind: 'move', id: 'thunderbolt'});
  assert.deepEqual(chosenAfterReconnect('switch 4'), {kind: 'switch', index: 4});
});
test('invalid choice unlocks a revised same-rqid request', () => {
  const f = fixture();
  f.authenticate();
  f.battle();
  f.session.choose('move', 1);
  const revised = request();
  revised.active[0].moves[0].disabled = true;
  f.socket.receive(`>${room}\n|error|[Unavailable choice] Move disabled\n|request|${JSON.stringify(revised)}`);
  assert.equal(f.session.state.pending, false);
  assert.throws(() => f.session.choose('move', 1));
  f.session.choose('move', 2);
});
test('reconnect authenticates and rejoins but never replays a submitted choice', () => {
  const f = fixture();
  f.authenticate();
  f.battle();
  f.session.choose('move', 1);
  f.session.connect();
  const second = f.sockets.at(-1);
  second.open();
  assert.equal(f.session.state.request, null);
  assert.equal(f.session.state.recovering, true);
  second.receive('|challstr|4|new-challenge');
  second.receive('|updateuser|mepc36363636|1|1');
  assert.deepEqual(second.sent, ['|/noreply /blockbots', `|/join ${room}`]);
  second.receive(`>${room}\n|init|battle\n|request|${JSON.stringify(request())}\n|sentchoice|move 1`);
  assert.equal(f.session.state.pending, true);
  assert.equal(
    second.sent.some(x => x.includes('/choose')),
    false,
  );
});
test('late assertion from an old connection is discarded', async () => {
  let resolve;
  const f = fixture({
    auth: {
      hasToken: () => false,
      assertion: () =>
        new Promise(r => {
          resolve = r;
        }),
    },
  });
  const signingIn = f.session.login();
  f.session.connect();
  f.sockets.at(-1).open();
  resolve({assertion: 'stale', user: 'mepc36363636'});
  await signingIn;
  assert.equal(f.sockets.at(-1).sent.length, 0);
});
test('disconnect locks inputs, and an unrelated room cannot alter the battle request', () => {
  const f = fixture();
  f.authenticate();
  f.battle();
  f.socket.receive('>battle-gen9randombattle-999\n|request|{"rqid":5}');
  assert.equal(f.session.state.request.rqid, 1);
  f.socket.close();
  assert.equal(f.session.state.request, null);
  assert.throws(() => f.session.choose('move', 1));
});
test('expired battle is forgotten without silently starting another match', () => {
  const f = fixture();
  f.authenticate();
  f.battle();
  f.socket.receive(`>${room}\n|noinit|nonexistent|Room unavailable`);
  assert.equal(f.session.state.room, '');
  assert.equal(f.values.has('ps-mve-room'), false);
  assert.equal(f.session.state.searching, false);
});
test('a finished battle is counted once as a win or a loss, and the own rating line feeds the peak Elo', () => {
  const f = fixture();
  f.authenticate();
  f.battle();
  f.socket.receive(`>${room}\n|win|Opponent`);
  f.socket.receive(`>${room}\n|win|Opponent`);
  f.socket.receive(
    `>${room}\n|raw|Opponent's rating: 1700 &rarr; <strong>1720</strong><br />(+20 for winning)\n|raw|mepc36363636's rating: 1432 &rarr; <strong>1412</strong><br />(-20 for losing)`,
  );
  const saved = JSON.parse(f.values.get('ps-mve-record'));
  assert.equal(saved.wins, 0);
  assert.equal(saved.losses, 1);
  assert.equal(saved.peak, 1432);
});
test('battle end allows an explicit next search and removes recovery marker', () => {
  const f = fixture();
  f.authenticate();
  f.battle();
  f.socket.receive(`>${room}\n|win|mepc36363636`);
  assert.equal(f.session.state.ended, true);
  assert.equal(f.values.has('ps-mve-room'), false);
  f.session.search();
  assert.equal(f.socket.sent.at(-1), '|/search gen9randombattle');
});
test('chat and raw HTML never enter the renderer', () => {
  for (const line of ['|c|somebody|hello', '|raw|<img src=x>', '|html|<script>', '|uhtml|x|y', '|users|x'])
    assert.equal(isBattleEvent(line), false);
  for (const line of ['|move|p1a: A|Tackle|p2a: B', '|-damage|p1a: A|50/100', '|win|A'])
    assert.equal(isBattleEvent(line), true);
});
// v1.72.0: a side's open team sheet is a packed team, read by Showdown's own client code. Without it the side panels
// of a VGC battle would never learn a sheet's moves, item, ability and nature.
test('an open team sheet enters the renderer', () => {
  assert.equal(isBattleEvent('|showteam|p2|Inteleon||FocusSash|Torrent|HydroPump,IceBeam|Timid||M|||50|'), true);
});
test('holding confirm only triggers once until released', () => {
  assert.deepEqual(risingEdges([false, true], [false, false]), [1]);
  assert.deepEqual(risingEdges([false, true], [false, true]), []);
});
test('undo uses a command separator, unlocks locally, and respects noCancel', () => {
  const f = fixture();
  f.authenticate();
  f.battle();
  f.session.choose('move', 1);
  f.session.undo();
  assert.equal(f.socket.sent.at(-1), `${room}|/undo |1`);
  assert.equal(f.session.state.pending, false);
  f.session.choose('move', 2);
  f.session.state.request.noCancel = true;
  const count = f.socket.sent.length;
  f.session.undo();
  assert.equal(f.socket.sent.length, count);
});

test('a remembered room that the server no longer lists gives way to the live battle', () => {
  // The client remembers an old battle. On login the server lists only a new one and sends its snapshot first.
  const f = fixture();
  f.session.state.room = 'battle-gen9randombattle-111';
  f.values.set('ps-mve-room', 'battle-gen9randombattle-111');
  f.session.connect();
  const socket = f.sockets.at(-1);
  socket.open();
  socket.receive('|challstr|4|challenge');
  socket.receive('|updateuser|mepc36363636|1|1');
  assert.equal(f.session.state.room, 'battle-gen9randombattle-111');
  socket.receive(`|updatesearch|${JSON.stringify({searching: [], games: {[room]: '[Gen 9] Random Battle'}})}`);
  assert.equal(f.session.state.room, room, 'switches to the battle the server says is live');
  assert.ok(socket.sent.some(value => value.endsWith(`/join ${room}`)));
  socket.receive(`>${room}\n|init|battle\n|request|${JSON.stringify(request())}`);
  assert.equal(f.session.state.recovering, false);
  assert.ok(f.session.state.request, 'the live battle request is accepted, not dropped as a foreign room');
});

test('a finished remembered battle still listed by the server does not block a newer live one', () => {
  const f = fixture();
  f.authenticate();
  f.battle();
  f.socket.receive(`>${room}\n|win|Opponent`);
  const next = 'battle-gen9randombattle-222';
  f.socket.receive(
    `|updatesearch|${JSON.stringify({searching: [], games: {[room]: '[Gen 9] Random Battle', [next]: '[Gen 9] Random Battle'}})}`,
  );
  assert.equal(f.session.state.room, next);
  assert.equal(f.session.state.ended, false);
});

test('a remembered battle the server lists no game for is forgotten, so Find Battle works', () => {
  const f = fixture();
  f.session.state.room = 'battle-gen9randombattle-111';
  f.session.connect();
  const socket = f.sockets.at(-1);
  socket.open();
  socket.receive('|challstr|4|challenge');
  socket.receive('|updateuser|mepc36363636|1|1');
  assert.equal(f.session.state.recovering, true);
  socket.receive(`|updatesearch|${JSON.stringify({searching: [], games: null})}`);
  assert.equal(f.session.state.room, '');
  assert.equal(f.session.state.recovering, false);
  f.session.search();
  assert.ok(socket.sent.some(value => value.endsWith('/search gen9randombattle')));
});

test('a side that Terastallized stays recorded for the battle, and a new battle starts clean', () => {
  const f = fixture();
  f.authenticate();
  f.battle();
  assert.deepEqual(f.session.state.teraSides, []);
  f.socket.receive(`>${room}\n|-terastallize|p2a: Landorus|Water`);
  assert.deepEqual(f.session.state.teraSides, ['p2']);
  f.socket.receive(`>${room}\n|-terastallize|p1a: Gengar|Ghost\n|faint|p1a: Gengar`);
  // The request after the faint no longer marks any Pokémon as Terastallized.
  f.socket.receive(`>${room}\n|request|${JSON.stringify(request())}`);
  assert.deepEqual(f.session.state.teraSides, ['p2', 'p1']);
  f.socket.receive(`>battle-gen9randombattle-67890\n|init|battle\n|request|${JSON.stringify(request())}`);
  assert.deepEqual(f.session.state.teraSides, [], 'the next battle has its Tera again');
});

const pm = (from, to, message) => `|pm|${from}|${to}|${message}`;
const challengeLine = 'gen9randombattle|gen9randombattle|||';
// v1.96.0: a Random Battle challenge carries the clock of the Options view as three of Showdown's custom rules.
const timerRules = seconds =>
  `@@@Timer Starting = ${seconds},Timer Max Per Turn = ${seconds},Timer Max First Turn = ${seconds}`;
test('a challenge is sent with no team, confirmed by the server, and saved to the recent users', () => {
  const f = fixture();
  assert.throws(() => f.session.challenge('Rival'), 'not before the login is confirmed');
  f.authenticate();
  assert.throws(() => f.session.challenge(' | '), /Type a user name/);
  f.session.challenge(' Rival,| ');
  assert.deepEqual(f.socket.sent.slice(-2), ['|/utm null', `|/challenge Rival, gen9randombattle${timerRules(150)}`]);
  assert.equal(f.session.state.challengeTo, 'Rival');
  assert.equal(f.session.state.challengeSent, false);
  assert.equal(
    f.values.has('ps-mve-recent-users'),
    false,
    'a name is saved only once the server confirms the challenge',
  );
  assert.throws(() => f.session.challenge('Someone else'), 'one challenge at a time');
  assert.throws(() => f.session.search(), 'no search while a challenge is waiting');
  f.socket.receive(pm(' mepc36363636', '+RIVAL@!', `/challenge ${challengeLine}`));
  assert.equal(f.session.state.challengeTo, 'RIVAL');
  assert.equal(f.session.state.challengeSent, true);
  assert.deepEqual(JSON.parse(f.values.get('ps-mve-recent-users')), ['RIVAL']);
  // Accepted: the server ends the challenge and opens the battle.
  f.socket.receive(pm(' mepc36363636', '+RIVAL', '/challenge'));
  assert.equal(f.session.state.challengeTo, '');
  assert.equal(f.session.state.challengeSent, false);
  assert.equal(f.session.state.challengeNotice, '');
});
test("a refused challenge shows the server's own words and saves no name", () => {
  const f = fixture();
  f.authenticate();
  f.session.challenge('Nobody');
  f.socket.receive("|popup|The user 'Nobody' was not found.");
  assert.equal(f.session.state.challengeTo, '');
  assert.equal(f.session.state.challengeNotice, "The user 'Nobody' was not found.");
  assert.equal(f.values.has('ps-mve-recent-users'), false);
  // A popup that answers nothing this app asked stays out of the challenge notice.
  f.socket.receive('|popup|Something unrelated');
  assert.equal(f.session.state.challengeNotice, "The user 'Nobody' was not found.");
  f.session.clearChallengeNotice();
  assert.equal(f.session.state.challengeNotice, '');
  f.session.challenge('Rival');
  f.socket.receive(pm(' mepc36363636', ' Rival', `/challenge ${challengeLine}`));
  f.socket.receive(
    pm(' Rival', ' mepc36363636', '/nonotify Rival rejected the challenge.') +
      '\n' +
      pm(' mepc36363636', ' Rival', '/challenge'),
  );
  assert.equal(f.session.state.challengeTo, '');
  assert.equal(f.session.state.challengeNotice, 'Rival rejected the challenge.');
  f.session.challenge('Rival');
  assert.equal(f.session.state.challengeNotice, '', 'a new challenge clears the last answer');
  f.socket.receive(pm(' mepc36363636', ' Rival', `/challenge ${challengeLine}`));
  f.socket.receive(
    pm(' mepc36363636', ' Rival', '/text Challenge cancelled because Rival disconnected.') +
      '\n' +
      pm(' mepc36363636', ' Rival', '/challenge'),
  );
  assert.equal(f.session.state.challengeNotice, 'Challenge cancelled because Rival disconnected.');
});
test('a sent challenge can be cancelled', () => {
  const f = fixture();
  f.authenticate();
  f.session.cancelChallenge();
  assert.equal(
    f.socket.sent.some(value => value.includes('/cancelchallenge')),
    false,
  );
  f.session.challenge('Rival');
  f.socket.receive(pm(' mepc36363636', ' Rival', `/challenge ${challengeLine}`));
  f.session.cancelChallenge();
  assert.equal(f.socket.sent.at(-1), '|/cancelchallenge Rival');
  assert.equal(f.session.state.challengeTo, '');
  f.socket.receive(
    pm(' mepc36363636', ' Rival', '/log mepc36363636 cancelled the challenge.') +
      '\n' +
      pm(' mepc36363636', ' Rival', '/challenge'),
  );
  assert.equal(f.session.state.challengeNotice, '');
});
test('incoming challenges queue up, and each is accepted or rejected by name', () => {
  const f = fixture();
  f.authenticate();
  f.socket.receive(pm(' Friend', ' mepc36363636', `/challenge ${challengeLine}`));
  f.socket.receive(pm(' Friend', ' mepc36363636', `/challenge ${challengeLine}`));
  f.socket.receive(pm('%Other One', ' mepc36363636', `/challenge ${challengeLine}`));
  f.socket.receive(pm(' Doubles Fan', ' mepc36363636', '/challenge gen9doublesou|gen9doublesou|||'));
  f.socket.receive(pm(' Stranger', ' Somebody', `/challenge ${challengeLine}`));
  assert.deepEqual(
    f.session.state.challengers,
    ['Friend', 'Other One'],
    'only Gen 9 Random Battle challenges to this account, once each',
  );
  f.session.rejectChallenge('friend');
  assert.equal(f.socket.sent.at(-1), '|/reject Friend');
  assert.deepEqual(f.session.state.challengers, ['Other One']);
  assert.throws(() => f.session.acceptChallenge('Friend'), 'a challenge that is gone cannot be accepted');
  f.session.search();
  f.session.acceptChallenge('Other One');
  assert.deepEqual(
    f.socket.sent.slice(-3),
    ['|/cancelsearch', '|/utm null', '|/accept Other One'],
    'accepting cancels the running search first',
  );
  assert.deepEqual(f.session.state.challengers, []);
  assert.equal(f.session.state.searching, false);
  assert.deepEqual(JSON.parse(f.values.get('ps-mve-recent-users')), ['Other One']);
  // The challenger cancelled first: the server says so in a popup.
  f.socket.receive('|popup|otherone is not challenging you. Maybe they cancelled before you accepted?');
  assert.equal(
    f.session.state.challengeNotice,
    'otherone is not challenging you. Maybe they cancelled before you accepted?',
  );
});
test('accepting a challenge cancels the challenge this account sent', () => {
  const f = fixture();
  f.authenticate();
  f.session.challenge('Rival');
  f.socket.receive(pm(' mepc36363636', ' Rival', `/challenge ${challengeLine}`));
  f.socket.receive(pm(' Friend', ' mepc36363636', `/challenge ${challengeLine}`));
  f.session.acceptChallenge('Friend');
  assert.deepEqual(f.socket.sent.slice(-3), ['|/cancelchallenge Rival', '|/utm null', '|/accept Friend']);
  assert.equal(f.session.state.challengeTo, '');
});
test('a challenger who cancels leaves the list', () => {
  const f = fixture();
  f.authenticate();
  f.socket.receive(pm(' Friend', ' mepc36363636', `/challenge ${challengeLine}`));
  f.socket.receive(
    pm(' Friend', ' mepc36363636', '/log Friend cancelled the challenge.') +
      '\n' +
      pm(' Friend', ' mepc36363636', '/challenge'),
  );
  assert.deepEqual(f.session.state.challengers, []);
});
test('accepting a challenge during a battle forfeits that battle only once the new battle has started', () => {
  const f = fixture();
  f.authenticate();
  f.battle();
  f.socket.receive(pm(' Friend', ' mepc36363636', `/challenge ${challengeLine}`));
  assert.deepEqual(f.session.state.challengers, ['Friend'], 'the challenge is known during the battle');
  assert.throws(() => f.session.challenge('Rival'), 'no challenge can be sent during a battle');
  f.session.acceptChallenge('Friend');
  assert.deepEqual(f.socket.sent.slice(-2), ['|/utm null', '|/accept Friend']);
  assert.equal(
    f.socket.sent.some(value => value.endsWith('|/forfeit')),
    false,
    'nothing is forfeited until the server starts the new battle',
  );
  assert.equal(f.session.state.room, room);
  // The server lists both games, then opens the new room.
  const friendly = 'battle-gen9randombattle-777';
  f.socket.receive(`|updatesearch|${JSON.stringify({searching: [], games: {[room]: 'a', [friendly]: 'b'}})}`);
  assert.equal(f.session.state.room, room, 'the game list alone does not leave the running battle');
  f.battle('', {rated: false, id: friendly});
  assert.deepEqual(f.socket.sent.slice(-2), [`${room}|/forfeit`, `${room}|/leave`]);
  assert.equal(f.session.state.room, friendly);
  assert.equal(f.session.state.ended, false);
  const saved = JSON.parse(f.values.get('ps-mve-record'));
  assert.equal(saved.losses, 1, 'the forfeited ladder battle is a loss');
  assert.equal(saved.wins, 0);
  // The old room's own result line arrives late and changes nothing.
  f.socket.receive(`>${room}\n|win|Opponent`);
  assert.equal(f.session.state.ended, false);
  assert.equal(JSON.parse(f.values.get('ps-mve-record')).losses, 1);
});
test('a refused accept during a battle forfeits nothing, even if another battle opens later', () => {
  const f = fixture();
  f.authenticate();
  f.battle();
  f.socket.receive(pm(' Friend', ' mepc36363636', `/challenge ${challengeLine}`));
  f.session.acceptChallenge('Friend');
  f.socket.receive('|popup|friend is not challenging you. Maybe they cancelled before you accepted?');
  assert.equal(
    f.session.state.challengeNotice,
    'friend is not challenging you. Maybe they cancelled before you accepted?',
  );
  f.socket.receive(`|updatesearch|${JSON.stringify({searching: [], games: {[room]: 'a'}})}`);
  f.battle('', {rated: false, id: 'battle-gen9randombattle-777'});
  assert.equal(
    f.socket.sent.some(value => value.endsWith('|/forfeit')),
    false,
  );
  assert.equal(f.session.state.room, room, 'the running battle is kept');
  assert.equal(f.values.has('ps-mve-record'), false);
});
test('accepting right as the running battle ends forfeits nothing and counts its real result', () => {
  const f = fixture();
  f.authenticate();
  f.battle();
  f.socket.receive(pm(' Friend', ' mepc36363636', `/challenge ${challengeLine}`));
  f.session.acceptChallenge('Friend');
  f.socket.receive(`>${room}\n|win|mepc36363636`);
  f.battle('', {rated: false, id: 'battle-gen9randombattle-777'});
  assert.equal(
    f.socket.sent.some(value => value.endsWith('|/forfeit')),
    false,
  );
  assert.ok(f.socket.sent.includes(`${room}|/leave`));
  const saved = JSON.parse(f.values.get('ps-mve-record'));
  assert.equal(saved.wins, 1);
  assert.equal(saved.losses, 0);
});
test('a challenge is accepted between battles with no forfeit', () => {
  const f = fixture();
  f.authenticate();
  f.battle();
  f.socket.receive(`>${room}\n|win|Opponent`);
  f.socket.receive(pm(' Friend', ' mepc36363636', `/challenge ${challengeLine}`));
  f.session.acceptChallenge('Friend');
  assert.equal(f.socket.sent.at(-1), '|/accept Friend');
  f.battle('', {rated: false, id: 'battle-gen9randombattle-777'});
  assert.equal(
    f.socket.sent.some(value => value.endsWith('|/forfeit')),
    false,
  );
});
test('a disconnect forgets the challenges; the server sends the open ones again after the login', () => {
  const f = fixture();
  f.authenticate();
  f.session.challenge('Rival');
  f.socket.receive(pm(' mepc36363636', ' Rival', `/challenge ${challengeLine}`));
  f.socket.receive(pm(' Friend', ' mepc36363636', `/challenge ${challengeLine}`));
  f.socket.close();
  assert.equal(f.session.state.challengeTo, '');
  assert.deepEqual(f.session.state.challengers, []);
});
test("a battle from a challenge leaves the finished battle's room and stays out of the wins and losses", () => {
  const f = fixture();
  f.authenticate();
  f.battle();
  f.socket.receive(`>${room}\n|win|mepc36363636`);
  assert.equal(JSON.parse(f.values.get('ps-mve-record')).wins, 1);
  const friendly = 'battle-gen9randombattle-777';
  f.battle('', {rated: false, id: friendly});
  assert.ok(f.socket.sent.includes(`${room}|/leave`));
  assert.equal(f.session.state.room, friendly);
  f.socket.receive(`>${friendly}\n|win|Opponent`);
  const saved = JSON.parse(f.values.get('ps-mve-record'));
  assert.equal(saved.wins, 1);
  assert.equal(saved.losses, 0);
  assert.deepEqual(saved.recent, ['W']);
});
test("the two players' chat is kept as plain text with its turn; everything else in the room is not chat", () => {
  const f = fixture();
  f.authenticate();
  f.battle();
  f.socket.receive(
    `>${room}\n|c|☆Opponent|glhf\n|turn|3\n|c:|1700000000|☆mepc36363636|you too | <b>really</b>\n|c|+Spectator|hi all\n|c|☆Opponent|/me waves\n|c|☆Opponent|//not a command\n|c|~|/log something\n|raw|<b>x</b>`,
  );
  assert.deepEqual(f.session.state.chat, [
    {turn: 0, name: 'Opponent', text: 'glhf', own: false},
    {turn: 3, name: 'mepc36363636', text: 'you too | <b>really</b>', own: true},
    {turn: 3, name: 'Opponent', text: '/not a command', own: false},
  ]);
  // A reconnect repeats the room's log from the start, so the chat is read again and not doubled.
  f.battle('\n|c|☆Opponent|glhf');
  assert.deepEqual(f.session.state.chat, [{turn: 0, name: 'Opponent', text: 'glhf', own: false}]);
});
test('the chat gets a line when the other player leaves the room, and for nobody else', () => {
  const f = fixture();
  f.authenticate();
  f.battle();
  const players = f.session.players;
  assert.ok(players.includes('opponent'), `the fixture's battle names the other player Opponent: ${players}`);
  // A spectator leaves, you leave in another tab, and the other player joins: none of these is a line.
  f.socket.receive(`>${room}\n|turn|4\n|l|+Spectator\n|l|☆mepc36363636\n|j|☆Opponent`);
  assert.deepEqual(f.session.state.chat, []);
  // The other player leaves, written in each of the three ways the server has, with a status after the name once.
  f.socket.receive(`>${room}\n|l|☆opponent@!`);
  assert.deepEqual(f.session.state.chat, [{turn: 4, name: 'Opponent', text: 'left the room.', own: false, left: true}]);
  f.socket.receive(`>${room}\n|turn|5\n|L|☆Opponent\n|leave|☆Opponent`);
  assert.deepEqual(
    f.session.state.chat.map(message => `${message.turn} ${message.name} ${message.text}`),
    ['4 Opponent left the room.', '5 Opponent left the room.', '5 Opponent left the room.'],
  );
});
test("a chat message goes to the battle's room as typed, and never as a command", () => {
  const f = fixture();
  f.authenticate();
  assert.equal(f.session.canChat(), false);
  assert.throws(() => f.session.chat('hello'), /Chat needs a battle/);
  f.battle();
  f.socket.sent.length = 0;
  assert.equal(f.session.canChat(), true);
  assert.equal(f.session.chat('  good   luck | have fun\n'), true);
  assert.deepEqual(f.socket.sent, [`${room}|good luck | have fun`]);
  // Nothing is sent for an empty message, and nothing that the server would read as a command.
  assert.equal(f.session.chat('   '), false);
  for (const command of ['/forfeit', ' /leave', '!dt pikachu', '//not a command'])
    assert.throws(() => f.session.chat(command), /cannot start with "\/" or "!"/);
  assert.throws(() => f.session.chat('x'.repeat(301)), /300 characters at most/);
  assert.equal(f.session.chat('x'.repeat(300)), true);
  assert.equal(f.socket.sent.length, 2);
  // Chat still works after the battle has ended, while the room is open.
  f.socket.receive(`>${room}\n|win|Opponent`);
  assert.equal(f.session.chat('gg'), true);
  assert.equal(f.socket.sent.at(-1), `${room}|gg`);
});
test("the server's reason for not posting a chat message is kept as plain text, and a posted message clears it", () => {
  const f = fixture();
  f.authenticate();
  f.battle();
  // An |error| line with no chat message waiting is not about the chat.
  f.socket.receive(`>${room}\n|error|The timer can't be turned off.`);
  assert.equal(f.session.state.chatNotice, '');
  f.session.chat('hello');
  f.socket.receive(`>${room}\n|error|You are muted and cannot talk in this room.`);
  assert.equal(f.session.state.chatNotice, 'You are muted and cannot talk in this room.');
  // The next message clears the reason as it is sent; an error about a choice is not a reason.
  f.session.chat('hello again');
  assert.equal(f.session.state.chatNotice, '');
  f.socket.receive(`>${room}\n|error|[Invalid choice] Can't move: You need a switch response`);
  assert.equal(f.session.state.chatNotice, '');
  f.socket.receive(
    `>${room}\n|raw|<strong class="message-throttle-notice">Your message was not sent because you've been typing too quickly.</strong>`,
  );
  assert.equal(f.session.state.chatNotice, "Your message was not sent because you've been typing too quickly.");
  f.session.chat('third');
  f.socket.receive(
    `>${room}\n|html|<div class="message-error">You must be registered to chat in temporary rooms (like battles).</div>You may register in the <button name="openOptions"><i class="fa fa-cog"></i> Options</button> menu.`,
  );
  assert.equal(f.session.state.chatNotice, 'You must be registered to chat in temporary rooms (like battles).');
  f.session.chat('fourth');
  f.socket.receive("|popup|You can't send a message to this room without being in it.");
  assert.equal(f.session.state.chatNotice, "You can't send a message to this room without being in it.");
  // HTML that is not a refusal is never read, and neither is one that arrives with no message waiting.
  f.socket.receive(`>${room}\n|raw|<strong class="message-throttle-notice">late</strong>\n|html|<b>x</b>`);
  assert.equal(f.session.state.chatNotice, "You can't send a message to this room without being in it.");
  // The server posts the message back: nothing was refused.
  f.session.chat('fifth');
  f.socket.receive(`>${room}\n|error|You can't send the same message again so soon.`);
  f.session.chat('sixth');
  f.socket.receive(`>${room}\n|c|☆mepc36363636|sixth`);
  assert.equal(f.session.state.chatNotice, '');
  assert.deepEqual(f.session.state.chat.at(-1), {turn: 0, name: 'mepc36363636', text: 'sixth', own: true});
});

// VGC doubles. The messages are the ones a Showdown server sent on 2026-11-29.
const vgcRoom = 'battle-gen9championsvgc2026regmc-2472123';
const FORMATS =
  '|formats|,1|S/V Singles|[Gen 9] Random Battle,4f|,1|Champions|[Gen 9 Champions] VGC 2026 Reg M-C,5e|[Gen 9 Champions] VGC 2026 Reg M-C (Bo3),1e|[Gen 9 Champions] VGC 2026 Reg M-B,5c';
const teamPage = id =>
  `>view-team-${id}\n|init|html\n|title|[Team] ${id}\n|pagehtml|<div class="ladder pad"><strong>round-team (Private)</strong><br /><small>Format: [Gen 9 Champions] VGC 2026 Reg M-C</small><br /><hr /><psicon pokemon="Greninja" /> <br />Greninja @ Focus Sash <psicon item="Focus Sash" />  <br />Ability: Protean  <br />- Round  <br /></div>`;
test('a random battle search is sent exactly as before', () => {
  const f = fixture();
  f.authenticate();
  f.socket.sent.length = 0;
  f.session.search();
  assert.deepEqual(f.socket.sent, ['|/noreply /blockbots', '|/utm null', '|/search gen9randombattle']);
});
test("the VGC format comes from the server's list of formats", () => {
  const f = fixture();
  f.authenticate();
  assert.equal(f.session.state.vgc, null);
  f.socket.receive(FORMATS);
  assert.deepEqual(f.session.state.vgc, {id: 'gen9championsvgc2026regmc', name: '[Gen 9 Champions] VGC 2026 Reg M-C'});
});
test("a VGC search reads the chosen team from the account, packs it, and searches the server's VGC format", () => {
  const packed = [];
  const f = fixture({
    packTeam: text => {
      packed.push(text);
      return 'Greninja||focussash|protean|round|||||||';
    },
  });
  f.authenticate();
  f.socket.receive(FORMATS);
  f.socket.sent.length = 0;
  f.session.searchVgc(1931733);
  assert.deepEqual(f.socket.sent, ['|/join view-team-1931733']);
  assert.equal(f.session.state.searching, true);
  f.socket.receive('|updatesearch|{"searching":[],"games":null}');
  assert.equal(f.session.state.searching, true, 'the search still counts as running while the team is being read');
  f.socket.receive(teamPage(1931733));
  assert.deepEqual(packed, ['Greninja @ Focus Sash\nAbility: Protean\n- Round']);
  assert.deepEqual(f.socket.sent.slice(1), [
    '|/noreply /blockbots',
    '|/utm Greninja||focussash|protean|round|||||||',
    '|/search gen9championsvgc2026regmc',
  ]);
  f.socket.receive('|updatesearch|{"searching":["gen9championsvgc2026regmc"],"games":null}');
  assert.equal(f.session.state.searching, true);
  assert.equal(f.session.state.teamProblems, null);
});
// v1.72.0: the side panels of a VGC battle show your Pokémon's nature, which the server's request never tells.
test('the natures of the team sent for a VGC battle are kept in this browser', () => {
  const f = fixture({packTeam: () => 'packed'});
  f.authenticate();
  f.socket.receive(FORMATS);
  f.session.searchVgc(7);
  assert.equal(f.values.has('ps-mve-vgc-natures'), false, 'nothing is kept before the team has been read');
  f.socket.receive(teamPage(7).replace('<br />- Round', '<br />Timid Nature  <br />- Round'));
  assert.equal(f.values.get('ps-mve-vgc-natures'), JSON.stringify([['Greninja', 'Timid']]));
});
test("a team the server rejects ends the search and keeps the server's reasons", () => {
  const f = fixture({packTeam: () => 'packed'});
  f.authenticate();
  f.socket.receive(FORMATS);
  f.session.searchVgc(5);
  f.socket.receive(teamPage(5));
  f.socket.receive(
    '|popup|Your team was rejected for the following reasons:||||- You must bring at least 6 Pokémon (your team has 1).||- Greninja has more than 32 Stat Points in HP.',
  );
  assert.equal(f.session.state.searching, false);
  assert.deepEqual(f.session.state.teamProblems, [
    'You must bring at least 6 Pokémon (your team has 1).',
    'Greninja has more than 32 Stat Points in HP.',
  ]);
  f.session.clearTeamProblems();
  assert.equal(f.session.state.teamProblems, null);
});
test('a team that cannot be read, a missing format and a missing team each stop the VGC search with a reason', () => {
  const f = fixture({packTeam: () => ''});
  f.authenticate();
  assert.throws(() => f.session.searchVgc(5), /VGC format/);
  f.socket.receive(FORMATS);
  assert.throws(() => f.session.searchVgc(undefined), /Choose a team/);
  f.session.searchVgc(5);
  f.socket.receive(
    '>view-team-5\n|init|html\n|pagehtml|<div class="pad"><p class="message-error">No team with the ID 5 was found.</p></div>',
  );
  assert.equal(f.session.state.searching, false);
  assert.deepEqual(f.session.state.teamProblems, ['No team with the ID 5 was found.']);
  assert.ok(!f.socket.sent.some(line => line.startsWith('|/search')));
  f.session.searchVgc(5);
  f.session.cancelSearch();
  f.socket.receive(teamPage(5));
  assert.ok(
    !f.socket.sent.some(line => line.startsWith('|/search')),
    'a cancelled search does not start when its team arrives',
  );
});
test("the account's teams are listed from the server's page", () => {
  const f = fixture();
  f.authenticate();
  f.session.loadTeams();
  assert.equal(f.socket.sent.at(-1), '|/join view-teams-all-mepc36363636-200');
  assert.equal(f.session.state.teamsStatus, 'loading');
  f.socket.receive(
    `>view-teams-all-mepc36363636-200\n|init|html\n|pagehtml|<div class="ladder pad"><h2>mepc36363636's last 30 teams</h2><hr /><strong>round-team (Private)</strong><br /><small>Format: [Gen 9 Champions] VGC 2026 Reg M-B</small><br /><a class="subtle" href="/view-team-1931733-abcdefghij0123456789">x</a><hr />`,
  );
  assert.deepEqual(f.session.state.teams, [
    {
      id: 1931733,
      title: 'round-team',
      format: 'gen9championsvgc2026regmb',
      formatName: '[Gen 9 Champions] VGC 2026 Reg M-B',
      pokemon: [],
    },
  ]);
  assert.equal(f.session.state.teamsStatus, 'ready');
  f.session.loadTeams();
  f.socket.receive(
    '>view-teams-all-mepc36363636-200\n|init|html\n|pagehtml|<div class="pad"><p class="message-error">The teams database is currently disabled.</p></div>',
  );
  assert.equal(f.session.state.teamsStatus, 'The teams database is currently disabled.');
  assert.equal(f.session.state.teams.length, 1, 'the last list read is kept');
});
// v1.72.0 (Martin, 2026-12-21): the Start menu's Sheets button says what the app answers. "Sheets: Open" keeps 'open'
// under ps-mve-vgc-sheets, and the app then accepts, once per battle. Anything else declines, as before.
test('open team sheets are accepted once when the Sheets button says Open, and declined when it says Closed', () => {
  const question = room =>
    `>${room}\n|init|battle\n|player|p1|mepc36363636|1|\n|player|p2|Opponent|2|\n|teampreview|4\n|uhtml|otsrequest|<button name="send" value="/acceptopenteamsheets">Accept</button><button name="send" value="/rejectopenteamsheets">Deny</button>`;
  const open = fixture();
  open.authenticate();
  open.values.set('ps-mve-vgc-sheets', 'open');
  open.socket.sent.length = 0;
  open.socket.receive(question(vgcRoom));
  assert.deepEqual(open.socket.sent, [`${vgcRoom}|/acceptopenteamsheets`]);
  open.socket.receive(`>${vgcRoom}\n|uhtml|otsrequest|<button name="send" value="/rejectopenteamsheets">Deny</button>`);
  assert.equal(open.socket.sent.length, 1, 'the same battle is not answered twice');
  const closed = fixture();
  closed.authenticate();
  closed.values.set('ps-mve-vgc-sheets', 'closed');
  closed.socket.sent.length = 0;
  closed.socket.receive(question(vgcRoom));
  assert.deepEqual(closed.socket.sent, [`${vgcRoom}|/rejectopenteamsheets`]);
});
test('a VGC battle is joined, its choices are sent as whole lines, and open team sheets are declined once', () => {
  const f = fixture();
  f.authenticate();
  f.socket.sent.length = 0;
  const preview = {teamPreview: true, maxChosenTeamSize: 4, rqid: 2, side: {id: 'p1', pokemon: []}};
  f.socket.receive(
    `>${vgcRoom}\n|init|battle\n|player|p1|mepc36363636|1|\n|player|p2|Opponent|2|\n|rated|Rated battle\n|teampreview|4\n|uhtml|otsrequest|<button name="send" value="/acceptopenteamsheets">Accept</button><button name="send" value="/rejectopenteamsheets">Deny</button>\n|request|${JSON.stringify(preview)}`,
  );
  assert.equal(f.session.state.room, vgcRoom);
  assert.deepEqual(f.socket.sent, [`${vgcRoom}|/rejectopenteamsheets`]);
  f.socket.receive(`>${vgcRoom}\n|uhtml|otsrequest|<button name="send" value="/rejectopenteamsheets">Deny</button>`);
  assert.equal(f.socket.sent.length, 1, 'the same battle is not answered twice');
  f.session.chooseLine('team 3152');
  assert.equal(f.socket.sent.at(-1), `${vgcRoom}|/choose team 3152|2`);
  assert.equal(f.session.state.pending, true);
  assert.equal(f.session.state.sent, 'team 3152');
  assert.throws(() => f.session.chooseLine('team 1234'), /Wait for the current battle request/);
  f.socket.receive(
    `>${vgcRoom}\n|request|${JSON.stringify({rqid: 4, active: [{moves: []}, {moves: []}], side: {id: 'p1', pokemon: []}})}`,
  );
  assert.equal(f.session.state.pending, false);
  assert.equal(f.session.state.sent, '');
  assert.throws(() => f.session.chooseLine('move 1|9'), /cannot be sent/);
  f.session.chooseLine('move 2 2, move 1 1 mega');
  assert.equal(f.socket.sent.at(-1), `${vgcRoom}|/choose move 2 2, move 1 1 mega|4`);
  f.socket.receive(`>${vgcRoom}\n|sentchoice|move 2 2, move 1 1 mega`);
  assert.equal(f.session.state.sent, 'move 2 2, move 1 1 mega');
});
test('a VGC ladder battle stays out of the Gen 9 Random Battle wins and losses', () => {
  const f = fixture();
  f.authenticate();
  f.socket.receive(
    `>${vgcRoom}\n|init|battle\n|player|p1|mepc36363636|1|\n|player|p2|Opponent|2|\n|rated|Rated battle\n|win|mepc36363636`,
  );
  assert.equal(f.session.state.ended, true);
  assert.equal(f.values.get('ps-mve-record'), undefined);
  f.battle('\n|win|mepc36363636', {id: 'battle-gen9randombattle-777'});
  assert.ok(f.values.get('ps-mve-record'), 'a random ladder battle is still counted');
});

const VGC = 'gen9championsvgc2026regmc';
const withTeam = f => f.values.set('ps-mve-vgc-team', JSON.stringify({id: 7, title: 'round-team'}));
test('a VGC challenge reads the team from the account, sends it, and then challenges in the VGC format', () => {
  const f = fixture({packTeam: () => 'packed'});
  f.authenticate();
  f.socket.receive(FORMATS);
  assert.throws(() => f.session.challenge('Rival', true), /Pick a team/);
  withTeam(f);
  f.socket.sent.length = 0;
  f.session.challenge('Rival', true);
  assert.deepEqual(f.socket.sent, ['|/join view-team-7']);
  assert.equal(f.session.state.challengeTo, 'Rival');
  f.socket.receive(teamPage(7));
  assert.deepEqual(f.socket.sent.slice(1), ['|/utm packed', `|/challenge Rival, ${VGC}`]);
  f.socket.receive('|popup|Your team was rejected for the following reasons:||||- Greninja is banned.');
  assert.equal(f.session.state.challengeTo, '');
  assert.deepEqual(f.session.state.teamProblems, ['Greninja is banned.']);
  assert.equal(f.session.state.challengeNotice, '');
});
test('a VGC challenge cancelled before its team arrives is never sent', () => {
  const f = fixture({packTeam: () => 'packed'});
  f.authenticate();
  f.socket.receive(FORMATS);
  withTeam(f);
  f.session.challenge('Rival', true);
  f.session.cancelChallenge();
  f.socket.receive(teamPage(7));
  assert.ok(!f.socket.sent.some(line => line.startsWith('|/challenge') || line.startsWith('|/cancelchallenge')));
  assert.equal(f.session.state.challengeTo, '');
});
test('a random battle challenge is unchanged by the VGC format and team', () => {
  const f = fixture({packTeam: () => 'packed'});
  f.authenticate();
  f.socket.receive(FORMATS);
  withTeam(f);
  f.socket.sent.length = 0;
  f.session.challenge('Rival');
  assert.deepEqual(f.socket.sent, ['|/utm null', `|/challenge Rival, gen9randombattle${timerRules(150)}`]);
});
// v1.96.0 (Martin, 2026-12-28: "lets set a default. lets mk it 150 seconds default. Allow us yp change that default in
// the options section of the select menu"). Showdown gives a challenge 300 seconds; the ladder has 150.
test('a Random Battle challenge carries the clock typed in the Options view, and the server confirms it with its rules', () => {
  const f = fixture();
  f.authenticate();
  f.values.set('ps-mve-options', JSON.stringify({challengeTimer: 90}));
  f.session.challenge('Rival');
  assert.equal(f.socket.sent.at(-1), `|/challenge Rival, gen9randombattle${timerRules(90)}`);
  // The server writes the challenge back with its rules. It is this account's own challenge, confirmed.
  const withRules = `gen9randombattle${timerRules(90)}`;
  f.socket.receive(pm(' mepc36363636', ' Rival', `/challenge ${withRules}|${withRules}|||`));
  assert.equal(f.session.state.challengeSent, true);
  assert.deepEqual(f.session.state.challengers, []);
  // A saved number this version would not save reads as 150.
  f.socket.receive(pm(' mepc36363636', ' Rival', '/challenge'));
  f.values.set('ps-mve-options', JSON.stringify({challengeTimer: 5}));
  f.session.challenge('Rival');
  assert.equal(f.socket.sent.at(-1), `|/challenge Rival, gen9randombattle${timerRules(150)}`);
});
test('a Random Battle challenge that carries only timer rules waits for an answer; any other custom rule is declined', () => {
  const declined = [];
  const f = fixture({onDeclined: told => declined.push(told)});
  f.authenticate();
  f.socket.sent.length = 0;
  const withRules = `gen9randombattle${timerRules(150)}`;
  f.socket.receive(pm(' Rival', ' mepc36363636', `/challenge ${withRules}|${withRules}|||`));
  assert.deepEqual(f.session.state.challengers, ['Rival']);
  assert.deepEqual(f.socket.sent, [], 'nothing is declined');
  // It is accepted as the Random Battle it is: with no team.
  f.session.acceptChallenge('Rival');
  assert.deepEqual(f.socket.sent, ['|/utm null', '|/accept Rival']);
  // Other rules of the clock count too, however they are spelled.
  f.socket.sent.length = 0;
  const other = 'gen9randombattle@@@Timer Grace=30, Timer Add Per Turn = 5,!Timer Accelerate,DC Timer Bank';
  f.socket.receive(pm(' Slow', ' mepc36363636', `/challenge ${other}|${other}|||`));
  assert.deepEqual(f.session.state.challengers, ['Slow']);
  // A rule that changes the game is a format the app does not play.
  const changed = 'gen9randombattle@@@Timer Starting = 150,Dynamax Clause';
  f.socket.receive(pm(' Odd', ' mepc36363636', `/challenge ${changed}|${changed}|||`));
  assert.deepEqual(f.session.state.challengers, ['Slow']);
  assert.equal(f.socket.sent.at(-1), '|/reject Odd');
  assert.deepEqual(declined, [
    {user: 'Odd', format: 'gen9randombattletimerstarting150dynamaxclause', formatName: changed, reason: 'format'},
  ]);
  // Timer rules do not make another format one the app plays.
  const ou = 'gen9ou@@@Timer Starting = 150';
  f.socket.receive(pm(' Ou', ' mepc36363636', `/challenge ${ou}|${ou}|||`));
  assert.equal(f.socket.sent.at(-1), '|/reject Ou');
  assert.equal(declined.length, 2);
});
test('an incoming VGC challenge shows only for the current regulation and only with a team picked', () => {
  const declined = [];
  const f = fixture({packTeam: () => 'packed', onDeclined: told => declined.push(told)});
  f.authenticate();
  f.socket.receive(FORMATS);
  f.socket.sent.length = 0;
  f.socket.receive(pm(' Rival', ' mepc36363636', `/challenge ${VGC}|${VGC}|||`));
  assert.deepEqual(f.session.state.challengers, [], 'no team is picked, so there is nothing to answer with');
  assert.deepEqual(f.socket.sent, ['|/reject Rival'], 'so the challenge is declined at once');
  assert.deepEqual(declined, [
    {user: 'Rival', format: VGC, formatName: '[Gen 9 Champions] VGC 2026 Reg M-C', reason: 'team'},
  ]);
  withTeam(f);
  f.socket.receive(
    pm(' Old Reg', ' mepc36363636', '/challenge gen9championsvgc2026regmb|gen9championsvgc2026regmb|||'),
  );
  assert.equal(f.socket.sent.at(-1), '|/reject Old Reg', 'an older regulation is declined, team or not');
  assert.deepEqual(declined.at(-1), {
    user: 'Old Reg',
    format: 'gen9championsvgc2026regmb',
    formatName: '[Gen 9 Champions] VGC 2026 Reg M-B',
    reason: 'format',
  });
  f.socket.sent.length = 0;
  f.socket.receive(pm(' Rival', ' mepc36363636', `/challenge ${VGC}|${VGC}|||`));
  assert.deepEqual(f.session.state.challengers, ['Rival']);
  assert.equal(f.session.state.challengeFormats.rival, VGC);
  assert.deepEqual(f.socket.sent, [], 'a challenge the app can accept waits for his answer');
  assert.equal(declined.length, 2);
});
test('a challenge in a format the app does not play is declined at once and reported', () => {
  const declined = [];
  const f = fixture({onDeclined: told => declined.push(told)});
  f.authenticate();
  f.socket.receive(FORMATS.replace('|,1|Champions', '|[Gen 9] OU,e|,1|Champions'));
  f.socket.sent.length = 0;
  f.socket.receive(pm('+Rival', ' mepc36363636', '/challenge gen9ou|gen9ou|||'));
  assert.deepEqual(f.socket.sent, ['|/reject Rival']);
  assert.deepEqual(declined, [{user: 'Rival', format: 'gen9ou', formatName: '[Gen 9] OU', reason: 'format'}]);
  assert.deepEqual(f.session.state.challengers, []);
  // A format the server's list does not name keeps the id the challenge came with.
  f.socket.receive(pm(' Rival', ' mepc36363636', '/challenge gen1ubers|gen1ubers|||'));
  assert.equal(declined.at(-1).formatName, 'gen1ubers');
  // Every such challenge is declined, also the same one again.
  f.socket.receive(pm(' Rival', ' mepc36363636', '/challenge gen9ou|gen9ou|||'));
  assert.deepEqual(f.socket.sent, ['|/reject Rival', '|/reject Rival', '|/reject Rival']);
  // A random battle challenge still waits for his answer.
  f.socket.receive(pm(' Rival', ' mepc36363636', `/challenge ${challengeLine}`));
  assert.deepEqual(f.session.state.challengers, ['Rival']);
  assert.equal(f.socket.sent.length, 3);
  // The challenge this account sent, which the server confirms with the same kind of line, is never declined.
  f.socket.receive(pm(' mepc36363636', ' Someone', '/challenge gen9ou|gen9ou|||'));
  assert.equal(f.socket.sent.length, 3);
  assert.equal(declined.length, 3);
});
test('accepting a VGC challenge reads the team from the account again and sends it before accepting', () => {
  const f = fixture({packTeam: () => 'packed'});
  f.authenticate();
  f.socket.receive(FORMATS);
  withTeam(f);
  f.socket.receive(pm(' Rival', ' mepc36363636', `/challenge ${VGC}|${VGC}|||`));
  f.socket.sent.length = 0;
  f.session.acceptChallenge('Rival');
  assert.deepEqual(f.socket.sent, ['|/join view-team-7']);
  f.socket.receive(teamPage(7));
  assert.deepEqual(f.socket.sent.slice(1), ['|/utm packed', '|/accept Rival']);
  f.socket.receive(pm(' Friend', ' mepc36363636', '/challenge gen9randombattle|gen9randombattle|||'));
  f.socket.sent.length = 0;
  f.session.acceptChallenge('Friend');
  assert.deepEqual(
    f.socket.sent,
    ['|/utm null', '|/accept Friend'],
    'a random battle challenge is accepted at once, with no team',
  );
});
test("a VGC battle's result is kept apart from the random battle record", () => {
  const f = fixture();
  f.authenticate();
  const vgcRoom = `battle-${VGC}-777`;
  f.battle('', {id: vgcRoom});
  f.socket.receive(`>${vgcRoom}\n|win|mepc36363636`);
  f.socket.receive(`>${vgcRoom}\n|raw|mepc36363636's rating: 1200 &rarr; <strong>1224</strong><br />(+24 for winning)`);
  assert.equal(f.values.has('ps-mve-record'), false);
  const saved = JSON.parse(f.values.get(`ps-mve-record:${VGC}`));
  assert.equal(saved.wins, 1);
  assert.equal(saved.losses, 0);
  assert.equal(saved.peak, 1224);
  assert.deepEqual(saved.recent, ['W']);
});
test('a battle restored after team preview does not answer the open team sheets question again', () => {
  const f = fixture();
  f.authenticate();
  const vgcRoom = `battle-${VGC}-888`;
  f.socket.sent.length = 0;
  f.socket.receive(
    `>${vgcRoom}\n|init|battle\n|player|p1|mepc36363636|1|\n|player|p2|Opponent|2|\n|teampreview|4\n|uhtml|otsrequest|<button name="send" value="/rejectopenteamsheets">Deny</button>\n|uhtmlchange|otsrequest|\n|start\n|turn|1\n|request|${JSON.stringify(request())}`,
  );
  assert.ok(!f.socket.sent.some(line => line.includes('rejectopenteamsheets')));
});
test('a team can be read to look at it, without starting a search or a challenge', () => {
  const f = fixture({packTeam: () => 'packed'});
  f.authenticate();
  f.socket.receive(FORMATS);
  f.socket.sent.length = 0;
  f.session.viewTeam(7);
  assert.deepEqual(f.socket.sent, ['|/join view-team-7']);
  assert.equal(f.session.state.teamView.status, 'loading');
  f.socket.receive(teamPage(7));
  assert.deepEqual(f.session.state.teamView, {
    id: 7,
    status: 'ready',
    title: 'round-team',
    text: 'Greninja @ Focus Sash\nAbility: Protean\n- Round',
  });
  assert.deepEqual(f.socket.sent, ['|/join view-team-7'], 'nothing else is sent');
  assert.equal(f.session.state.searching, false);
  f.session.viewTeam(8);
  f.socket.receive(
    '>view-team-8\n|init|html\n|pagehtml|<div class="pad"><p class="message-error">No team with the ID 8 was found.</p></div>',
  );
  assert.equal(f.session.state.teamView.status, 'No team with the ID 8 was found.');
});

// v1.73.0: best-of-three. The messages are written the way server/room-battle-bestof.ts builds them (read 2026-12-21).
// A series has a room of its own, and each game is an ordinary battle room that the session follows one after the other.
const seriesRoom = 'game-bestof3-gen9championsvgc2026regmcbo3-100',
  gameRoom = number => `battle-gen9championsvgc2026regmcbo3-10${number}`,
  BO3 = 'gen9championsvgc2026regmcbo3';
const seriesControls = games =>
  `|controlshtml|<center>${games.map((progress, at) => `<p>Game ${at + 1}: <a href="/${gameRoom(at + 1)}"><strong>${progress}</strong></a></p>`).join('')}</center>`;
const readyLine = (game, answered = false) =>
  `|c|~|/uhtml controls,<div class="infobox"><p style="margin:6px">Are you ready for game ${game}, mepc36363636?</p><p style="margin:6px">${answered ? '<button class="button" disabled><i class="fa fa-check"></i> I\'m ready!</button> &ndash; waiting for opponent...' : `<button class="button notifying" name="send" value="/msgroom ${seriesRoom},/confirmready">I'm ready!</button>`}</p></div>`;
const startGame = (f, number, {rated = true} = {}) =>
  f.socket.receive(
    `>${gameRoom(number)}\n|init|battle\n|player|p1|mepc36363636|1|\n|player|p2|Opponent|2|${rated ? '\n|rated|Rated battle' : ''}\n|teampreview|4\n|request|${JSON.stringify({teamPreview: true, maxChosenTeamSize: 4, rqid: number, side: {id: 'p1', pokemon: []}})}`,
  );
const startSeries = (f, options) => {
  f.socket.receive(
    `>${seriesRoom}\n|init|battle\n|title|mepc36363636 vs. Opponent\n|cantleave|\n|html|<h2>Game 1</h2>\n${seriesControls(['being played'])}`,
  );
  startGame(f, 1, options);
};
test('a best-of-three search sends the team and searches in the best-of-three format', () => {
  const f = fixture({packTeam: () => 'packed'});
  f.authenticate();
  f.socket.receive(FORMATS);
  assert.deepEqual(f.session.state.vgcBo3, {id: BO3, name: '[Gen 9 Champions] VGC 2026 Reg M-C (Bo3)'});
  f.socket.sent.length = 0;
  f.session.searchVgc(7, true);
  f.socket.receive(teamPage(7));
  assert.deepEqual(f.socket.sent, ['|/join view-team-7', '|/noreply /blockbots', '|/utm packed', `|/search ${BO3}`]);
});
test('a series is followed from its own room, and each game is a battle room of its own', () => {
  const f = fixture();
  f.authenticate();
  startSeries(f);
  const series = () => f.session.state.series;
  assert.equal(series().room, seriesRoom);
  assert.equal(series().format, BO3);
  assert.deepEqual([series().own, series().foe, series().game, series().ready, series().over], [0, 0, 1, null, false]);
  assert.equal(f.session.state.room, gameRoom(1));
  assert.equal(series().rated, true, 'a game that is rated makes the series a rated one');
  assert.deepEqual(JSON.parse(f.values.get('ps-mve-series')), {room: seriesRoom, rated: true});
  assert.equal(f.session.canStartBattle(), false);
  // Game 1 is won. The game is not counted: the series is.
  f.socket.sent.length = 0;
  f.socket.receive(`>${gameRoom(1)}\n|win|mepc36363636`);
  assert.equal(f.session.state.ended, true);
  assert.equal(f.values.has(`ps-mve-record:${BO3}`), false, 'a game of a series is not a result of its own');
  f.socket.receive(
    `>${seriesRoom}\n|html|mepc36363636 won game 1!\n${seriesControls(['won by mepc36363636'])}\n${readyLine(2)}`,
  );
  assert.deepEqual([series().own, series().foe, series().game], [1, 0, 1]);
  assert.deepEqual([series().ready, series().readyGame], [false, 2]);
  assert.ok(series().readyUntil > Date.now() + 30000 && series().readyUntil <= Date.now() + 40000);
  assert.equal(f.session.canStartBattle(), false, 'between two games the series is still running');
  // The server repeats how long it still waits; the app follows the server's number.
  f.socket.receive(`>${seriesRoom}\n|inactive|mepc36363636 has 20 seconds to confirm battle start!`);
  assert.ok(series().readyUntil <= Date.now() + 20000 && series().readyUntil > Date.now() + 15000);
  // "Ready for game 2" answers in the series room, once.
  f.socket.sent.length = 0;
  f.session.confirmReady();
  f.session.confirmReady();
  assert.deepEqual(f.socket.sent, [`${seriesRoom}|/confirmready`]);
  assert.equal(series().ready, true);
  f.socket.receive(`>${seriesRoom}\n${readyLine(2, true)}`);
  assert.equal(series().ready, true);
  // Both are ready: the question goes away and game 2 opens in a new battle room. The room of game 1 is left.
  f.socket.sent.length = 0;
  f.socket.receive(
    `>${seriesRoom}\n|c|~|/uhtml controls,\n|html|<h2>Game 2</h2>\n${seriesControls(['won by mepc36363636', 'being played'])}`,
  );
  startGame(f, 2);
  assert.deepEqual([series().ready, series().readyUntil, series().game], [null, null, 2]);
  assert.equal(f.session.state.room, gameRoom(2));
  assert.equal(f.session.state.ended, false);
  assert.ok(f.socket.sent.includes(`${gameRoom(1)}|/leave`));
  // Game 2 is won too. The series room names the winner: the series is over and counts once, under its own format.
  f.socket.receive(`>${gameRoom(2)}\n|win|mepc36363636`);
  f.socket.sent.length = 0;
  f.socket.receive(
    `>${seriesRoom}\n|html|mepc36363636 won game 2!\n|allowleave|\n|win|mepc36363636\n${seriesControls(['won by mepc36363636', 'won by mepc36363636'])}`,
  );
  assert.deepEqual([series().over, series().winner, series().own, series().foe], [true, 'mepc36363636', 2, 0]);
  const record = JSON.parse(f.values.get(`ps-mve-record:${BO3}`));
  assert.deepEqual([record.wins, record.losses], [1, 0]);
  assert.equal(f.values.has('ps-mve-series'), false);
  assert.deepEqual(f.socket.sent, [`${seriesRoom}|/leave`]);
  assert.equal(f.session.canStartBattle(), true);
  // The room's own line that it was left changes nothing.
  f.socket.receive(`>${seriesRoom}\n|deinit`);
  assert.equal(series().over, true);
  // The next search puts the finished series away.
  f.session.search();
  assert.equal(series(), null);
});
test('a lost series counts as one loss, a tied one as nothing, and a series from a challenge is not counted', () => {
  const lost = fixture();
  lost.authenticate();
  startSeries(lost);
  lost.socket.receive(
    `>${seriesRoom}\n|allowleave|\n|win|Opponent\n${seriesControls(['won by Opponent', 'won by Opponent'])}`,
  );
  const record = JSON.parse(lost.values.get(`ps-mve-record:${BO3}`));
  assert.deepEqual([record.wins, record.losses], [0, 1]);
  assert.deepEqual([lost.session.state.series.own, lost.session.state.series.foe], [0, 2]);
  const tied = fixture();
  tied.authenticate();
  startSeries(tied);
  tied.socket.receive(`>${seriesRoom}\n|allowleave|\n|tie`);
  assert.equal(tied.session.state.series.over, true);
  assert.equal(tied.session.state.series.winner, '');
  assert.equal(tied.values.has(`ps-mve-record:${BO3}`), false);
  const friendly = fixture();
  friendly.authenticate();
  startSeries(friendly, {rated: false});
  assert.equal(friendly.session.state.series.rated, false);
  friendly.socket.receive(`>${seriesRoom}\n|allowleave|\n|win|mepc36363636`);
  assert.equal(friendly.values.has(`ps-mve-record:${BO3}`), false);
});
test('Forfeit game gives up the game in its own room, and Forfeit series gives up the series in the series room', () => {
  const f = fixture();
  f.authenticate();
  startSeries(f);
  f.socket.sent.length = 0;
  f.session.roomCommand('/forfeit');
  assert.deepEqual(f.socket.sent, [`${gameRoom(1)}|/forfeit`]);
  f.socket.sent.length = 0;
  f.session.forfeitSeries();
  assert.deepEqual(f.socket.sent, [`${seriesRoom}|/forfeit`]);
  // With no series there is nothing to give up.
  const none = fixture();
  none.authenticate();
  none.socket.sent.length = 0;
  none.session.forfeitSeries();
  none.session.confirmReady();
  assert.deepEqual(none.socket.sent, []);
});
test('a reload comes back into a running series, and a series the server no longer has is put away', () => {
  const kept = JSON.stringify({room: seriesRoom, rated: true});
  const f = fixture({});
  f.values.set('ps-mve-series', kept);
  // The session reads what the browser kept when it is made, so a second one stands in for the reloaded page.
  const reloaded = new ShowdownSession({
    url: 'wss://test.invalid',
    username: 'mepc36363636',
    Socket: f.socket.constructor,
    auth: {hasToken: () => false, assertion: async () => ({assertion: 'signed', user: 'mepc36363636'})},
    storage: {
      getItem: key => f.values.get(key),
      setItem: (key, value) => f.values.set(key, value),
      removeItem: key => f.values.delete(key),
    },
    schedule: () => Symbol(),
    cancel: () => {},
    onState: () => {},
  });
  assert.equal(reloaded.state.series.room, seriesRoom);
  assert.equal(reloaded.state.series.rated, true);
  reloaded.connect();
  const socket = reloaded.socket;
  socket.open();
  socket.receive('|challstr|4|challenge');
  socket.receive('|updateuser|mepc36363636|1|1');
  assert.ok(socket.sent.includes(`|/join ${seriesRoom}`), 'the series room is joined again');
  assert.equal(reloaded.canStartBattle(), false);
  // The room's log arrives again and fills the score in, with the question that is waiting.
  socket.receive(`>${seriesRoom}\n|init|battle\n|cantleave|\n${seriesControls(['won by Opponent'])}\n${readyLine(2)}`);
  assert.deepEqual([reloaded.state.series.own, reloaded.state.series.foe, reloaded.state.series.ready], [0, 1, false]);
  assert.equal(reloaded.state.series.rated, true, 'what was kept about the rating is kept');
  // A series that is gone: the server answers the join with |noinit|.
  f.values.set('ps-mve-series', kept);
  socket.receive(`>${seriesRoom}\n|noinit|nonexistent|The room "${seriesRoom}" does not exist.`);
  assert.equal(reloaded.state.series, null);
  assert.equal(f.values.has('ps-mve-series'), false);
  assert.equal(reloaded.canStartBattle(), true);
});
test('a best-of-three challenge is sent and accepted with the chosen team, like a VGC one', () => {
  const f = fixture({packTeam: () => 'packed'});
  f.authenticate();
  f.socket.receive(FORMATS);
  withTeam(f);
  f.socket.sent.length = 0;
  f.session.challenge('Rival', 'bo3');
  f.socket.receive(teamPage(7));
  assert.deepEqual(f.socket.sent, ['|/join view-team-7', '|/utm packed', `|/challenge Rival, ${BO3}`]);
  const g = fixture({packTeam: () => 'packed'});
  g.authenticate();
  g.socket.receive(FORMATS);
  withTeam(g);
  g.socket.receive(`|pm| Rival| mepc36363636|/challenge ${BO3}|${BO3}|||`);
  assert.deepEqual(g.session.state.challengers, ['Rival']);
  assert.equal(g.session.state.challengeFormats.rival, BO3);
  g.socket.sent.length = 0;
  g.session.acceptChallenge('Rival');
  g.socket.receive(teamPage(7));
  assert.deepEqual(g.socket.sent, ['|/join view-team-7', '|/utm packed', '|/accept Rival']);
});
test('accepting a challenge during a series gives the whole series up once the new battle has started', () => {
  const f = fixture();
  f.authenticate();
  startSeries(f);
  f.socket.receive('|pm| Rival| mepc36363636|/challenge gen9randombattle|gen9randombattle|||');
  f.socket.sent.length = 0;
  f.session.acceptChallenge('Rival');
  assert.ok(!f.socket.sent.some(line => line.endsWith('|/forfeit')), 'nothing is given up before the battle starts');
  f.battle('', {rated: false, id: 'battle-gen9randombattle-777'});
  assert.ok(f.socket.sent.includes(`${seriesRoom}|/forfeit`));
  assert.equal(f.session.state.room, 'battle-gen9randombattle-777');
  // The series room then names the winner, and the loss counts once.
  f.socket.receive(`>${seriesRoom}\n||mepc36363636 forfeited the series.\n|allowleave|\n|win|Opponent`);
  const record = JSON.parse(f.values.get(`ps-mve-record:${BO3}`));
  assert.deepEqual([record.wins, record.losses], [0, 1]);
});
// v1.104.0 (Martin, 2026-12-30: "I want to be able to rewatch old replays within our UI", then "build it" to the app
// saving each battle's log in the browser when the battle ends).
const replayPopup = id =>
  `|popup|html <p>Your replay has been uploaded! It's available at:</p><p> <a href="https://replay.pokemonshowdown.com/${id}">https://replay.pokemonshowdown.com/${id}</a>`;
test("a battle's messages are handed over with its replay's link, and reading them again gives the same battle", () => {
  const kept = [];
  const f = fixture({onReplay: battle => kept.push(battle)});
  f.authenticate();
  f.battle();
  f.socket.receive(`>${room}\n|turn|1`);
  f.socket.receive(`>${room}\n|c|☆Opponent|gl hf`);
  f.socket.receive(
    `>${room}\n|-terastallize|p1a: Grumpig|Psychic\n|turn|2\n|request|${JSON.stringify({...request(), rqid: 2})}`,
  );
  // A message that is not the battle room's is no part of the battle.
  f.socket.receive('|pm| Rival| mepc36363636|hello');
  f.socket.receive(`>${room}\n|win|mepc36363636`);
  assert.equal(kept.length, 0, 'nothing is handed over before the link arrives');
  f.socket.receive(replayPopup('gen9randombattle-12345'));
  assert.equal(kept.length, 1);
  const [battle] = kept;
  assert.equal(battle.url, 'https://replay.pokemonshowdown.com/gen9randombattle-12345');
  assert.equal(battle.room, room);
  assert.equal(battle.user, 'mepc36363636');
  assert.deepEqual(battle.natures, [], 'a random battle has no natures to keep');
  assert.equal(battle.messages.length, 5, "one entry for each of the room's messages");
  assert.deepEqual(battle.messages[1], ['|turn|1']);
  assert.ok(battle.messages[0].includes('|init|battle') && battle.messages[4].includes('|win|mepc36363636'));
  // The list of saved replays holds the link and a few words, never the messages.
  assert.ok(!f.values.get('ps-mve-replays').includes('init'));
  // The link arriving a second time hands nothing over again.
  f.socket.receive(replayPopup('gen9randombattle-12345'));
  assert.equal(kept.length, 1);
  // A session with no connection and a storage of its own reads the messages (saved-battle.js does this).
  const own = new Map(),
    lines = [];
  const player = new ShowdownSession({
    url: '',
    username: battle.user,
    Socket: null,
    auth: {hasToken: () => false},
    storage: {
      getItem: key => (own.has(key) ? own.get(key) : null),
      setItem: (key, value) => own.set(key, value),
      removeItem: key => own.delete(key),
    },
    schedule: () => 0,
    cancel: () => {},
    onBattle: packet => lines.push(...packet.lines),
  });
  for (const message of battle.messages) player.receive(`>${battle.room}\n${message.join('\n')}`);
  for (const field of ['room', 'ended', 'request', 'pending', 'teraSides', 'chat', 'notice'])
    assert.deepEqual(player.state[field], f.session.state[field], field);
  assert.equal(player.state.ended, true);
  assert.deepEqual(player.state.chat, [{turn: 1, name: 'Opponent', text: 'gl hf', own: false}]);
  assert.equal(player.turn, f.session.turn);
  assert.deepEqual(lines, battle.messages.flat());
  // Reading them again keeps no replay and hands nothing over: the link never arrives there.
  assert.equal(own.has('ps-mve-replays'), false);
});
test("a battle that starts before the last one's link arrives does not take the last battle's messages", () => {
  const kept = [];
  const f = fixture({onReplay: battle => kept.push(battle)});
  f.authenticate();
  f.battle('', {rated: false});
  f.socket.receive(`>${room}\n|win|Opponent`);
  const next = 'battle-gen9randombattle-777';
  f.battle('', {rated: false, id: next});
  f.socket.receive(`>${next}\n|turn|1`);
  f.socket.receive(replayPopup('gen9randombattle-12345'));
  assert.equal(kept.length, 1);
  assert.equal(kept[0].room, room);
  assert.equal(kept[0].messages.length, 2);
  assert.ok(kept[0].messages.flat().includes('|win|Opponent') && !kept[0].messages.flat().includes('|turn|1'));
  // The new battle's own messages are handed over when its own link arrives.
  f.socket.receive(`>${next}\n|win|mepc36363636`);
  f.socket.receive(replayPopup('gen9randombattle-777'));
  assert.equal(kept.length, 2);
  assert.equal(kept[1].room, next);
  assert.deepEqual(
    kept[1].messages.map(message => message.at(-1)),
    [kept[1].messages[0].at(-1), '|turn|1', '|win|mepc36363636'],
  );
});
test('a finished battle can be put away without a search, and its replay is still kept when the link arrives', () => {
  const kept = [];
  const f = fixture({onReplay: battle => kept.push(battle)});
  f.authenticate();
  f.battle();
  // A battle that is under way is never put away.
  f.session.leaveEndedBattle();
  assert.equal(f.session.state.room, room);
  f.socket.receive(`>${room}\n|win|mepc36363636`);
  f.socket.sent.length = 0;
  f.session.leaveEndedBattle();
  assert.deepEqual(f.socket.sent, [`${room}|/leave`]);
  assert.deepEqual([f.session.state.room, f.session.state.ended, f.session.state.replayUrl], ['', false, '']);
  assert.equal(f.session.canStartBattle(), true);
  f.socket.receive(replayPopup('gen9randombattle-12345'));
  assert.equal(JSON.parse(f.values.get('ps-mve-replays')).length, 1);
  assert.equal(kept.length, 1);
});
