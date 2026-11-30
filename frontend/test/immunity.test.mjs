import test from 'node:test';
import assert from 'node:assert/strict';
import {ignoresTargetAbility, breakable, inflictedStatus, extraBlock, thousandArrowsFactor, flyingPressFactor, factorLabel, panelRows} from '../src/immunity.mjs';

const blocked = situation => extraBlock({category: 'Status', ...situation});

test('Mold Breaker, Mycelium Might and three moves ignore the target\'s ability', () => {
  for (const ability of ['Mold Breaker', 'Teravolt', 'Turboblaze']) assert.equal(ignoresTargetAbility('earthquake', 'Physical', ability), true);
  assert.equal(ignoresTargetAbility('spore', 'Status', 'Mycelium Might'), true);
  assert.equal(ignoresTargetAbility('gigadrain', 'Special', 'Mycelium Might'), false);
  for (const move of ['moongeistbeam', 'sunsteelstrike', 'photongeyser']) assert.equal(ignoresTargetAbility(move, 'Special', 'Pressure'), true);
  assert.equal(ignoresTargetAbility('earthquake', 'Physical', 'Sheer Force'), false);
});

test('only breakable abilities are ignored', () => {
  for (const ability of ['Levitate', 'Volt Absorb', 'Flash Fire', 'Storm Drain', 'Water Absorb', 'Wonder Guard', 'Good as Gold', 'Immunity', 'Purifying Salt', 'Queenly Majesty']) assert.equal(breakable(ability), true, ability);
  for (const ability of ['Comatose', 'Shields Down', '']) assert.equal(breakable(ability), false, ability);
});

test('a status move names the status it gives', () => {
  assert.equal(inflictedStatus('toxic'), 'tox');
  assert.equal(inflictedStatus('willowisp'), 'brn');
  assert.equal(inflictedStatus('thunderwave'), 'par');
  assert.equal(inflictedStatus('spore'), 'slp');
  assert.equal(inflictedStatus('yawn'), 'slp');
  assert.equal(inflictedStatus('nastyplot'), '');
  assert.equal(inflictedStatus('sludgebomb'), '');
});

test('types block the status moves they are immune to, and Corrosion overrides poison', () => {
  assert.equal(blocked({moveId: 'toxic', targetTypes: ['Steel']}), true);
  assert.equal(blocked({moveId: 'toxic', targetTypes: ['Poison', 'Flying']}), true);
  assert.equal(blocked({moveId: 'toxic', targetTypes: ['Water']}), false);
  assert.equal(blocked({moveId: 'toxic', targetTypes: ['Steel'], sourceAbility: 'Corrosion'}), false);
  assert.equal(blocked({moveId: 'toxic', targetTypes: ['Steel'], sourceAbility: 'Corrosion', targetAbility: 'Immunity'}), true);
  assert.equal(blocked({moveId: 'willowisp', targetTypes: ['Fire']}), true);
  assert.equal(blocked({moveId: 'willowisp', targetTypes: ['Fire'], sourceAbility: 'Corrosion'}), true);
  assert.equal(blocked({moveId: 'glare', targetTypes: ['Electric']}), true);
  assert.equal(blocked({moveId: 'glare', targetTypes: ['Ground']}), false);
  assert.equal(blocked({moveId: 'leechseed', targetTypes: ['Grass']}), true);
  assert.equal(blocked({moveId: 'leechseed', targetTypes: ['Water']}), false);
});

