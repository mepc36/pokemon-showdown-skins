import test from 'node:test';
import assert from 'node:assert/strict';
import {
  moveInformation,
  fullPP,
  opponentSlots,
  rosterOrder,
  pokemonSpeed,
  replaySlots,
  foeSixState,
  sixPlaces,
  ownSixState,
  OWN_SIX_WORDS,
  FOE_SIX_WORDS,
  natureEffect,
  championsStatRange,
  statMarks,
  baseSpeciesId,
  baseSpeciesName,
  megaFormOf,
} from '../src/information.mjs';
import {Dex} from '@pkmn/dex';

test('unrevealed opponent slots stay unknown without inferred sets', () => {
  const slots = opponentSlots({pokemon: []});
  assert.equal(slots.length, 6);
  assert.deepEqual(
    slots.map(p => p.index),
    [1, 2, 3, 4, 5, 6],
  );
  assert.ok(slots.every(p => !p.revealed && !p.item && !p.ability && !p.teraType && !p.moves.length));
  const knownSpecies = opponentSlots({
    pokemon: [
      {
        speciesForme: 'Landorus',
        hp: 31,
        maxhp: 100,
        // A private/request-style moves array must never become an opponent reveal.
        moves: ['earthpower'],
        moveTrack: [],
      },
    ],
  })[0];
  assert.equal(knownSpecies.ability, '');
  assert.equal(knownSpecies.item, '');
  assert.deepEqual(knownSpecies.moves, []);
});

test('public opponent HP, fainting, reveals and copied moves are represented, each move with the PP it has used', () => {
  const pokemon = {
    speciesForme: 'Rotom-Wash',
    hp: 16,
    maxhp: 48,
    status: 'par',
    ability: 'Levitate',
    prevItem: 'Leftovers',
    prevItemEffect: 'knocked off',
    terastallized: 'Electric',
    moveTrack: [
      ['Hydro Pump', 2],
      ['*Shadow Ball', 1],
    ],
  };
  const side = {pokemon: [pokemon], active: [pokemon]};
  const p = opponentSlots(side)[0];
  assert.equal(p.health, '~33% HP');
  assert.equal(p.active, true);
  assert.equal(p.item, '');
  assert.equal(p.previousItem, 'Leftovers');
  assert.equal(p.teraType, 'Electric');
  assert.deepEqual(p.moves, [
    {id: 'hydropump', name: 'Hydro Pump', copied: false, used: 2},
    {id: 'shadowball', name: 'Shadow Ball', copied: true, used: 1},
  ]);
  pokemon.fainted = true;
  assert.equal(opponentSlots(side)[0].health, 'Fainted');
  assert.equal(opponentSlots(side)[0].percent, 0);
  assert.equal(opponentSlots(null).filter(p => p.revealed).length, 0);
});

test('move information uses current request PP and distinguishes baseline from variable damage', () => {
  const move = moveInformation('shadowball', {pp: 2, maxpp: 24, disabled: true});
  assert.equal(move.power, 80);
  assert.equal(move.accuracy, '100%');
  assert.equal(move.pp, '2/24');
  assert.equal(move.disabled, true);
  assert.match(move.description, /20%/);
  assert.equal(moveInformation('nastyplot').power, '—');
  assert.equal(moveInformation('nastyplot').accuracy, 'No accuracy check');
  assert.equal(moveInformation('gyroball').power, 'Variable');
  assert.equal(moveInformation('seismictoss').power, 'User’s level');
  assert.equal(moveInformation('dragonrage').power, '40 damage');
  assert.equal(moveInformation('fissure').power, 'One-hit KO');
  assert.equal(moveInformation('quickattack').priority, '+1');
  assert.equal(moveInformation('shadowball').pp, '24/24', 'a move nobody has used reads full over full');
});

// v1.52.0 (Martin, 2026-12-03): the move page shows PP remaining over full PP, like 15/20 or 0/1, and never "base PP".
test('PP reads as remaining over full for every Pokémon, counted from the PP the battle has shown used', () => {
  // Full PP as Showdown's tooltip works it out: raised by three fifths, except a move with 1 PP or one that takes no PP Ups.
  assert.equal(fullPP(Dex.moves.get('shadowball')), 24);
  assert.equal(fullPP(Dex.moves.get('fireblast')), 8);
  assert.equal(fullPP(Dex.moves.get('revivalblessing')), 1);
  assert.equal(fullPP(Dex.moves.get('shadowball'), {copied: true}), 5, 'a move copied by Transform has 5');
  // A Pokémon Champions battle: (PP / 5 + 1) * 4, on a PP capped at 20.
  assert.equal(fullPP({pp: 5}, {champions: true}), 8);
  assert.equal(fullPP({pp: 40}, {champions: true}), 20);
  assert.equal(fullPP({pp: 1}, {champions: true}), 1);
  // Their move: full PP less what they have been seen to use. Two uses of Fire Blast leave 6/8.
  assert.equal(moveInformation('fireblast', null, null, {used: 2}).pp, '6/8');
  assert.equal(moveInformation('fireblast', null, null, {used: 0}).pp, '8/8');
  assert.equal(moveInformation('fireblast', null, null, {used: 11}).pp, '0/8', 'never below zero');
  assert.equal(
    moveInformation('fireblast', null, null, {used: Infinity}).pp,
    '0/8',
    'Showdown marks a move known to be empty with Infinity',
  );
  assert.equal(moveInformation('revivalblessing', null, null, {used: 1}).pp, '0/1');
  assert.equal(moveInformation('shadowball', null, null, {used: 1, copied: true}).pp, '4/5');
  // Your benched Pokémon: the full PP the server sent, and the lower of its last sent count and the counted one.
  assert.equal(
    moveInformation('shadowball', {maxpp: 24}, null, {used: 3, left: 22}).pp,
    '21/24',
    'the battle showed a use after the last request',
  );
  assert.equal(
    moveInformation('shadowball', {maxpp: 24}, null, {used: 1, left: 20}).pp,
    '20/24',
    'the server knew of a loss the count missed',
  );
  // Your Pokémon on the field: the server's own numbers win over any count.
  assert.equal(moveInformation('shadowball', {pp: 15, maxpp: 24}, null, {used: 1}).pp, '15/24');
  for (const text of [
    moveInformation('protect').pp,
    moveInformation('protect', {pp: 3, maxpp: 16}).pp,
    moveInformation('protect', null, null, {used: 2}).pp,
  ])
    assert.doesNotMatch(text, /base PP| \/ |—/);
});

