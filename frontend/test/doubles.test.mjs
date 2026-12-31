import test from 'node:test';
import assert from 'node:assert/strict';
import {
  megaState,
  targetOrder,
  requestKind,
  startChoice,
  currentStep,
  slotMoves,
  pickMove,
  toggleMega,
  targetCells,
  pickTarget,
  pickSwitch,
  pickTeam,
  stepBack,
  isComplete,
  choiceLine,
  switchTargets,
  teamSize,
  sentParts,
  lockedChoices,
  standing,
} from '../src/doubles.mjs';

// Requests as a Showdown server sent them in a [Gen 9 Champions] VGC 2026 Reg M-C battle on 2026-11-29, cut down to
// the fields the choice needs.
const mon = (name, condition = '100/100', active = false, extra = {}) => ({
  ident: `p1: ${name}`,
  details: `${name}, L50`,
  condition,
  active,
  ...extra,
});
const move = (name, target, disabled = false) => ({
  move: name,
  id: name.toLowerCase().replace(/[^a-z]/g, ''),
  pp: 16,
  maxpp: 16,
  target,
  disabled,
});
const moveRequest = (overrides = {}) => ({
  rqid: 4,
  active: [
    {
      moves: [
        move('Grassy Glide', 'normal'),
        move('Fake Out', 'normal'),
        move('Wood Hammer', 'normal'),
        move('U-turn', 'normal'),
      ],
    },
    {
      moves: [
        move('Rock Slide', 'allAdjacentFoes'),
        move('Earthquake', 'allAdjacent'),
        move('Helping Hand', 'adjacentAlly'),
        move('Protect', 'self'),
      ],
      canMegaEvo: true,
    },
  ],
  side: {
    id: 'p1',
    pokemon: [mon('Rillaboom', '186/186', true), mon('Starmie', '146/146', true), mon('Feraligatr'), mon('Hawlucha')],
  },
  ...overrides,
});
const everyone = {foeLeft: true, foeRight: true, partner: true};

