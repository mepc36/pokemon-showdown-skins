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
export const RANDOM = {
  key: 'random',
  id: 'gen9randombattle',
  matches: id => id === 'gen9randombattle',
  label: 'Random Battle',
  ladderName: 'Gen 9 Random Battle',
  doubles: false,
  setsRulesPath: 'data/random-battles/gen9/sets.json',
};
// A Pokémon Champions VGC regulation, such as gen9championsvgc2026regmc. The id carries the year and the regulation's
// letters, so the next regulation is this format too, and the server says which one is current (state.vgc in
// session.mjs). Best-of-three formats end in "bo3" and are not played here.
export const VGC = {
  key: 'vgc',
  id: null,
  matches: id => /^gen9championsvgc\d{4}reg[a-z]+$/.test(id || ''),
  label: null,
  ladderName: null,
  doubles: true,
  setsRulesPath: null,
};
export const FORMATS = [RANDOM, VGC];
// The format one of Showdown's ids belongs to, or null for a format this app does not play.
export const formatOf = id => FORMATS.find(format => format.matches(id)) || null;