test('own Speed follows request identity rather than renderer party order', () => {
  const active = {ident: 'p1: Grumpig', volatiles: {}},
    bench = {ident: 'p1: Palossand', volatiles: {}};
  const request = {ident: active.ident, active: true, stats: {spe: 200}};
  const battle = {
    myPokemon: [request, {ident: bench.ident, stats: {spe: 102}}],
    mySide: {pokemon: [bench, active], active: [active]},
    atQueueEnd: true,
    scene: {
      tooltips: {
        calculateModifiedStats(pokemon, server) {
          assert.equal(pokemon, active);
          assert.equal(server, request);
          return {spe: 300};
        },
      },
    },
  };
  assert.deepEqual([pokemonSpeed(battle, 'own', 1).value, pokemonSpeed(battle, 'own', 1).modified], [200, 300]);
  assert.equal(pokemonSpeed(battle, 'own', 2).value, 102);
  assert.equal(pokemonSpeed(battle, 'own', 2).modified, undefined);
  battle.atQueueEnd = false;
  assert.equal(
    pokemonSpeed(battle, 'own', 1).modified,
    undefined,
    'replay must not mix old boosts with the latest request',
  );
  battle.atQueueEnd = true;
  active.fainted = true;
  assert.equal(pokemonSpeed(battle, 'own', 1).modified, undefined);
  battle.mySide.active = [bench];
  active.fainted = false;
  assert.equal(pokemonSpeed(battle, 'own', 1).modified, undefined, 'request and displayed active Pokémon must agree');
});

test('missing own stats and unrevealed opponents do not acquire invented Speed', () => {
  const battle = {
    myPokemon: [{ident: 'p1: Grumpig'}],
    mySide: {pokemon: [], active: []},
    farSide: {pokemon: []},
    scene: {tooltips: {}},
  };
  for (const [side, index] of [
    ['own', 1],
    ['opponent', 1],
    ['opponent', 6],
    ['own', 0],
    ['own', 7],
    ['own', 1.5],
  ]) {
    assert.equal(pokemonSpeed(battle, side, index).kind, 'unknown');
  }
  assert.equal(pokemonSpeed(null, 'own', 1).kind, 'unknown');
});

test('opponent Speed uses only public species estimates, not the private team', () => {
  const raikou = {speciesForme: 'Raikou', getSpecies: () => ({exists: true})};
  const battle = {
    get myPokemon() {
      throw new Error('Opponent must never read the private request');
    },
    farSide: {pokemon: [raikou]},
    tier: '[Gen 9] Random Battle',
    gen: 9,
    scene: {
      tooltips: {
        getSpeedRange(pokemon) {
          assert.equal(pokemon, raikou);
          return {min: 193, ev84: 236, max: 270};
        },
      },
    },
  };
  const speed = pokemonSpeed(battle, 'opponent', 1);
  assert.equal(speed.kind, 'estimate');
  assert.equal(speed.value, '193 or 236');
  assert.equal(speed.modified, undefined);
  assert.match(speed.note, /not a revealed stat/);
  battle.tier = '[Gen 9] OU';
  assert.equal(pokemonSpeed(battle, 'opponent', 1).value, '193–270');
  battle.gen = 1;
  battle.tier = '[Gen 1] Random Battle';
  assert.equal(pokemonSpeed(battle, 'opponent', 1).value, '270');
});

test('Transform uses an estimate instead of reporting the original private stat as current', () => {
  const ditto = {
    ident: 'p1: Ditto',
    speciesForme: 'Ditto',
    volatiles: {transform: []},
    getSpecies: () => ({exists: true}),
  };
  const battle = {
    myPokemon: [{ident: ditto.ident, stats: {spe: 150}, active: true}],
    mySide: {pokemon: [ditto], active: [ditto]},
    atQueueEnd: true,
    tier: '[Gen 9] Random Battle',
    gen: 9,
    scene: {tooltips: {getSpeedRange: () => ({min: 193, ev84: 236, max: 270})}},
  };
  assert.equal(pokemonSpeed(battle, 'own', 1).kind, 'estimate');
  assert.equal(pokemonSpeed(battle, 'own', 1).value, '193 or 236');
});

test('known moves are not replaced by Struggle or a restricted action request', async () => {
  const {knownOwnMoves} = await import('../src/information.mjs');
  const pokemon = {ident: 'p1: Raikou', active: true, moves: ['thunderbolt', 'scald', 'calmmind', 'substitute']};
  const request = {side: {pokemon: [pokemon]}, active: [{moves: [{id: 'struggle', pp: 1}]}]};
  assert.deepEqual(
    knownOwnMoves(pokemon, request).map(m => m.id),
    pokemon.moves,
  );
  assert.ok(knownOwnMoves(pokemon, request).every(m => !m.current));
  request.active[0].moves = [{id: 'thunderbolt', pp: 0, maxpp: 24, disabled: true}];
  assert.equal(knownOwnMoves(pokemon, request)[0].current.pp, 0);
  assert.equal(knownOwnMoves(pokemon, request).length, 4);
});

test('known own move PP cannot come from another active Pokémon or a stale request', async () => {
  const {knownOwnMoves} = await import('../src/information.mjs');
  const pokemon = {ident: 'p1: Ditto', active: true, moves: ['thunderbolt', 'scald']};
  const request = {
    side: {pokemon: [{ident: 'p1: Raikou', active: true}]},
    active: [{moves: [{id: 'thunderbolt', pp: 9}]}],
  };
  assert.deepEqual(
    knownOwnMoves(pokemon, request).map(m => m.id),
    ['thunderbolt', 'scald'],
  );
  assert.ok(knownOwnMoves(pokemon, request).every(m => !m.current));
  assert.ok(knownOwnMoves(pokemon, {wait: true}).every(m => !m.current));
});