test('request kinds', () => {
  assert.equal(requestKind(null), 'none');
  assert.equal(requestKind({wait: true}), 'wait');
  assert.equal(requestKind({teamPreview: true}), 'team');
  assert.equal(requestKind({forceSwitch: [true, false]}), 'switch');
  assert.equal(requestKind(moveRequest()), 'move');
});
test('team preview: four are picked in order, a second press unpicks, B takes back the last one', () => {
  const request = {
    teamPreview: true,
    maxChosenTeamSize: 4,
    rqid: 2,
    side: {id: 'p1', pokemon: ['A', 'B', 'C', 'D', 'E', 'F'].map(name => mon(name))},
  };
  assert.equal(teamSize(request), 4);
  let choice = startChoice(request);
  assert.deepEqual(currentStep(choice), {kind: 'team', picked: [], size: 4, complete: false});
  for (const index of [3, 1, 5]) choice = pickTeam(choice, index);
  choice = pickTeam(choice, 1);
  assert.deepEqual(choice.team, [3, 5], 'pressing a picked Pokémon takes it out');
  choice = stepBack(choice);
  assert.deepEqual(choice.team, [3]);
  for (const index of [1, 5, 2]) choice = pickTeam(choice, index);
  assert.ok(isComplete(choice));
  assert.equal(choiceLine(choice), 'team 3152');
  assert.deepEqual(pickTeam(choice, 6).team, [3, 1, 5, 2], 'a fifth pick is ignored');
  assert.throws(() => choiceLine(pickTeam(choice, 2)), /not complete/);
  // A format that sets no number brings the whole team.
  assert.equal(teamSize({teamPreview: true, side: {pokemon: [mon('A'), mon('B')]}}), 2);
});
test('a turn: left Pokémon picks a move and a target, then the right one, and the line names both', () => {
  let choice = startChoice(moveRequest());
  assert.deepEqual(currentStep(choice), {kind: 'move', slot: 0, mega: false, canMega: false});
  assert.equal(slotMoves(choice, 0)[1].move, 'Fake Out');
  choice = pickMove(choice, 2);
  assert.deepEqual(currentStep(choice), {kind: 'target', slot: 0, move: 2, mega: false});
  const cells = targetCells(choice, everyone);
  assert.equal(cells.group, false);
  // The places are laid out like the field: their left and their right on top, your left (the user here) and your
  // right underneath. The far side is mirrored: the foe drawn on the left is target 2, the one on the right is target 1.
  assert.deepEqual(
    cells.cells.map(cell => [cell.cell, cell.loc, cell.enabled]),
    [
      ['foeLeft', 2, true],
      ['foeRight', 1, true],
      ['self', -1, false],
      ['partner', -2, true],
    ],
  );
  choice = pickTarget(choice, 'foeLeft', everyone);
  assert.deepEqual(currentStep(choice), {kind: 'move', slot: 1, mega: false, canMega: true});
  choice = toggleMega(choice);
  assert.equal(currentStep(choice).mega, true);
  choice = pickMove(choice, 1);
  // A spread move is still confirmed: one group over both foes, and no target number is sent.
  const spread = targetCells(choice, everyone);
  assert.equal(spread.group, true);
  assert.deepEqual(
    spread.cells.map(cell => [cell.cell, cell.hit]),
    [
      ['foeLeft', true],
      ['foeRight', true],
      ['partner', false],
      ['self', false],
    ],
  );
  choice = pickTarget(choice, 'foeLeft', everyone);
  assert.ok(isComplete(choice));
  assert.equal(choiceLine(choice), 'move 2 2, move 1 mega');
});
test('what each kind of move lands on', () => {
  const hit = index => {
    const cells = targetCells(
      pickMove(pickTarget(pickMove(startChoice(moveRequest()), 1), 'foeRight', everyone), index),
      everyone,
    );
    return [
      cells.group,
      cells.cells
        .filter(cell => cell.hit)
        .map(cell => cell.cell)
        .join(),
    ];
  };
  assert.deepEqual(hit(1), [true, 'foeLeft,foeRight']); // Rock Slide: both foes
  assert.deepEqual(hit(2), [true, 'foeLeft,foeRight,partner']); // Earthquake from your right Pokémon: both foes and your left Pokémon
  assert.deepEqual(hit(3), [false, 'partner']); // Helping Hand: the partner, as a picked target
  assert.deepEqual(hit(4), [true, 'self']); // Protect: the user
  const right = pickMove(pickTarget(pickMove(startChoice(moveRequest()), 1), 'foeRight', everyone), 3);
  assert.equal(
    choiceLine(pickTarget(right, 'partner', everyone)),
    'move 1 1, move 3 -1',
    "the right slot's partner is the left slot",
  );
});
test('a target has to be standing; when none is, every one can still be picked so the turn can be completed', () => {
  const aiming = pickMove(startChoice(moveRequest()), 1);
  assert.deepEqual(
    targetCells(aiming, {foeLeft: false, foeRight: true, partner: true}).cells.map(cell => cell.enabled),
    [false, true, false, true],
  ); // their left, their right, itself, partner
  assert.throws(() => pickTarget(aiming, 'foeLeft', {foeLeft: false, foeRight: true, partner: true}), /not available/);
  const alone = moveRequest();
  alone.active[0].moves[0] = move('Helping Hand', 'adjacentAlly');
  assert.deepEqual(
    targetCells(pickMove(startChoice(alone), 1), {foeLeft: true, foeRight: true, partner: false}).cells.map(
      cell => cell.enabled,
    ),
    [false, false, false, true],
  );
});
test('Mega Evolution: once per turn, and only for a Pokémon the request allows', () => {
  const both = moveRequest();
  both.active[0].canMegaEvo = true;
  let choice = toggleMega(startChoice(both));
  choice = pickTarget(pickMove(choice, 1), 'foeRight', everyone);
  assert.equal(choice.parts[0], 'move 1 1 mega');
  assert.equal(currentStep(choice).canMega, false, 'the right slot cannot also Mega Evolve this turn');
  assert.equal(toggleMega(choice), choice);
  assert.equal(toggleMega(startChoice(moveRequest())).mega, false, 'the left slot has no Mega Evolution here');
});
test('switching: a slot can send in a bench Pokémon, and two slots cannot pick the same one', () => {
  let choice = startChoice(moveRequest());
  assert.deepEqual(switchTargets(choice), [3, 4]);
  choice = pickSwitch(choice, 3);
  assert.deepEqual(switchTargets(choice), [4]);
  assert.throws(() => pickSwitch(choice, 3), /cannot be sent in/);
  choice = pickTarget(pickMove(choice, 4), 'self', everyone);
  assert.equal(choiceLine(choice), 'switch 3, move 4');
  const trapped = moveRequest();
  trapped.active[0].trapped = true;
  assert.deepEqual(switchTargets(startChoice(trapped)), []);
  assert.throws(() => pickSwitch(startChoice(trapped), 3), /cannot be sent in/);
});
test('a fainted active Pokémon with nobody to replace it is passed over (server request of 2026-11-29)', () => {
  const request = moveRequest({
    side: {
      id: 'p1',
      pokemon: [
        mon('Bulbasaur', '209/372', true),
        mon('Charmander', '0 fnt', true),
        mon('Pikachu', '0 fnt'),
        mon('Eevee', '0 fnt'),
      ],
    },
  });
  let choice = startChoice(request);
  assert.deepEqual(currentStep(choice), {kind: 'move', slot: 0, mega: false, canMega: false});
  choice = pickTarget(pickMove(choice, 1), 'foeLeft', {foeLeft: true, foeRight: true, partner: false});
  assert.ok(isComplete(choice));
  assert.equal(choiceLine(choice), 'move 1 2, pass');
  const leftDown = moveRequest({
    side: {id: 'p1', pokemon: [mon('Charmander', '0 fnt', true), mon('Bulbasaur', '209/372', true)]},
  });
  assert.equal(currentStep(startChoice(leftDown)).slot, 1);
  assert.equal(choiceLine(pickTarget(pickMove(startChoice(leftDown), 4), 'self', {})), 'pass, move 4');
});
test('forced switches: each forced slot gets a replacement while there is one, and the rest pass', () => {
  const team = [mon('Pikachu', '0 fnt', true), mon('Eevee', '0 fnt', true), mon('Bulbasaur'), mon('Charmander')];
  let choice = startChoice({forceSwitch: [true, true], noCancel: true, rqid: 10, side: {id: 'p1', pokemon: team}});
  assert.deepEqual(currentStep(choice), {kind: 'switch', slot: 0});
  choice = pickSwitch(choice, 4);
  assert.deepEqual(currentStep(choice), {kind: 'switch', slot: 1});
  assert.deepEqual(switchTargets(choice), [3]);
  assert.equal(choiceLine(pickSwitch(choice, 3)), 'switch 4, switch 3');
  const one = startChoice({
    forceSwitch: [false, true],
    rqid: 11,
    side: {id: 'p1', pokemon: [mon('Bulbasaur', '50/100', true), mon('Eevee', '0 fnt', true), mon('Charmander')]},
  });
  assert.deepEqual(currentStep(one), {kind: 'switch', slot: 1});
  assert.equal(choiceLine(pickSwitch(one, 3)), 'pass, switch 3');
  const short = startChoice({
    forceSwitch: [true, true],
    rqid: 12,
    side: {id: 'p1', pokemon: [mon('Pikachu', '0 fnt', true), mon('Eevee', '0 fnt', true), mon('Bulbasaur')]},
  });
  assert.equal(choiceLine(pickSwitch(short, 3)), 'switch 3, pass', 'one replacement for two empty slots');
  assert.throws(() => pickMove(short, 1), /No move/);
});
test('B takes back one step at a time', () => {
  let choice = pickMove(startChoice(moveRequest()), 2);
  choice = stepBack(choice);
  assert.deepEqual(currentStep(choice), {kind: 'move', slot: 0, mega: false, canMega: false});
  choice = pickTarget(pickMove(choice, 1), 'foeRight', everyone);
  choice = pickMove(choice, 4);
  choice = stepBack(choice);
  assert.equal(currentStep(choice).slot, 1);
  assert.equal(currentStep(choice).kind, 'move');
  choice = stepBack(choice);
  assert.deepEqual(currentStep(choice), {kind: 'move', slot: 0, mega: false, canMega: false});
  assert.equal(stepBack(choice), choice, 'nothing is left to take back');
  const leftDown = startChoice(
    moveRequest({side: {id: 'p1', pokemon: [mon('Charmander', '0 fnt', true), mon('Bulbasaur', '209/372', true)]}}),
  );
  assert.equal(stepBack(leftDown), leftDown, 'a slot that was passed over is not a step');
});
test('B takes Mega Evolution back too', () => {
  const both = moveRequest();
  both.active[0].canMegaEvo = true;
  both.active[1].canMegaEvo = true;
  // A move is picked with Mega on: B takes back the move and Mega together.
  let choice = stepBack(pickMove(toggleMega(startChoice(both)), 1));
  assert.deepEqual(currentStep(choice), {kind: 'move', slot: 0, mega: false, canMega: true});
  // Mega is on and no move is picked: B switches Mega off and takes nothing else back.
  choice = pickTarget(pickMove(startChoice(both), 1), 'foeRight', everyone);
  choice = stepBack(toggleMega(choice));
  assert.deepEqual(currentStep(choice), {kind: 'move', slot: 1, mega: false, canMega: true});
  assert.deepEqual(choice.parts, ['move 1 1'], 'the left Pokémon keeps its choice');
  // The next B takes back the left Pokémon's choice, as before.
  assert.deepEqual(currentStep(stepBack(choice)), {kind: 'move', slot: 0, mega: false, canMega: true});
  // A finished slot that was to Mega Evolve loses its Mega when it is taken back.
  choice = pickTarget(pickMove(toggleMega(startChoice(both)), 1), 'foeRight', everyone);
  assert.equal(choice.parts[0], 'move 1 1 mega');
  assert.deepEqual(currentStep(stepBack(choice)), {kind: 'move', slot: 0, mega: false, canMega: true});
});
test('a disabled move cannot be picked', () => {
  const request = moveRequest();
  request.active[0].moves[1].disabled = true;
  assert.throws(() => pickMove(startChoice(request), 2), /not available/);
  assert.deepEqual(sentParts('move 2 2, move 1 mega'), ['move 2 2', 'move 1 mega']);
  assert.deepEqual(sentParts(''), []);
});
test("who stands where is read from the battle's messages, not from what has been animated", () => {
  const lines = [
    '|switch|p1a: Rillaboom|Rillaboom, L50, M|186/186',
    '|switch|p2a: Inteleon|Inteleon, L50, M|100/100',
    '|switch|p2b: Sandaconda|Sandaconda, L50, M|100/100',
    '|turn|1',
  ];
  assert.deepEqual(standing(lines, 'p2'), [
    {name: 'Inteleon', species: 'Inteleon'},
    {name: 'Sandaconda', species: 'Sandaconda'},
  ]);
  assert.deepEqual(standing([...lines, '|faint|p2a: Inteleon'], 'p2'), [
    null,
    {name: 'Sandaconda', species: 'Sandaconda'},
  ]);
  assert.deepEqual(
    standing([...lines, '|faint|p2a: Inteleon', '|switch|p2a: Sir|Farfetch’d, L50, M|100/100'], 'p2')[0],
    {name: 'Sir', species: 'Farfetch’d'},
  );
  assert.deepEqual(standing([...lines, '|detailschange|p2b: Sandaconda|Sandaconda-Gmax, L50, M'], 'p2')[1], {
    name: 'Sandaconda',
    species: 'Sandaconda-Gmax',
  });
  assert.deepEqual(
    standing([...lines, '|swap|p2a: Inteleon|1'], 'p2').map(slot => slot.species),
    ['Sandaconda', 'Inteleon'],
    'Ally Switch trades the two slots',
  );
  assert.deepEqual(standing(lines, 'p1'), [{name: 'Rillaboom', species: 'Rillaboom'}, null]);
});

