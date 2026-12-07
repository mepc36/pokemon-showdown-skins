// Which lines of Showdown's battle log the chat view leaves out (v1.63.0; Martin, 2026-12-07).
//
// - The lines that say how effective a hit was ("get rid of the its supereffective or not effective lines in chat"):
//   "It's super effective!", "It's not very effective...", and their forms for a move that hits several Pokémon
//   ("It's super effective on Landorus!"). The side panels already show how effective every move is.
// - The lines that say a stat went up or down ("Also get rid of chat msgs about stats increasing or decreasing"):
//   "Grumpig's Sp. Atk rose sharply!", "The opposing Landorus's Attack fell!", "Grumpig's Attack won't go any higher!",
//   and the ones an item, an ability or a move words in its own way ("Grumpig cut its own HP and maximized its
//   Attack!").
//
// Every other line stays: the moves, "A critical hit!", "It doesn't affect Landorus...", the line that names an
// ability ("[Landorus's Intimidate]"), and the lines about stat changes being swapped, copied or cleared.
// The field's own message bar is Showdown's and still shows all of these as the battle plays.
//
// The lines are read from Showdown's text tables and not written out here, so they follow Showdown's wording.

// The names Showdown's table of default lines (vendor/text/default.ts) gives the effectiveness lines. The last four
// are its words for a hit that is four times or a quarter as effective, which only some older formats print.
export const EFFECTIVENESS_LINES = [
  'superEffective',
  'superEffectiveSpread',
  'resisted',
  'resistedSpread',
  'extremelyEffective',
  'extremelyEffectiveSpread',
  'mostlyIneffective',
  'mostlyIneffectiveSpread',
];
// A line for a stat that goes up or down has a name that starts with "boost" or "unboost" in every table: boost,
// boost2, boost0, boostFromItem, unboost3 and so on. An ability, a move or an item with words of its own for it has
// them under the same name (Belly Drum's `boost`).
const STAT_LINE = /^(un)?boost/;

// A line of a table, like "  It's super effective on {POKEMON}!", as a pattern for the whole of a line of the log.
const patternOf = line =>
  new RegExp(
    `^${line
      .trim()
      .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\\\{[^}]*\\\}/g, '.+')}$`,
  );

// `texts` is Showdown's text for one language (BattleText.en): its tables Default, Moves, Abilities and Items, each a
// list of effects with their lines by name. Returns a function that says whether a line of the log, as text, is one
// the chat view leaves out.
export function chatLeavesOut(texts) {
  const lines = EFFECTIVENESS_LINES.map(name => texts?.Default?.default?.[name]);
  for (const table of [texts?.Default, texts?.Moves, texts?.Abilities, texts?.Items])
    for (const effect of Object.values(table || {}))
      for (const [name, line] of Object.entries(effect && typeof effect === 'object' ? effect : {}))
        if (STAT_LINE.test(name)) lines.push(line);
  // A line that starts with "#" stands for another effect's line of the same name, which is in the list by itself.
  const patterns = [
    ...new Set(lines.filter(line => typeof line === 'string' && line.trim() && !line.startsWith('#'))),
  ].map(patternOf);
  return text => {
    const line = String(text ?? '').trim();
    return !!line && patterns.some(pattern => pattern.test(line));
  };
}

// A turn's lines, made short (v1.64.0; Martin, 2026-12-07: "its just way too long to read right now").
//
// What he asked for, and what the chat view shows now:
//   1. Raichu used Fake Out              a move is numbered in the order the Pokémon acted in the turn
//        Gengar        −8%               each Pokémon the move changed stands under it, indented
//   2. Landorus used Rock Slide
//        Gengar        −34%  crit        health lost is in a red box, health gained in a green one
//        Archaludon    0%    missed      a miss stays ("Also be sure to still print logs where an attack misses")
// Their Pokémon's names are red and his own are green, each with the Pokémon's small icon in front of it, and no line
// says "the opposing" or "Enemy" any more ("lets get rid of 'Enemy' and just say 'Raichu'").
//
// The renderer writes onto each piece of Showdown's log the battle line it came from (`data-line`, see `tagLog` in
// renderer.js), with the health the line changed. The functions here read that; they know nothing of the page.

// "p2a: Raichu" → {side: 'p2', name: 'Raichu'}; anything else → null.
export function identOf(text) {
  const match = /^(p[1-4])[a-c]?: (.+)$/.exec(String(text ?? ''));
  return match ? {side: match[1], name: match[2]} : null;
}

// What a line names as the cause of a health change, as a short word: "item: Leftovers" → "Leftovers", "brn" → "burn".
const EFFECT_WORDS = {
  brn: 'burn',
  psn: 'poison',
  tox: 'poison',
  recoil: 'recoil',
  drain: 'drain',
  confusion: 'confusion',
};
export function effectName(from) {
  const name = String(from ?? '')
    .trim()
    .replace(/^(item|ability|move):\s*/i, '');
  return EFFECT_WORDS[name.toLowerCase()] || name;
}

