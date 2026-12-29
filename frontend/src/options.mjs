// The choices made in the Options view of the Select menu, kept in local storage under one key so they last across
// tabs being closed and opened. A choice that was never made, or a value that cannot be read, falls back to its default.
const KEY = 'ps-mve-options';
// hideFoeChat: hide what the other player writes in the chat. Off by default, so chat shows.
// damageCalc: ZL and the key D open the damage calc. On by default; a player who wants a harder game turns it off
//   (v1.94.0; Martin, 2026-12-27: "LEave it enabled by default. But maybe someone wants to turn it off in order to
//   challenge themselves").
// music: the battle's tune plays. On by default, as it always played before v1.100.0 (Martin, 2026-12-29: "add option
//   to turn off music. add it into options menu ins select menu"). Only the tune: a Pokémon's cry and the clock's
//   warning tone still sound when it is off.
// blockBots: the account does not match into registered bots on the ladder. On by default (Martin, 2026-12-29: "move
//   the bots option to the options section of the select menu", "Block them by default"). On, the app sends
//   Showdown's `/blockbots` when it signs in and before every search, as it always did; off, it sends `/allowbots`
//   there, which opts the account in. Showdown's server only knows registered bots: an unregistered one is a person
//   to it, and no option stops those. The line under the switch shows what the server itself reports (v1.102.0).
// challengeTimer: the clock of a Random Battle challenge this app sends, in seconds: both the total time a player
//   starts with and the most one turn gets. 150 by default, which is the ladder's clock; Showdown gives a challenge
//   300 (v1.96.0; Martin, 2026-12-28: "lets set a default. lets mk it 150 seconds default. Allow us yp change that
//   default in the options section of the select menu. Make it an input field we type in. Do validation like no
//   negative numbers, and niothing above 300 seconds, and no letters, etc."). Whole seconds from 10 to 300:
//   Showdown refuses a timer rule under 10 seconds (sim/dex-formats.ts).
export const DEFAULT_OPTIONS = {
  hideFoeChat: false,
  damageCalc: true,
  music: true,
  blockBots: true,
  challengeTimer: 150,
};
export const CHALLENGE_TIMER = {least: 10, most: 300};
// What a typed text means as the challenge timer: its whole seconds, or null when it is not a whole number from 10 to
// 300. Digits only, so a letter, a minus sign, a decimal point or an empty field are all refused.
export function challengeTimerSeconds(text) {
  const typed = String(text ?? '').trim();
  if (!/^\d{1,4}$/.test(typed)) return null;
  const seconds = Number(typed);
  return seconds >= CHALLENGE_TIMER.least && seconds <= CHALLENGE_TIMER.most ? seconds : null;
}
// A saved value is kept only when it is one this version would save itself.
const valid = (name, value) =>
  typeof value === typeof DEFAULT_OPTIONS[name] &&
  (name !== 'challengeTimer' || challengeTimerSeconds(value) === value);

export function readOptions(storage) {
  let saved = null;
  try {
    saved = JSON.parse(storage.getItem(KEY));
  } catch {}
  const options = {...DEFAULT_OPTIONS};
  for (const name of Object.keys(DEFAULT_OPTIONS)) if (valid(name, saved?.[name])) options[name] = saved[name];
  return options;
}

export function writeOption(storage, name, value) {
  if (!(name in DEFAULT_OPTIONS) || !valid(name, value)) throw new Error(`Unknown option: ${name}`);
  const options = {...readOptions(storage), [name]: value};
  storage.setItem(KEY, JSON.stringify(options));
  return options;
}