test('the target places follow the field: their left and their right on top, your left and your right underneath', () => {
  assert.deepEqual(targetOrder(true), ['foeLeft', 'foeRight', 'self', 'partner']);
  assert.deepEqual(targetOrder(false), ['foeLeft', 'foeRight', 'partner', 'self']);
});
test('Mega Evolution has three states for a Pokémon with a Mega, and none for one without', () => {
  const held = (name, item, active = true, extra = {}) => mon(name, '100/100', active, {item, ...extra});
  const request = {
    active: [{moves: []}, {moves: [], canMegaEvo: true}],
    side: {
      id: 'p1',
      pokemon: [
        held('Rillaboom', 'miracleseed'),
        held('Altaria', 'altarianite'),
        held('Excadrill', 'excadrite', false),
      ],
    },
  };
  assert.equal(megaState(request, 0), '', 'Rillaboom holds no Mega Stone');
  assert.equal(megaState(request, 1), 'ready');
  assert.equal(megaState(request, 1, ['move 1 2 mega']), 'spent', 'its partner takes the Mega Evolution this turn');
  assert.equal(megaState(request, 1, ['move 1 2', 'move 1 1 mega']), 'ready', 'its own choice does not spend it');
  const after = {
    active: [{moves: []}, {moves: []}],
    side: {
      id: 'p1',
      pokemon: [held('Excadrill', 'excadrite'), {...held('Altaria', 'altarianite'), details: 'Altaria-Mega, L50'}],
    },
  };
  assert.equal(megaState(after, 1), 'used', 'this Pokémon is Mega Evolved');
  assert.equal(megaState(after, 0), 'spent', 'Excadrill holds its stone, but the team has Mega Evolved');
  assert.equal(
    megaState({active: [{moves: []}], side: {pokemon: [held('Altaria', 'excadrite')]}}, 0),
    '',
    'a stone of another species gives no Mega',
  );
  assert.equal(
    megaState({active: [{moves: []}], side: {pokemon: [{...held('Altaria', 'altarianite'), condition: '0 fnt'}]}}, 0),
    '',
  );
});

