// Choices in a doubles battle, built one step at a time. Pure rules only: nothing here reads the page or the socket.
//
// The server asks with a request and is answered with one line that covers every active Pokémon, left one first:
//   /choose move 2 2, move 1 1 mega     both Pokémon use a move; the number after the move is its target
//   /choose move 1 1, switch 3          the right Pokémon switches to the third Pokémon of the request
//   /choose switch 3, pass              after a faint: the left slot gets a replacement, the right slot needs none
//   /choose team 3152                   team preview: these four come, the first two lead
// Targets are numbered from the chooser's side (sim/SIM-PROTOCOL.md): the foe facing the right slot is 1 and the foe
// facing the left slot is 2. On the screen the far side is mirrored, so the foe drawn on the left is 2 and the foe
// drawn on the right is 1. The own left slot is -1 and the own right slot is -2.

import {holdsMegaStone, isMegaForm} from './information.mjs';

// Moves whose one target is picked by the player. Every other move hits what its kind says, and no number is sent.
const CHOOSABLE = {
  normal: ['foeLeft', 'foeRight', 'partner'],
  any: ['foeLeft', 'foeRight', 'partner'],
  adjacentFoe: ['foeLeft', 'foeRight'],
  adjacentAlly: ['partner'],
  adjacentAllyOrSelf: ['partner', 'self'],
};
// What a move with no picked target lands on. It is still confirmed with one press, on one button over these cells.
const GROUPS = {
  self: ['self'],
  allAdjacentFoes: ['foeLeft', 'foeRight'],
  foeSide: ['foeLeft', 'foeRight'],
  randomNormal: ['foeLeft', 'foeRight'],
  scripted: ['foeLeft', 'foeRight'],
  allAdjacent: ['foeLeft', 'foeRight', 'partner'],
  all: ['foeLeft', 'foeRight', 'partner', 'self'],
  allySide: ['partner', 'self'],
  allies: ['partner', 'self'],
  allyTeam: ['partner', 'self'],
};
// The four target places, laid out like the field: their two Pokémon in a row on top (the one drawn on the left
// first), your two in a row underneath (your left one first). `left` says the user is your left Pokémon.
export const targetOrder = left => ['foeLeft', 'foeRight', left ? 'self' : 'partner', left ? 'partner' : 'self'];
const isFainted = pokemon => !pokemon || /\bfnt\b/.test(pokemon.condition || '');
const speciesOf = pokemon => pokemon?.details?.split(',')[0] || '';

export function requestKind(request) {
  if (!request) return 'none';
  if (request.wait) return 'wait';
  if (request.teamPreview) return 'team';
  if (Array.isArray(request.forceSwitch)) return 'switch';
  if (Array.isArray(request.active)) return 'move';
  return 'none';
}
// How many Pokémon team preview asks for: four in VGC, the whole team where the format sets no number.
export const teamSize = request =>
  Math.min(request?.maxChosenTeamSize || Infinity, request?.side?.pokemon?.length || 0);

// A builder holds what has been chosen so far for one request.
//   parts: one finished choice per slot, in slot order ("move 2 2", "switch 3", "pass")
//   move:  the move picked for the slot being chosen now, while its target is still open (0 = no move picked yet)
//   mega:  Mega Evolution is switched on for the slot being chosen now
//   team:  the Pokémon picked at team preview, in order
export function startChoice(request) {
  return settle({request, kind: requestKind(request), parts: [], move: 0, mega: false, team: []});
}
const slotCount = builder =>
  builder.kind === 'move'
    ? builder.request.active.length
    : builder.kind === 'switch'
      ? builder.request.forceSwitch.length
      : 0;
