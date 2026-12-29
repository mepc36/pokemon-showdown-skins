import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ignoresTargetAbility,
  breakable,
  inflictedStatus,
  loweredStats,
  hitsEachTarget,
  extraBlock,
  thousandArrowsFactor,
  flyingPressFactor,
  factorLabel,
  panelRows,
} from '../src/immunity.mjs';

const blocked = situation => extraBlock({category: 'Status', ...situation});

test("Mold Breaker, Mycelium Might and three moves ignore the target's ability", () => {
  for (const ability of ['Mold Breaker', 'Teravolt', 'Turboblaze'])
    assert.equal(ignoresTargetAbility('earthquake', 'Physical', ability), true);
  assert.equal(ignoresTargetAbility('spore', 'Status', 'Mycelium Might'), true);
  assert.equal(ignoresTargetAbility('gigadrain', 'Special', 'Mycelium Might'), false);
  for (const move of ['moongeistbeam', 'sunsteelstrike', 'photongeyser'])
    assert.equal(ignoresTargetAbility(move, 'Special', 'Pressure'), true);
  assert.equal(ignoresTargetAbility('earthquake', 'Physical', 'Sheer Force'), false);
});

test('only breakable abilities are ignored', () => {
  for (const ability of [
    'Levitate',
    'Volt Absorb',
    'Flash Fire',
    'Storm Drain',
    'Water Absorb',
    'Wonder Guard',
    'Good as Gold',
    'Immunity',
    'Purifying Salt',
    'Queenly Majesty',
  ])
    assert.equal(breakable(ability), true, ability);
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
  assert.equal(
    blocked({moveId: 'toxic', targetTypes: ['Steel'], sourceAbility: 'Corrosion', targetAbility: 'Immunity'}),
    true,
  );
  assert.equal(blocked({moveId: 'willowisp', targetTypes: ['Fire']}), true);
  assert.equal(blocked({moveId: 'willowisp', targetTypes: ['Fire'], sourceAbility: 'Corrosion'}), true);
  assert.equal(blocked({moveId: 'glare', targetTypes: ['Electric']}), true);
  assert.equal(blocked({moveId: 'glare', targetTypes: ['Ground']}), false);
  assert.equal(blocked({moveId: 'leechseed', targetTypes: ['Grass']}), true);
  assert.equal(blocked({moveId: 'leechseed', targetTypes: ['Water']}), false);
});

