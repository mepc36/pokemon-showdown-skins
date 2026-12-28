import test from 'node:test';
import assert from 'node:assert/strict';
import {readReplays, rememberReplay, replayTimeLabel, REPLAYS_LIMIT} from '../src/replays.mjs';

const storageOf = (start = {}) => {
  const kept = {...start};
  return {
    kept,
    getItem: key => (key in kept ? kept[key] : null),
    setItem: (key, value) => {
      kept[key] = String(value);
    },
  };
};
const link = number => `https://replay.pokemonshowdown.com/gen9randombattle-${number}`;
const replay = (number, more = {}) => ({
  url: link(number),
  own: 'mepc36363636',
  foe: 'Rival',
  format: 'Random Battle',
  pokemon: ['Grumpig', 'Palossand', 'Excadrill', 'Amoonguss', 'Breloom', 'Iron Hands'],
  game: 0,
  result: 'won',
  time: 1000 + number,
  ...more,
});

// v1.92.0 (Martin, 2026-12-27: "Should we save a certain amount of recent games' replays automatically?").
test('a saved replay is kept with both names, the format, the game, the result and the time, the newest first', () => {
  const storage = storageOf();
  assert.deepEqual(readReplays(storage), []);
  rememberReplay(storage, replay(1));
  rememberReplay(storage, replay(2, {foe: 'toastifiedbread', format: 'VGC Reg M-C Bo3', game: 2, result: 'lost'}));
  assert.deepEqual(readReplays(storage), [
    replay(2, {foe: 'toastifiedbread', format: 'VGC Reg M-C Bo3', game: 2, result: 'lost'}),
    replay(1),
  ]);
  // A replay saved before v1.93.0 has no names of Pokémon, and reads with an empty list.
  const older = storageOf({'ps-mve-replays': JSON.stringify([{url: link(9), own: 'A', foe: 'B'}])});
  assert.deepEqual(readReplays(older)[0].pokemon, []);
  // A private replay's link ends in its password.
  rememberReplay(storage, {...replay(3), url: `${link(3)}-abc123pw`});
  assert.equal(readReplays(storage)[0].url, `${link(3)}-abc123pw`);
});

test('a link is kept once, and the list holds the last 50 games', () => {
  const storage = storageOf();
  rememberReplay(storage, replay(1));
  rememberReplay(storage, replay(2));
  // The same link again moves to the top and is not added twice.
  rememberReplay(storage, replay(1, {time: 5000}));
  assert.deepEqual(
    readReplays(storage).map(found => found.url),
    [link(1), link(2)],
  );
  assert.equal(readReplays(storage)[0].time, 5000);
  for (let number = 3; number <= 60; number++) rememberReplay(storage, replay(number));
  const kept = readReplays(storage);
  assert.equal(REPLAYS_LIMIT, 50);
  assert.equal(kept.length, 50);
  assert.equal(kept[0].url, link(60));
  assert.equal(kept.at(-1).url, link(11));
  // What is written is the list at its limit.
  assert.equal(JSON.parse(storage.kept['ps-mve-replays']).length, 50);
});

test("only a link to Showdown's replay site is kept, and a damaged list reads as what is whole in it", () => {
  const storage = storageOf();
  for (const url of ['', 'https://example.com/gen9randombattle-1', 'javascript:alert(1)', `${link(1)}/../x`, undefined])
    rememberReplay(storage, {...replay(1), url});
  assert.deepEqual(readReplays(storage), []);
  assert.deepEqual(readReplays(storageOf({'ps-mve-replays': 'not json'})), []);
  assert.deepEqual(readReplays(storageOf({'ps-mve-replays': '{"url":1}'})), []);
  const damaged = storageOf({
    'ps-mve-replays': JSON.stringify([
      null,
      {url: 'https://evil.example/x'},
      {
        url: link(7),
        own: 'A\nB',
        foe: 12,
        format: null,
        pokemon: ['Rillaboom', 7, '', 'Starmie', 'a', 'b', 'c', 'd', 'e'],
        game: 12,
        result: 'crushed',
        time: 'yesterday',
      },
      {url: link(7), foe: 'twice'},
    ]),
  });
  assert.deepEqual(readReplays(damaged), [
    // v1.93.0: at most six names of Pokémon, and only words.
    {
      url: link(7),
      own: 'A B',
      foe: '12',
      format: '',
      pokemon: ['Rillaboom', 'Starmie', 'a', 'b', 'c', 'd'],
      game: 0,
      result: '',
      time: 0,
    },
  ]);
});

test("a replay's row says the day and the time, with the year when it is not this year", () => {
  const now = new Date(2026, 11, 27, 16, 0).getTime();
  assert.equal(replayTimeLabel(new Date(2026, 11, 27, 15, 24).getTime(), now), 'Dec 27, 3:24 PM');
  assert.equal(replayTimeLabel(new Date(2026, 0, 3, 9, 5).getTime(), now), 'Jan 3, 9:05 AM');
  assert.equal(replayTimeLabel(new Date(2025, 11, 31, 23, 59).getTime(), now), 'Dec 31, 2025, 11:59 PM');
  assert.equal(replayTimeLabel(0, now), '');
  assert.equal(replayTimeLabel(NaN, now), '');
});
