// Keeps the random battle sets data up to date while the app runs, and says so in the Errors view when it cannot.
import {isRandomRoom} from './protocol.mjs';
import {newToSets} from './possible-sets.mjs';
import {checkForNewerSets} from './sets-update.mjs';
import {checkForNewerVgcSets} from './vgc-sets.mjs';
import {changeLines, randomBattleMoves, vgcSetMoves} from './sets-changes.mjs';
import {app} from './app-state.js';
import {sets, vgcSets, ownTeam} from './battle-state.js';
import {reportWarning} from './views/errors.js';
import {redraw} from './views/battle-screen.js';

// The sets data keeps itself up to date (sets-update.mjs). The app looks for a newer copy once a day at most, after it
// has opened, and at once when a random battle shows a Pokémon that the copy does not have (`missing`). The lines it
// writes, each with the ⚠️ mark:
//   a newer copy was downloaded and is in use              "Sets data updated: Landorus added Surf." for each
//                                                          Pokémon whose moves changed, or "Sets data updated. No
//                                                          moves changed." (sets-changes.mjs; v1.94.0)
//   the daily look failed (GitHub not reached, bad data)   "Could not check for a sets data update."
//   a Pokémon is missing and no newer copy could be had    "Sets data is out of date: Stantler is missing. Could not update."
// A changed level raises no line of its own: the daily look brings it in with the rest.
// The lines of one update are written last name first, because the Errors view shows its newest line at the top: so
// they read by name from the top.
const reportChanges = (cause, lines) =>
  [...lines].reverse().forEach((line, at) => reportWarning(`${cause}-${lines.length - at}`, line));
let setsLookRunning = false;
export async function lookForNewerSets(missing = '') {
  if (setsLookRunning || !sets.snapshot) return;
  setsLookRunning = true;
  const result = await checkForNewerSets({current: sets.snapshot, storage: localStorage, force: !!missing});
  setsLookRunning = false;
  if (result.status === 'updated') {
    const before = randomBattleMoves(sets.snapshot);
    sets.use(result);
    reportChanges(
      `sets-updated-${result.snapshot.source.commit}`,
      changeLines('Sets data updated', before, randomBattleMoves(result.snapshot)),
    );
    redraw();
  } else if (missing)
    reportWarning('sets-missing', `Sets data is out of date: ${missing} is missing. Could not update.`);
  else if (result.status === 'failed') reportWarning('sets-look-failed', 'Could not check for a sets data update.');
}
// The VGC sets data keeps itself up to date the same way (vgc-sets.mjs; v1.82.0): once a day at most, after the app
// has opened. A newer copy is used from then on, and the damage calc view reads it the next time it is drawn. Its
// lines, each with the ⚠️ mark:
//   a newer copy was downloaded and is in use   "VGC sets data updated: Sandaconda added Coil.", one line for each
//                                               Pokémon as for the random battle sets, or "VGC sets data updated. No
//                                               moves changed."
//   the daily look failed                       "Could not check for a VGC sets data update."
export async function lookForNewerVgcSets() {
  if (!vgcSets.snapshot) return;
  const result = await checkForNewerVgcSets({current: vgcSets.snapshot, storage: localStorage});
  if (result.status === 'updated') {
    const before = vgcSetMoves(vgcSets.snapshot);
    vgcSets.use(result.snapshot);
    reportChanges(
      `vgc-sets-updated-${result.snapshot.source.commit}`,
      changeLines('VGC sets data updated', before, vgcSetMoves(result.snapshot)),
    );
  } else if (result.status === 'failed')
    reportWarning('vgc-sets-look-failed', 'Could not check for a VGC sets data update.');
}
// A Pokémon of a random battle that is new to the sets data (newToSets) makes the app look for a newer copy at once,
// whatever the day's look found. That happens once per page load. A Pokémon that has Transformed shows another
// species, so it is left out. Each Pokémon is looked up once per snapshot.
const setsChecked = new Map();
let setsCheckedFor = null;
let setsForced = false;
export function checkSetsData() {
  if (app.fixture || setsForced || setsLookRunning || !app.arena || !sets.snapshot || !isRandomRoom(app.state.room))
    return;
  if (setsCheckedFor !== sets.snapshot) {
    setsChecked.clear();
    setsCheckedFor = sets.snapshot;
  }
  const inBattle = [
    ...app.arena
      .opponents()
      .filter(slot => slot.revealed && !slot.transformed)
      .map(slot => slot.name),
    ...ownTeam().map(pokemon => pokemon.details.split(',')[0]),
  ];
  for (const name of inBattle) {
    if (!setsChecked.has(name)) setsChecked.set(name, newToSets(sets.snapshot, name));
    if (setsChecked.get(name)) {
      setsForced = true;
      void lookForNewerSets(name);
      return;
    }
  }
}
