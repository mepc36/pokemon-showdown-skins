// Which spot of the chat view each line of a turn belongs to (v1.67.0; Martin, 2026-12-10 and 2026-12-14).
//
// The chat view shows a turn as a row of spots: one for each Pokémon that stood on the field when the turn started,
// and a last one for the end of the turn. Under the picked spot stand the lines of that Pokémon's action, in
// Showdown's own words. This file says, for each line the battle reads, which spot the line goes under. It reads the
// line's command and the Pokémon it names ("move", "p1a: Rillaboom"), which the whole app depends on anyway, and
// never the words Showdown writes into its log.
//
// His rules for it (2026-12-14):
//   - The row holds only the Pokémon that started the turn. A Pokémon that comes in during the turn, after U-turn,
//     Healing Wish, Roar or an Eject Button, gets no spot: its lines stay under the spot of the move that brought it in.
//   - A switch by hand at the start of the turn is that position's action, and its spot shows the Pokémon coming in.
//   - A Pokémon that Mega Evolves shows its Mega for the whole turn.
//   - A Pokémon that fainted keeps its spot, also when it never got to act.
//   - A replacement after a faint comes in after the end-of-turn effects, so its line stands under the end of the turn.
//   - The battle's first lines, before turn 1, have a row too: the leads in the order they came out. An ability that
//     works as a lead comes in, such as Intimidate, stands under the Pokémon that has it, with what it caused.
//
// A spot's key is the place its Pokémon stood on when the turn started: "p1a", "p1b", "p2a", "p2b". Its first two
// letters say whose Pokémon it is. The end of the turn has the key "end".
//
// The order the Pokémon acted in, and why (v1.105.0; Martin, 2026-12-30: "Add ordinal nubmers 1st 2nd 3rd etc. above
// sprites in caht so we drive home. Can we also indicate priroity bracket? For example if rillaboom is slower usually
// than gengar but moves first bc grassy glide is +1 priority but gengar uses a +0 priroity mv like shadow ball"):
//   nth      on the cell of a Pokémon that acted: 1 for the first to act in the turn, 2 for the second, and so on. A
//            switch by hand and a turn lost to sleep or a flinch are actions. A Pokémon that has not acted has none,
//            and neither have the leads of the battle's first lines, which come out in no order of their own.
//   bracket  on the cell of a Pokémon that used a move it chose: the priority bracket the move was used in, when that
//            is not 0 (Protect +4, Fake Out +3, Grassy Glide +1 on Grassy Terrain, Roar −6). Within one bracket the
//            faster Pokémon moves first, so two cells out of their Speed order with no bracket on either were decided
//            by something else (Trick Room, a Choice Scarf, Quick Claw).
// The spotter is told a move's bracket by whoever made it (`priority`), because the bracket depends on the battle:
// moveBracket below works it out from the move and what the battle shows.

// "p1a: Rillaboom" names a Pokémon by its place on the field and its name.
const placeOf = ident => (/^p[1-4][a-c]: /.test(ident || '') ? ident.slice(0, 3) : '');
const nameOf = ident => String(ident || '').replace(/^p[1-4][a-c]?: /, '');
const speciesOf = details =>
  String(details || '')
    .split(',')[0]
    .trim();

export const END_SPOT = 'end';

const plain = text =>
  String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
// The priority bracket a move is used in.
//   move   {id, priority, category, type, flags} as Showdown's data has them
//   facts  what the battle shows as the move is used: {grassyTerrain, grounded, ability, fullHp}. `ability` is the
//          user's ability when it is known, and '' otherwise: an ability nobody has seen changes nothing here.
// The rules beyond the move's own priority, from Showdown's data/moves.ts and data/abilities.ts:
//   Grassy Glide   +1 on Grassy Terrain for a user that stands on the ground
//   Prankster      +1 for a status move
//   Gale Wings     +1 for a Flying move of a user at full HP
//   Triage         +3 for a move that heals
export function moveBracket(move, facts = {}) {
  let bracket = Number(move?.priority) || 0;
  const ability = plain(facts.ability);
  if (plain(move?.id) === 'grassyglide' && facts.grassyTerrain && facts.grounded) bracket += 1;
  if (ability === 'prankster' && move?.category === 'Status') bracket += 1;
  if (ability === 'galewings' && move?.type === 'Flying' && facts.fullHp) bracket += 1;
  if (ability === 'triage' && move?.flags?.heal) bracket += 3;
  return bracket;
}