test('own Attack, Defense, Sp. Atk and Sp. Def use exact private stats for every slot', async () => {
  const {ownPokemonStats} = await import('../src/information.mjs');
  const stats = {atk: 143, def: 205, spa: 311, spd: 178, spe: 250};
  const battle = {
    myPokemon: [
      {ident: 'p1: first', stats},
      {ident: 'p1: bench', stats: {...stats, atk: 222}},
    ],
    mySide: {
      pokemon: [
        {ident: 'p1: bench', volatiles: {}},
        {ident: 'p1: first', volatiles: {}},
      ],
    },
  };
  assert.deepEqual(ownPokemonStats(battle, 1).entries, [
    ['Attack', 143],
    ['Defense', 205],
    ['Sp. Atk', 311],
    ['Sp. Def', 178],
  ]);
  assert.equal(ownPokemonStats(battle, 2).entries[0][1], 222);
  assert.ok(ownPokemonStats(battle, 7).entries.every(([, value]) => value === 'Unknown'));
});

test('missing stats stay unknown and Transform labels original rather than copied stats', async () => {
  const {ownPokemonStats} = await import('../src/information.mjs');
  const battle = {
    myPokemon: [{ident: 'p1: Ditto', stats: {atk: 150, def: NaN, spa: 0}}],
    mySide: {pokemon: [{ident: 'p1: Ditto', volatiles: {transform: ['transform']}}]},
  };
  const value = ownPokemonStats(battle, 1);
  assert.match(value.label, /Original stats/);
  assert.match(value.note, /not the copied/);
  assert.deepEqual(
    value.entries.map(([, n]) => n),
    [150, 'Unknown', 'Unknown', 'Unknown'],
  );
});

test('identity exposes species types and possible abilities without claiming a reveal', async () => {
  const {speciesInformation} = await import('../src/information.mjs');
  assert.deepEqual(speciesInformation('Camerupt').types, ['Fire', 'Ground']);
  assert.ok(speciesInformation('Ursaring').abilities.includes('Guts'));
  assert.deepEqual(speciesInformation('Not revealed').types, []);
  const p = opponentSlots({pokemon: [{speciesForme: 'Landorus', gender: 'M', hp: 100, maxhp: 100}]})[0];
  assert.equal(p.gender, 'M');
  assert.equal(p.ability, '');
});

test('own roster order keeps the lead first and maps each slot to its current request index', async () => {
  const {stableOwnOrder} = await import('../src/information.mjs');
  const lead = {ident: 'p1: Grumpig', active: true},
    bench = {ident: 'p1: Palossand'},
    third = {ident: 'p1: Excadrill'};
  const first = stableOwnOrder([lead, bench, third]);
  assert.deepEqual(first.order, ['p1: Grumpig', 'p1: Palossand', 'p1: Excadrill']);
  assert.deepEqual(
    first.team.map(p => p.serverIndex),
    [1, 2, 3],
  );
  // After switching, the server lists the new active Pokémon first.
  const after = stableOwnOrder([{...third, active: true}, bench, {...lead, active: false}], first.order);
  assert.deepEqual(
    after.team.map(p => p.ident),
    ['p1: Grumpig', 'p1: Palossand', 'p1: Excadrill'],
  );
  assert.deepEqual(
    after.team.map(p => p.serverIndex),
    [3, 2, 1],
  );
  assert.equal(after.team[2].active, true);
  // A missing ident is not shown, but the remembered order survives until it returns.
  const partial = stableOwnOrder([bench, third], after.order);
  assert.deepEqual(
    partial.team.map(p => p.ident),
    ['p1: Palossand', 'p1: Excadrill'],
  );
  assert.deepEqual(stableOwnOrder([], partial.order).order, after.order);
  assert.deepEqual(
    stableOwnOrder([third, lead, bench], partial.order).team.map(p => p.ident),
    ['p1: Grumpig', 'p1: Palossand', 'p1: Excadrill'],
  );
});

test('exact HP reads current/full with the percentage to one decimal place', async () => {
  const {ownExactHealth} = await import('../src/information.mjs');
  const battle = {
    mySide: {
      pokemon: [
        {ident: 'p1: Grumpig', hp: 75, maxhp: 301, status: 'par'},
        {ident: 'p1: Breloom', hp: 0, maxhp: 261, fainted: true},
      ],
    },
  };
  assert.equal(ownExactHealth(battle, {ident: 'p1: Grumpig', condition: '301/301'}), '75/301 (24.9%)');
  assert.equal(ownExactHealth(null, {ident: 'p1: Grumpig', condition: '100/200'}), '100/200 (50%)');
  assert.equal(ownExactHealth(null, {ident: 'p1: Grumpig', condition: '297/297 par'}), '297/297 (100%)');
  assert.equal(ownExactHealth(battle, {ident: 'p1: Breloom', condition: '0 fnt'}), '0/261 (0%)');
  assert.equal(ownExactHealth(null, {ident: 'p1: Breloom', condition: '0 fnt'}), '0 (0%)');
  assert.equal(ownExactHealth(null, {ident: 'p1: Breloom', condition: ''}), '—');
});

test('own roster HP follows the renderer copy and falls back to the request when it has none', async () => {
  const {ownDisplayedHealth} = await import('../src/information.mjs');
  const request = {ident: 'p1: Grumpig', condition: '100/297'};
  // The request already knows this turn’s result; the renderer has not animated it yet.
  const battle = {mySide: {pokemon: [{ident: 'p1: Grumpig', hp: 297, maxhp: 297, status: 'par'}]}};
  assert.deepEqual(ownDisplayedHealth(battle, request), {percent: 100, fainted: false, condition: '297/297 par'});
  battle.mySide.pokemon[0].hp = 0;
  battle.mySide.pokemon[0].fainted = true;
  assert.deepEqual(ownDisplayedHealth(battle, request), {percent: 0, fainted: true, condition: '0 fnt'});
  // Bench Pokémon the renderer has never seen use the request.
  assert.deepEqual(
    ownDisplayedHealth(battle, {ident: 'p1: Breloom', condition: '118/324'}).percent,
    Math.max(0, (118 / 324) * 100),
  );
  assert.equal(ownDisplayedHealth(null, {ident: 'p1: Breloom', condition: '0 fnt'}).fainted, true);
  assert.deepEqual(
    ownDisplayedHealth(battle, {ident: 'p1: Breloom', condition: '0 fnt par'}, true),
    {percent: 100, fainted: false, condition: ''},
    'a replay shows unseen Pokémon at full health with no status',
  );
  assert.deepEqual(ownDisplayedHealth(battle, {ident: 'p1: Breloom', condition: '12/324 par'}, true), {
    percent: 100,
    fainted: false,
    condition: '324/324',
  });
  assert.equal(ownDisplayedHealth(null, {ident: 'p1: Breloom', condition: '0 fnt'}).percent, 0);
});