// The Pokémon a slot may switch to right now. After Revival Blessing the choice is among the fainted ones instead.
export function switchTargets(builder, slot = builder.parts.length) {
  const {request} = builder,
    team = request?.side?.pokemon || [];
  const taken = builder.parts.map(part => Number(part.match(/^switch (\d+)$/)?.[1])).filter(Boolean);
  const reviving = builder.kind === 'switch' && !!team[slot]?.reviving;
  if (builder.kind === 'move' && request.active[slot]?.trapped) return [];
  return team.flatMap((pokemon, at) =>
    (reviving ? isFainted(pokemon) && !pokemon.active : !pokemon.active && !isFainted(pokemon)) &&
    !taken.includes(at + 1)
      ? [at + 1]
      : [],
  );
}
// Slots that need no answer are filled in: a fainted Pokémon with no replacement, a Pokémon that is commanding
// (Tatsugiri inside Dondozo), a slot that is not forced to switch, and a forced slot when nobody is left to send in.
function settle(builder) {
  const next = {...builder, parts: [...builder.parts]};
  const {request} = next,
    team = request?.side?.pokemon || [];
  while (next.parts.length < slotCount(next)) {
    const slot = next.parts.length;
    const skip =
      next.kind === 'move'
        ? !request.active[slot] || isFainted(team[slot]) || !!team[slot]?.commanding
        : !request.forceSwitch[slot] || !switchTargets(next, slot).length;
    if (!skip) break;
    next.parts.push('pass');
  }
  return next;
}
// What the player is asked for now.
//   {kind: 'team', picked, size, complete}   pick the Pokémon to bring; complete once enough are picked
//   {kind: 'move', slot, mega, canMega}      pick a move (or a switch) for this slot
//   {kind: 'target', slot, move, mega}       pick or confirm the target of the picked move
//   {kind: 'switch', slot}                   pick the replacement for this slot
//   {kind: 'done'}                           every slot has its choice
//   {kind: 'wait'}                           nothing to choose
export function currentStep(builder) {
  if (builder.kind === 'team')
    return {
      kind: 'team',
      picked: builder.team,
      size: teamSize(builder.request),
      complete: builder.team.length >= teamSize(builder.request),
    };
  if (builder.kind !== 'move' && builder.kind !== 'switch') return {kind: 'wait'};
  const slot = builder.parts.length;
  if (slot >= slotCount(builder)) return {kind: 'done'};
  if (builder.kind === 'switch') return {kind: 'switch', slot};
  const megaTaken = builder.parts.some(part => / mega$/.test(part));
  const canMega = !!builder.request.active[slot].canMegaEvo && !megaTaken;
  return builder.move
    ? {kind: 'target', slot, move: builder.move, mega: builder.mega && canMega}
    : {kind: 'move', slot, mega: builder.mega && canMega, canMega};
}
// Mega Evolution for the own Pokémon in a slot of the request, in three states like Tera. '' means it has no Mega.
//   ready   it can Mega Evolve with its next move
//   used    this Pokémon is Mega Evolved
//   spent   it holds its Mega Stone, but the team's one Mega Evolution is gone, or is picked for its partner this turn
// `parts` are the choices of this turn so far, by slot ("move 1 2 mega").
export function megaState(request, slot, parts = []) {
  const pokemon = request?.side?.pokemon?.[slot];
  if (!pokemon || isFainted(pokemon)) return '';
  if (isMegaForm(speciesOf(pokemon))) return 'used';
  if (request.active?.[slot]?.canMegaEvo)
    return parts.some((part, at) => at !== slot && / mega$/.test(part || '')) ? 'spent' : 'ready';
  return holdsMegaStone(pokemon.item, speciesOf(pokemon)) ? 'spent' : '';
}
export const slotMoves = (builder, slot) =>
  (builder.request?.active?.[slot]?.moves || []).map((move, at) => ({...move, index: at + 1, enabled: !move.disabled}));