// priority(moveName, ident): the bracket the named Pokémon uses the named move in, as a number. Without it no cell
// gets a bracket.
export function turnSpotter({priority = null} = {}) {
  // key → {key, name, species, fainted, acted, nth, bracket} or {key, empty: true}
  let cells = new Map();
  // The place a Pokémon stands on now → the key of the spot it belongs to. Ally Switch changes it.
  let places = new Map();
  // The keys in the order their Pokémon acted.
  let order = [];
  // The keys whose Pokémon has left the field during the turn: another Pokémon stands on its place now.
  let left = new Set();
  let started = false,
    // The battle's first lines, before turn 1: every Pokémon that comes in is a lead and gets a spot.
    opening = false,
    // The spot the lines go under now.
    current = '',
    // The end of the turn has been reached.
    ended = false,
    // A Pokémon has moved in this turn, so a switch from here on is not a switch by hand.
    moved = false,
    // A Pokémon's action has started since the server's last empty line.
    actionSinceGap = false;
  const begin = active => {
    cells = new Map(active.map(cell => [cell.key, {...cell, fainted: false, acted: false, nth: 0, bracket: 0}]));
    places = new Map(active.map(cell => [cell.key, cell.key]));
    order = [];
    left = new Set();
    started = true;
    opening = false;
    current = '';
    ended = false;
    moved = false;
    actionSinceGap = false;
  };
  return {
    // A turn starts. `active` lists every position of the field, your own side first:
    // {key, name, species}, or {key, empty: true} for a position nobody stands on.
    start(active) {
      begin(active);
    },
    // The battle starts: the row fills with the leads as they come out.
    open() {
      begin([]);
      opening = true;
    },
    // One line of the battle: its parts, its named parts, and the section Showdown's own text parser gives it
    // ("preMajor" for a line that opens a Pokémon's action, such as "is confused!").
    // The answer:
    //   spot       the key of the spot the line goes under; '' when nothing says so yet
    //   faint      the key of the spot whose Pokémon this line says has fainted
    //   gap        the line is the server's empty line ("done" in Showdown's parser)
    //   endSince   the lines since the server's last empty line belong to the end of the turn
    read(args, kwArgs = {}, section = '') {
      if (!started) return {};
      const [command, ident] = args;
      // The server's empty line ("|"): Showdown's parser hands it on as the command "done".
      if (command === '' || command === 'done') {
        actionSinceGap = false;
        return {gap: true};
      }
      // The server sends an empty line, then the end-of-turn effects, then "upkeep". So the lines since the last empty
      // line are the end of the turn, unless a Pokémon's action started among them, which no server sends.
      if (command === 'upkeep') {
        const endSince = !ended && !actionSinceGap;
        ended = true;
        current = END_SPOT;
        return {endSince};
      }
      // The line that names the winner ends the battle, whatever the turn was doing.
      if (command === 'win' || command === 'tie') {
        ended = true;
        current = END_SPOT;
      }
      const place = placeOf(ident);
      // A lead comes out: its place gets a spot.
      if (opening && command === 'switch' && place && !cells.has(place)) {
        cells.set(place, {
          key: place,
          name: nameOf(ident),
          species: speciesOf(args[2]),
          fainted: false,
          acted: true,
          nth: 0,
          bracket: 0,
        });
        places.set(place, place);
        order.push(place);
        current = place;
        return {spot: current, faint: ''};
      }
      const key = places.get(place) || '',
        cell = cells.get(key),
        // The spot's own Pokémon still stands on its place: no other came in for it during the turn.
        present = !!cell && !cell.empty && !left.has(key),
        // The line names the Pokémon the spot shows.
        itself = present && cell.name === nameOf(ident);
      let faint = '';
      if (command === 'faint' && itself) {
        cell.fainted = true;
        faint = key;
      }
      // A Pokémon that changes its form shows its new picture for the whole turn: a Mega Evolution, a form like
      // Aegislash's, and the Pokémon behind an Illusion, which also has another name.
      if (command === 'detailschange' && itself) cell.species = speciesOf(args[2]) || cell.species;
      if (command === '-formechange' && itself) cell.species = speciesOf(args[2]) || cell.species;
      if (command === 'replace' && present) {
        cell.name = nameOf(ident);
        cell.species = speciesOf(args[2]) || cell.species;
      }
      if (ended) return {spot: END_SPOT, faint};
      // Ally Switch: the two Pokémon change places, and each keeps its own spot.
      if (command === 'swap' && place) {
        const to = /^\d+$/.test(args[2] || '') ? `${place.slice(0, 2)}${'abc'[Number(args[2])]}` : placeOf(args[2]);
        if (places.has(place) && places.has(to)) {
          const kept = places.get(place);
          places.set(place, places.get(to));
          places.set(to, kept);
        }
        return {spot: current, faint};
      }
      // The Pokémon's action starts here: the lines from here on stand under its spot.
      const acts = () => {
        if (!order.includes(key)) order.push(key);
        cell.acted = true;
        cell.nth = order.indexOf(key) + 1;
        current = key;
        actionSinceGap = true;
      };
      if (opening) {
        // An ability that works as the leads come out: its lines stand under the Pokémon that has it. The line
        // either names the Pokémon first ("-ability") or says whose ability caused it ("[from] ability", "[of]").
        const owner =
          command === '-ability' ? key : /^ability:/i.test(kwArgs.from || '') ? places.get(placeOf(kwArgs.of)) : '';
        if (owner && cells.has(owner)) current = owner;
      } else if (present && command === 'switch' && !moved) {
        // A switch by hand: the spot shows the Pokémon coming in.
        cell.name = nameOf(ident);
        cell.species = speciesOf(args[2]) || cell.species;
        cell.fainted = false;
        acts();
      } else if (cell && !cell.empty && (command === 'switch' || command === 'drag')) {
        // Another Pokémon comes in during the turn, after U-turn, Roar or an Eject Button: it gets no spot, and the
        // spot's own Pokémon is gone from the field.
        left.add(key);
      } else if (
        itself &&
        (command === 'cant' || (command === 'move' && (!kwArgs.from || kwArgs.from === 'lockedmove')))
      ) {
        acts();
        moved = true;
        // The bracket of the move it chose. A move that goes on by itself (Outrage's later turns) keeps its bracket.
        if (command === 'move' && priority) cell.bracket = Number(priority(args[2], ident)) || 0;
      } else if (command === 'move' || command === 'cant') {
        // A move another move or an ability called (Instruct, Dancer, Magic Bounce, Sleep Talk's pick) stays under
        // the spot it was called from.
        moved = true;
      } else if (itself && section === 'preMajor' && command !== 'faint') acts();
      else if (
        itself &&
        (command === '-mega' ||
          command === '-terastallize' ||
          (!moved && (command === 'detailschange' || command === '-singleturn' || command === '-activate')))
      ) {
        // What a Pokémon does before every move stands under its own spot and says nothing about the order the
        // Pokémon acted in: a Mega Evolution, a Terastallization, Quick Claw, the first line of Focus Punch.
        current = key;
        actionSinceGap = true;
      } else if (!current && itself) current = key;
      return {spot: current, faint};
    },
    // The spots of the row from left to right: the Pokémon that acted, in that order, then the ones that have not,
    // then the positions nobody stood on. The end of the turn is not in this list; it always stands last.
    cells() {
      const all = [...cells.values()];
      return [
        ...order.map(key => cells.get(key)),
        ...all.filter(cell => !cell.empty && !cell.acted),
        ...all.filter(cell => cell.empty),
      ].map(cell => ({...cell}));
    },
  };
}