test('abilities block the status they protect from', () => {
  const cases = [['toxic', 'Immunity'], ['toxic', 'Pastel Veil'], ['thunderwave', 'Limber'], ['spore', 'Insomnia'], ['spore', 'Vital Spirit'], ['yawn', 'Sweet Veil'],
    ['willowisp', 'Water Veil'], ['willowisp', 'Water Bubble'], ['willowisp', 'Thermal Exchange'], ['confuseray', 'Own Tempo'], ['taunt', 'Oblivious'], ['toxic', 'Magic Bounce'], ['taunt', 'Magic Bounce']];
  for (const [moveId, targetAbility] of cases) assert.equal(blocked({moveId, targetAbility, targetTypes: ['Normal']}), true, `${moveId} into ${targetAbility}`);
  for (const targetAbility of ['Comatose', 'Purifying Salt']) for (const moveId of ['toxicthread', 'yawn', 'willowisp']) assert.equal(blocked({moveId, targetAbility, targetTypes: ['Normal']}), true, `${moveId} into ${targetAbility}`);
  assert.equal(blocked({moveId: 'taunt', targetAbility: 'Purifying Salt', targetTypes: ['Normal']}), false);
  assert.equal(blocked({moveId: 'willowisp', targetAbility: 'Immunity', targetTypes: ['Normal']}), false);
  assert.equal(blocked({moveId: 'toxic', targetAbility: 'Limber', targetTypes: ['Normal']}), false);
  assert.equal(blocked({moveId: 'toxic', targetAbility: 'Flower Veil', targetTypes: ['Grass']}), true);
  assert.equal(blocked({moveId: 'toxic', targetAbility: 'Flower Veil', targetTypes: ['Fairy']}), false);
  // The caller blanks the ability when the attacker ignores it (Mold Breaker): nothing is blocked then.
  assert.equal(blocked({moveId: 'toxic', targetAbility: '', targetTypes: ['Normal']}), false);
});

test('Wind Rider and the priority blockers stop damaging moves too', () => {
  assert.equal(extraBlock({moveId: 'hurricane', category: 'Special', targetAbility: 'Wind Rider'}), true);
  assert.equal(extraBlock({moveId: 'tailwind', category: 'Status', targetAbility: 'Wind Rider'}), false);
  assert.equal(extraBlock({moveId: 'bravebird', category: 'Physical', targetAbility: 'Wind Rider'}), false);
  for (const ability of ['Queenly Majesty', 'Dazzling', 'Armor Tail']) {
    assert.equal(extraBlock({moveId: 'extremespeed', category: 'Physical', targetAbility: ability}), true);
    assert.equal(extraBlock({moveId: 'earthquake', category: 'Physical', targetAbility: ability}), false);
    // Prankster gives a status move priority.
    assert.equal(extraBlock({moveId: 'taunt', category: 'Status', sourceAbility: 'Prankster', targetAbility: ability}), true);
    assert.equal(extraBlock({moveId: 'taunt', category: 'Status', targetAbility: ability}), false);
  }
  // Priority from the user's ability or the field counts too.
  assert.equal(extraBlock({moveId: 'drainingkiss', category: 'Special', sourceAbility: 'Triage', targetAbility: 'Queenly Majesty'}), true);
  assert.equal(extraBlock({moveId: 'drainingkiss', category: 'Special', targetAbility: 'Queenly Majesty'}), false);
  assert.equal(extraBlock({moveId: 'bravebird', category: 'Physical', moveType: 'Flying', sourceAbility: 'Gale Wings', sourceFullHp: true, targetAbility: 'Armor Tail'}), true);
  assert.equal(extraBlock({moveId: 'bravebird', category: 'Physical', moveType: 'Flying', sourceAbility: 'Gale Wings', sourceFullHp: false, targetAbility: 'Armor Tail'}), false);
  assert.equal(extraBlock({moveId: 'grassyglide', category: 'Physical', grassyTerrain: true, targetAbility: 'Dazzling'}), true);
  assert.equal(extraBlock({moveId: 'grassyglide', category: 'Physical', grassyTerrain: false, targetAbility: 'Dazzling'}), false);
  assert.equal(extraBlock({moveId: 'drainingkiss', category: 'Special', sourceAbility: 'Triage', psychicTerrain: true, grounded: true}), true);
  assert.equal(extraBlock({moveId: 'drainingkiss', category: 'Special', sourceAbility: 'Triage', psychicTerrain: true, grounded: false}), false);
  // A move that does not target the Pokémon is never blocked by it.
  assert.equal(extraBlock({moveId: 'stealthrock', category: 'Status', sourceAbility: 'Prankster', targetAbility: 'Queenly Majesty'}), false);
  assert.equal(extraBlock({moveId: 'swordsdance', category: 'Status', targetAbility: 'Magic Bounce'}), false);
});