export function pickMove(builder, index) {
  const step = currentStep(builder);
  if (step.kind !== 'move') throw new Error('No move can be chosen right now.');
  if (!slotMoves(builder, step.slot).some(move => move.index === index && move.enabled))
    throw new Error('That move is not available.');
  return {...builder, move: index};
}
export function toggleMega(builder) {
  const step = currentStep(builder);
  if (step.kind !== 'move' || !step.canMega) return builder;
  return {...builder, mega: !builder.mega};
}
// The four target places for the move being aimed, in targetOrder. `occupied` says which cells hold a Pokémon that has
// not fainted: {foeLeft, foeRight, partner}. Each cell: {cell, loc, hit, enabled}; only the enabled ones are drawn.
// `group` is true when the move's targets are not picked: then the cells with hit: true are confirmed together and no
// target number is sent.
// A picked target has to be standing. When none of a move's targets is, every one of them can be picked, so the turn
// can always be completed (the server then lets the move fail or aims it again by its own rules).
export function targetCells(builder, occupied = {}) {
  const step = currentStep(builder);
  if (step.kind !== 'target') return null;
  const move = slotMoves(builder, step.slot)[step.move - 1],
    left = step.slot === 0;
  const locs = {foeLeft: 2, foeRight: 1, partner: left ? -2 : -1, self: left ? -1 : -2};
  const present = {...occupied, self: true};
  const choosable = CHOOSABLE[move?.target];
  if (!choosable) {
    const hit = GROUPS[move?.target] || ['self'];
    return {
      group: true,
      cells: targetOrder(left).map(cell => ({cell, loc: 0, hit: hit.includes(cell), enabled: hit.includes(cell)})),
    };
  }
  const standing = choosable.filter(cell => present[cell]);
  const enabled = standing.length ? standing : choosable;
  return {
    group: false,
    cells: targetOrder(left).map(cell => ({
      cell,
      loc: locs[cell],
      hit: enabled.includes(cell),
      enabled: enabled.includes(cell),
    })),
  };
}
export function pickTarget(builder, cell, occupied = {}) {
  const step = currentStep(builder),
    targets = targetCells(builder, occupied);
  if (!targets) throw new Error('No target can be chosen right now.');
  const picked = targets.cells.find(entry => entry.cell === cell);
  if (!picked?.enabled) throw new Error('That target is not available.');
  const part = `move ${step.move}${targets.group ? '' : ` ${picked.loc}`}${step.mega ? ' mega' : ''}`;
  return settle({...builder, parts: [...builder.parts, part], move: 0, mega: false});
}
export function pickSwitch(builder, index) {
  const step = currentStep(builder);
  if (step.kind !== 'move' && step.kind !== 'switch') throw new Error('No Pokémon can be sent in right now.');
  if (!switchTargets(builder).includes(index)) throw new Error('That Pokémon cannot be sent in.');
  return settle({...builder, parts: [...builder.parts, `switch ${index}`], move: 0, mega: false});
}
// Team preview: a press on a Pokémon that is not picked adds it, and a press on a picked one takes it back out.
export function pickTeam(builder, index) {
  if (builder.kind !== 'team') throw new Error('The team is not being chosen right now.');
  if (builder.team.includes(index)) return {...builder, team: builder.team.filter(picked => picked !== index)};
  if (builder.team.length >= teamSize(builder.request) || !builder.request.side.pokemon[index - 1]) return builder;
  return {...builder, team: [...builder.team, index]};
}
// One step back: the picked move, else Mega Evolution that is switched on, else the last finished slot, else the last
// Pokémon picked at team preview. Returns the same builder when there is nothing to take back.
// B takes Mega Evolution back the way it takes Tera back in a random battle (v1.60.0; Martin, 2026-12-07: "pressing b
// in vgc doubles should undo not just move selection but mega too, similar to what we do with tera now"):
//   a move is picked and its target is being chosen   the move and Mega are both taken back
//   Mega is switched on and no move is picked          Mega is switched off, and nothing else is taken back
//   a finished slot is taken back                      its Mega goes with it, as before
// Before, B on a target went back to the moves with Mega still on.
export function stepBack(builder) {
  if (builder.kind === 'team') return builder.team.length ? {...builder, team: builder.team.slice(0, -1)} : builder;
  if (builder.move) return {...builder, move: 0, mega: false};
  if (builder.mega) return {...builder, mega: false};
  const parts = [...builder.parts];
  while (parts.at(-1) === 'pass') parts.pop();
  if (!parts.length) return builder;
  parts.pop();
  return settle({...builder, parts, move: 0, mega: false});
}
export const isComplete = builder =>
  builder.kind === 'team' ? currentStep(builder).complete : currentStep(builder).kind === 'done';