test('abilities block the status they protect from', () => {
  const cases = [
    ['toxic', 'Immunity'],
    ['toxic', 'Pastel Veil'],
    ['thunderwave', 'Limber'],
    ['spore', 'Insomnia'],
    ['spore', 'Vital Spirit'],
    ['yawn', 'Sweet Veil'],
    ['willowisp', 'Water Veil'],
    ['willowisp', 'Water Bubble'],
    ['willowisp', 'Thermal Exchange'],
    ['confuseray', 'Own Tempo'],
    ['taunt', 'Oblivious'],
    ['toxic', 'Magic Bounce'],
    ['taunt', 'Magic Bounce'],
  ];
  for (const [moveId, targetAbility] of cases)
    assert.equal(blocked({moveId, targetAbility, targetTypes: ['Normal']}), true, `${moveId} into ${targetAbility}`);
  for (const targetAbility of ['Comatose', 'Purifying Salt'])
    for (const moveId of ['toxicthread', 'yawn', 'willowisp'])
      assert.equal(blocked({moveId, targetAbility, targetTypes: ['Normal']}), true, `${moveId} into ${targetAbility}`);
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
    assert.equal(
      extraBlock({moveId: 'taunt', category: 'Status', sourceAbility: 'Prankster', targetAbility: ability}),
      true,
    );
    assert.equal(extraBlock({moveId: 'taunt', category: 'Status', targetAbility: ability}), false);
  }
  // Priority from the user's ability or the field counts too.
  assert.equal(
    extraBlock({
      moveId: 'drainingkiss',
      category: 'Special',
      sourceAbility: 'Triage',
      targetAbility: 'Queenly Majesty',
    }),
    true,
  );
  assert.equal(extraBlock({moveId: 'drainingkiss', category: 'Special', targetAbility: 'Queenly Majesty'}), false);
  assert.equal(
    extraBlock({
      moveId: 'bravebird',
      category: 'Physical',
      moveType: 'Flying',
      sourceAbility: 'Gale Wings',
      sourceFullHp: true,
      targetAbility: 'Armor Tail',
    }),
    true,
  );
  assert.equal(
    extraBlock({
      moveId: 'bravebird',
      category: 'Physical',
      moveType: 'Flying',
      sourceAbility: 'Gale Wings',
      sourceFullHp: false,
      targetAbility: 'Armor Tail',
    }),
    false,
  );
  assert.equal(
    extraBlock({moveId: 'grassyglide', category: 'Physical', grassyTerrain: true, targetAbility: 'Dazzling'}),
    true,
  );
  assert.equal(
    extraBlock({moveId: 'grassyglide', category: 'Physical', grassyTerrain: false, targetAbility: 'Dazzling'}),
    false,
  );
  assert.equal(
    extraBlock({
      moveId: 'drainingkiss',
      category: 'Special',
      sourceAbility: 'Triage',
      psychicTerrain: true,
      grounded: true,
    }),
    true,
  );
  assert.equal(
    extraBlock({
      moveId: 'drainingkiss',
      category: 'Special',
      sourceAbility: 'Triage',
      psychicTerrain: true,
      grounded: false,
    }),
    false,
  );
  // A move that does not target the Pokémon is never blocked by it.
  assert.equal(
    extraBlock({
      moveId: 'stealthrock',
      category: 'Status',
      sourceAbility: 'Prankster',
      targetAbility: 'Queenly Majesty',
    }),
    false,
  );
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
  assert.equal(
    blocked({moveId: 'toxic', targetTypes: ['Water'], safeguard: true, sourceAbility: 'Infiltrator'}),
    false,
  );
  assert.equal(blocked({moveId: 'taunt', targetTypes: ['Water'], safeguard: true}), false);
});

test('a move that only lowers stats names the stats', () => {
  assert.deepEqual(loweredStats('charm'), ['atk']);
  assert.deepEqual(loweredStats('tickle'), ['atk', 'def']);
  assert.deepEqual(loweredStats('partingshot'), ['atk', 'spa']);
  assert.deepEqual(loweredStats('sandattack'), ['accuracy']);
  // Not a pure stat-lowering move: it does something else too, or raises a stat, or is a damaging move.
  for (const move of [
    'toxicthread',
    'defog',
    'strengthsap',
    'swagger',
    'swordsdance',
    'spicyextract',
    'psychic',
    'toxic',
  ])
    assert.deepEqual(loweredStats(move), [], move);
});