test('your row runs active, alive in the order first seen, then fainted', () => {
  const own = (index, state = {}) => ({index, revealed: true, active: false, fainted: false, ...state});
  const order = slots => rosterOrder(slots).map(slot => slot.index);
  assert.deepEqual(
    order([own(1), own(2, {fainted: true}), own(3, {active: true}), own(4), own(5, {fainted: true}), own(6)]),
    [3, 1, 4, 6, 2, 5],
  );
  // Your active Pokémon faints: the request still marks it active, so it stays first until you send the next one in.
  assert.deepEqual(
    order([own(1), own(2, {fainted: true}), own(3, {active: true, fainted: true}), own(4)]),
    [3, 1, 4, 2],
  );
  // Between battles the six empty slots keep their order.
  assert.deepEqual(
    order([1, 2, 3, 4, 5, 6].map(index => ({index, revealed: false, active: false, fainted: false}))),
    [1, 2, 3, 4, 5, 6],
  );
});

test('the Foe row runs active, revealed and alive, not revealed, then fainted', () => {
  const lead = {speciesForme: 'Landorus', hp: 0, maxhp: 100, fainted: true};
  const second = {speciesForme: 'Rotom-Wash', hp: 50, maxhp: 100};
  const third = {speciesForme: 'Raichu', hp: 80, maxhp: 100};
  const fourth = {speciesForme: 'Breloom', hp: 100, maxhp: 100};
  const side = {pokemon: [lead, second, third, fourth], active: [third], lastPokemon: second};
  const order = slots => rosterOrder(slots).map(slot => slot.index);
  assert.deepEqual(order(opponentSlots(side)), [3, 2, 4, 5, 6, 1]);
  // Reveal order decides inside a group, and the slots keep their own index.
  assert.deepEqual(
    opponentSlots(side).map(slot => slot.index),
    [1, 2, 3, 4, 5, 6],
  );
  // The active Pokémon faints: it stays first until the replacement comes in.
  third.fainted = true;
  third.hp = 0;
  side.active = [null];
  side.lastPokemon = third;
  assert.equal(opponentSlots(side)[2].active, false);
  assert.deepEqual(order(opponentSlots(side)), [3, 2, 4, 5, 6, 1]);
  // The replacement comes in: the fainted one joins the other fainted Pokémon.
  side.active = [fourth];
  assert.deepEqual(order(opponentSlots(side)), [4, 2, 5, 6, 1, 3]);
  assert.deepEqual(order(opponentSlots(null)), [1, 2, 3, 4, 5, 6]);
});

test('a benched own Pokémon reads the request once the renderer has caught up, so a Regenerator heal shows', async () => {
  const {ownDisplayedHealth, ownExactHealth} = await import('../src/information.mjs');
  // Amoonguss left the field at 100/336; Regenerator healed 112 at the switch-out, which no log line reports.
  const amoonguss = {ident: 'p1: Amoonguss', hp: 100, maxhp: 336, status: ''},
    grumpig = {ident: 'p1: Grumpig', hp: 297, maxhp: 297, status: ''};
  const battle = {atQueueEnd: true, mySide: {pokemon: [amoonguss, grumpig], active: [grumpig]}};
  const benched = {ident: 'p1: Amoonguss', condition: '212/336', active: false};
  assert.deepEqual(ownDisplayedHealth(battle, benched), {
    percent: (212 / 336) * 100,
    fainted: false,
    condition: '212/336',
  });
  assert.equal(ownExactHealth(battle, benched), '212/336 (63.1%)');
  // While lines are still playing, the renderer's copy stays in charge: nothing shows before its animation.
  battle.atQueueEnd = false;
  assert.equal(ownDisplayedHealth(battle, benched).condition, '100/336');
  battle.atQueueEnd = true;
  // A replay never reads the request's end state.
  assert.equal(ownDisplayedHealth(battle, benched, true).condition, '100/336');
  // After the battle has ended the last request is a turn old, so the renderer's copy is read.
  assert.equal(ownDisplayedHealth(battle, benched, false, false).condition, '100/336');
  assert.equal(ownExactHealth(battle, benched, false, false), '100/336 (29.8%)');
  // The request already has it on the bench but the renderer still shows it on the field: the switch has not played.
  battle.mySide.active = [amoonguss];
  assert.equal(ownDisplayedHealth(battle, benched).condition, '100/336');
  // The renderer shows it on the bench but the request has it active: it is coming in, and its entry has not played.
  battle.mySide.active = [grumpig];
  assert.equal(ownDisplayedHealth(battle, {...benched, active: true}).condition, '100/336');
  // The active Pokémon always reads the renderer's copy.
  assert.equal(
    ownDisplayedHealth(battle, {ident: 'p1: Grumpig', condition: '50/297', active: true}).condition,
    '297/297',
  );
  // Natural Cure works the same way: the status is gone in the request with no line in the log.
  amoonguss.status = 'par';
  assert.equal(ownDisplayedHealth(battle, {...benched, condition: '100/336'}).condition, '100/336');
  // A fainted Pokémon on the bench stays fainted.
  amoonguss.hp = 0;
  amoonguss.fainted = true;
  assert.deepEqual(ownDisplayedHealth(battle, {...benched, condition: '0 fnt'}), {
    percent: 0,
    fainted: true,
    condition: '0 fnt',
  });
});
test('a benched opponent known to have Regenerator shows the heal it got when it left', async () => {
  const {regeneratorEstimate} = await import('../src/information.mjs');
  const slot = {
    index: 2,
    revealed: true,
    active: false,
    fainted: false,
    transformed: false,
    percent: 40,
    health: '~40% HP',
    ability: '',
    name: 'Amoonguss',
  };
  assert.equal(regeneratorEstimate(slot), slot, 'nothing is added while the ability is unknown');
  const healed = regeneratorEstimate(slot, 'Regenerator');
  assert.equal(Math.round(healed.percent * 10) / 10, 73.3);
  assert.equal(healed.health, '~73% HP');
  assert.equal(
    regeneratorEstimate({...slot, ability: 'Regenerator'}).health,
    '~73% HP',
    'a revealed Regenerator counts',
  );
  assert.equal(
    regeneratorEstimate({...slot, ability: 'Effect Spore'}, 'Regenerator').percent,
    40,
    'a different revealed ability means no heal',
  );
  assert.equal(regeneratorEstimate({...slot, percent: 80}, 'Regenerator').percent, 100, 'the heal stops at full HP');
  assert.equal(regeneratorEstimate({...slot, percent: 80}, 'Regenerator').health, '~100% HP');
  for (const other of [
    {active: true},
    {fainted: true, percent: 0},
    {percent: null},
    {percent: 100},
    {revealed: false},
    {transformed: true},
  ]) {
    const untouched = {...slot, ...other};
    assert.equal(regeneratorEstimate(untouched, 'Regenerator'), untouched);
  }
});