test("lockedChoices reads what each slot has locked in from the turn's parts", () => {
  // Nothing chosen yet, and only the left slot chosen: the right slot has no cell yet.
  assert.deepEqual(lockedChoices([]), [null, null]);
  assert.deepEqual(lockedChoices(['move 2 2']), [{kind: 'move', move: 2, loc: 2, mega: false}, null]);
  // A picked target, Mega Evolution, your own side as a target, and a move whose targets are not picked.
  assert.deepEqual(lockedChoices(['move 2 2', 'move 1 1 mega']), [
    {kind: 'move', move: 2, loc: 2, mega: false},
    {kind: 'move', move: 1, loc: 1, mega: true},
  ]);
  assert.deepEqual(lockedChoices(['move 3 -2', 'move 4']), [
    {kind: 'move', move: 3, loc: -2, mega: false},
    {kind: 'move', move: 4, loc: 0, mega: false},
  ]);
  assert.deepEqual(lockedChoices(['move 4 mega', 'move 1 +1']), [
    {kind: 'move', move: 4, loc: 0, mega: true},
    {kind: 'move', move: 1, loc: 1, mega: false},
  ]);
  // A switch, and a slot that needs no choice.
  assert.deepEqual(lockedChoices(['switch 3', 'pass']), [{kind: 'switch', to: 3}, null]);
  assert.deepEqual(lockedChoices(['pass', 'switch 4']), [null, {kind: 'switch', to: 4}]);
  // The parts of a sent turn, as the server repeats them.
  assert.deepEqual(lockedChoices(sentParts('move 2 2, move 1 mega')), [
    {kind: 'move', move: 2, loc: 2, mega: false},
    {kind: 'move', move: 1, loc: 0, mega: true},
  ]);
  assert.deepEqual(lockedChoices(undefined), [null, null]);
});