test('moves that fail for a reason other than an immunity are blocked', () => {
  const into = (moveId, targetAbility, more = {}) => blocked({moveId, targetAbility, targetTypes: ['Normal'], ...more});
  assert.equal(into('trick', 'Sticky Hold'), true);
  assert.equal(into('switcheroo', 'Sticky Hold'), true);
  assert.equal(into('trick', 'Levitate'), false);
  assert.equal(into('whirlwind', 'Suction Cups'), true);
  assert.equal(into('roar', 'Guard Dog'), true);
  assert.equal(into('roar', 'Levitate'), false);
  // Stat drops: every stat, or only the one the ability protects.
  for (const ability of ['Clear Body', 'White Smoke', 'Full Metal Body', 'Mirror Armor']) {
    assert.equal(into('charm', ability), true, ability);
    assert.equal(into('tickle', ability), true, ability);
  }
  assert.equal(into('charm', 'Hyper Cutter'), true);
  assert.equal(into('tickle', 'Hyper Cutter'), false);
  assert.equal(into('screech', 'Hyper Cutter'), false);
  assert.equal(into('screech', 'Big Pecks'), true);
  assert.equal(into('sandattack', 'Keen Eye'), true);
  assert.equal(into('sandattack', 'Illuminate'), true);
  assert.equal(into('charm', 'Keen Eye'), false);
  assert.equal(into('partingshot', 'Clear Body'), true);
  assert.equal(into('partingshot', 'Mirror Armor'), false);
  assert.equal(into('charm', 'Levitate'), false);
  assert.equal(into('swordsdance', 'Clear Body'), false);
  assert.equal(into('charm', 'Flower Veil', {targetTypes: ['Grass']}), true);
  assert.equal(into('charm', 'Flower Veil'), false);
  assert.equal(into('charm', '', {mist: true}), true);
  assert.equal(into('charm', '', {mist: true, sourceAbility: 'Infiltrator'}), false);
  assert.equal(into('toxic', '', {mist: true}), false);
  // Attract needs opposite genders; a Ghost type cannot be trapped.
  assert.equal(into('attract', '', {sourceGender: 'M', targetGender: 'F'}), false);
  assert.equal(into('attract', '', {sourceGender: 'F', targetGender: 'F'}), true);
  assert.equal(into('attract', '', {sourceGender: 'M', targetGender: 'N'}), true);
  assert.equal(into('meanlook', '', {targetTypes: ['Ghost']}), true);
  assert.equal(into('meanlook', '', {targetTypes: ['Dark']}), false);
  // Moves that change an ability.
  assert.equal(into('gastroacid', 'Comatose'), true);
  assert.equal(into('gastroacid', 'Levitate'), false);
  assert.equal(into('worryseed', 'Insomnia'), true);
  assert.equal(into('worryseed', 'Truant'), true);
  assert.equal(into('worryseed', 'Levitate'), false);
  assert.equal(into('simplebeam', 'Simple'), true);
  assert.equal(into('skillswap', 'Wonder Guard'), true);
  assert.equal(into('skillswap', 'Levitate'), false);
  assert.equal(into('skillswap', 'Levitate', {sourceAbility: 'Wonder Guard'}), true);
  assert.equal(into('entrainment', 'Levitate', {sourceAbility: 'Levitate'}), true);
  assert.equal(into('entrainment', 'Levitate', {sourceAbility: 'Pressure'}), false);
  assert.equal(into('roleplay', 'Wonder Guard'), true);
});

test('a one-hit KO move fails into a higher level, and Poltergeist into a Pokémon with no item', () => {
  const ohko = (sourceLevel, targetLevel) =>
    extraBlock({moveId: 'sheercold', category: 'Special', sourceLevel, targetLevel});
  assert.equal(ohko(80, 88), true);
  assert.equal(ohko(88, 80), false);
  assert.equal(ohko(84, 84), false);
  assert.equal(ohko(0, 84), false);
  assert.equal(extraBlock({moveId: 'earthquake', category: 'Physical', sourceLevel: 80, targetLevel: 88}), false);
  assert.equal(extraBlock({moveId: 'poltergeist', category: 'Physical', targetItemless: true}), true);
  assert.equal(extraBlock({moveId: 'poltergeist', category: 'Physical', targetItemless: false}), false);
});

test('Thousand Arrows and Flying Press have their own type rules', () => {
  assert.equal(thousandArrowsFactor(['Ground', 'Flying']), 1);
  assert.equal(thousandArrowsFactor(['Fire', 'Flying']), 2);
  assert.equal(thousandArrowsFactor(['Electric']), 2);
  assert.equal(flyingPressFactor(['Grass']), 2);
  assert.equal(flyingPressFactor(['Electric', 'Steel']), 0.25);
});

test('a move that hits several Pokémon each in its own right is told apart from a field or side move', () => {
  for (const move of ['rockslide', 'earthquake', 'discharge', 'icywind', 'darkvoid'])
    assert.equal(hitsEachTarget(move), true, move);
  for (const move of ['fakeout', 'protect', 'raindance', 'tailwind', 'stealthrock', 'helpinghand'])
    assert.equal(hitsEachTarget(move), false, move);
});