test('a Pokémon that leaves under Gastro Acid or Neutralizing Gas is known to have left with its ability off', async () => {
  const {leftWithAbilityOff} = await import('../src/information.mjs');
  const start = [
    '|switch|p1a: Grumpig|Grumpig, L92, F|297/297',
    '|switch|p2a: Alomomola|Alomomola, L88|100/100',
    '|turn|1',
  ];
  const leave = '|switch|p2a: Landorus|Landorus, L76, M|100/100',
    back = '|switch|p2a: Alomomola|Alomomola, L88|73/100';
  assert.deepEqual([...leftWithAbilityOff([...start, leave])], [], 'an ordinary switch-out');
  assert.deepEqual([...leftWithAbilityOff(start)], [], 'nobody has left yet');
  // Gastro Acid.
  const acid = [...start, '|move|p1a: Grumpig|Gastro Acid|p2a: Alomomola', '|-endability|p2a: Alomomola', leave];
  assert.deepEqual([...leftWithAbilityOff(acid)], ['p2: Alomomola']);
  assert.deepEqual([...leftWithAbilityOff(acid.slice(0, -1))], [], 'it counts only once the Pokémon has left');
  assert.deepEqual(
    [...leftWithAbilityOff([...acid, back, leave])],
    [],
    'Gastro Acid ends when it leaves; its next switch-out heals',
  );
  assert.deepEqual(
    [...leftWithAbilityOff([...start, '|-endability|p2a: Alomomola', '|drag|p2a: Landorus|Landorus, L76, M|100/100'])],
    ['p2: Alomomola'],
    'being dragged out counts as leaving',
  );
  // Neutralizing Gas, held by either side.
  const gasOn = '|-ability|p1a: Weezing|Neutralizing Gas',
    gasOff = '|-end|p1a: Weezing|ability: Neutralizing Gas';
  const gas = [...start, '|switch|p1a: Weezing|Weezing-Galar, L88|300/300', gasOn, leave];
  assert.deepEqual([...leftWithAbilityOff(gas)], ['p2: Alomomola']);
  assert.deepEqual(
    [
      ...leftWithAbilityOff([
        ...start,
        '|switch|p1a: Weezing|Weezing-Galar, L88|300/300',
        gasOn,
        gasOff,
        '|switch|p1a: Grumpig|Grumpig, L92, F|297/297',
        leave,
      ]),
    ],
    [],
    'the gas was gone before it left',
  );
  assert.deepEqual(
    [
      ...leftWithAbilityOff([
        ...start,
        '|switch|p1a: Weezing|Weezing-Galar, L88|300/300',
        gasOn,
        '|faint|p1a: Weezing',
        leave,
      ]),
    ],
    [],
    'a fainted holder gives off no gas',
  );
  // Landorus left while the gas was still on; Alomomola's second switch-out came after the gas had gone.
  assert.deepEqual(
    [...leftWithAbilityOff([...gas, back, gasOff, '|switch|p1a: Grumpig|Grumpig, L92, F|297/297', leave])],
    ['p2: Landorus'],
    'a later switch-out with the gas gone heals again',
  );
  // A Pokémon coming in with the gas does not stop the heal of the one it replaces: that one had already left.
  assert.deepEqual(
    [
      ...leftWithAbilityOff([
        ...start,
        '|switch|p2a: Weezing|Weezing-Galar, L88|100/100',
        '|-ability|p2a: Weezing|Neutralizing Gas',
      ]),
    ],
    [],
  );
  // Baton Pass hands Gastro Acid to the Pokémon that comes in.
  const passed = [
    '|switch|p1a: Grumpig|Grumpig, L92, F|297/297',
    '|switch|p2a: Landorus|Landorus, L76, M|100/100',
    '|-endability|p2a: Landorus',
    '|switch|p2a: Alomomola|Alomomola, L88|100/100|[from] Baton Pass',
    leave,
  ];
  assert.deepEqual([...leftWithAbilityOff(passed)].sort(), ['p2: Alomomola', 'p2: Landorus']);
  // Each side is kept apart, and lines that name no field position are skipped.
  assert.deepEqual(
    [
      ...leftWithAbilityOff([
        '|turn|4',
        '|-weather|RainDance',
        '|-endability|p1a: Grumpig',
        '|switch|p2a: Landorus|Landorus, L76, M|100/100',
        '|switch|p2a: Alomomola|Alomomola, L88|100/100',
      ]),
    ],
    [],
  );
});

