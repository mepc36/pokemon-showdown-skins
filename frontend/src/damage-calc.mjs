// The damage calculation behind the calc view (views/calc.js; v1.82.0, Martin, 2026-12-21: "Add a TODO to easily run
// damage calcs. Make a note to investigate if we can borrow any other pre existing pattern or component out there").
// The numbers come from @smogon/calc, the package behind Showdown's own damage calculator. This file hands it one move,
// two Pokémon and the field, and turns its answer into what the view shows. It reads no page and no battle: the view
// collects the facts (Arena.calcMon and Arena.calcField in renderer.js) and gives them to damageCalc().
//
// One side of every calc is yours, and its stats are exact: the server's request tells them, and the spread behind
// them is worked out from them (championsSpread, randomSpread). The other side is theirs, and its spread is never
// told. So their Pokémon has several `variants`, one for each button of the view (Martin, 2026-12-22: "we should also
// show multiple calcs", "allow us to quickly iterate the calc through different sets"):
//   a random battle   one variant for each role their Pokémon can still have (randomVariants). The generator gives
//                     every Pokémon 85 EVs and 31 IVs in every stat, and the sets data names the exceptions of a role
//                     (0 Atk with no physical move, 0 Speed with Trick Room, fewer HP EVs). A role can still hold
//                     several items and abilities, so a variant's result runs from the lowest to the highest of them.
//   a VGC battle      one variant for each of Smogon's sets for the Pokémon (vgc-sets.mjs), then "0 points" and
//                     "32 points" (vgcVariants). Those two give their Pokémon no stat points, or the most, in the
//                     stats this calc reads: the least and the most damage across every spread they could have. Only
//                     the stats a calc reads are filled, at most two of them, so the spread stays a legal one.
//
// A Pokémon's facts, as the view hands them over:
//   {name, level, species: {types, baseStats, weightkg}, types, ability, item, status, boosts, teraType,
//    hp: {current, max} (yours) or {percent} (theirs), spread: {nature, values, ivs} (yours only)}
// `species` comes from the app's own data, so a Pokémon the package does not know yet still works.
import calcPackage from '@smogon/calc';
import {ALL_POINTS, MOST_POINTS} from './vgc-sets.mjs';

