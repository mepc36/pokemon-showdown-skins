// The order their moves are listed in, wherever the app lists them: their side panel, their move row (the four move
// buttons that show their moves while the cursor is on one of their team buttons), and their Pokémon's page. One
// order for every format (v1.101.0; Martin, 2026-12-29: "Add a rule for how opponent moves are ordered in side pnanel
// and on roster mon buttons. This should be true for any format").
//
// What the order never touches (his words: "Never re-order my moves differently from how they're ordered on my side
// in either randbats or VGC"): your own moves, anywhere.
// What stands above it:
//   - A random battle's side panel still runs from the highest multiplier down ("still adhere to 4x/2x/1x/.5x/.25x
//     order top to bottom for opponent moves in rand bats side panel"). This order decides the rows of one multiplier.
//   - A move they are known to have (✅) stands before a possible one (❓), in the side panel (v1.97.0), in their move
//     row and on their page ("yes, always list checkmark moves first"). This order decides each of the two parts.
//
// His guideline for every group: "order them by how close to damaging to how hwo least damaging they are".
// The five groups, first to last:
//   1. The lead group. Fake Out; then the moves that draw attacks to their user (Follow Me, Rage Powder, Spotlight);
//      then the moves that force their target out, damaging or not, whatever their type ("roar shoudl gio first",
//      "yes dragon tail circle throw join roar. they ignore stab moves"): Roar, Whirlwind, Dragon Tail, Circle Throw.
//   2. Damaging moves of one of the Pokémon's own types (STAB).
//   3. Every other damaging move.
//      Inside 2 and inside 3: the ordinary moves first, the stronger one first (Flare Blitz before Throat Chop);
//      then the priority moves ("if mon knows wave crash and aqua jet, wave crash goes first"); then the moves that
//      switch their user out, last ("Switching moves go last. That overrules the least to msot damaging rule";
//      U-turn, Flip Turn, Volt Switch). Inside the priority moves and inside the switching moves the stronger one
//      is first too.
//      His example for a Basculegion: Wave Crash, Last Respects, Aqua Jet, Flip Turn.
//      Stronger first replaced weaker first the same day. At 11:17 he asked for the weaker move first ("We should
//      put the LESS damaging move first when theyre int he same category"), and the first commit of v1.101.0 was
//      built that way. At 15:05 he saw it spelled out with its examples: "we need to revisit the weaker first rule
//      ... I think that is the wrong rule". Asked whether the stronger move should stand first, he said "I think
//      so", and "Yes" to the three examples with the stronger move first. Do not go back to weaker first.
//      A move whose power changes counts as its base power ("variable moves like rage fist last respects etc should
//      be treated as their bsae non variable dmg"). Perish Song counts as a damaging move ("Perish song is treated as
//      a damaging move for our purpsoes").
//   4. Status moves, in this order of kinds (STATUS_KINDS below has each kind's words).
//   5. The last group: healing moves ("healing moves go with protect moves"), then Substitute ("substitute is treated
//      like a protect move ... sub gets bumped up"), then the status moves that switch their user out ("Teleport ...
//      is treated as a protect move but when vs. protect goes above it"), then the protect moves, which are always
//      last ("protect moves ALWAYS go lower").
// Two moves that the order cannot tell apart keep the order they came in.
//
// What Claude chose, and he said "yes" to on 2026-12-29:
//   - STAB means the move's type is one of the Pokémon's types, its Tera type included once it has Terastallized.
//   - Only a move with priority above zero counts as a priority move.
//   - A move with no base power (Seismic Toss, Night Shade, Perish Song) counts as power 0. With weaker first that
//     put it first in its group, which is what he said "yes" to; with stronger first it stands after the ordinary
//     moves that have a power, and he was told.
//   - Parting Shot counts as a move that switches its user out, so it stands in the last group and not beside Charm.
//   - Stealth Rock and Spikes stand right under Will-O-Wisp; Yawn stands with the sleep moves, under them.
import {Dex} from '@pkmn/dex';