test("a format's move changes replace the Gen 9 numbers only when they are passed in", async () => {
  const champions = JSON.parse(
    await (await import('node:fs/promises')).readFile(new URL('../src/champions-moves.json', import.meta.url), 'utf8'),
  );
  assert.equal(moveInformation('protect').pp, '16/16');
  const full = (champions.moves.protect.pp / 5 + 1) * 4;
  assert.equal(moveInformation('protect', null, champions.moves.protect, {champions: true}).pp, `${full}/${full}`);
  assert.notEqual(champions.moves.protect.pp, 10);
  assert.equal(moveInformation('protect', null, null).pp, '16/16', 'a random battle passes no changes');
});

test('during a replay their roster keeps what the whole battle showed and follows the replay for what changes', () => {
  const slot = (index, name, more = {}) => ({
    index,
    revealed: true,
    name,
    level: 80,
    gender: '',
    active: false,
    fainted: false,
    faintedOnField: false,
    percent: 100,
    health: '~100% HP',
    status: '',
    types: ['Normal'],
    ability: '',
    baseAbility: '',
    item: '',
    previousItem: '',
    previousItemEffect: '',
    itemEffect: '',
    teraType: '',
    terastallized: '',
    transformed: false,
    moves: [],
    ...more,
  });
  const hidden = index => ({index, revealed: false, name: 'Not revealed', moves: []});
  // The end of the battle: Landorus fainted after showing two moves and its Tera type; Raichu came in later and ate its berry.
  const known = [
    slot(1, 'Landorus', {
      fainted: true,
      percent: 0,
      health: 'Fainted',
      ability: 'Sheer Force',
      baseAbility: 'Sheer Force',
      item: 'Life Orb',
      teraType: 'Poison',
      terastallized: 'Poison',
      types: ['Poison'],
      moves: [
        {id: 'earthpower', name: 'Earth Power', used: 5},
        {id: 'sludgewave', name: 'Sludge Wave', used: 3},
      ],
    }),
    slot(2, 'Raichu', {
      percent: 40,
      health: '~40% HP',
      previousItem: 'Sitrus Berry',
      previousItemEffect: 'eaten',
      moves: [{id: 'thunderbolt', name: 'Thunderbolt'}],
    }),
    hidden(3),
  ];
  // The first turn of the replay: only Landorus is out, at 90%, and nothing else is known yet.
  const early = replaySlots(
    [
      slot(1, 'Landorus', {
        active: true,
        percent: 90,
        health: '~90% HP',
        types: ['Ground', 'Flying'],
        moves: [{id: 'earthpower', name: 'Earth Power', used: 1}],
      }),
      hidden(2),
      hidden(3),
    ],
    known,
  );
  assert.deepEqual(
    [early[0].active, early[0].fainted, early[0].percent, early[0].types.join('/'), early[0].terastallized],
    [true, false, 90, 'Ground/Flying', ''],
  );
  assert.deepEqual(
    [early[0].ability, early[0].item, early[0].teraType, early[0].moves.map(move => move.name).join('/')],
    ['Sheer Force', 'Life Orb', 'Poison', 'Earth Power/Sludge Wave'],
  );
  // The PP a move has used follows the replay: one Earth Power so far, and Sludge Wave has not been used yet (v1.52.0).
  assert.deepEqual(
    early[0].moves.map(move => move.used),
    [1, 0],
  );
  // Raichu has not come in yet: it is on the bench at full HP, still holding the berry it eats later.
  assert.deepEqual(
    [
      early[1].revealed,
      early[1].name,
      early[1].active,
      early[1].percent,
      early[1].item,
      early[1].previousItem,
      early[1].moves[0].name,
    ],
    [true, 'Raichu', false, 100, 'Sitrus Berry', '', 'Thunderbolt'],
  );
  assert.equal(early[2].revealed, false);
  // Later in the replay Raichu has eaten the berry: from then on the item reads as lost.
  const later = replaySlots(
    [
      known[0],
      slot(2, 'Raichu', {
        active: true,
        percent: 40,
        health: '~40% HP',
        previousItem: 'Sitrus Berry',
        previousItemEffect: 'eaten',
      }),
      hidden(3),
    ],
    known,
  );
  assert.deepEqual([later[1].item, later[1].previousItem, later[1].percent], ['', 'Sitrus Berry', 40]);
  // A slot that holds another Pokémon at this point of the replay (Illusion) is left as the replay has it.
  const disguised = replaySlots([slot(1, 'Zoroark', {active: true})], [slot(1, 'Landorus', {item: 'Life Orb'})]);
  assert.deepEqual([disguised[0].name, disguised[0].item], ['Zoroark', '']);
});

test('the move a Pokémon last chose since it came in, which a Choice item locks it into', async () => {
  const {lastChosenMove, isChoiceItem} = await import('../src/information.mjs');
  const start = ['|switch|p1a: Perrserker|Perrserker, L89, F|100/100', '|switch|p2a: Tauros|Tauros, L81, M|100/100'];
  const combat = '|move|p2a: Tauros|Close Combat|p1a: Perrserker';
  assert.equal(lastChosenMove(start, 'p2a'), '', 'it has chosen nothing since it came in');
  assert.equal(lastChosenMove([...start, combat, '|turn|2'], 'p2a'), 'closecombat');
  assert.equal(lastChosenMove([...start, combat], 'p1a'), '', 'the other side has not moved');
  assert.equal(
    lastChosenMove([...start, combat, '|move|p1a: Perrserker|Iron Head|p2a: Tauros'], 'p2a'),
    'closecombat',
    'the other side’s move changes nothing',
  );
  // Leaving the field ends the lock, by a switch or by being dragged out.
  const back = '|switch|p2a: Tauros|Tauros, L81, M|60/100';
  assert.equal(lastChosenMove([...start, combat, '|switch|p2a: Cetitan|Cetitan, L82, F|100/100'], 'p2a'), '');
  assert.equal(lastChosenMove([...start, combat, '|drag|p2a: Cetitan|Cetitan, L82, F|100/100', back], 'p2a'), '');
  // A move it did not choose does not count; its own move going on does.
  const talk = '|move|p2a: Tauros|Sleep Talk|p2a: Tauros';
  assert.equal(
    lastChosenMove([...start, talk, '|move|p2a: Tauros|Body Slam|p1a: Perrserker|[from] move: Sleep Talk'], 'p2a'),
    'sleeptalk',
  );
  assert.equal(
    lastChosenMove(
      [...start, combat, '|move|p2a: Tauros|Stealth Rock|p1a: Perrserker|[from] ability: Magic Bounce'],
      'p2a',
    ),
    'closecombat',
  );
  assert.equal(
    lastChosenMove([...start, '|move|p2a: Tauros|Outrage|p1a: Perrserker|[from]lockedmove'], 'p2a'),
    'outrage',
  );
  for (const item of ['Choice Band', 'choicescarf', 'Choice Specs']) assert.equal(isChoiceItem(item), true, item);
  for (const item of ['Life Orb', 'Leftovers', '', undefined]) assert.equal(isChoiceItem(item), false, String(item));
});

