import {Dex} from '@pkmn/dex';
import setRules from './set-rules.json' with {type: 'json'};
import {RANDOM} from './formats.mjs';

export const SET_FORMAT = RANDOM.id;
export const SET_SOURCE = 'https://github.com/pkmn/randbats';
const id = value =>
  String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const frequency = value => Number.isFinite(value) && value >= 0 && value <= 1;
const distribution = value =>
  object(value) &&
  Object.entries(value).length > 0 &&
  Object.entries(value).every(([name, weight]) => name.length > 0 && frequency(weight));

// Fail closed on schema changes; do not reinterpret counts as probabilities.
export function validateSetData(data) {
  if (!object(data) || !Object.keys(data).length) throw new Error('Missing set data');
  for (const pokemon of Object.values(data)) {
    if (
      !object(pokemon) ||
      !Number.isInteger(pokemon.level) ||
      pokemon.level < 1 ||
      pokemon.level > 100 ||
      !object(pokemon.roles) ||
      !Object.keys(pokemon.roles).length
    )
      throw new Error('Invalid species data');
    for (const role of Object.values(pokemon.roles)) {
      if (
        !object(role) ||
        !frequency(role.weight) ||
        !distribution(role.moves) ||
        !distribution(role.abilities) ||
        !distribution(role.teraTypes) ||
        (role.items !== undefined && !distribution(role.items))
      )
        throw new Error('Invalid role frequencies');
    }
  }
  return data;
}

export function validateSnapshot(snapshot) {
  if (
    snapshot?.schemaVersion !== 1 ||
    snapshot.format !== SET_FORMAT ||
    !/^[a-f0-9]{40}$/.test(snapshot.source?.commit || '') ||
    !Number.isFinite(Date.parse(snapshot.source?.updatedAt)) ||
    !Number.isFinite(Date.parse(snapshot.source?.retrievedAt)) ||
    !/^[a-f0-9]{64}$/.test(snapshot.source?.sha256 || '')
  )
    throw new Error('Invalid snapshot metadata');
  validateSetData(snapshot.pokemon);
  return snapshot;
}

// The generator's rules that narrowSets reads: the ones shipped with the app, or a newer copy the browser downloaded
// together with a newer snapshot (sets-update.mjs). The two always change together.
let activeRules = setRules;
export function useRules(rules) {
  activeRules = rules || setRules;
}

export class PossibleSets {
  constructor({fetcher = (...args) => fetch(...args), url = `./data/${SET_FORMAT}.json`} = {}) {
    this.fetcher = fetcher;
    this.url = url;
    this.status = 'idle';
    this.snapshot = null;
  }
  load() {
    if (this.pending) return this.pending;
    if (this.status === 'ready') return Promise.resolve(this.snapshot);
    this.status = 'loading';
    this.pending = Promise.resolve().then(async () => {
      try {
        const response = await this.fetcher(this.url, {credentials: 'omit', signal: AbortSignal.timeout(10000)});
        if (!response.ok) throw new Error('Set data unavailable');
        this.snapshot = validateSnapshot(await response.json());
        this.status = 'ready';
      } catch {
        this.snapshot = null;
        this.status = 'error';
      } finally {
        this.pending = null;
      }
      return this.snapshot;
    });
    return this.pending;
  }
  // Puts a newer copy in the place of the shipped one: the snapshot and the rules it was made from (sets-update.mjs).
  use({snapshot, rules}) {
    this.snapshot = snapshot;
    this.status = 'ready';
    useRules(rules);
  }
}

// The generator builds these sets from the base species and then hands out one of its forms at random (`getForme()`
// in data/random-battles/gen9/teams.ts), so the snapshot only has the base name. Each form is listed by name.
const GENERATOR_FORMS = new Set([
  'Basculin-Blue-Striped',
  'Dudunsparce-Three-Segment',
  'Magearna-Original',
  'Maushold-Four',
  'Polteageist-Antique',
  'Sinistcha-Masterpiece',
  'Zarude-Dada',
]);

function formKey(species) {
  const base = Dex.species.get(species.baseSpecies);
  if (GENERATOR_FORMS.has(species.name)) return id(base.name);
  if (base.cosmeticFormes?.includes(species.name)) return id(base.name);
  if (species.baseSpecies === 'Pikachu') return 'pikachu';
  return id(typeof species.battleOnly === 'string' ? species.battleOnly : species.name);
}

