import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequestHistory} from '../src/request-history.mjs';

const request = (rqid, name, moves) => ({
  rqid,
  active: [{moves: moves.map(id => ({id, move: id}))}],
  side: {pokemon: [{ident: `p1: ${name}`, active: true}]},
});
const ids = moves => moves && moves.map(move => move.id).join(',');
const FOUR = ['boltstrike', 'outrage', 'dragondance', 'substitute'];

test('a replay reads the move list of the turn on screen', () => {
  const history = createRequestHistory();
  // A request arrives while the newest turn is still the one before, and its own turn is named right after.
  const first = request(1, 'Zekrom', FOUR);
  history.note(first, 0);
  history.note(first, 1);
  const second = request(2, 'Zekrom', FOUR);
  history.note(second, 1);
  history.note(second, 2);
  // Zekrom used Outrage on turn 2, so turn 3 lists Outrage alone.
  const third = request(3, 'Zekrom', ['outrage']);
  history.note(third, 2);
  history.note(third, 3);
  assert.equal(ids(history.at(0, 'p1: Zekrom')), FOUR.join(), 'before turn 1 the lead shows its first list');
  assert.equal(ids(history.at(1, 'p1: Zekrom')), FOUR.join());
  assert.equal(ids(history.at(2, 'p1: Zekrom')), FOUR.join(), 'four moves on the turn it uses Outrage');
  assert.equal(ids(history.at(3, 'p1: Zekrom')), 'outrage', 'Outrage alone from the turn after');
  assert.equal(ids(history.at(9, 'p1: Zekrom')), 'outrage', 'the last list holds after the last request');
});

test('a Pokémon that came in during the turn shows its next list, and one with no list shows none', () => {
  const history = createRequestHistory();
  history.note(request(1, 'Zekrom', ['outrage']), 4);
  // Zekrom fainted on turn 4 and Mew came in: Mew's first request is turn 5's.
  history.note(request(2, 'Mew', ['psychic', 'recover']), 5);
  assert.equal(ids(history.at(4, 'p1: Zekrom')), 'outrage');
  assert.equal(ids(history.at(4, 'p1: Mew')), 'psychic,recover');
  assert.equal(history.at(4, 'p1: Entei'), null, 'no list was kept for Entei');
  assert.equal(history.at(5, 'p1: Zekrom'), null, 'turn 5 was Mew’s');
  assert.equal(ids(history.at(4)), 'outrage', 'with nobody on the field, the nearest list before');
  assert.equal(history.at(3), null, 'nothing was kept before turn 4');
});

test('requests without moves are not kept, a request is kept once, and clear empties the history', () => {
  const history = createRequestHistory();
  history.note({wait: true, rqid: 1, side: {pokemon: []}}, 1);
  history.note({forceSwitch: [true], rqid: 2, side: {pokemon: []}}, 1);
  history.note(null, 1);
  assert.equal(history.at(5), null);
  const kept = request(3, 'Zekrom', FOUR);
  history.note(kept, 2);
  history.note(kept, 1);
  assert.equal(history.at(1), null, 'a request keeps the highest turn named while it was in force');
  assert.equal(ids(history.at(2)), FOUR.join());
  history.clear();
  assert.equal(history.at(2), null);
});