// v1.64.0: their six Pokémon in their side panel in a VGC battle.
test('each of their six Pokémon has one of five looks in their side panel', () => {
  // The start of the battle: team preview has named it and it has not been on the field.
  assert.equal(foeSixState({revealed: true, seen: false, home: false, active: false, fainted: false}), 'possible');
  assert.equal(foeSixState({revealed: true, seen: true, home: false, active: true, fainted: false}), 'active');
  assert.equal(foeSixState({revealed: true, seen: true, home: false, active: false, fainted: false}), 'inactive');
  // A fainted Pokémon is fainted wherever it lies, also while it is still on the field.
  assert.equal(foeSixState({revealed: true, seen: true, home: false, active: true, fainted: true}), 'fainted');
  // Once all four they brought have been seen, the other two stayed home.
  assert.equal(foeSixState({revealed: true, seen: false, home: true, active: false, fainted: false}), 'out');
  // Every look has its words; one they did not bring has a cell again since v1.92.0.
  assert.deepEqual(Object.keys(FOE_SIX_WORDS).sort(), ['active', 'fainted', 'inactive', 'out', 'possible']);
});

// v1.102.0 (Martin, 2026-12-29: "Right now we send unbrought pokemon to far right. Instead I want to just delete their
// sprites entirely. Some only show 4 not 6. Do same for my side. Keep other presentation rules. Except make my active
// pokemon appear in far right column not far left. And my bench pokemon in left column not right column. That way mine
// and theirs are mirrors of each other"). In v1.92.0 to v1.101.0 the ones not brought stood in the right column, and
// both sides had the ones on the field at the left.
test("a side panel's Pokémon stand by column, the ones not brought have no cell, and your side mirrors theirs", () => {
  const places = (states, options) => {
    const placed = sixPlaces(
      states.map((state, at) => ({name: String(at + 1), state, order: state === 'active' ? at : 0})),
      options,
    );
    return `${placed.map(slot => `${slot.name}${slot.state[0]}@${slot.column}${slot.row}`).join(' ')} in ${placed[0].columns}`;
  };
  // Team preview, and the start before anybody is on the field: all six in the team's order, three to a row, on both
  // sides.
  assert.equal(places(Array(6).fill('possible')), '1p@11 2p@21 3p@31 4p@12 5p@22 6p@32 in 3');
  assert.equal(places(Array(6).fill('possible'), {mirror: true}), '1p@11 2p@21 3p@31 4p@12 5p@22 6p@32 in 3');
  // Your own side in a battle: the two you left behind have no cell; the two in the back stand in the left column and
  // the two on the field in the right one, each pair in the team's order.
  assert.equal(
    places(['out', 'active', 'inactive', 'out', 'active', 'inactive'], {mirror: true}),
    '2a@21 5a@22 3i@11 6i@12 in 2',
  );
  // Their side at the start: two on the field at the left, and four nobody has seen in the next two columns.
  assert.equal(
    places(['active', 'possible', 'active', 'possible', 'possible', 'possible']),
    '1a@11 3a@12 2p@21 4p@22 5p@31 6p@32 in 3',
  );
  // One of theirs in the back has been seen: it stands before the ones not seen.
  assert.equal(
    places(['active', 'possible', 'active', 'possible', 'inactive', 'possible']),
    '1a@11 3a@12 5i@21 2p@22 4p@31 6p@32 in 3',
  );
  // All four they brought are known: the two they left behind are gone, and four show in two columns.
  assert.equal(places(['active', 'out', 'active', 'inactive', 'inactive', 'out']), '1a@11 3a@12 4i@21 5i@22 in 2');
  // A fainted one that was replaced lies in the back, after the ones that can still come in.
  assert.equal(places(['fainted', 'out', 'active', 'out', 'active', 'inactive']), '3a@11 5a@12 6i@21 1f@22 in 2');
  // One Pokémon left: a fainted one takes the empty place under it, "1 red 1 green", on their side at the left and on
  // yours at the right.
  assert.equal(places(['fainted', 'out', 'active', 'out', 'fainted', 'fainted']), '3a@11 1f@12 5f@21 6f@22 in 2');
  assert.equal(
    places(['fainted', 'out', 'active', 'out', 'fainted', 'fainted'], {mirror: true}),
    '3a@21 1f@22 5f@11 6f@12 in 2',
  );
  // The places on the field decide the order in the first column.
  assert.equal(
    sixPlaces([
      {name: 'right', state: 'active', order: 1},
      {name: 'left', state: 'active', order: 0},
    ])
      .map(slot => slot.name)
      .join(),
    'left,right',
  );
});
test('each of your own six has one of five looks in your side panel', () => {
  assert.equal(ownSixState({brought: true, active: true, fainted: false}), 'active');
  assert.equal(ownSixState({brought: true, active: false, fainted: false}), 'inactive');
  assert.equal(ownSixState({brought: true, active: true, fainted: true}), 'fainted');
  assert.equal(ownSixState({brought: false, active: false, fainted: false}), 'out');
  // At team preview nobody is picked yet.
  assert.equal(ownSixState({brought: true, active: false, fainted: false}, true), 'possible');
  assert.deepEqual(Object.keys(OWN_SIX_WORDS).sort(), ['active', 'fainted', 'inactive', 'out', 'possible']);
});