const LEAD = 0,
  STAB = 1,
  DAMAGING = 2,
  STATUS = 3,
  LAST = 4;

// Group 4, the status moves, top to bottom. His words:
//   "for the first 2 categoriues, the differentiator is really not damage, but volatile or non volatile status
//   condition, so non volatile conditions always go above non volatile", "It probably goes sleep, paralysis, poisoned,
//   burn", "adding damage via rocks would be above all that, and treated just like will o wisp", "leech seed is
//   treated aas a 5th non volatile status condition unofficially", "encore is more devastating than taunt, so it goes
//   above", "swords dance --> icnreases damage (at a later point in time) so its after will o wisp but before charm
//   (which reduces damage at a later point in time)", "moves that lower dmg actuallt o under moves that raise dmg and
//   above speed changing mvs bc they fit so naturally together", "encore is considered more of a damaging move then
//   tailwind", "Then hazard removal ... would go beneath that".
const STATUS_KINDS = [
  'sleep', // Spore, Sleep Powder, Hypnosis
  'yawn', // Yawn: sleep one turn later
  'paralysis', // Thunder Wave, Glare, Stun Spore
  'poison', // Toxic
  'burn', // Will-O-Wisp
  'hazard', // Stealth Rock, Spikes, Toxic Spikes, Sticky Web
  'leechseed', // Leech Seed
  'encore', // Encore
  'taunt', // Taunt
  'volatile', // every other condition put on a target: Disable, Confuse Ray, Torment
  'raises', // raises the damage their side deals: Swords Dance, Nasty Plot, Helping Hand, Screech
  'lowers', // lowers the damage their side takes: Charm, Reflect, Light Screen, Iron Defense
  'field', // changes speed, the weather or the field: Tailwind, Trick Room, Rain Dance, Agility
  'clears', // clears hazards: Defog, Court Change
  'other', // every other status move: Trick, Haze, Sleep Talk
];
// Group 5, top to bottom.
const LAST_KINDS = ['heals', 'substitute', 'leaves', 'protects'];

const REDIRECTS = ['followme', 'ragepowder', 'spotlight'];
// Showdown marks Protect and its kind with `stallingMove`; these four guard a side without it.
const PROTECTS = ['wideguard', 'quickguard', 'craftyshield', 'matblock'];
// Healing moves that Showdown's data does not mark with `heal` or its heal flag.
const HEALS = [
  'painsplit',
  'healbell',
  'aromatherapy',
  'healingwish',
  'lunardance',
  'revivalblessing',
  'aquaring',
  'ingrain',
  'rest',
  'wish',
  'refresh',
];
const HAZARDS = ['stealthrock', 'spikes', 'toxicspikes', 'stickyweb'];
const SCREENS = ['reflect', 'lightscreen', 'auroraveil'];
const CLEARS = ['defog', 'courtchange'];
// Moves that raise the damage their side deals in a way the data's `boosts` do not show.
const RAISES = [
  'bellydrum',
  'filletaway',
  'focusenergy',
  'dragoncheer',
  'helpinghand',
  'curse',
  'takeheart',
  'tidyup',
  'decorate',
];
const OWN_SIDE = ['self', 'adjacentAlly', 'adjacentAllyOrSelf', 'allies', 'allySide', 'allyTeam'];

// What a status move's stat changes do. `own` is true when the changes land on their own side.
function boostKind(boosts, own) {
  const stats = Object.entries(boosts || {}).filter(([, stages]) => stages);
  if (!stats.length) return '';
  const up = names => stats.some(([stat, stages]) => names.includes(stat) && stages > 0),
    down = names => stats.some(([stat, stages]) => names.includes(stat) && stages < 0);
  if (own) {
    if (up(['atk', 'spa'])) return 'raises';
    if (up(['def', 'spd'])) return 'lowers';
    if (up(['spe'])) return 'field';
    return '';
  }
  if (down(['def', 'spd'])) return 'raises';
  if (down(['atk', 'spa'])) return 'lowers';
  if (down(['spe'])) return 'field';
  return '';
}

