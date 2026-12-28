// What changed between two copies of the sets data, as lines for the Errors view (v1.94.0; Martin, 2026-12-27: "when
// we add a warning about random battles sets being udpated can we also print what changes were made?", and "id really
// want to know what moves changed"). When the app downloads newer sets data (sets-watch.js) it holds the copy it used
// and the new copy, and each Pokémon whose moves differ gets a line of its own:
//   "Sets data updated: Uxie removed Draining Kiss, Nasty Plot."
//   "Sets data updated: Landorus added Surf and removed Rock Slide."
//   "Sets data updated: Stantler is new."            a Pokémon the old copy did not have
//   "Sets data updated: Stantler is gone."           a Pokémon the new copy does not have
//   "Sets data updated: 7 more Pokémon changed."     after 20 lines of one update
//   "Sets data updated. No moves changed."           only levels, items or other numbers differ
// A Pokémon's moves are the moves of all its roles (a random battle) or of all its named sets (VGC) together. The lines
// run by the Pokémon's name. One update writes at most 20 lines and counts the rest: pkmn/randbats changed the moves
// of 10 Pokémon at the most in any of its 24 updates from August 2025 to December 2026, and of none in half of them.
export const CHANGE_LINES = 20;

// A random battle's sets data: name → the moves of all its roles.
export const randomBattleMoves = snapshot =>
  new Map(
    Object.entries(snapshot?.pokemon || {}).map(([name, entry]) => [
      name,
      new Set(Object.values(entry?.roles || {}).flatMap(role => Object.keys(role?.moves || {}))),
    ]),
  );
// The VGC sets data: name → the moves of all its named sets.
export const vgcSetMoves = snapshot =>
  new Map(
    Object.entries(snapshot?.pokemon || {}).map(([name, list]) => [
      name,
      new Set((Array.isArray(list) ? list : []).flatMap(set => set?.moves || [])),
    ]),
  );

// `before` and `after`: name → Set of moves. Returns what to say about each Pokémon that differs, by name.
export function moveChanges(before, after) {
  const names = [...new Set([...before.keys(), ...after.keys()])].sort((first, second) => first.localeCompare(second));
  const changes = [];
  for (const name of names) {
    if (!before.has(name)) changes.push(`${name} is new.`);
    else if (!after.has(name)) changes.push(`${name} is gone.`);
    else {
      const added = [...after.get(name)].filter(move => !before.get(name).has(move)).sort(),
        removed = [...before.get(name)].filter(move => !after.get(name).has(move)).sort();
      const parts = [
        ...(added.length ? [`added ${added.join(', ')}`] : []),
        ...(removed.length ? [`removed ${removed.join(', ')}`] : []),
      ];
      if (parts.length) changes.push(`${name} ${parts.join(' and ')}.`);
    }
  }
  return changes;
}
// The lines one update writes. `words` is how the line starts, "Sets data updated" or "VGC sets data updated".
export function changeLines(words, before, after, most = CHANGE_LINES) {
  const changes = moveChanges(before, after);
  if (!changes.length) return [`${words}. No moves changed.`];
  const lines = changes.slice(0, most).map(change => `${words}: ${change}`);
  if (changes.length > most) lines.push(`${words}: ${changes.length - most} more Pokémon changed.`);
  return lines;
}
