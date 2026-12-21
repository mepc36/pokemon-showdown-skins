import test from 'node:test';
import assert from 'node:assert/strict';
import {seriesGames, seriesScore, readyQuestion, readySeconds, READY_SECONDS} from '../src/series.mjs';

// The lines are written the way server/room-battle-bestof.ts of Showdown's server builds them (read 2026-12-21).
const GAME_1 = 'battle-gen9championsvgc2026regmcbo3-2481632761',
  GAME_2 = 'battle-gen9championsvgc2026regmcbo3-2481632762';
const controls = games =>
  `<center>${games.map(([room, progress], at) => `<p>Game ${at + 1}: <a href="/${room}"><strong>${progress}</strong></a></p>`).join('')}</center>`;

test("the series room's list of games says which room each game is and how it went", () => {
  assert.deepEqual(seriesGames(controls([[GAME_1, 'being played']])), [{number: 1, room: GAME_1, result: 'playing'}]);
  assert.deepEqual(
    seriesGames(
      controls([
        [GAME_1, 'won by mepc36363636'],
        [GAME_2, 'being played'],
      ]),
    ),
    [
      {number: 1, room: GAME_1, result: 'won', winner: 'mepc36363636'},
      {number: 2, room: GAME_2, result: 'playing'},
    ],
  );
  assert.deepEqual(seriesGames(controls([[GAME_1, 'tied']])), [{number: 1, room: GAME_1, result: 'tied'}]);
  // The server escapes a name's special characters; the name is read back as the player wrote it.
  assert.equal(seriesGames(controls([[GAME_1, 'won by Tom &amp; Jerry']]))[0].winner, 'Tom & Jerry');
  assert.deepEqual(seriesGames(''), []);
  assert.deepEqual(seriesGames(undefined), []);
});

test("the score counts each player's won games, and a tie counts for nobody", () => {
  const games = seriesGames(
    controls([
      [GAME_1, 'won by Opponent'],
      [GAME_2, 'won by mepc36363636'],
      ['battle-gen9championsvgc2026regmcbo3-3', 'being played'],
    ]),
  );
  assert.deepEqual(seriesScore(games, 'mepc36363636'), {own: 1, foe: 1, game: 3});
  // The name is compared the way Showdown compares names: letters and digits only, in lower case.
  assert.deepEqual(seriesScore(games, 'MEPC 36363636'), {own: 1, foe: 1, game: 3});
  assert.deepEqual(seriesScore(seriesGames(controls([[GAME_1, 'tied']])), 'mepc36363636'), {own: 0, foe: 0, game: 1});
  assert.deepEqual(seriesScore([], 'mepc36363636'), {own: 0, foe: 0, game: 0});
});

test('the question between two games is read from the chat line of the user "~"', () => {
  const room = 'game-bestof3-gen9championsvgc2026regmcbo3-2481632760';
  const asked = `/uhtml controls,<div class="infobox"><p style="margin:6px">Are you ready for game 2, mepc36363636?</p><p style="margin:6px"><button class="button notifying" name="send" value="/msgroom ${room},/confirmready">I'm ready!</button></p></div>`;
  const answered = `/uhtml controls,<div class="infobox"><p style="margin:6px">Are you ready for game 2, mepc36363636?</p><p style="margin:6px"><button class="button" disabled><i class="fa fa-check"></i> I'm ready!</button> &ndash; waiting for opponent...</p></div>`;
  assert.deepEqual(readyQuestion(asked), {asked: true, game: 2, ready: false});
  assert.deepEqual(readyQuestion(answered), {asked: true, game: 2, ready: true});
  assert.deepEqual(readyQuestion('/uhtml controls,'), {asked: false});
  assert.equal(readyQuestion('good game'), null);
  assert.equal(readyQuestion('/uhtml otsrequest,<button>'), null);
  assert.equal(readyQuestion(''), null);
});

test('the seconds until the next game starts are read from the line the server repeats', () => {
  assert.equal(readySeconds('mepc36363636 has 30 seconds to confirm battle start!'), 30);
  assert.equal(readySeconds('Opponent has 1 second to confirm battle start!'), 1);
  assert.equal(readySeconds('Opponent has 1 minute and 5 seconds to confirm battle start!'), 65);
  assert.equal(readySeconds('Opponent has 30 seconds to reconnect!'), null);
  assert.equal(readySeconds('Time left: 45 sec this turn | 420 sec total'), null);
  assert.equal(readySeconds(''), null);
  assert.equal(READY_SECONDS, 40);
});
