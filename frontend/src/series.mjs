// A best-of-three series, as Showdown's server runs it (server/room-battle-bestof.ts, read 2026-12-21).
// The series has a room of its own and one ordinary battle room for each game. These functions read the three kinds
// of line the series room sends that the app needs. They only turn the server's text into values.

const ENTITIES = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", '#x27': "'"};
const plain = text => String(text || '').replace(/&(#?\w+);/g, (whole, name) => ENTITIES[name] ?? whole);
const id = name =>
  String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');

// How long the server waits between two games for both players to say they are ready (BEST_OF_IN_BETWEEN_TIME).
export const READY_SECONDS = 40;

// |controlshtml|<center><p>Game 1: <a href="/battle-…"><strong>won by NAME</strong></a></p><p>Game 2: <a
// href="/battle-…"><strong>being played</strong></a></p></center>
// The server sends the whole list again whenever it changes, and again when the room is joined, so the last one
// read is the truth. Returns one entry per game, in order:
//   {number, room, result}   result: 'playing', 'tied', or 'won' with `winner`, the winner's name as the server writes it
export function seriesGames(html) {
  return [...String(html || '').matchAll(/<p>Game (\d+): <a href="\/([^"]+)"><strong>(.*?)<\/strong><\/a><\/p>/g)].map(
    ([, number, room, text]) => {
      const winner = text.match(/^won by (.+)$/)?.[1];
      return {
        number: Number(number),
        room,
        result: winner ? 'won' : text === 'tied' ? 'tied' : 'playing',
        ...(winner ? {winner: plain(winner)} : {}),
      };
    },
  );
}

// The score the name lines show: how many games each player has won, and the number of the game that is being
// played, or of the last one played while the next has not started.
export function seriesScore(games, ownName) {
  const won = games.filter(game => game.result === 'won');
  return {
    own: won.filter(game => id(game.winner) === id(ownName)).length,
    foe: won.filter(game => id(game.winner) !== id(ownName)).length,
    game: games.length,
  };
}

// The question between two games. The server sends it to each player as a chat line of the user "~":
//   |c|~|/uhtml controls,<div class="infobox"><p …>Are you ready for game 2, NAME?</p><p …><button … name="send"
//   value="/msgroom ROOM,/confirmready">I'm ready!</button></p></div>
// Once the player has answered, the button is disabled ("waiting for opponent..."). When the next game starts or the
// series ends, the line comes with nothing after the comma.
// `text` is the chat line's text, from "/uhtml controls," on. Returns
//   null                       the line is not about the question
//   {asked: false}             the question is gone
//   {asked: true, game, ready} the question for game number `game`; ready says whether this player has answered
export function readyQuestion(text) {
  const body = String(text || '').match(/^\/uhtml controls,(.*)$/s)?.[1];
  if (body === undefined) return null;
  const game = body.match(/Are you ready for game (\d+)/)?.[1];
  if (!game) return {asked: false};
  return {asked: true, game: Number(game), ready: !/name="send"/.test(body)};
}

// |inactive|NAME has 30 seconds to confirm battle start!
// The server writes this every ten seconds for a player who has not answered. Returns the seconds, or null for any
// other |inactive| line.
export function readySeconds(text) {
  const found = String(text || '').match(
    / has (?:(\d+) minutes?)?(?: and )?(?:(\d+) seconds?)? to confirm battle start!$/,
  );
  return found && (found[1] || found[2]) ? Number(found[1] || 0) * 60 + Number(found[2] || 0) : null;
}