// v1.72.0: an open team sheet tells a Pokémon's nature and never its stat points.
test('a nature is the stat it raises and the stat it lowers, and a neutral one changes none', () => {
  assert.deepEqual(natureEffect('Jolly'), {name: 'Jolly', plus: 'spe', minus: 'spa'});
  assert.deepEqual(natureEffect('Adamant'), {name: 'Adamant', plus: 'atk', minus: 'spa'});
  assert.deepEqual(natureEffect('Hardy'), {name: 'Hardy', plus: '', minus: ''});
  assert.equal(natureEffect(''), null);
  assert.equal(natureEffect(undefined), null);
  assert.equal(natureEffect('Speedy'), null);
});
// Pokémon Champions: stat = base + stat points + 20, with 0 to 32 stat points, then the nature (statModify in
// data/mods/champions/scripts.ts of Showdown's server, read 2026-12-21).
test("a Pokémon Champions stat's range runs from no stat points to all 32, with the nature applied", () => {
  // Sandaconda has 71 base Speed. Jolly raises Speed: trunc(91 * 1.1) and trunc(123 * 1.1).
  assert.deepEqual(championsStatRange(71, 'Jolly', 'spe'), [100, 135]);
  // Brave lowers Speed: trunc(91 * 0.9) and trunc(123 * 0.9).
  assert.deepEqual(championsStatRange(71, 'Brave', 'spe'), [81, 110]);
  // Adamant and Hardy leave Speed alone.
  assert.deepEqual(championsStatRange(71, 'Adamant', 'spe'), [91, 123]);
  assert.deepEqual(championsStatRange(71, 'Hardy', 'spe'), [91, 123]);
  // Inteleon, 120 base Speed, Timid.
  assert.deepEqual(championsStatRange(120, 'Timid', 'spe'), [154, 189]);
  assert.equal(championsStatRange(71, '', 'spe'), null, 'no range without a nature (closed sheets)');
  assert.equal(championsStatRange(undefined, 'Jolly', 'spe'), null, 'no range without a base stat');
});
test("a Pokémon's base species is the same for every one of its forms", () => {
  assert.equal(baseSpeciesId('Charizard-Mega-Y'), 'charizard');
  assert.equal(baseSpeciesId('Charizard'), 'charizard');
  assert.equal(baseSpeciesId('Rotom-Wash'), 'rotom');
  assert.equal(baseSpeciesId('Farfetch’d'), 'farfetchd');
});
test('a nature told by an open team sheet is part of what is known about their Pokémon', () => {
  const slots = opponentSlots({
    pokemon: [
      {speciesForme: 'Sandaconda', level: 50, hp: 100, maxhp: 100, nature: 'Jolly', moveTrack: []},
      {speciesForme: 'Inteleon', level: 50, hp: 100, maxhp: 100, moveTrack: []},
    ],
    active: [],
  });
  assert.equal(slots[0].nature, 'Jolly');
  assert.equal(slots[1].nature, '');
});

test('a Mega Stone names the Mega its Pokémon becomes, and a form names its species', () => {
  // v1.82.0: the damage calc reads a Pokémon that holds its Mega Stone as its Mega.
  assert.equal(megaFormOf('charizarditey', 'Charizard'), 'Charizard-Mega-Y');
  assert.equal(megaFormOf('Charizardite X', 'Charizard'), 'Charizard-Mega-X');
  assert.equal(megaFormOf('altarianite', 'Altaria'), 'Altaria-Mega');
  // Not that species' stone, not a stone, or nothing held.
  assert.equal(megaFormOf('altarianite', 'Charizard'), '');
  assert.equal(megaFormOf('lifeorb', 'Charizard'), '');
  assert.equal(megaFormOf('', 'Charizard'), '');
  assert.equal(megaFormOf('charizarditey', 'Notapokemon'), '');
  assert.equal(baseSpeciesName('Charizard-Mega-Y'), 'Charizard');
  assert.equal(baseSpeciesName('Ninetales-Alola'), 'Ninetales');
  assert.equal(baseSpeciesName('Incineroar'), 'Incineroar');
  assert.equal(baseSpeciesName('Brandnewmon'), 'Brandnewmon');
  assert.equal(baseSpeciesName(''), '');
});

test('a random battle stat row marks the kind of attacker and defender, and colors the sword by the other side', () => {
  const special = {atk: 132, def: 168, spa: 201, spd: 242},
    physical = {atk: 234, def: 181, spa: 219, spd: 166};
  // A special attacker into a Pokémon whose better defense is physical: the sword hits the weaker side.
  assert.deepEqual(statMarks(special, physical), {
    atk: {mark: '', cue: ''},
    spa: {mark: '⚔️', cue: 'good'},
    def: {mark: '', cue: ''},
    spd: {mark: '🛡️', cue: ''},
  });
  // The other panel follows the same rule: its physical sword into a special shield is green too.
  assert.deepEqual(statMarks(physical, special), {
    atk: {mark: '⚔️', cue: 'good'},
    spa: {mark: '', cue: ''},
    def: {mark: '🛡️', cue: ''},
    spd: {mark: '', cue: ''},
  });
  // A sword in the row of the other's shield is red.
  assert.equal(statMarks(physical, {def: 200, spd: 100}).atk.cue, 'bad');
  assert.equal(statMarks(special, {def: 100, spd: 200}).spa.cue, 'bad');
  // Two equal stats both carry the mark, and each sword is colored by its own row.
  const even = statMarks({atk: 150, def: 150, spa: 150, spd: 150}, physical);
  assert.deepEqual(
    [even.atk, even.spa],
    [
      {mark: '⚔️', cue: 'bad'},
      {mark: '⚔️', cue: 'good'},
    ],
  );
  assert.deepEqual([even.def.mark, even.spd.mark], ['🛡️', '🛡️']);
  // Equal or unknown defenses on the other side leave the sword white; unknown stats of one's own carry no mark.
  assert.equal(statMarks(physical, {def: 150, spd: 150}).atk.cue, '');
  assert.deepEqual(statMarks(physical, {}).atk, {mark: '⚔️', cue: ''});
  assert.deepEqual(statMarks({}, physical), {
    atk: {mark: '', cue: ''},
    spa: {mark: '', cue: ''},
    def: {mark: '', cue: ''},
    spd: {mark: '', cue: ''},
  });
  assert.deepEqual(statMarks().atk, {mark: '', cue: ''});
});