// Match only known cosmetic/battle-only relationships. Do not collapse distinct
// regional forms or guess unknown forms. Ambiguous forms stay separately labelled.
export function possibleSets(snapshot, name, level) {
  const species = Dex.species.get(name);
  if (!snapshot || !species.exists) return [];
  const key = formKey(species);
  let candidates = Object.entries(snapshot.pokemon).filter(([entry]) => {
    const candidate = Dex.species.get(entry);
    return formKey(candidate) === key || (species.name === 'Greninja' && entry === 'Greninja-Bond');
  });
  if (id(species.name) !== key) {
    const exact = candidates.filter(([entry]) => entry === species.name);
    if (exact.length) candidates = exact;
  }
  // The extension uses level to distinguish battle-only sets. Illusion can lie
  // about Zoroark's level, and old snapshots can have different balance levels.
  if (candidates.length > 1 && species.baseSpecies !== 'Zoroark') {
    const matching = candidates.filter(([, data]) => data.level === level);
    if (matching.length) candidates = matching;
  }
  return candidates.map(([name, data]) => ({
    name,
    level: data.level,
    levelMismatch: Number.isFinite(level) && level !== data.level && species.baseSpecies !== 'Zoroark',
    roles: Object.entries(data.roles)
      .filter(([, role]) => role.weight > 0)
      .map(([name, role]) => ({name, ...role})),
  }));
}