test('multipliers read the way the panel prints them', () => {
  assert.deepEqual([4, 2, 1, 0.5, 0.25, 0].map(factorLabel), ['4x', '2x', '1x', '.5x', '.25x', '0x']);
  assert.equal(factorLabel(8), '8x');
});

test('moves with the same multiplier and type share one row, and status moves keep their names', () => {
  const rows = panelRows([
    {id: 'fireblast', name: 'Fire Blast', cue: '✅', type: 'Fire', category: 'Special', factor: 2},
    {id: 'surf', name: 'Surf', cue: '❓', type: 'Water', category: 'Special', factor: 0.5},
    {id: 'eruption', name: 'Eruption', cue: '❓', type: 'Fire', category: 'Special', factor: 2},
    {id: 'toxic', name: 'Toxic', cue: '❓', type: 'Poison', category: 'Status', factor: 0, blocked: true},
    {id: 'earthquake', name: 'Earthquake', cue: '', type: 'Ground', category: 'Physical', factor: 4},
    {id: 'flamethrower', name: 'Flamethrower', cue: '✅', type: 'Fire', category: 'Special', factor: 2},
    {id: 'recover', name: 'Recover', cue: '✅', type: 'Normal', category: 'Status', factor: 1},
    {id: 'scald', name: 'Scald', type: 'Water', category: 'Special', factor: 1, uncertain: true},
  ]);
  assert.deepEqual(
    rows.map(row =>
      row.kind === 'type'
        ? `${row.label}${row.uncertain ? '?' : ''} ${row.type} ${row.cues.join('')}`.trim()
        : `${row.blocked ? '0x' : '🌀'} ${row.name} ${row.cue}`.trim(),
    ),
    ['4x Ground', '2x Fire ✅', '1x? Water', '.5x Water ❓', '🌀 Recover ✅', '0x Toxic ❓'],
  );
  // The Fire row holds two moves we know they have and one they may have: it shows the ✅ alone (v1.59.0).
  assert.deepEqual(rows[1].cues, ['✅']);
  // A move their Pokémon cannot use now is `out` (locked into another move by its Choice item). A row is out only when
  // every move of it is: Flamethrower is the locked move, so the Fire row stays, and Surf's and Recover's rows are out.
  const locked = panelRows([
    {id: 'fireblast', name: 'Fire Blast', cue: '✅', type: 'Fire', category: 'Special', factor: 2, out: true},
    {id: 'flamethrower', name: 'Flamethrower', cue: '✅', type: 'Fire', category: 'Special', factor: 2, out: false},
    {id: 'surf', name: 'Surf', cue: '❓', type: 'Water', category: 'Special', factor: 0.5, out: true},
    {id: 'recover', name: 'Recover', cue: '✅', type: 'Normal', category: 'Status', factor: 1, out: true},
  ]);
  assert.deepEqual(
    // A status row carries its move's type too (v1.85.0, for the color of its box), so it is told by its kind.
    locked.map(row => `${row.kind === 'status' ? row.name : row.type}:${row.out}`),
    ['Fire:false', 'Water:true', 'Recover:true'],
  );
  assert.ok(
    rows.every(row => row.out === false),
    'no row is out when no move is',
  );
  assert.deepEqual(rows[1].moves, ['fireblast', 'eruption', 'flamethrower']);
  // A status row carries its own move's mark. The status moves we know they have (✅) stand above the ones they may
  // have (❓), whatever order they came in (Martin, 2026-12-04).
  assert.deepEqual(
    rows.filter(row => row.kind === 'status').map(row => row.cue),
    ['✅', '❓'],
  );
  const mixed = panelRows(
    ['Spikes ❓', 'Toxic ✅', 'Taunt ❓', 'Recover ✅', 'Protect ✅'].map(text => {
      const [name, cue] = text.split(' ');
      return {id: name.toLowerCase(), name, cue, category: 'Status', factor: 1};
    }),
  );
  assert.deepEqual(
    mixed.map(row => `${row.name} ${row.cue}`),
    ['Toxic ✅', 'Recover ✅', 'Protect ✅', 'Spikes ❓', 'Taunt ❓'],
  );
  // Your own status rows carry no mark and keep the order of your moves.
  assert.deepEqual(
    panelRows(
      ['Wish', 'Protect', 'Aromatherapy'].map(name => ({
        id: name.toLowerCase(),
        name,
        cue: '',
        category: 'Status',
        factor: 1,
      })),
    ).map(row => row.name),
    ['Wish', 'Protect', 'Aromatherapy'],
  );
  assert.deepEqual(panelRows([]), []);
});

