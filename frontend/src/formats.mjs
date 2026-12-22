// The formats this app plays, and the facts about each that the rest of the code asks for.
// This is the one file that writes a format's id or the pattern that recognises it (test/formats.test.mjs checks that).
// A new generation of random battles changes the first entry. A new format is a new entry, plus the code for whatever
// its facts say is different.
//
// What each fact means:
//   key           the name the app's own code and the browser's saved values use for the format
//   id            Showdown's id, when the format has one fixed id; null when the server names it
//   matches       whether one of Showdown's ids belongs to this format
//   label         what the Format buttons read; null when the server's own name is shown
//   ladderName    the name in the first line of Ladder stats; null when the server's own name is shown
//   doubles       two Pokémon a side
//   setsRulesPath where Showdown's server keeps the rules the random battle sets are made from; null without sets data
//   series        how many games a battle of the format is made of at most: 3 for a best-of-three, 0 for one battle
export const RANDOM = {
  key: 'random',
  id: 'gen9randombattle',
  matches: id => id === 'gen9randombattle',
  label: 'Random Battle',
  ladderName: 'Gen 9 Random Battle',
  doubles: false,
  setsRulesPath: 'data/random-battles/gen9/sets.json',
  series: 0,
};
// A Pokémon Champions VGC regulation, such as gen9championsvgc2026regmc. The id carries the year and the regulation's
// letters, so the next regulation is this format too, and the server says which one is current (state.vgc in
// session.mjs). The same regulation's best-of-three format ends in "bo3" and is the next entry.
export const VGC = {
  key: 'vgc',
  id: null,
  matches: id => /^gen9championsvgc\d{4}reg[a-z]+$/.test(id || ''),
  label: null,
  ladderName: null,
  doubles: true,
  setsRulesPath: null,
  series: 0,
};
// The best-of-three format of a Pokémon Champions VGC regulation, such as gen9championsvgc2026regmdbo3 (v1.73.0).
// On Showdown it is a format of its own, with its own ladder. A battle of it is a series: one room for the series,
// "game-bestof3-ID-NUMBER", and one ordinary battle room for each game, "battle-ID-NUMBER", with the same team in
// every game (server/room-battle-bestof.ts). Its team sheets are always open.
export const VGC_BO3 = {
  key: 'vgcbo3',
  id: null,
  matches: id => /^gen9championsvgc\d{4}reg[a-z]+bo3$/.test(id || ''),
  label: null,
  ladderName: null,
  doubles: true,
  setsRulesPath: null,
  series: 3,
};
export const FORMATS = [RANDOM, VGC, VGC_BO3];
// The regulation of a Pokémon Champions VGC format, read from its id: {year: 2026, letters: 'md'} for Reg M-D, in
// best-of-one and in best-of-three. null for any other format. The VGC sets data names its sets after a regulation
// the same way (src/vgc-sets.mjs).
export const vgcRegulation = id => {
  const found = String(id || '').match(/^gen9championsvgc(\d{4})reg([a-z]+?)(?:bo3)?$/);
  return found ? {year: Number(found[1]), letters: found[2]} : null;
};
// The format one of Showdown's ids belongs to, or null for a format this app does not play.
export const formatOf = id => FORMATS.find(format => format.matches(id)) || null;
