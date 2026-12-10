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

// v1.65.0 (Martin, 2026-12-09). The chat view shows Showdown's own lines again. v1.64.0 had written them anew from the
// battle's lines (numbers, icons, colored names, health in boxes), and he took that back: "what if the shape of their
// logs changes and we cant parse them anymore?" What the chat still adds is emphasis that falls away by itself when it
// cannot be worked out, so a change in Showdown's log can cost a line its bold or its indent and nothing else:
//   - a Pokémon's name is bold, wherever a line holds a name the battle knows ("could we bold the pokemon name too"),
//     and from v1.66.0 red for one of theirs and green for one of his own;
//   - what a move caused stands indented under the move, with a hollow bullet, and every other line has a filled one
//     ("indent everything that happened because of a move", "put bulletpoints at the start of each line");
//   - what happens at the end of a turn stands indented under a line of the chat's own, "End of turn".
// Neither reads what a line says.

// `html` with every Pokémon's name in bold and marked with its side: <strong data-side="own"> for one of the reader's
// own Pokémon and <strong data-side="theirs"> for one of the opponent's; the stylesheet colors the first green and the
// second red (v1.66.0; Martin, 2026-12-09: "make opposing pokemon's name red, and make my pokemon name green. and leave
// the moves bold"). `own` and `theirs` are the names the battle knows for each side. Only the text between the tags
// is read, and a longer name wins over a shorter one it starts with. A name Showdown already wrote in bold is marked
// inside that bold.
// A name both sides have, as when both bring a Rillaboom, is the one place where the words around it are read:
// Showdown writes "the opposing Rillaboom" for theirs and the bare name for the reader's own. Inside Showdown's own
// bold, where a Pokémon is sent in, nothing tells the two apart, and the name gets no side and no color.
export function markNames(html, own, theirs) {
  const asText = name =>
    name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const listed = names => new Set((names || []).filter(name => typeof name === 'string' && name.trim()).map(asText));
  const mine = listed(own),
    foes = listed(theirs);
  const known = [...new Set([...mine, ...foes])]
    .sort((a, b) => b.length - a.length)
    .map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!known.length) return String(html ?? '');
  const name = new RegExp(`(?<![\\w-])(${known.join('|')})(?![\\w-])`, 'g');
  let bold = 0;
  return String(html ?? '')
    .split(/(<[^>]*>)/)
    .map(part => {
      if (part.startsWith('<')) {
        if (/^<strong\b/i.test(part)) bold++;
        else if (/^<\/strong\b/i.test(part)) bold = Math.max(0, bold - 1);
        return part;
      }
      return part.replace(name, (found, _name, at) => {
        const both = mine.has(found) && foes.has(found);
        const side = !both
          ? mine.has(found)
            ? 'own'
            : 'theirs'
          : /opposing $/i.test(part.slice(0, at))
            ? 'theirs'
            : bold
              ? ''
              : 'own';
        return side ? `<strong data-side="${side}">${found}</strong>` : bold ? found : `<strong>${found}</strong>`;
      });
    })
    .join('');
}

// Where each piece of a turn stands. `kinds` names the pieces in order, by the marks Showdown's log itself gives them:
//   'gap'    the empty line between two groups
//   'big'    a line in the log's ordinary size: a move, a switch, a Pokémon that fainted
//   'small'  a line the log writes small: what followed from the line before it
//   'other'  anything that is not a battle line, such as a player's message
// The answer has 'top' or 'result' for a battle line and null for the rest. A small line is a result when a big line
// stands before it in its group. From `endOfTurn` on (see `endOfTurnStart`; -1 for none) every battle line is a
// result: it stands under the chat's own "End of turn" line.
export function lineLevels(kinds, endOfTurn = -1) {
  let under = false;
  return kinds.map((kind, at) => {
    if (kind === 'gap') under = false;
    if (kind !== 'big' && kind !== 'small') return null;
    if (endOfTurn >= 0 && at >= endOfTurn) return 'result';
    if (kind === 'small' && under) return 'result';
    if (kind === 'big') under = true;
    return 'top';
  });
}

// Where a turn's end-of-turn part starts: the place of the first group that opens with a small line after a move or
// another big line has been seen, or -1 when the turn has none. (Martin, 2026-12-09: "Couyld we add a made up 'End Of
// Turn' turn and then idnent under it?") The server ends the turn's moves with an empty line and then sends the
// end-of-turn effects, such as poison, a sandstorm or Leftovers; the log writes those small, so their group opens
// with a small line where a move's group opens with a big one. Everything from there to the turn's end belongs to
// the end of the turn: the effects, the Pokémon they made faint, and the Pokémon sent in for those.
// A small line before any big line is something from the turn's start (Quick Claw), not its end.
export function endOfTurnStart(kinds) {
  let big = false,
    opens = true;
  for (const [at, kind] of kinds.entries()) {
    if (kind === 'gap') opens = true;
    else if (kind === 'big' || kind === 'small') {
      if (kind === 'small' && opens && big) return at;
      if (kind === 'big') big = true;
      opens = false;
    }
  }
  return -1;
}

// How many pages a turn's lines take, and where a page starts. The chat view lays the lines out in columns as wide as
// the view (styles.css), one column a page, `gap` pixels apart. `across` is the width of all columns together and
// `width` the width of the view.
export const chatPageCount = (across, width, gap) => Math.max(1, Math.round((across + gap) / (width + gap)));
export const chatPageStart = (page, width, gap) => page * (width + gap);