// v1.79.0 (Martin, 2026-12-21: "instead of type pngs showing GROUND PSYCHIC etc we print the name of the move").
test('a named move has a row of its own with its name, and possible moves still share a row for their type', () => {
  const entries = [
    {id: 'fireblast', name: 'Fire Blast', cue: '✅', type: 'Fire', category: 'Special', factor: 2},
    {id: 'surf', name: 'Surf', cue: '❓', type: 'Water', category: 'Special', factor: 0.5},
    {id: 'eruption', name: 'Eruption', cue: '❓', type: 'Fire', category: 'Special', factor: 2},
    {id: 'flamethrower', name: 'Flamethrower', cue: '✅', type: 'Fire', category: 'Special', factor: 2},
    {id: 'earthquake', name: 'Earthquake', cue: '', type: 'Ground', category: 'Physical', factor: 4},
    {id: 'hydropump', name: 'Hydro Pump', cue: '❓', type: 'Water', category: 'Special', factor: 0.5},
    {id: 'recover', name: 'Recover', cue: '✅', type: 'Normal', category: 'Status', factor: 1},
  ];
  const words = row =>
    row.kind === 'type'
      ? `${row.label} ${row.name || `[${row.type}]`} ${row.cues.join('')}`.trim()
      : `🌀 ${row.name} ${row.cue}`.trim();
  // Every move named: one row for each damaging move, from the highest multiplier down. Among the rows of one
  // multiplier the known moves (✅) stand above the possible one (❓), in the order they came (v1.97.0).
  assert.deepEqual(panelRows(entries, {named: true}).map(words), [
    '4x Earthquake',
    '2x Fire Blast ✅',
    '2x Flamethrower ✅',
    '2x Eruption ❓',
    '.5x Surf ❓',
    '.5x Hydro Pump ❓',
    '🌀 Recover ✅',
  ]);
  // Known moves named, possible ones not: the two possible Water moves share the row of their type, and the
  // possible Fire move has that type's row to itself, under the two Fire moves that are known by name (v1.97.0;
  // before, it stood between them, where its move came in the list).
  assert.deepEqual(panelRows(entries, {named: entry => entry.cue !== '❓'}).map(words), [
    '4x Earthquake',
    '2x Fire Blast ✅',
    '2x Flamethrower ✅',
    '2x [Fire] ❓',
    '.5x [Water] ❓',
    '🌀 Recover ✅',
  ]);
  // Without the option nothing changes, and a move with no name is never a named row.
  assert.equal(
    panelRows(entries).some(row => row.name && row.kind === 'type'),
    false,
  );
  assert.equal(
    panelRows([{id: 'surf', type: 'Water', category: 'Special', factor: 1}], {named: true})[0].name,
    undefined,
  );
});

