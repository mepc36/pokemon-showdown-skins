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
//   totalClock    a turn's clock is shorter than the player's total time, so the battle view shows both (v1.108.0).
//                 Every VGC format has Showdown's rule "VGC Timer": 420 seconds in all and at most 55 a turn
//                 (data/rulesets.ts). A Random Battle's turn clock is its total: 150 and 150 on the ladder, and the
//                 one number of the Options view for both in a challenge.
export const RANDOM = {
  key: 'random',
  id: 'gen9randombattle',
  matches: id => id === 'gen9randombattle',
  label: 'Random Battle',
  ladderName: 'Gen 9 Random Battle',
  doubles: false,
  setsRulesPath: 'data/random-battles/gen9/sets.json',
  series: 0,
  totalClock: false,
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
  totalClock: true,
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
  totalClock: true,
};
export const FORMATS = [RANDOM, VGC, VGC_BO3];
// The regulation of a Pokémon Champions VGC format, read from its id: {year: 2026, letters: 'md'} for Reg M-D, in
// best-of-one and in best-of-three. null for any other format. The VGC sets data names its sets after a regulation
// the same way (src/vgc-sets.mjs).
export const vgcRegulation = id => {
  const found = String(id || '').match(/^gen9championsvgc(\d{4})reg([a-z]+?)(?:bo3)?$/);
  return found ? {year: Number(found[1]), letters: found[2]} : null;
};
// A Random Battle challenge with a clock of its own (v1.96.0; Martin, 2026-12-28). Showdown gives a ladder battle 150
// seconds of total time and at most 150 a turn, and a battle from a challenge 300 and 300 (server/room-battle.ts). A
// challenge can carry custom rules after "@@@" (Dex.formats.validate in sim/dex-formats.ts), and three of them set
// the clock: the total time a player starts with, the most a turn gets, and the most the first turn gets. This app
// sets all three to the one number of the Options view ("Should your one number set both ...?" "yes").
// A VGC format has its own clock in a challenge and on the ladder alike (the rule "VGC Timer"), so this is for
// Random Battle only.
export const randomChallengeFormat = seconds =>
  `${RANDOM.id}@@@${['Timer Starting', 'Timer Max Per Turn', 'Timer Max First Turn'].map(rule => `${rule} = ${seconds}`).join(',')}`;
// Every rule of Showdown that only changes a battle's clock (data/rulesets.ts), by its id.
const TIMER_RULES = new Set([
  'timerstarting',
  'timergrace',
  'timeraddperturn',
  'timermaxperturn',
  'timermaxfirstturn',
  'timeoutautochoose',
  'timeraccelerate',
  'dctimer',
  'dctimerbank',
]);
// Whether a challenge's format is a Random Battle this app can play: the plain format, or the format with custom
// rules that all only change the clock ("Should the app accept a Random Battle challenge that carries timer rules?"
// "yes accept it"). Any other custom rule changes the game, and the app does not play that.
export function isRandomChallenge(format) {
  const [name, rules, ...more] = String(format || '').split('@@@');
  const id = text => text.toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (!RANDOM.matches(id(name)) || more.length) return false;
  return rules === undefined || rules.split(',').every(rule => TIMER_RULES.has(id(rule.split('=')[0])));
}
// The format one of Showdown's ids belongs to, or null for a format this app does not play.
export const formatOf = id => FORMATS.find(format => format.matches(id)) || null;
