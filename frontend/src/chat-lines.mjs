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