// v1.97.0 (Martin, 2026-12-28: "if one of them is definitely known, it always appears above the other").
test('among the rows of one multiplier, a known move stands above a possible one', () => {
  const words = row => `${row.label} ${row.name || `[${row.type}]`} ${row.cues.join('')}`.trim();
  const named = entry => entry.cue !== '❓';
  // His example: two moves that are 2x into his Pokémon, the possible one listed first. The known one goes on top.
  assert.deepEqual(
    panelRows(
      [
        {id: 'icebeam', name: 'Ice Beam', cue: '❓', type: 'Ice', category: 'Special', factor: 2},
        {id: 'surf', name: 'Surf', cue: '❓', type: 'Water', category: 'Special', factor: 4},
        {id: 'thunderbolt', name: 'Thunderbolt', cue: '✅', type: 'Electric', category: 'Special', factor: 2},
        {id: 'psychic', name: 'Psychic', cue: '❓', type: 'Psychic', category: 'Special', factor: 2},
        {id: 'earthpower', name: 'Earth Power', cue: '✅', type: 'Ground', category: 'Special', factor: 2},
      ],
      {named},
    ).map(words),
    // A possible move of a higher multiplier stays above a known move of a lower one: only rows of one multiplier
    // change places. The known rows keep the order they came in, and so do the possible ones.
    ['4x [Water] ❓', '2x Thunderbolt ✅', '2x Earth Power ✅', '2x [Ice] ❓', '2x [Psychic] ❓'],
  );
  // Rows with no mark (your own moves, a VGC battle's moves) count as known and keep the order they came in.
  assert.deepEqual(
    panelRows(
      [
        {id: 'surf', name: 'Surf', cue: '', type: 'Water', category: 'Special', factor: 2},
        {id: 'icebeam', name: 'Ice Beam', cue: '', type: 'Ice', category: 'Special', factor: 2},
        {id: 'scald', name: 'Scald', cue: '', type: 'Water', category: 'Special', factor: 2},
      ],
      {named: true},
    ).map(words),
    ['2x Surf', '2x Ice Beam', '2x Scald'],
  );
  // A row that holds a known move and a possible one of the same type shows ✅ alone and counts as known.
  assert.deepEqual(
    panelRows([
      {id: 'icebeam', name: 'Ice Beam', cue: '❓', type: 'Ice', category: 'Special', factor: 2},
      {id: 'eruption', name: 'Eruption', cue: '❓', type: 'Fire', category: 'Special', factor: 2},
      {id: 'fireblast', name: 'Fire Blast', cue: '✅', type: 'Fire', category: 'Special', factor: 2},
    ]).map(words),
    ['2x [Fire] ✅', '2x [Ice] ❓'],
  );
});

// v1.101.0 (Martin, 2026-12-29): their panel in a VGC battle lists their moves in the order of move-order.mjs, damaging
// and status moves mixed, and not by multiplier. Every other panel keeps the multipliers on top.
test('ordered rows stand in the order their moves came in, with no sort by multiplier and status rows in between', () => {
  const entries = [
    {id: 'followme', name: 'Follow Me', category: 'Status', type: 'Normal'},
    {id: 'highhorsepower', name: 'High Horsepower', category: 'Physical', type: 'Ground', factor: 0.5},
    {id: 'rockslide', name: 'Rock Slide', category: 'Physical', type: 'Rock', factor: 2},
    {id: 'coil', name: 'Coil', category: 'Status', type: 'Poison'},
    {id: 'protect', name: 'Protect', category: 'Status', type: 'Normal'},
  ];
  const names = rows => rows.map(row => `${row.kind === 'type' ? row.label : '🌀'} ${row.name}`);
  assert.deepEqual(names(panelRows(entries, {named: true, ordered: true})), [
    '🌀 Follow Me',
    '.5x High Horsepower',
    '2x Rock Slide',
    '🌀 Coil',
    '🌀 Protect',
  ]);
  // Without `ordered` the multipliers come first, the highest on top, and the status rows after them.
  assert.deepEqual(names(panelRows(entries, {named: true})), [
    '2x Rock Slide',
    '.5x High Horsepower',
    '🌀 Follow Me',
    '🌀 Coil',
    '🌀 Protect',
  ]);
});
