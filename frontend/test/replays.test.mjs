import test from 'node:test';
import assert from 'node:assert/strict';
import {
  readReplays,
  rememberReplay,
  setReplayFavorite,
  forgetReplay,
  replayTimeLabel,
  REPLAYS_LIMIT,
} from '../src/replays.mjs';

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
  team: '',
  result: 'won',
  time: 1000 + number,
  favorite: false,
  ...more,
});

// v1.92.0 (Martin, 2026-12-27: "Should we save a certain amount of recent games' replays automatically?").
test('a saved replay is kept with both names, the format, the game, the result and the time, the newest first', () => {
  const storage = storageOf();
  assert.deepEqual(readReplays(storage), []);
  rememberReplay(storage, replay(1));
  // v1.103.0 (Martin, 2026-12-30: "add a column for the name of my team"): a VGC battle's replay holds the name of
  // the team that was sent, and a random battle's holds none.
  const vgc = {foe: 'toastifiedbread', format: 'VGC Reg M-C Bo3', game: 2, team: 'Sun room v3', result: 'lost'};
  rememberReplay(storage, replay(2, vgc));
  assert.deepEqual(readReplays(storage), [replay(2, vgc), replay(1)]);
  // A replay saved before v1.103.0 has no team's name, and reads with an empty one.
  const before = replay(4, {format: 'VGC Reg M-C'});
  delete before.team;
  assert.equal(readReplays(storageOf({'ps-mve-replays': JSON.stringify([before])}))[0].team, '');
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
        team: ['a', 'b'],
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
      team: 'a,b',
      result: '',
      time: 0,
      favorite: false,
    },
  ]);
});

// v1.103.0 (Martin, 2026-12-30: "In Time column get rid of the at, replace with comma. Also why are there ellipsses,
// dont do seconds, just hours:minutes"). Until then the label had the year when it was not this year, which was too
// wide for the time's column.
test('a replay\'s row says the day and the time with a comma between them, and no "at", seconds or year', () => {
  assert.equal(replayTimeLabel(new Date(2026, 11, 27, 15, 24, 59).getTime()), 'Dec 27, 3:24 PM');
  assert.equal(replayTimeLabel(new Date(2026, 0, 3, 9, 5).getTime()), 'Jan 3, 9:05 AM');
  assert.equal(replayTimeLabel(new Date(2025, 11, 31, 23, 59).getTime()), 'Dec 31, 11:59 PM');
  assert.equal(replayTimeLabel(new Date(2026, 5, 20, 0, 0).getTime()), 'Jun 20, 12:00 AM');
  for (const month of Array.from({length: 12}, (_, at) => at))
    assert.match(replayTimeLabel(new Date(2026, month, 28, 11, 26).getTime()), /^[A-Z][a-z]{2} 28, 11:26 AM$/);
  assert.equal(replayTimeLabel(0), '');
  assert.equal(replayTimeLabel(NaN), '');
});

// v1.105.0 (Martin, 2026-12-30: "replay mgmt -- deletions? favoriting? sorting?", "maybe favorites would also avoid
// beign deleted").
test('a favorite keeps its star, stays when the list is full, and comes back with its star when its link is saved again', () => {
  const storage = storageOf();
  rememberReplay(storage, replay(1));
  rememberReplay(storage, replay(2));
  assert.deepEqual(
    readReplays(storage).map(kept => kept.favorite),
    [false, false],
    'a replay starts with no star',
  );
  setReplayFavorite(storage, link(1), true);
  // The list keeps its order, the newest first.
  assert.deepEqual(
    readReplays(storage).map(kept => [kept.url, kept.favorite]),
    [
      [link(2), false],
      [link(1), true],
    ],
  );
  // Fifty more replays come in: the oldest one that is no favorite drops off, and the favorite stays.
  for (let number = 3; number <= 52; number++) rememberReplay(storage, replay(number));
  const full = readReplays(storage);
  assert.equal(full.length, REPLAYS_LIMIT + 1);
  assert.equal(full.at(-1).url, link(1));
  assert.ok(!full.some(kept => kept.url === link(2)), 'the oldest replay with no star is gone');
  assert.equal(full.filter(kept => !kept.favorite).length, REPLAYS_LIMIT);
  // The same link saved again keeps its star and moves to the top.
  rememberReplay(storage, replay(1));
  assert.deepEqual([readReplays(storage)[0].url, readReplays(storage)[0].favorite], [link(1), true]);
  // The star is taken away again.
  setReplayFavorite(storage, link(1), false);
  assert.equal(readReplays(storage)[0].favorite, false);
  // A star in a damaged list counts only when it is the value true.
  const damaged = storageOf({'ps-mve-replays': JSON.stringify([{...replay(7), favorite: 'yes'}])});
  assert.equal(readReplays(damaged)[0].favorite, false);
});

test('a deleted replay is off the list, favorite or not, and the others keep their order', () => {
  const storage = storageOf();
  for (const number of [1, 2, 3]) rememberReplay(storage, replay(number));
  setReplayFavorite(storage, link(2), true);
  forgetReplay(storage, link(2));
  assert.deepEqual(
    readReplays(storage).map(kept => kept.url),
    [link(3), link(1)],
  );
  // A link that is not in the list changes nothing.
  forgetReplay(storage, link(9));
  setReplayFavorite(storage, link(9), true);
  assert.deepEqual(
    readReplays(storage).map(kept => kept.url),
    [link(3), link(1)],
  );
});