export function possibleMoves(sets) {
  // A union only: no synthetic probabilities or filtering from public reveals.
  const moves = new Map();
  for (const set of sets)
    for (const role of set.roles)
      for (const name of Object.keys(role.moves)) {
        const move = Dex.moves.get(name);
        moves.set(move.id, {id: move.id, name: move.name});
      }
  return [...moves.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// Eliminate incompatible generator definitions, never low-frequency options.
// A role can contain several definitions, and one definition can still allow
// several moves/Tera types. Keep those distinctions when marking an inference.
export function narrowSets(snapshot, name, level, reveals = {}, rules = activeRules) {
  const all = possibleSets(snapshot, name, level);
  const unchanged = status => ({sets: all, status, identified: false, teraType: '', count: null});
  if (
    !all.length ||
    reveals.transformed ||
    rules.source.randbatsCommit !== snapshot?.source?.commit ||
    all.some(set => set.levelMismatch || !rules.pokemon[Dex.species.get(set.name).id])
  )
    return unchanged('unavailable');
  const moves = (reveals.moves || [])
    .filter(move => !move.copied && id(move.id || move.name) !== 'struggle')
    .map(move => id(move.id || move.name));
  const ability = id(reveals.baseAbility),
    tera = id(reveals.teraType);
  const matching = all
    .flatMap(set => rules.pokemon[Dex.species.get(set.name).id].sets.map(rule => ({set, rule})))
    .filter(
      ({rule}) =>
        moves.every(move => rule.movepool.some(option => id(option) === move)) &&
        (!ability || rule.abilities.some(option => id(option) === ability)) &&
        (!tera || rule.teraTypes.some(option => id(option) === tera)),
    );
  // New live data, copied identity, or an unexpected reveal must never produce
  // a fabricated certainty. Keep the complete list available for inspection.
  if (!matching.length) return unchanged('unmatched');
  const fitted = fitItems(snapshot, matching, reveals, ability);
  const union = (variants, field) =>
    Object.fromEntries([...new Set(variants.flatMap(v => v.rule[field]))].map(value => [value, 1]));
  const sets = all.flatMap(set => {
    const variants = fitted.matching.filter(candidate => candidate.set === set);
    if (!variants.length) return [];
    const roles = [...new Set(variants.map(v => v.rule.role))].map(name => {
      const selected = variants.filter(v => v.rule.role === name);
      const role = snapshot.pokemon[set.name].roles[name];
      return {
        ...role,
        ...(role.items ? {items: fitted.items(set.name, name)} : {}),
        name,
        moves: union(selected, 'movepool'),
        abilities: union(selected, 'abilities'),
        teraTypes: union(selected, 'teraTypes'),
      };
    });
    return [{...set, roles}];
  });
  return summary(sets, fitted.matching, ability, tera);
}

// What the battle's lines say about the item without naming it (item-clues.mjs) narrows the sets too (v1.70.0; Martin,
// 2026-12-18: "we just collaapse the item in the side panel and submenu"). The sets data lists each role's items, so:
//   an item that is ruled out leaves every role's items;
//   an item that is proven is the only item left in every role that lists it;
//   a role with no item left is no longer possible, and neither are its moves, abilities and Tera types.
// The item row, the roster, a Pokémon's page, the Speed comparison and the Choice lock all read the roles that remain.
// A clue counts only when no ability the Pokémon can still have explains the same lines (clue.unless). Clues are not
// read once the battle has shown the item or shown it lost: the item row already says what the Pokémon holds.
// If the clues leave no role at all, they do not fit the sets data (an Illusion, or data older than the battle), and
// they are set aside whole: a clue must never produce a certainty the data does not hold.
//   matching  the generator's definitions that fit the revealed moves, ability and Tera type, as [{set, rule}]
// Returns {matching, items}: the definitions that remain, and items(setName, roleName), the role's items that remain
// in the snapshot's own form ({name: frequency}).
function fitItems(snapshot, matching, reveals, ability) {
  const roleOf = (setName, roleName) => snapshot.pokemon[setName].roles[roleName];
  const whole = {matching, items: (setName, roleName) => roleOf(setName, roleName).items};
  const clues = reveals.item || reveals.previousItem ? [] : reveals.itemClues || [];
  if (!clues.length) return whole;
  const abilities = ability ? [ability] : [...new Set(matching.flatMap(({rule}) => rule.abilities.map(id)))];
  const counted = clues.filter(clue => !clue.unless.some(explains => abilities.includes(explains)));
  if (!counted.length) return whole;
  const proven = new Set(counted.filter(clue => clue.has).map(clue => clue.item)),
    ruledOut = new Set(counted.filter(clue => !clue.has).map(clue => clue.item));
  const left = (setName, roleName) => {
    const listed = roleOf(setName, roleName).items;
    if (!listed) return listed;
    return Object.fromEntries(
      Object.entries(listed).filter(([name]) => !ruledOut.has(id(name)) && (!proven.size || proven.has(id(name)))),
    );
  };
  const possible = ({set, rule}) => {
    const listed = left(set.name, rule.role);
    // A role the data lists no items for holds nothing, so only a proven item rules it out.
    return listed ? Object.keys(listed).length > 0 : !proven.size;
  };
  const kept = matching.filter(possible);
  return kept.length ? {matching: kept, items: left} : whole;
}

function summary(sets, matching, ability, tera) {
  const teraTypes = [...new Set(matching.flatMap(({rule}) => rule.teraTypes))];
  // Ability and item are inferred the same way: only when every remaining definition agrees.
  const abilities = [...new Set(matching.flatMap(({rule}) => rule.abilities))];
  const items = [...new Set(sets.flatMap(set => set.roles.flatMap(role => Object.keys(role.items || {}))))];
  return {
    sets,
    status: matching.length === 1 ? 'identified' : 'ambiguous',
    identified: matching.length === 1,
    role: matching.length === 1 ? matching[0].rule.role : '',
    count: matching.length,
    teraType: !tera && teraTypes.length === 1 ? teraTypes[0] : '',
    ability: !ability && abilities.length === 1 ? abilities[0] : '',
    item: items.length === 1 ? items[0] : '',
  };
}

// The moves we know their Pokémon has without the battle having shown them: the ones every remaining set has. The
// snapshot gives each role's moves with how often the generator's sets had them; a move counts only when that is 1
// (every set) in every role that remains. Nothing is certain when the reveals could not be matched to the snapshot.
// Returns a Set of move ids.
export function certainMoves(snapshot, inference) {
  if (!inference || !['identified', 'ambiguous'].includes(inference.status)) return new Set();
  const roles = inference.sets.flatMap(set =>
    set.roles.map(role => snapshot?.pokemon?.[set.name]?.roles?.[role.name]?.moves || {}),
  );
  if (!roles.length) return new Set();
  const always = moves =>
    new Set(
      Object.entries(moves)
        .filter(([, frequency]) => frequency === 1)
        .map(([name]) => Dex.moves.get(name).id),
    );
  return roles.map(always).reduce((kept, next) => new Set([...kept].filter(move => next.has(move))));
}

// A Pokémon has four moves. Once four of them are known (seen in the battle, or in every remaining set), no other move
// is possible, so nothing is listed as a possible move any more. Martin's Vileplume (2026-12-03) had shown Sleep Powder,
// Sludge Bomb, Giga Drain and Strength Sap, and Leech Seed was still listed with a ❓ because its role's sets allow it.
//   seen     the moves the battle has shown, as [{id, copied}]; a copied move (Transform, Mimic) is not one of the four,
//            and neither is Struggle
//   certain  ids of unseen moves every remaining set has (certainMoves)
export function knowsFourMoves(seen = [], certain = new Set()) {
  const own = seen
    .filter(move => !move.copied)
    .map(move => Dex.moves.get(move.id || move.name).id)
    .filter(move => move !== 'struggle');
  return new Set([...own, ...certain]).size >= 4;
}

// True when a Pokémon of a random battle is new to the sets data: the snapshot has no Pokémon of that species at all
// (v1.53.0). Every Pokémon of a random battle comes from the generator's sets, so this means Showdown has added it to
// random battles since the snapshot was taken, as it did with Bisharp in 2025 and Stantler in 2026. It does not
// matter whether the Pokémon is new to the games or an old one newly added. The app carries on either way, and looks
// for newer sets data at once (sets-update.mjs).
// A form that the snapshot lists under its species is not new: the species counts, not the form. A changed level is
// not looked at here (Martin, 2026-12-03): Showdown changes levels every month, and the daily look for newer data
// brings those in.
export function newToSets(snapshot, name) {
  if (!snapshot?.pokemon || !name) return false;
  const species = Dex.species.get(name);
  return !(
    species.exists &&
    Object.keys(snapshot.pokemon).some(entry => Dex.species.get(entry).baseSpecies === species.baseSpecies)
  );
}

export const percent = weight =>
  weight === 0 ? '0% observed' : weight < 0.001 ? '<0.1%' : `${Number((weight * 100).toFixed(1))}%`;
