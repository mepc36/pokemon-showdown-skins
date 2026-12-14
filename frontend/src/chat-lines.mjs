// What the chat view does to Showdown's battle log without reading what a line says.
//
// The chat view shows Showdown's own lines, every one of them (Martin, 2026-12-09: "what if the shape of their logs
// changes and we cant parse them anymore?"). v1.63.0 to v1.66.1 left out the lines that say how effective a hit was
// and the lines for a stat that rose or fell; v1.67.0 shows them again (2026-12-14: "yes bring them back", "be sure
// we are not manually rm-ing any lines like stats being increased or decreased").
// What the chat adds is emphasis that falls away by itself when it cannot be worked out, so a change in Showdown's
// log can cost a line its bold or its indent and nothing else:
//   - a Pokémon's name is bold, wherever a line holds a name the battle knows ("could we bold the pokemon name too").
//     v1.66.0 colored it by its side; v1.67.0 took the colors out again ("get rid of colorization of fonts too");
//   - what a move caused stands indented under the move, with a hollow bullet, and every other line has a filled one
//     ("indent everything that happened because of a move", "put bulletpoints at the start of each line").
// Which lines stand under which spot of the turn's row is in turn-spots.mjs.

// `html` with every Pokémon's name in bold. `names` are the names the battle knows for either side. Only the text
// between the tags is read, and a longer name wins over a shorter one it starts with. A name Showdown already wrote
// in bold is left as it is.
export function boldNames(html, names) {
  const asText = name =>
    name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const known = [...new Set((names || []).filter(name => typeof name === 'string' && name.trim()).map(asText))]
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
      return bold ? part : part.replace(name, '<strong>$1</strong>');
    })
    .join('');
}

// Where each piece of a spot's lines stands. `kinds` names the pieces in order, by the marks Showdown's log itself
// gives them:
//   'gap'    the empty line between two groups
//   'big'    a line in the log's ordinary size: a move, a switch, a Pokémon that fainted
//   'small'  a line the log writes small: what followed from the line before it
//   'other'  anything that is not a battle line, such as a line nobody marked
// The answer has 'top' or 'result' for a battle line and null for the rest. A small line is a result when a big line
// stands before it in its group; with no big line before it, as at the end of a turn, it stands by itself.
export function lineLevels(kinds) {
  let under = false;
  return kinds.map(kind => {
    if (kind === 'gap') under = false;
    if (kind !== 'big' && kind !== 'small') return null;
    if (kind === 'small' && under) return 'result';
    if (kind === 'big') under = true;
    return 'top';
  });
}

// The size of the chat's letters, in pixels, at which a spot's lines fit under the row (Martin, 2026-12-14, of a spot
// with more lines than fit: "we either delete lines, or mk the font/margin/etc. smaller", and yes to "Should the font
// stay 18px and shrink only for a spot that needs it"). `fits(size)` says whether the lines fit at that size. The
// answer is the largest size from `largest` down to `smallest`, in steps of half a pixel, at which they fit, and
// `smallest` when they fit at none.
export const CHAT_FONT = {largest: 18, smallest: 8};
export function chatFontSize(fits, {largest, smallest} = CHAT_FONT) {
  for (let size = largest; size > smallest; size -= 0.5) if (fits(size)) return size;
  return smallest;
}