// The line that answers the request, without "/choose" and the request number.
export function choiceLine(builder) {
  if (!isComplete(builder)) throw new Error('The choice is not complete yet.');
  return builder.kind === 'team'
    ? `team ${builder.team.join(builder.request.side.pokemon.length > 9 ? ', ' : '')}`
    : builder.parts.join(', ');
}
// The choice the server holds, as it repeats it after a reconnect ("move 2 2, move 1 1 mega"), split by slot.
export const sentParts = line =>
  String(line || '')
    .split(',')
    .map(part => part.trim())
    .filter(Boolean);

// What each of your two slots has locked in for this turn, read from the turn's parts: the ones chosen so far while
// the turn is built, or the ones the server holds once the turn is sent. One entry a slot, the left slot first:
//   {kind: 'move', move, loc, mega}   the number of the move in the request, the picked target (0 when the move's
//                                     targets are not picked: Protect, Earthquake), and whether it Mega Evolves
//   {kind: 'switch', to}              the number, in the request, of the Pokémon that comes in
//   null                              nothing is locked in for this slot yet, or the slot needs no choice ("pass")
// A target is numbered as at the top of this file: 2 is the foe drawn on the left, 1 the foe drawn on the right,
// -1 your left slot and -2 your right slot.
export const lockedChoices = parts =>
  [0, 1].map(slot => {
    const part = String(parts?.[slot] || '').trim();
    const move = part.match(/^move (\d+)(?: ([+-]?\d+))?(.*)$/);
    if (move) return {kind: 'move', move: Number(move[1]), loc: Number(move[2]) || 0, mega: /\bmega\b/.test(move[3])};
    const to = part.match(/^switch (\d+)$/);
    return to ? {kind: 'switch', to: Number(to[1])} : null;
  });

// Who stands in a side's two slots, read from every message of the battle received so far. The renderer plays those
// messages over several seconds, but the server asks for the next choice at once, so the targets are worked out from
// the messages themselves and never from what has been animated yet.
//   |switch|p2a: Inteleon|Inteleon, L50, M|100/100     (also |drag| and |replace|) a Pokémon takes the slot
//   |detailschange|p2a: Charizard|Charizard-Mega-Y, L50, M   the Pokémon in the slot changes form
//   |faint|p2a: Inteleon                               the slot is empty until the next switch
//   |swap|p2a: Inteleon|1                              Ally Switch: the Pokémon moves to slot 1 (0 = a, 1 = b)
// Returns [slot a, slot b], each {name, species} or null. `side` is "p1" or "p2".
export function standing(lines, side) {
  const slots = [null, null];
  const where = ident => {
    const match = String(ident || '').match(/^(p\d)([ab]): (.*)$/);
    return match && match[1] === side ? {slot: match[2] === 'a' ? 0 : 1, name: match[3]} : null;
  };
  for (const line of lines || []) {
    if (typeof line !== 'string' || line[0] !== '|') continue;
    const [, type, ident, detail] = line.split('|');
    if (type === 'switch' || type === 'drag' || type === 'replace' || type === 'detailschange') {
      const at = where(ident);
      if (at) slots[at.slot] = {name: at.name, species: String(detail || '').split(',')[0] || at.name};
    } else if (type === 'faint') {
      const at = where(ident);
      if (at) slots[at.slot] = null;
    } else if (type === 'swap') {
      const at = where(ident),
        to = Number(detail);
      if (at && (to === 0 || to === 1) && to !== at.slot) [slots[at.slot], slots[to]] = [slots[to], slots[at.slot]];
    }
  }
  return slots;
}