// Which pieces of a turn stand under which spot. `pieces` are the turn's pieces of the log in order, each with
//   kind   'gap' for Showdown's empty line between two groups, 'big' or 'small' for a battle line, 'other' for the rest
//   spot   the key the line was given ('' when it was given none)
//   faint  the key of the spot whose Pokémon the line says has fainted
// `keys` are the row's keys in order, the end of the turn included. The answer has, for each key, the pieces under
// it, in the log's order:
//   - A piece goes under its own spot. A piece without one goes with the last piece before it that has one, or
//     with the next one when none came before.
//   - An empty line stays between two pieces of one spot when the log had one somewhere between them.
//   - The line that says a Pokémon fainted also ends that Pokémon's own spot, when it stands under another one:
//     a Pokémon that fainted before it could act has that one line.
// It answers null when no piece has a spot, which is a turn nobody marked: the chat then shows the turn as one list.
export function spotPieces(pieces, keys) {
  const lines = pieces.map((piece, at) => ({...piece, at})).filter(piece => piece.kind !== 'gap');
  if (!lines.some(piece => piece.spot)) return null;
  const gaps = pieces.map((piece, at) => (piece.kind === 'gap' ? at : -1)).filter(at => at >= 0);
  // Every line's spot, with the lines that have none filled in from the last line before that has one, then from
  // the next.
  const spots = lines.map(piece => piece.spot || '');
  for (let at = 1; at < spots.length; at++) spots[at] ||= spots[at - 1];
  for (let at = spots.length - 2; at >= 0; at--) spots[at] ||= spots[at + 1];
  const under = new Map(keys.map(key => [key, []]));
  lines.forEach((piece, at) => {
    const key = under.has(spots[at]) ? spots[at] : keys[0];
    under.get(key).push(piece);
    if (piece.faint && piece.faint !== key && under.has(piece.faint)) under.get(piece.faint).push(piece);
  });
  for (const [key, own] of under) {
    own.sort((one, other) => one.at - other.at);
    under.set(
      key,
      own.flatMap((piece, at) =>
        at && gaps.some(gap => gap > own[at - 1].at && gap < piece.at) ? [{kind: 'gap'}, piece] : [piece],
      ),
    );
  }
  return under;
}