const {calculate, calcStat, Generations, Pokemon, Move, Field, NATURES, toID} = calcPackage;
export const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
export const STAT_WORDS = {hp: 'HP', atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe'};
// The package's generation for each kind of battle: 9 for a Gen 9 random battle, 0 for Pokémon Champions.
const GENERATION = {random: 9, vgc: 0};
const every = value => Object.fromEntries(STATS.map(stat => [stat, value]));

// The stat a nature raises and the stat it lowers: {plus, minus}, both '' for a nature that changes nothing and for a
// name that is no nature.
export function natureWays(name) {
  const [plus, minus] = NATURES[name] || [];
  return plus && minus && plus !== minus ? {plus, minus} : {plus: '', minus: ''};
}
// A nature that raises `plus` or lowers `minus`, and touches no stat in `keep` with its other half.
const natureWith = ({plus = '', minus = ''}, keep = []) =>
  Object.keys(NATURES).find(name => {
    const ways = natureWays(name);
    return plus ? ways.plus === plus && !keep.includes(ways.minus) : ways.minus === minus && !keep.includes(ways.plus);
  }) || 'Serious';

// Pokémon Champions: the stat points and the nature behind one of your Pokémon's exact stats.
//   baseStats, stats   the six base stats and the six stats (hp is the full HP)
//   natureName         the nature of the team the app sent (teams.mjs), or '' when it is not kept. It is tried
//                      first; when it is not kept, or the stats do not fit it (another team's nature is kept), the
//                      first nature that fits is taken, a neutral one before the others
// A lowered stat can fit two numbers of points; the one that brings the total to 66 is taken, because a team is
// built with all 66. Either gives the same stat, so the calc is the same.
// Returns {nature, values, exact}. exact is false when no spread gives these stats (a copied form); the values are
// then all 0.
export function championsSpread(baseStats, stats, natureName = '') {
  const natures = [
    ...(NATURES[natureName] ? [natureName] : []),
    'Serious',
    ...Object.keys(NATURES).filter(name => natureWays(name).plus && name !== natureName),
  ];
  for (const nature of natures) {
    const options = STATS.map(stat =>
      Array.from({length: MOST_POINTS + 1}, (_, points) => points).filter(
        points => calcStat(GENERATION.vgc, stat, baseStats[stat], 31, points, 50, nature) === stats[stat],
      ),
    );
    if (options.some(found => !found.length)) continue;
    const picked = options.map(found => found[0]);
    let total = picked.reduce((sum, points) => sum + points, 0);
    if (total > ALL_POINTS) continue;
    options.forEach((found, at) => {
      for (const points of found.slice(1)) {
        if (total - picked[at] + points > ALL_POINTS) break;
        total += points - picked[at];
        picked[at] = points;
      }
    });
    return {nature, values: Object.fromEntries(STATS.map((stat, at) => [stat, picked[at]])), exact: true};
  }
  return {nature: NATURES[natureName] ? natureName : 'Serious', values: every(0), exact: false};
}

// A random battle: the EVs and IVs behind one of your Pokémon's exact stats. The generator's spread is tried first
// (31 IVs and 85 EVs), then 0 IVs with 0 EVs (Atk with no physical move, Speed with Trick Room), then fewer EVs in
// steps of 4 (the HP of a Pokémon weak to Stealth Rock). The nature is always a neutral one.
// Returns {nature: '', values, ivs, exact}.
export function randomSpread(baseStats, level, stats) {
  const tries = [[31, 85], [0, 0], ...Array.from({length: 21}, (_, step) => [31, 81 - 4 * step])];
  const values = {},
    ivs = {};
  let exact = true;
  for (const stat of STATS) {
    const found = tries.find(
      ([iv, ev]) => calcStat(GENERATION.random, stat, baseStats[stat], iv, ev, level, 'Serious') === stats[stat],
    );
    if (!found) exact = false;
    [ivs[stat], values[stat]] = found || [31, 85];
  }
  return {nature: '', values, ivs, exact};
}

// Their Pokémon in a random battle: one variant for each role it can still have.
//   roles     the roles the battle has not ruled out (inferSets in battle-state.js), each with the sets data's
//             items, abilities, evs and ivs
//   known     {item, lostItem, ability}: what the battle has shown. A shown item or ability is the only one tried;
//             a lost item means it holds nothing.
// With no role at all (a Pokémon the sets data does not have) there is one variant, "Standard", with the generator's
// plain spread.
export function randomVariants(roles, {item = '', lostItem = false, ability = ''} = {}) {
  const variant = (label, role = {}) => ({
    label,
    nature: '',
    values: {...every(85), ...(role.evs || {})},
    ivs: {...every(31), ...(role.ivs || {})},
    items: item ? [item] : lostItem || !Object.keys(role.items || {}).length ? [''] : Object.keys(role.items),
    abilities: ability ? [ability] : Object.keys(role.abilities || {}).length ? Object.keys(role.abilities) : [''],
  });
  return roles.length ? roles.map(role => variant(role.name, role)) : [variant('Standard')];
}

// Their Pokémon in a VGC battle: one variant for each of Smogon's sets, then "0 points" and "32 points".
//   sets      the Pokémon's sets for the regulation (setsFor in vgc-sets.mjs)
//   known     {nature, item, lostItem, ability}: what an open team sheet or the battle has told. With a sheet a set
//             changes the stat points alone (Martin, 2026-12-22: yes to "With open sheets, should a set change only
//             the stat points, since the sheet gives the rest?"). With closed sheets a set also brings its nature,
//             its item and its ability, until the battle shows the real ones.
// "0 points" and "32 points" hold `bound`, 0 or 32; damageCalc fills in the stats once it knows which ones the calc
// reads. Their nature is the sheet's; with closed sheets it is one that lowers the stat (0 points) or raises it
// (32 points), so the two results are the lowest and the highest any spread can give.
export function vgcVariants(sets, {nature = '', item = '', lostItem = false, ability = ''} = {}) {
  const held = set => [item || (lostItem ? '' : set?.item || '')];
  return [
    ...sets.map(set => ({
      label: set.label,
      nature: nature || set.nature,
      values: set.points,
      items: held(set),
      abilities: [ability || set.ability || ''],
    })),
    ...[0, MOST_POINTS].map(bound => ({
      label: `${bound} points`,
      bound,
      nature,
      items: held(null),
      abilities: [ability || sets[0]?.ability || ''],
    })),
  ];
}

function buildPokemon(generation, mon, spread, item, ability) {
  const pokemon = new Pokemon(generation, mon.name, {
    level: mon.level,
    // An ability that is switched off is handed over as a name the package gives no effect to.
    ability: mon.abilityOff ? 'No Ability' : ability || undefined,
    item: item || undefined,
    nature: spread.nature || 'Serious',
    evs: spread.values,
    ivs: spread.ivs,
    boosts: mon.boosts || {},
    status: mon.status || '',
    teraType: mon.teraType || undefined,
    overrides: {baseStats: mon.species.baseStats, weightkg: mon.species.weightkg, types: mon.species.types},
  });
  // The types as they are now (Soak, Roost, a form change). The package merges the types it is given into its own
  // list one by one, which goes wrong when the two lists differ in length, so they are written here.
  const types = mon.types?.length ? mon.types : mon.species.types;
  pokemon.species.types = [...types];
  pokemon.types = [...types];
  const full = pokemon.maxHP();
  const current =
    mon.hp?.current != null
      ? mon.hp.max > 0
        ? Math.round((full * mon.hp.current) / mon.hp.max)
        : mon.hp.current
      : Math.round((full * (mon.hp?.percent ?? 100)) / 100);
  pokemon.originalCurHP = Math.max(1, Math.min(full, current));
  return pokemon;
}
// The move. A move the package does not know is described from the app's own data, as a plain move with no flags.
// `changes` holds the power and the type the format gives the move when it changes them (Pokémon Champions,
// src/champions-moves.json); they are written over the package's own wherever the two disagree, so the calc and the
// side panels read one copy of the format's rules.
// single: a move that hits several Pokémon has only one of them to hit right now, so it deals its full damage.
function buildMove(generation, move, single) {
  const known = generation.moves.get(toID(move.name));
  const overrides = known
    ? {}
    : {basePower: move.basePower || 0, type: move.type, category: move.category, flags: {}, target: 'normal'};
  if (known && move.changes?.basePower != null && known.basePower !== move.changes.basePower)
    overrides.basePower = move.changes.basePower;
  if (known && move.changes?.type && known.type !== move.changes.type) overrides.type = move.changes.type;
  if (single) overrides.target = 'normal';
  return new Move(generation, move.name, Object.keys(overrides).length ? {overrides} : {});
}
// The field, seen from the attacker. `field` is Arena.calcField's answer: what both sides share, and for each side
// its screens and the abilities of the Pokémon standing beside the one in the calc.
function buildField(field, attacker) {
  const defender = attacker === 'own' ? 'foe' : 'own';
  const beside = (side, ability) => !!field[side]?.allyAbilities?.includes(ability);
  const onField = ability => !!field.abilities?.includes(ability);
  return new Field({
    gameType: field.doubles ? 'Doubles' : 'Singles',
    weather: field.weather || undefined,
    terrain: field.terrain || undefined,
    isGravity: !!field.gravity,
    isMagicRoom: !!field.magicRoom,
    isWonderRoom: !!field.wonderRoom,
    isFairyAura: onField('Fairy Aura'),
    isDarkAura: onField('Dark Aura'),
    isAuraBreak: onField('Aura Break'),
    isBeadsOfRuin: onField('Beads of Ruin'),
    isSwordOfRuin: onField('Sword of Ruin'),
    isTabletsOfRuin: onField('Tablets of Ruin'),
    isVesselOfRuin: onField('Vessel of Ruin'),
    attackerSide: {
      isBattery: beside(attacker, 'Battery'),
      isPowerSpot: beside(attacker, 'Power Spot'),
      isSteelySpirit: beside(attacker, 'Steely Spirit'),
      isTailwind: !!field[attacker]?.tailwind,
    },
    defenderSide: {
      isReflect: !!field[defender]?.reflect,
      isLightScreen: !!field[defender]?.lightScreen,
      isAuroraVeil: !!field[defender]?.auroraVeil,
      isFriendGuard: beside(defender, 'Friend Guard'),
      isTailwind: !!field[defender]?.tailwind,
    },
  });
}

// What one calc says: the damage, as numbers and as tenths of a percent of the defender's full HP, the package's
// words about the knockout ("guaranteed 2HKO", counted from the HP the defender has now), its whole line, and the
// stats the calc read on each side.
// The percent is a share of the FULL HP bar, whatever HP is left (v1.106.0; Martin, 2026-12-31: "undo the change to
// the big number. its too confusing. we want big number to be aginst 100%, ill just eye ball it otherwise"). So he
// compares it with the HP the top line names: "26.1 – 31.1%" into a Pokémon with 12% left is a knockout. v1.105.0
// alone showed the share of the HP that was left ("217.5 – 259.1%" there), which he had asked for the day before.
// Do not bring that back without his word.
const WORD_STATS = Object.fromEntries(Object.entries(STAT_WORDS).map(([stat, word]) => [word, stat]));
const statIn = text => WORD_STATS[String(text || '').match(/\b(Atk|Def|SpA|SpD|Spe)\b/)?.[1]] || '';
function summarize(result) {
  const [least, most] = result.range();
  const full = result.defender.maxHP();
  const tenth = damage => Math.floor((damage * 1000) / full) / 10;
  const safely = read => {
    try {
      return read() || '';
    } catch {
      return '';
    }
  };
  const attack = statIn(result.rawDesc.attackEVs),
    defense = statIn(result.rawDesc.defenseEVs);
  // Foul Play uses the defender's Attack, so that stat is read on the defender's side.
  const fromTarget = result.move.overrideOffensivePokemon === 'target';
  return {
    least,
    most,
    low: tenth(least),
    high: tenth(most),
    // A move that does nothing has no knockout to count and no line of the package's to print.
    ko: most > 0 ? safely(() => result.kochance(false).text) : '',
    line: most > 0 ? safely(() => result.fullDesc('%', false)) : '',
    read: {
      attacker: attack && !fromTarget ? [attack] : [],
      defender: [
        ...(result.rawDesc.HPEVs ? ['hp'] : []),
        ...(attack && fromTarget ? [attack] : []),
        ...(defense ? [defense] : []),
      ].filter((stat, at, all) => all.indexOf(stat) === at),
    },
  };
}

// The table of one Pokémon: the six stats across, and under them the rows of its spread.
//   a VGC battle      "Points" and "Nature" (a "+" under the stat the nature raises, a "−" under the one it lowers)
//   a random battle   "EVs" and "IVs"
// A value that is not known is null (the stats "0 points" and "32 points" leave open).
// read: the stats this calc reads on that Pokémon; the view draws those columns white and the rest gray.
function tableOf(format, spread, read) {
  const cells = values => STATS.map(stat => ({text: values?.[stat] == null ? '—' : String(values[stat]), way: ''}));
  if (format === 'random')
    return {
      read,
      rows: [
        {label: 'EVs', cells: cells(spread.values)},
        {label: 'IVs', cells: cells(spread.ivs)},
      ],
    };
  const ways = spread.ways || natureWays(spread.nature);
  return {
    read,
    rows: [
      {label: 'Points', cells: cells(spread.values)},
      {
        label: 'Nature',
        cells: STATS.map(stat =>
          stat === ways.plus
            ? {text: '+', way: 'up'}
            : stat === ways.minus
              ? {text: '−', way: 'down'}
              : {text: '', way: ''},
        ),
      },
    ],
  };
}

// The calc of one move, for every variant of their Pokémon.
//   format         'random' or 'vgc'
//   own            your Pokémon's facts, with its exact spread
//   theirs         their Pokémon's facts
//   theirsAttacks  true when the move is theirs, into your Pokémon
//   move           {name, basePower, type, category, changes}; power, type and category are read only for a move
//                  the package lacks, and `changes` is what the format changes about the move (buildMove)
//   field          Arena.calcField's answer. In a doubles battle a move that hits several Pokémon deals three
//                  quarters of its damage, unless only one Pokémon stands where it lands (`field.standing`).
//   variants       randomVariants() or vgcVariants(). A variant can carry `form`: other facts for their Pokémon under
//                  that variant ({name, species, types}), which is how one that holds its Mega Stone is calculated as
//                  its Mega (Martin, 2026-12-22)
// Returns {kind: 'status'} for a move that deals no damage, and otherwise
//   {kind: 'damage', buttons: [{label, low, high, kos, lines, attacker, defender}]}
// low and high are percents of the defender's full HP. kos and lines hold one entry, or two when the variant's items
// and abilities give a lowest and a highest result that read differently. attacker and defender are the two tables.
export function damageCalc({format, own, theirs, theirsAttacks, move, field, variants}) {
  const generation = Generations.get(GENERATION[format]);
  const plain = buildMove(generation, move, false);
  if (plain.category === 'Status') return {kind: 'status'};
  const [from, onto] = theirsAttacks ? ['foe', 'own'] : ['own', 'foe'];
  const lands =
    plain.target === 'allAdjacentFoes'
      ? field.standing?.[onto]
      : plain.target === 'allAdjacent'
        ? field.standing && field.standing[onto] + Math.max(0, field.standing[from] - 1)
        : null;
  const single = !!field.doubles && lands != null && lands <= 1;
  const run = (variant, spread, item, ability) => {
    const their = buildPokemon(generation, {...theirs, ...(variant.form || {})}, spread, item, ability);
    const mine = buildPokemon(generation, own, own.spread, own.item, own.ability);
    return summarize(
      theirsAttacks
        ? calculate(generation, their, mine, buildMove(generation, move, single), buildField(field, 'foe'))
        : calculate(generation, mine, their, buildMove(generation, move, single), buildField(field, 'own')),
    );
  };
  const theirSide = theirsAttacks ? 'attacker' : 'defender',
    ownSide = theirsAttacks ? 'defender' : 'attacker';
  const buttons = variants.map(variant => {
    let spread = {nature: variant.nature, values: variant.values, ivs: variant.ivs};
    if (variant.bound != null) {
      // Which of their stats the calc reads is the same for every spread, so a first calc with no points tells it.
      const read = run(variant, {nature: 'Serious', values: every(0)}, variant.items[0], variant.abilities[0]).read[
        theirSide
      ];
      const main = read.find(stat => stat !== 'hp') || '';
      const nature =
        variant.nature || (main ? natureWith(variant.bound ? {plus: main} : {minus: main}, read) : 'Serious');
      spread = {
        nature,
        values: {...every(0), ...Object.fromEntries(read.map(stat => [stat, variant.bound]))},
        // The table shows only what the button fixes: the stats the calc reads, and the half of the nature that is
        // assumed. With a sheet the nature is known, and both of its halves show.
        shown: {...every(null), ...Object.fromEntries(read.map(stat => [stat, variant.bound]))},
        ways: variant.nature
          ? natureWays(variant.nature)
          : {plus: variant.bound && main ? main : '', minus: !variant.bound && main ? main : ''},
      };
    }
    const results = variant.items.flatMap(item =>
      variant.abilities.map(ability => run(variant, spread, item, ability)),
    );
    const lowest = results.reduce((kept, next) => (next.least < kept.least ? next : kept)),
      highest = results.reduce((kept, next) => (next.most > kept.most ? next : kept));
    const once = list => list.filter((text, at) => text && list.indexOf(text) === at);
    const shownSpread = {...spread, values: spread.shown || spread.values};
    return {
      label: variant.label,
      low: lowest.low,
      high: highest.high,
      kos: once([lowest.ko, highest.ko]),
      lines: once([lowest.line, highest.line]),
      [theirSide]: tableOf(format, shownSpread, results[0].read[theirSide]),
      [ownSide]: tableOf(format, own.spread, results[0].read[ownSide]),
    };
  });
  return {kind: 'damage', buttons};
}
