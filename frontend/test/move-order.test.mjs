import test from 'node:test';
import assert from 'node:assert/strict';
import {Dex} from '@pkmn/dex';
import {orderTheirMoves, moveOrderKey, statusKind, stabTypes} from '../src/move-order.mjs';

// v1.101.0 (Martin, 2026-12-29: "Add a rule for how opponent moves are ordered in side pnanel and on roster mon
// buttons. This should be true for any format"). The examples below are the ones he was shown and corrected.
const order = (types, moves, options = {}) => orderTheirMoves(moves, {types, ...options});

test('Fake Out stands first, and the weaker of two moves of one group stands before the stronger', () => {
  // His words: "in this example, I want throat chop first. We should put the LESS damaging move first when theyre int
  // he same category".
  assert.deepEqual(order(['Fire', 'Dark'], ['Flare Blitz', 'Throat Chop', 'Fake Out', 'Parting Shot']), [
    'Fake Out',
    'Throat Chop',
    'Flare Blitz',
    'Parting Shot',
  ]);
});
test('inside a group the priority move stands after the ordinary moves, and a move that switches its user out is last', () => {
  // "ur right, id want last respects first not wave crash. variable moves like rage fist last respects etc should be
  // treated as their bsae non variable dmg", "Switching moves go last. That overrules the least to msot damaging rule".
  assert.deepEqual(order(['Water', 'Ghost'], ['Wave Crash', 'Flip Turn', 'Last Respects', 'Aqua Jet']), [
    'Last Respects',
    'Wave Crash',
    'Aqua Jet',
    'Flip Turn',
  ]);
  // The priority move is second inside its own group only: Extreme Speed is no STAB move for an Arcanine.
  assert.deepEqual(order(['Fire'], ['Extreme Speed', 'Close Combat', 'Flare Blitz']), [
    'Flare Blitz',
    'Close Combat',
    'Extreme Speed',
  ]);
  // A move with priority below zero is an ordinary move.
  assert.deepEqual(order(['Ice'], ['Ice Shard', 'Avalanche', 'Icicle Crash']), [
    'Avalanche',
    'Icicle Crash',
    'Ice Shard',
  ]);
});
test('STAB moves stand before the other damaging moves, then status moves, then the last group', () => {
  assert.deepEqual(
    order(['Fire', 'Dark'], ['Flare Blitz', 'Knock Off', 'Close Combat', 'Will-O-Wisp', 'Parting Shot', 'Earthquake']),
    ['Knock Off', 'Flare Blitz', 'Earthquake', 'Close Combat', 'Will-O-Wisp', 'Parting Shot'],
  );
  // "really it should be moonblast, encore, tailwind, protet. encore is considered more of a damaging move then tailwind".
  assert.deepEqual(order(['Grass', 'Fairy'], ['Moonblast', 'Tailwind', 'Encore', 'Protect']), [
    'Moonblast',
    'Encore',
    'Tailwind',
    'Protect',
  ]);
  assert.deepEqual(order(['Grass', 'Fairy'], ['Moonblast', 'Trick Room', 'Encore', 'Protect']), [
    'Moonblast',
    'Encore',
    'Trick Room',
    'Protect',
  ]);
});
test('a move that forces its target out joins Fake Out, damaging or not, whatever its type', () => {
  // "roar shoudl gio first", "yes dragon tail circle throw join roar. they ignore stab moves".
  assert.deepEqual(
    order(['Fire'], ['Flare Blitz', 'Morning Sun', 'Extreme Speed', 'Close Combat', 'Roar', 'Will-O-Wisp']),
    ['Roar', 'Flare Blitz', 'Close Combat', 'Extreme Speed', 'Will-O-Wisp', 'Morning Sun'],
  );
  assert.deepEqual(order(['Dragon'], ['Outrage', 'Dragon Tail', 'Rage Powder', 'Fake Out', 'Whirlwind']), [
    'Fake Out',
    'Rage Powder',
    'Dragon Tail',
    'Whirlwind',
    'Outrage',
  ]);
});
test('the status moves stand in his order of kinds', () => {
  const kinds = [
    'Spore',
    'Yawn',
    'Thunder Wave',
    'Toxic',
    'Will-O-Wisp',
    'Stealth Rock',
    'Leech Seed',
    'Encore',
    'Taunt',
    'Disable',
    'Swords Dance',
    'Charm',
    'Tailwind',
    'Defog',
    'Trick',
  ];
  assert.deepEqual(order([], [...kinds].reverse()), kinds);
  // Sleep, paralysis, poison, burn: "It probably goes sleep, paralysis, poisoned, burn".
  assert.deepEqual(order([], ['Will-O-Wisp', 'Toxic', 'Glare', 'Sleep Powder']), [
    'Sleep Powder',
    'Glare',
    'Toxic',
    'Will-O-Wisp',
  ]);
  // A move that lowers the damage they take stands under one that raises the damage they deal, and above the speed
  // and field moves ("So switch 5 and 4").
  assert.deepEqual(order([], ['Trick Room', 'Rain Dance', 'Reflect', 'Iron Defense', 'Nasty Plot']), [
    'Nasty Plot',
    'Reflect',
    'Iron Defense',
    'Trick Room',
    'Rain Dance',
  ]);
});
test('the last group reads healing moves, Substitute, moves that switch their user out, then protect moves', () => {
  assert.deepEqual(order([], ['Protect', 'Teleport', 'Substitute', 'Recover', 'Haze']), [
    'Haze',
    'Recover',
    'Substitute',
    'Teleport',
    'Protect',
  ]);
  // Parting Shot switches its user out, so it stands there and not beside Charm.
  assert.deepEqual(order([], ['Wide Guard', 'Parting Shot', 'Charm', 'Wish']), [
    'Charm',
    'Wish',
    'Parting Shot',
    'Wide Guard',
  ]);
  for (const name of [
    'Protect',
    'Detect',
    'Wide Guard',
    'Quick Guard',
    'Baneful Bunker',
    'Spiky Shield',
    "King's Shield",
  ])
    assert.equal(statusKind(Dex.moves.get(name)), 'protects', name);
});
test('Perish Song and a move with no base power count as damaging moves and stand first in their group', () => {
  assert.deepEqual(order(['Ghost'], ['Shadow Ball', 'Night Shade', 'Perish Song', 'Thunderbolt', 'Seismic Toss']), [
    'Night Shade',
    'Shadow Ball',
    'Perish Song',
    'Seismic Toss',
    'Thunderbolt',
  ]);
});
test('two moves the order cannot tell apart keep the order they came in, and the list given is not changed', () => {
  const given = ['Thunderbolt', 'Ice Beam', 'Surf'];
  assert.deepEqual(order([], given), ['Thunderbolt', 'Ice Beam', 'Surf']);
  assert.deepEqual(order([], ['Surf', 'Ice Beam', 'Thunderbolt']), ['Surf', 'Ice Beam', 'Thunderbolt']);
  assert.deepEqual(given, ['Thunderbolt', 'Ice Beam', 'Surf']);
  // Objects with an id are read by their id, or by what `idOf` says.
  assert.deepEqual(
    orderTheirMoves([{id: 'protect'}, {id: 'surf'}], {types: ['Water']}).map(move => move.id),
    ['surf', 'protect'],
  );
  assert.deepEqual(
    orderTheirMoves([{move: 'Protect'}, {move: 'Surf'}], {idOf: entry => entry.move}).map(entry => entry.move),
    ['Surf', 'Protect'],
  );
  // A move the data does not know stands with the other status moves and breaks nothing.
  assert.deepEqual(order([], ['Protect', 'No Such Move', 'Surf']), ['Surf', 'No Such Move', 'Protect']);
});
test("a format's changes to a move's power and type are read", () => {
  // Pokémon Champions gives Anchor Shot 90 power (src/champions-moves.json); it has 80 in Gen 9.
  assert.deepEqual(order(['Steel'], ['Anchor Shot', 'Iron Head']), ['Anchor Shot', 'Iron Head']);
  assert.deepEqual(order(['Steel'], ['Anchor Shot', 'Iron Head'], {changes: {anchorshot: {basePower: 90}}}), [
    'Iron Head',
    'Anchor Shot',
  ]);
  assert.equal(moveOrderKey('surf', {types: ['Fire'], changes: {surf: {type: 'Fire'}}})[0], 1);
});
test('STAB types are the Pokémon own types, and its Tera type too once it has Terastallized', () => {
  assert.deepEqual(stabTypes({name: 'Arcanine', types: ['Fire']}), ['Fire']);
  // A Terastallized Pokémon shows its Tera type alone and keeps STAB on the types it had.
  assert.deepEqual(stabTypes({name: 'Arcanine', types: ['Water'], terastallized: 'Water'}), ['Fire', 'Water']);
  // The Tera type it has not used yet gives no STAB.
  assert.deepEqual(stabTypes({name: 'Arcanine', types: ['Fire'], teraType: 'Water'}), ['Fire']);
  assert.deepEqual(stabTypes(null), []);
  assert.deepEqual(stabTypes({index: 1, name: ''}), []);
});
