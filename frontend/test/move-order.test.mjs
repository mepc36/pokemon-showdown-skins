import test from 'node:test';
import assert from 'node:assert/strict';
import {Dex} from '@pkmn/dex';
import {orderTheirMoves, moveOrderKey, statusKind, stabTypes} from '../src/move-order.mjs';

// v1.101.0 (Martin, 2026-12-29: "Add a rule for how opponent moves are ordered in side pnanel and on roster mon
// buttons. This should be true for any format"). The examples below are the ones he was shown and corrected.
const order = (types, moves, options = {}) => orderTheirMoves(moves, {types, ...options});

test('Fake Out stands first, and the stronger of two moves of one group stands before the weaker', () => {
  // He first asked for the weaker move first (11:17: "I want throat chop first. We should put the LESS damaging move
  // first when theyre int he same category"), saw it spelled out at 15:05 ("I think that is the wrong rule"), and
  // said "Yes" to these three examples with the stronger move first.
  assert.deepEqual(order(['Fire', 'Dark'], ['Throat Chop', 'Flare Blitz', 'Fake Out', 'Parting Shot']), [
    'Fake Out',
    'Flare Blitz',
    'Throat Chop',
    'Parting Shot',
  ]);
});
test('inside a group the priority move stands after the ordinary moves, and a move that switches its user out is last', () => {
  // "variable moves like rage fist last respects etc should be treated as their bsae non variable dmg", so Last
  // Respects counts as 50 and stands under Wave Crash. "Switching moves go last. That overrules the least to msot
  // damaging rule".
  assert.deepEqual(order(['Water', 'Ghost'], ['Last Respects', 'Flip Turn', 'Wave Crash', 'Aqua Jet']), [
    'Wave Crash',
    'Last Respects',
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
    'Icicle Crash',
    'Avalanche',
    'Ice Shard',
  ]);
});
test('STAB moves stand before the other damaging moves, then status moves, then the last group', () => {
  assert.deepEqual(
    order(['Fire', 'Dark'], ['Flare Blitz', 'Knock Off', 'Close Combat', 'Will-O-Wisp', 'Parting Shot', 'Earthquake']),
    ['Flare Blitz', 'Knock Off', 'Close Combat', 'Earthquake', 'Will-O-Wisp', 'Parting Shot'],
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
test('Perish Song and a move with no base power count as damaging moves of power 0, after the ones with a power', () => {
  assert.deepEqual(order(['Ghost'], ['Night Shade', 'Shadow Ball', 'Perish Song', 'Seismic Toss', 'Thunderbolt']), [
    'Shadow Ball',
    'Night Shade',
    'Thunderbolt',
    'Perish Song',
    'Seismic Toss',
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
  // Pokémon Champions gives Anchor Shot 90 power (src/champions-moves.json); it has 80 in Gen 9, as Iron Head has.
  assert.deepEqual(order(['Steel'], ['Iron Head', 'Anchor Shot']), ['Iron Head', 'Anchor Shot']);
  assert.deepEqual(order(['Steel'], ['Iron Head', 'Anchor Shot'], {changes: {anchorshot: {basePower: 90}}}), [
    'Anchor Shot',
    'Iron Head',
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
