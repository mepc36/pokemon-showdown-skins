// What the views ask about the battle and the session: is this a doubles battle, your team, their team, the moves
// that are known, the sets data, the music, and going live from the offline preview.
import {isDoublesRoom} from './protocol.mjs';
import {RANDOM} from './formats.mjs';
import {Music, musicActive, replayMusicOver} from './music.js';
import {PossibleSets, narrowSets} from './possible-sets.mjs';
import {VgcSets} from './vgc-sets.mjs';
import {demoRequest} from './demo.mjs';
import {knownOwnMoves, stableOwnOrder, isChoiceItem} from './information.mjs';
import {sentNatures} from './teams.mjs';
import {createRequestHistory} from './request-history.mjs';
import {assetPath, missingAssetWarning} from './assets.mjs';
import {app} from './app-state.js';
import {$} from './ui.js';
import {reportWarning} from './views/errors.js';

// The last move list the server sent for each own Pokémon, by ident, with PP as of that request.
export const lastMovesByPokemon = new Map();
// Every move list this battle asked you to choose from, with its turn. The replay's move row reads it (replayMoves in views/move-row.js).
export const moveRequests = createRequestHistory();
export const doublesMode = () => !app.fixture && !!app.doublesView && isDoublesRoom(app.state.room);
// The opponent's roster: a random battle fills gaps from its sets data, a doubles battle reads the renderer alone.
export const foes = () => (doublesMode() ? app.arena.opponentsPlain() : app.arena.opponents());
// The old saved mute setting ('ps-mve-music') is never read. The music switch of the Options view decides whether the
// tune plays (app.options.music, v1.100.0; updateMusic below).
// A tune or a cry that does not load from the assets bucket adds one warning line that names the file, as a picture
// does (main.js): the ⚠️ mark shows, the battle carries on, and the app has no second place to load the sound from.
// One line per page load, for the first sound that did not load. Pictures have their own line.
export const music = new Music(undefined, {
  storage: null,
  onMissing: address => reportWarning('asset-sound', missingAssetWarning(assetPath(address) || address)),
});
export const sets = new PossibleSets();
// The VGC sets data, for the set buttons of the damage calc view in a VGC battle (vgc-sets.mjs, views/calc.js).
export const vgcSets = new VgcSets();
// The room the offline preview's test battle plays in, before any real battle.
export const DEMO_ROOM = `battle-${RANDOM.id}-0`;
export const currentRequest = () => (app.fixture ? demoRequest : app.state.request);
// Set inference is pure in the slot's revealed facts, and the roster re-renders several times a
// second during animations, so each opponent's result is cached until one of those facts changes.
const inferenceCache = new Map();
let inferenceSnapshot = null;
export function inferSets(slot) {
  if (inferenceSnapshot !== sets.snapshot) {
    inferenceCache.clear();
    inferenceSnapshot = sets.snapshot;
  }
  const key = JSON.stringify([
    slot.name,
    slot.level,
    !!slot.transformed,
    slot.baseAbility || '',
    slot.teraType || '',
    (slot.moves || []).map(move => [move.id || move.name, !!move.copied]),
    slot.item || '',
    slot.previousItem || '',
    slot.itemClues || [],
  ]);
  if (!inferenceCache.has(key)) inferenceCache.set(key, narrowSets(sets.snapshot, slot.name, slot.level, slot));
  return inferenceCache.get(key);
}
// Display order: the lead first, then the rest as first seen. Each entry keeps
// serverIndex, the position in the latest request, for stats and switches.
// Tera is used up for the rest of the battle once the log shows the own side Terastallizing.
export const teraSpent = () => !!app.state.teraSides?.includes((app.state.request || app.lastRequest)?.side?.id);
export function ownTeam() {
  const result = stableOwnOrder((app.fixture ? demoRequest : app.lastRequest)?.side?.pokemon || [], app.ownOrder);
  app.ownOrder = result.order;
  return result.team;
}
const serverIndex = index => ownTeam()[index - 1]?.serverIndex || index;
export function teamSlots(side) {
  return side === 'opponent'
    ? foes()
    : Array.from({length: 6}, (_, i) => {
        const p = ownTeam()[i];
        return {
          index: i + 1,
          revealed: !!p,
          active: !!p && app.arena.ownActive(p),
          fainted: !!p && app.arena.ownHealth(p).fainted,
          name: p?.details.split(',')[0] || 'Not available',
          level: Number(p?.details.match(/, L(\d+)/)?.[1] || 100),
          gender: p?.details.match(/, ([MF])(?:,|$)/)?.[1] || '',
        };
      });
}
// The move their Pokémon is locked into by a Choice item, as a move id, or '' (v1.59.0; Martin, 2026-12-07). Their
// move row and their side panel gray out its other moves until it leaves the field. `slot` is one of foes().
// It is locked when all of this holds:
//   it is on the field and has chosen a move since it came in (not Struggle, which means the locked move is empty);
//   its item is known for sure, by the rule of the item row: seen, or the only item its remaining sets allow;
//   that item is a Choice item, and it did not get it from another Pokémon in this battle (Trick, Thief, Bestow): a
//   Pokémon handed a Choice item after it moved is free until it moves again, and the lines cannot tell which it is.
// A doubles battle is left alone: its panels and move row are drawn by doubles-view.js.
const HANDED_OVER = new Set(['tricked', 'stolen', 'bestowed']);
export function foeLockedMove(slot) {
  if (doublesMode() || !slot?.active || slot.fainted) return '';
  const possible = () => [
    ...new Set(
      ((sets.snapshot && inferSets(slot)?.sets) || []).flatMap(set =>
        set.roles.flatMap(role => Object.keys(role.items || {})),
      ),
    ),
  ];
  const item = slot.item || (slot.previousItem ? '' : (found => (found.length === 1 ? found[0] : ''))(possible()));
  if (!isChoiceItem(item) || HANDED_OVER.has(slot.itemEffect)) return '';
  const chosen = app.arena.foeLastChosenMove();
  return chosen === 'struggle' ? '' : chosen;
}
export function knownMoves(side, index) {
  if (side === 'opponent') return foes()[index - 1]?.moves || [];
  // Doubles: each active Pokémon has its own entry in the request, and no single target to read a cue against.
  if (doublesMode()) {
    const pokemon = ownTeam()[index - 1];
    return knownOwnMoves(pokemon, {
      ...app.state.request,
      active: [app.state.request?.active?.[pokemon?.serverIndex - 1]],
    });
  }
  return knownOwnMoves(ownTeam()[index - 1], currentRequest()).map(move => ({
    ...move,
    ...app.arena.moveHint(serverIndex(index), move.id, ownTeam()[index - 1]?.active && app.tera),
  }));
}
export function refreshMoveHints() {
  if (!app.arena || doublesMode()) return;
  const index = ownTeam().find(p => p.active)?.serverIndex || 0;
  const moves = currentRequest()?.active?.[0]?.moves || [];
  for (const [i, move] of moves.entries()) {
    const button = $(`move-${i + 1}`);
    if (!button) continue;
    const hint = app.arena.moveHint(index, move.id, app.tera);
    button.dataset.cue = hint.cue || '';
    button.title = hint.label ? `${hint.label} vs ${hint.target}. Based on known battle information.` : '';
    if (hint.type) {
      button.dataset.type = hint.type;
      button.querySelector('.move-type').textContent = hint.type;
    }
  }
}
// The account the app plays as (v1.88.0): the one that signed in, as the session knows it; '' while nobody has. The
// offline preview is a recorded battle, and there it is that battle's own player. Until v1.88.0 this was one name in
// public/config.json.
export const ownUser = () => (app.fixture ? demoRequest.side?.name || '' : app.state?.user || '');
// The account whose battle is on the battle view: the one that played the saved battle while the app plays one again
// (v1.104.0), otherwise the account the app plays as.
export const battleUser = () => app.watch?.user || ownUser();
// The natures of your team in the battle on the battle view, as [species, nature]: the ones kept with a saved battle
// while the app plays it again, otherwise those of the team the app last sent (teams.mjs).
export const ownNatures = () => (app.watch ? app.watch.natures : sentNatures(localStorage));
// What the app keeps from one battle's requests: your team, the last list of moves, each Pokémon's last moves, the
// move lists by turn, and the order of your team. A new battle starts with none of it.
export function clearBattleNotes() {
  app.lastRequest = null;
  app.lastMovesRequest = null;
  lastMovesByPokemon.clear();
  moveRequests.clear();
  app.ownOrder = [];
}
// Keeps what one request of a random battle tells. redraw() calls it with the request in force, and a saved battle
// that is played again hands it every request the battle had (saved-battle.js). `turn` is the newest turn the server
// has named.
export function noteRequest(request, turn) {
  if (request?.side) app.lastRequest = request;
  if (request?.active?.[0]?.moves?.length) {
    app.lastMovesRequest = request;
    const ident = request.side?.pokemon?.find(pokemon => pokemon.active)?.ident;
    if (ident) lastMovesByPokemon.set(ident, request.active[0].moves);
  }
  // Every move list is kept with its turn, for the replay's move row.
  if (!app.fixture) moveRequests.note(request, turn);
}
export function startLive() {
  app.fixture = false;
  app.localNotice = '';
  // Connecting puts a saved battle that is being played again away.
  app.watch = null;
  clearBattleNotes();
  app.selectedMoveId = '';
  app.arena.reset(DEMO_ROOM);
  app.session.connect();
}
export function updateMusic() {
  if (app.replayMusic && replayMusicOver(app.state, app.arena.atEnd)) app.replayMusic = false;
  music.update(
    musicActive(app.state, {
      fixture: app.fixture,
      hidden: document.hidden,
      stopped: app.session.stopped,
      replaying: app.replayMusic,
      switchedOff: !app.options.music,
    }),
  );
}