// What one battle line says, for the lines the chat view words in its own way; null for every other line, which
// keeps Showdown's words. `change` is the health the line changed, in percent of the Pokémon's full health (-34.2),
// or null when it is not known.
export function lineFact(args, kwArgs = {}, change = null) {
  if (!Array.isArray(args) || !identOf(args[1])) return null;
  switch (args[0]) {
    case 'move':
      // A move another move or an ability called (Sleep Talk's pick, Dancer's copy) is no new action of the turn.
      return {
        kind: 'move',
        who: args[1],
        move: String(args[2] ?? ''),
        called: /^(move|ability):/i.test(kwArgs.from || ''),
      };
    case 'cant':
      return {kind: 'cant', who: args[1]};
    case '-damage':
    case '-heal':
      return typeof change === 'number' ? {kind: 'hp', who: args[1], change, from: effectName(kwArgs.from)} : null;
    case '-miss':
      return identOf(args[2]) ? {kind: 'miss', who: args[2]} : null;
    case '-crit':
      return {kind: 'crit', who: args[1]};
    case 'faint':
      return {kind: 'faint', who: args[1]};
    default:
      return null;
  }
}

// A health change as the chat view writes it: -34.2 → "−34%", 6 → "+6%", 0 → "0%". A change too small to round to 1
// still reads 1, so a hit never reads "0%".
export function percentText(change) {
  if (!change) return '0%';
  return `${change < 0 ? '−' : '+'}${Math.max(1, Math.round(Math.abs(change)))}%`;
}

// A turn's pieces, in order, as the chat view's lines. `items` is one entry per piece of the log:
//   {gap: true}      the empty line Showdown puts between two Pokémon's actions
//   {fact, html}     a piece whose battle line `lineFact` reads
// A piece can carry `part`, the part of the turn its battle line is in (renderer.js). What comes in a later part
// than a move does not belong to that move: the end-of-turn effects follow the turn's last move with no empty line.
//   {html}           any other piece, in Showdown's words ('' when the chat leaves all of it out); `whole` marks one
//                    that is not a battle line and comes with its own box
// The answer is a flat list of lines:
//   {kind: 'gap'}
//   {kind: 'move', order, who, move}          order is null for a called move
//   {kind: 'cant', order, who, html}          a Pokémon that could not move, in Showdown's words
//   {kind: 'row', under, who, change, notes}  one Pokémon's health change; `under` says it belongs to the move above
//   {kind: 'text', under, html, whole}
export function chatBlocks(items) {
  const blocks = [];
  let order = 0,
    under = false,
    rows = new Map(),
    before = new Map();
  const rowOf = who => {
    if (!rows.has(who)) {
      rows.set(who, {kind: 'row', under, who, change: null, notes: []});
      blocks.push(rows.get(who));
    }
    return rows.get(who);
  };
  const note = (row, word) => {
    if (word && !row.notes.includes(word)) row.notes.push(word);
  };
  let part;
  for (const item of items) {
    const fact = item.fact;
    if (under && item.part !== undefined && item.part !== part) {
      under = false;
      before = rows;
      rows = new Map();
    }
    if (item.gap) {
      under = false;
      before = rows;
      rows = new Map();
      blocks.push({kind: 'gap'});
    } else if (!fact) {
      if (item.html) blocks.push({kind: 'text', under, html: item.html, whole: !!item.whole});
    } else if (fact.kind === 'move') {
      under = true;
      part = item.part;
      rows = new Map();
      blocks.push({kind: 'move', order: fact.called ? null : ++order, who: fact.who, move: fact.move});
    } else if (fact.kind === 'cant') {
      under = false;
      rows = new Map();
      blocks.push({kind: 'cant', order: ++order, who: fact.who, html: item.html || ''});
    } else if (fact.kind === 'hp') {
      const row = rowOf(fact.who);
      row.change = (row.change ?? 0) + fact.change;
      note(row, fact.from);
    } else if (fact.kind === 'miss') {
      const row = rowOf(fact.who);
      row.change ??= 0;
      note(row, 'missed');
    } else if (fact.kind === 'crit') note(rowOf(fact.who), 'crit');
    else if (fact.kind === 'faint') {
      // Showdown starts a new group for a Pokémon that faints. It joins the row of the hit that took it down.
      const hit = !rows.has(fact.who) && before.get(fact.who);
      if (hit && blocks.at(-1).kind === 'gap') blocks.pop();
      note(hit || rowOf(fact.who), 'fainted');
    }
  }
  return blocks;
}

// Showdown's words for a piece of the log, with every Pokémon the piece's battle line names handed to `write`, which
// answers the name as the chat shows it. "the opposing Raichu" and "The opposing Raichu" become their Raichu; a bare
// "Raichu" is the reader's own when the line names one of his by that name, and theirs otherwise. Only the text
// between the tags is read, so nothing inside a tag is changed. `mons` is [{own, name}, …].
export function paintNames(html, mons, write) {
  const escaped = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const asText = name =>
    name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const theirs = mons.filter(mon => !mon.own),
    own = mons.filter(mon => mon.own);
  const painted = [];
  const keep = mon => `\uE000${painted.push(write(mon)) - 1}\uE000`;
  return String(html ?? '')
    .split(/(<[^>]*>)/)
    .map(part => {
      if (part.startsWith('<')) return part;
      let text = part;
      for (const mon of theirs)
        text = text.replace(new RegExp(`[Tt]he opposing ${escaped(asText(mon.name))}(?![\\w-])`, 'g'), () => keep(mon));
      for (const mon of [...own, ...theirs.filter(mon => !own.some(mine => mine.name === mon.name))])
        text = text.replace(new RegExp(`(?<![\\w\\uE000-])${escaped(asText(mon.name))}(?![\\w-])`, 'g'), () =>
          keep(mon),
        );
      return text;
    })
    .join('')
    .replace(/\uE000(\d+)\uE000/g, (all, at) => painted[Number(at)]);
}
