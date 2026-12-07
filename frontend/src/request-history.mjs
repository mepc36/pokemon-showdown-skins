// The move lists one battle asked you to choose from, each with the turn it was for, so a replay can show the move
// row as it was at the turn on screen (v1.59.0; Martin, 2026-12-07: the replay showed his Zekrom's row as the one
// move Outrage from its first turn on, because the battle's last request listed Outrage alone).
export function createRequestHistory() {
  // In the order the requests arrived: {key, turn, ident, moves}. `ident` is the Pokémon on the field, like "p1: Zekrom".
  let entries = [];
  return {
    clear() {
      entries = [];
    },
    // Call this on every redraw with the request in force and the newest turn the server has named. A request for
    // turn 5 arrives while the newest turn is still 4, and "turn 5" follows in the next message. So a request's turn
    // is the highest turn named while it was in force. A request with no moves (a wait, a forced switch) is not kept.
    note(request, turn) {
      const moves = request?.active?.[0]?.moves;
      if (!moves?.length) return;
      const key = Number.isSafeInteger(request.rqid) ? request.rqid : request;
      let entry = entries.find(kept => kept.key === key);
      if (!entry) {
        entry = {key, turn: 0, ident: request.side?.pokemon?.find(pokemon => pokemon.active)?.ident || '', moves};
        entries.push(entry);
      }
      entry.turn = Math.max(entry.turn, Number(turn) || 0);
    },
    // The move list at `turn` for the Pokémon `ident` on the field then, or null when the battle kept none for it.
    //   Its own request at that turn or the nearest one before: the list you chose from then.
    //   Otherwise the first later request, when that one is this Pokémon's: it came in during this turn (after a
    //   faint, or by U-turn), and its next request lists the moves it has now.
    // With no `ident` (nobody of yours stands on the field at this point) it is the list of the nearest request before.
    at(turn, ident = '') {
      const before = entries.filter(entry => entry.turn <= turn).at(-1);
      if (before && (!ident || before.ident === ident)) return before.moves;
      const after = entries.find(entry => entry.turn > turn);
      return ident && after?.ident === ident ? after.moves : null;
    },
  };
}
