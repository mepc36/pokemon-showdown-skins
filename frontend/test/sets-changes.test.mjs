import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {changeLines, moveChanges, randomBattleMoves, vgcSetMoves, CHANGE_LINES} from '../src/sets-changes.mjs';

const moves = pokemon => new Map(Object.entries(pokemon).map(([name, list]) => [name, new Set(list)]));

// v1.94.0 (Martin, 2026-12-27: "when we add a warning about random battles sets being udpated can we also print what
// changes were made?", and "id really want to know what moves changed").
test('each Pokémon whose moves changed is told with what it added and removed, by name', () => {
  const before = moves({
      Uxie: ['Psyshock', 'Nasty Plot', 'U-turn'],
      Landorus: ['Earth Power', 'Rock Slide'],
      Mew: ['Psychic'],
      Zapdos: ['Roost'],
    }),
    after = moves({
      Uxie: ['U-turn'],
      Landorus: ['Earth Power', 'Surf', 'Stone Edge'],
      Mew: ['Psychic'],
      Stantler: ['Thrash'],
    });
  assert.deepEqual(moveChanges(before, after), [
    'Landorus added Stone Edge, Surf and removed Rock Slide.',
    'Stantler is new.',
    'Uxie removed Nasty Plot, Psyshock.',
    'Zapdos is gone.',
  ]);
  assert.deepEqual(changeLines('Sets data updated', before, after), [
    'Sets data updated: Landorus added Stone Edge, Surf and removed Rock Slide.',
    'Sets data updated: Stantler is new.',
    'Sets data updated: Uxie removed Nasty Plot, Psyshock.',
    'Sets data updated: Zapdos is gone.',
  ]);
});

test('an update that changed no move says so in one line', () => {
  const same = moves({Mew: ['Psychic'], Uxie: ['U-turn']});
  assert.deepEqual(changeLines('Sets data updated', same, moves({Uxie: ['U-turn'], Mew: ['Psychic']})), [
    'Sets data updated. No moves changed.',
  ]);
  assert.deepEqual(changeLines('VGC sets data updated', new Map(), new Map()), [
    'VGC sets data updated. No moves changed.',
  ]);
});

test('one update writes at most 20 lines and counts the rest', () => {
  const names = Array.from({length: 27}, (_, at) => `Mon${String(at + 1).padStart(2, '0')}`);
  const before = moves(Object.fromEntries(names.map(name => [name, ['Tackle']]))),
    after = moves(Object.fromEntries(names.map(name => [name, ['Tackle', 'Surf']])));
  const lines = changeLines('Sets data updated', before, after);
  assert.equal(CHANGE_LINES, 20);
  assert.equal(lines.length, 21);
  assert.equal(lines[0], 'Sets data updated: Mon01 added Surf.');
  assert.equal(lines[19], 'Sets data updated: Mon20 added Surf.');
  assert.equal(lines[20], 'Sets data updated: 7 more Pokémon changed.');
  // Exactly 20 changes need no count.
  assert.equal(
    changeLines(
      'Sets data updated',
      before,
      moves({
        ...Object.fromEntries(names.map(name => [name, ['Tackle']])),
        ...Object.fromEntries(names.slice(0, 20).map(name => [name, ['Surf']])),
      }),
    ).length,
    20,
  );
});

test("a Pokémon's moves are read from all its roles, and from all its VGC sets", async () => {
  const random = randomBattleMoves({
    pokemon: {
      Landorus: {
        level: 76,
        roles: {
          'Fast Attacker': {moves: {'Earth Power': 1, 'Sludge Bomb': 0.5}},
          'Bulky Setup': {moves: {'Earth Power': 1, 'Nasty Plot': 1}},
        },
      },
    },
  });
  assert.deepEqual([...random.get('Landorus')].sort(), ['Earth Power', 'Nasty Plot', 'Sludge Bomb']);
  const vgc = vgcSetMoves({
    pokemon: {
      Sandaconda: [
        {label: 'A', moves: ['Coil', 'Protect']},
        {label: 'B', moves: ['Protect', 'Glare']},
      ],
    },
  });
  assert.deepEqual([...vgc.get('Sandaconda')].sort(), ['Coil', 'Glare', 'Protect']);
  assert.equal(randomBattleMoves(null).size, 0);
  assert.equal(vgcSetMoves({pokemon: {Odd: null}}).get('Odd').size, 0);
  // The shipped copies read whole: every Pokémon has moves, and a copy compared with itself changed nothing.
  const shipped = JSON.parse(await readFile(new URL('../public/data/gen9randombattle.json', import.meta.url), 'utf8')),
    shippedVgc = JSON.parse(await readFile(new URL('../public/data/champions-vgc-sets.json', import.meta.url), 'utf8'));
  assert.ok([...randomBattleMoves(shipped).values()].every(found => found.size > 0));
  assert.ok([...vgcSetMoves(shippedVgc).values()].every(found => found.size > 0));
  assert.deepEqual(moveChanges(randomBattleMoves(shipped), randomBattleMoves(shipped)), []);
});