// The kind of a status move: one of STATUS_KINDS or LAST_KINDS, or 'redirects' or 'forces' for the lead group.
export function statusKind(move) {
  const id = move.id;
  if (REDIRECTS.includes(id)) return 'redirects';
  if (move.forceSwitch) return 'forces';
  if (move.stallingMove || PROTECTS.includes(id)) return 'protects';
  if (id === 'substitute') return 'substitute';
  if (move.heal || move.flags?.heal || HEALS.includes(id)) return 'heals';
  if (move.selfSwitch) return 'leaves';
  if (move.status === 'slp') return 'sleep';
  if (id === 'yawn') return 'yawn';
  if (move.status === 'par') return 'paralysis';
  if (move.status === 'psn' || move.status === 'tox') return 'poison';
  if (move.status) return 'burn';
  if (HAZARDS.includes(id)) return 'hazard';
  if (id === 'leechseed') return 'leechseed';
  if (id === 'encore') return 'encore';
  if (id === 'taunt') return 'taunt';
  if (RAISES.includes(id)) return 'raises';
  const own = OWN_SIDE.includes(move.target);
  if (move.volatileStatus && !own) return 'volatile';
  if (SCREENS.includes(id)) return 'lowers';
  if (CLEARS.includes(id)) return 'clears';
  if (move.weather || move.terrain || move.pseudoWeather || id === 'tailwind') return 'field';
  return (
    boostKind(move.self?.boosts, true) ||
    boostKind(move.selfBoost?.boosts, true) ||
    boostKind(move.boosts, own) ||
    'other'
  );
}

// Where one move stands: a list of numbers, compared from the left, the lower first.
//   types    the types that give their Pokémon STAB (stabTypes).
//   changes  what the format changes about moves, by move id (Pokémon Champions: src/champions-moves.json).
export function moveOrderKey(id, {types = [], changes = null} = {}) {
  const plain = Dex.moves.get(id),
    move = changes?.[plain.id] ? {...plain, ...changes[plain.id]} : plain;
  if (!move.exists) return [STATUS, STATUS_KINDS.indexOf('other'), 0];
  if (move.id === 'fakeout') return [LEAD, 0, 0];
  const damaging = move.category !== 'Status' || move.id === 'perishsong';
  if (!damaging) {
    const kind = statusKind(move);
    if (kind === 'redirects') return [LEAD, 1, 0];
    if (kind === 'forces') return [LEAD, 2, 0];
    return LAST_KINDS.includes(kind) ? [LAST, LAST_KINDS.indexOf(kind), 0] : [STATUS, STATUS_KINDS.indexOf(kind), 0];
  }
  if (move.forceSwitch) return [LEAD, 2, 0];
  const tier = move.selfSwitch ? 2 : move.priority > 0 ? 1 : 0;
  // The stronger move first: the key is compared the lower first, so the power counts down.
  return [types.includes(move.type) ? STAB : DAMAGING, tier, -(move.basePower || 0)];
}

// Their moves in their order. `moves` holds anything with a move's id or name; `idOf` reads it. The list that comes
// back is a new one, and two moves the order cannot tell apart keep the order they came in.
export function orderTheirMoves(moves, {types = [], changes = null, idOf = move => move.id || move.name || move} = {}) {
  return moves
    .map((move, at) => ({move, at, key: moveOrderKey(idOf(move), {types, changes})}))
    .sort(
      (first, second) =>
        first.key[0] - second.key[0] ||
        first.key[1] - second.key[1] ||
        first.key[2] - second.key[2] ||
        first.at - second.at,
    )
    .map(entry => entry.move);
}

// The types that give one of their Pokémon STAB, from its slot (opponentSlots in information.mjs): its own types,
// and its Tera type once it has Terastallized. A Terastallized Pokémon shows the Tera type alone as its type, and
// still gets STAB on the types it had, so those come from its species.
export function stabTypes(slot) {
  if (!slot?.name) return [];
  const own = Dex.species.get(slot.name).types || [];
  return slot.terastallized ? [...new Set([...own, slot.terastallized])] : slot.types?.length ? [...slot.types] : own;
}