test('the field and an existing status block a status move', () => {
  assert.equal(blocked({moveId: 'toxic', targetTypes: ['Water'], targetStatus: 'par'}), true);
  assert.equal(blocked({moveId: 'spore', targetTypes: ['Water'], electricTerrain: true, grounded: true}), true);
  assert.equal(blocked({moveId: 'spore', targetTypes: ['Flying'], electricTerrain: true, grounded: false}), false);
  assert.equal(blocked({moveId: 'toxic', targetTypes: ['Water'], electricTerrain: true, grounded: true}), false);
  assert.equal(blocked({moveId: 'toxic', targetTypes: ['Water'], mistyTerrain: true, grounded: true}), true);
  assert.equal(blocked({moveId: 'confuseray', targetTypes: ['Water'], mistyTerrain: true, grounded: true}), true);
  assert.equal(blocked({moveId: 'toxic', targetTypes: ['Water'], safeguard: true}), true);
  assert.equal(blocked({moveId: 'toxic', targetTypes: ['Water'], safeguard: true, sourceAbility: 'Infiltrator'}), false);
  assert.equal(blocked({moveId: 'taunt', targetTypes: ['Water'], safeguard: true}), false);
});

test('Thousand Arrows and Flying Press have their own type rules', () => {
  assert.equal(thousandArrowsFactor(['Ground', 'Flying']), 1);
  assert.equal(thousandArrowsFactor(['Fire', 'Flying']), 2);
  assert.equal(thousandArrowsFactor(['Electric']), 2);
  assert.equal(flyingPressFactor(['Grass']), 2);
  assert.equal(flyingPressFactor(['Electric', 'Steel']), 0.25);
});

test('multipliers read the way the panel prints them', () => {
  assert.deepEqual([4, 2, 1, 0.5, 0.25, 0].map(factorLabel), ['4x', '2x', '1x', '.5x', '.25x', '0x']);
  assert.equal(factorLabel(8), '8x');
});

test('moves with the same multiplier and type share one row, and status moves keep their names', () => {
  const rows = panelRows([
    {id: 'fireblast', name: 'Fire Blast', cue: '👀', type: 'Fire', category: 'Special', factor: 2},
    {id: 'surf', name: 'Surf', cue: '🔮', type: 'Water', category: 'Special', factor: 0.5},
    {id: 'eruption', name: 'Eruption', cue: '🔮', type: 'Fire', category: 'Special', factor: 2},
    {id: 'toxic', name: 'Toxic', cue: '🔮', type: 'Poison', category: 'Status', factor: 0, blocked: true},
    {id: 'earthquake', name: 'Earthquake', cue: '', type: 'Ground', category: 'Physical', factor: 4},
    {id: 'flamethrower', name: 'Flamethrower', cue: '👀', type: 'Fire', category: 'Special', factor: 2},
    {id: 'recover', name: 'Recover', cue: '', type: 'Normal', category: 'Status', factor: 1},
    {id: 'scald', name: 'Scald', cue: '', type: 'Water', category: 'Special', factor: 1, uncertain: true},
  ]);
  assert.deepEqual(rows.map(row => row.kind === 'type' ? `${row.label}${row.uncertain ? '?' : ''} ${row.type} ${row.cues.join('')}`.trim() : `${row.blocked ? '✕ ' : ''}${row.name} ${row.cue}`.trim()),
    ['4x Ground', '2x Fire 👀🔮', '1x? Water', '.5x Water 🔮', '✕ Toxic 🔮', 'Recover']);
  assert.deepEqual(rows[1].moves, ['fireblast', 'eruption', 'flamethrower']);
  assert.deepEqual(panelRows([]), []);
});
