// The VGC team list, one team's six Pokémon, and the server's reasons for refusing a team.
import {isVgcTeamFormat} from '../protocol.mjs';
import {shortFormatName, parseSets, teamsByLastUse, lastUsedLabel} from '../teams.mjs';
import championsData from '../champions-moves.json';
import {moveInformation} from '../information.mjs';
import {app} from '../app-state.js';
import {$, escape, btn, modal, showModal} from '../ui.js';
import {safe} from './errors.js';

// VGC team: the teams uploaded to the Showdown account, in one column of five, the most recently used team at the
// top (v1.67.0; Martin, 2026-12-14: "Relist it in terms of most recently used. Most recently used at top, least
// recently used at bottom. Also dont have 2 columns, just haev 1. If it runs off the page, use dpad up and down to page
// through. No wrapping around to start."). Until v1.66.1 the list was in alphabetical order in two columns of five.
// From v1.68.0 Left and Right turn the page, not Up and Down (turnTeamsPage).
// A team is used when A marks it; a team that was never marked stands after the used ones, in alphabetical order
// (teamsByLastUse in teams.mjs). The teambuilder runs in its own tab on Showdown's site; a team built there reaches
// this app once it is uploaded to the account. A on a team marks it as the team every VGC battle uses, which puts it
// at the top, and B goes back to the Start menu, where the team's name now sits. Only its number and name are kept
// in this browser: each search, challenge and accept reads the team itself from the account again, so an edit made
// in the teambuilder is never missed.
const VGC_TEAM_KEY = 'ps-mve-vgc-team';
// For each team's number, the time A last marked it.
const VGC_USED_KEY = 'ps-mve-vgc-teams-used';
export const TEAM_CELLS = 5;
export function readVgcTeam() {
  try {
    const team = JSON.parse(localStorage.getItem(VGC_TEAM_KEY));
    return Number.isInteger(team?.id) && typeof team.title === 'string' ? team : null;
  } catch {
    return null;
  }
}
function readUsed() {
  try {
    const used = JSON.parse(localStorage.getItem(VGC_USED_KEY));
    return used && typeof used === 'object' ? used : {};
  } catch {
    return {};
  }
}
// A team that was marked before v1.67.0 has no time. It is the team in use, so it gets the time the list first
// shows it: its button then has a date, and it stands with the used teams.
function stampChosen() {
  const chosen = readVgcTeam();
  if (chosen && !(Number(readUsed()[chosen.id]) > 0)) markUsed(chosen.id);
}
// The time is later than every time kept so far, also when two teams are marked within one tick of the clock.
function markUsed(id) {
  const used = readUsed(),
    latest = Math.max(0, ...Object.values(used).filter(time => Number.isFinite(time)));
  used[id] = Math.max(Date.now(), latest + 1);
  localStorage.setItem(VGC_USED_KEY, JSON.stringify(used));
}
// The list holds five teams a page. Right shows the next five and Left the five before; the status line says
// which page is showing, with an arrow at each side that has a page: "◀ Page 2 of 5 ▶" (Martin, 2026-12-14: yes to
// the arrows). The stylesheet draws the arrows and always keeps their room, so the words never move.
// `teamsPage` is the page on screen.
let teamsCursorPlaced = false;
let teamsPage = 0; // the cursor goes to the chosen team once, when the list first shows
const vgcTeams = () =>
  teamsByLastUse(
    (app.state.teams || []).filter(team => isVgcTeamFormat(team.format)),
    readUsed(),
    readVgcTeam()?.id ?? null,
  );
// A team's row has three columns (Martin, 2026-12-14: "There should be 3 columns. Button should not extend across
// whole row, just column 1, long enough to print names. Use ellipses if necessary. Maybe first column takes up half,
// other 2 columns take up 1/4 of modal. middle column is the 6 pokemon, 2 rows if necessary. Last one is date last
// used"). The first holds the button, with the team's name and its regulation after it; a long name is cut with
// dots. The second holds the icons of the team's Pokémon, as the server's list names them. The third holds the day
// A last marked the team, or "Never". Only the button can be pressed; the other two are beside it, not in it.
const teamButton = team =>
  `<span class="team-title">${escape(team.title)}</span><small>${escape(shortFormatName(team.formatName).replace(/^VGC /, ''))}</small>`;
// A row's cell of Pokémon icons, at most six. The Replays view draws its own Pokémon with it too (v1.93.0).
export const pokemonIcons = (names = []) =>
  `<span class="team-six" role="img" aria-label="${escape(names.join(', '))}">${names
    .slice(0, 6)
    .map(
      name =>
        `<span class="picon" aria-hidden="true" data-pokemon="${escape(name)}" style="${escape(app.arena?.icon(name) || '')}"></span>`,
    )
    .join('')}</span>`;
const teamSix = team => pokemonIcons(team?.pokemon || []);
const teamUsed = (team, used) =>
  `<span class="team-used">${team ? escape(lastUsedLabel(Number(used[team.id]))) : ''}</span>`;
// `focusTeam` is the number of a team to put the cursor on: the one whose Pokémon were just looked at.
export function showTeams(load = true, focusTeam = null) {
  const reopen = modal.open && modal.dataset.view === 'teams';
  if (!reopen) teamsCursorPlaced = false;
  stampChosen();
  const all = vgcTeams(),
    used = readUsed(),
    chosen = readVgcTeam(),
    pages = Math.max(1, Math.ceil(all.length / TEAM_CELLS));
  const wantedAt = all.findIndex(team => team.id === (focusTeam ?? (teamsCursorPlaced ? null : chosen?.id)));
  if (wantedAt >= 0) teamsPage = Math.floor(wantedAt / TEAM_CELLS);
  else if (!teamsCursorPlaced) teamsPage = 0;
  teamsPage = Math.min(teamsPage, pages - 1);
  const teams = all.slice(teamsPage * TEAM_CELLS, (teamsPage + 1) * TEAM_CELLS);
  const problem =
    app.state.teamsStatus === 'loading' && !app.state.teams
      ? 'Reading your teams…'
      : app.state.teamsStatus && !['loading', 'ready'].includes(app.state.teamsStatus)
        ? app.state.teamsStatus
        : app.state.teams && !all.length
          ? 'No VGC team is uploaded to this account yet.'
          : '';
  const status = problem || (pages > 1 ? `Page ${teamsPage + 1} of ${pages}` : '');
  const focusId = reopen ? document.activeElement?.id : '';
  showModal(
    'VGC team',
    `<p id="teams-status" class="challenge-notice" role="status" data-quiet="${!problem}" data-before="${!problem && teamsPage > 0}" data-after="${!problem && teamsPage < pages - 1}">${escape(status)}</p>
    <div id="team-list" class="recent-users" aria-label="Your uploaded VGC teams, the most recently used first">${Array.from(
      {length: TEAM_CELLS},
      (_, at) =>
        (teams[at]
          ? btn(
              `team-${at + 1}`,
              teamButton(teams[at]),
              `team-${at + 1}`,
              false,
              `data-chosen="${teams[at].id === chosen?.id}"`,
            )
          : `<button class="recent-empty" disabled aria-hidden="true"></button>`) +
        teamSix(teams[at]) +
        teamUsed(teams[at], used),
    ).join('')}</div>
    <div class="modal-actions">${btn('team-refresh', app.state.teamsStatus === 'loading' ? 'Refreshing…' : 'Refresh', 'team-refresh')}</div>
    <p class="small">Y shows a team's Pokémon. Upload a team in Showdown's teambuilder to see it here.</p>`,
    'teams',
  );
  // Refresh reads the teams from the account again, so a team uploaded or renamed while the list is open shows up
  // without signing in again (Martin, 2026-12-07). The list that arrives is drawn into this view, and the cursor
  // stays on Refresh. The button reads "Refreshing…" from the press until the teams arrive, and also while the view
  // reads them as it opens (Martin, 2026-12-07: "yes they shiould"). Its width fits the longer word (styles.css), so
  // it never changes size.
  $('team-refresh').onclick = () => safe(() => app.session.loadTeams());
  teams.forEach((team, at) => {
    // A marks the team. It is now the most recently used one, so it goes to the top, and the cursor goes with it.
    $(`team-${at + 1}`).onclick = () => {
      localStorage.setItem(VGC_TEAM_KEY, JSON.stringify({id: team.id, title: team.title, format: team.format}));
      markUsed(team.id);
      showTeams(false, team.id);
    };
  });
  const listed = wantedAt >= 0 ? $(`team-${(wantedAt % TEAM_CELLS) + 1}`) : teamsCursorPlaced ? null : $('team-1');
  const target = listed || $(focusId);
  if (all.length) teamsCursorPlaced = true;
  if (target && !target.disabled) target.focus({preventScroll: true});
  // Asked for after the view is up, so the list that arrives is drawn into this view.
  if (load) safe(() => app.session.loadTeams());
}
// Left and Right turn the team list's page: Right shows the next five teams and Left the five before (v1.68.0;
// Martin, 2026-12-14: "should this screen be paged through right to left? Otherwise we cant get to refresh"). In
// v1.67.0 Down on a page's last row and Up on its first row turned the page, so Refresh, which stands under the list,
// could only be reached from the last page. Now Up and Down stay on the page, and Down from a page's last team goes
// to Refresh on every page.
// Nothing wraps round ("No wrapping around to start"): the first and the last page are ends, Down on Refresh, the
// view's last button, goes nowhere, and so does Up on the page's first team, its first (the × until v1.87.0, which
// took the × away for the controller). In other views the cursor goes round.
// It answers true when the press is dealt with here, and false when the d-pad should move as in any other view.
export function turnTeamsPage(direction) {
  const cursor = document.activeElement?.id || '';
  const first = $('modal-body').querySelector('[data-nav]:not(:disabled)')?.id || '';
  if ((direction === 'down' && cursor === 'team-refresh') || (direction === 'up' && cursor === first)) return true;
  if (direction !== 'left' && direction !== 'right') return false;
  turnTeamsPageBy(direction === 'right' ? 1 : -1);
  return true;
}
// `step` is 1 for the next five teams and -1 for the five before; a finger's sideways swipe on the list calls this
// too. The cursor stays on its row, or goes to the page's last team when the new page has no team on that row, and
// it stays on Refresh when it was there. It answers false when there is no page that way.
export function turnTeamsPageBy(step) {
  const pages = Math.ceil(vgcTeams().length / TEAM_CELLS);
  if (teamsPage + step < 0 || teamsPage + step >= pages) return false;
  const cursorId = document.activeElement?.id || '';
  teamsPage += step;
  showTeams(false);
  if (/^team-\d+$/.test(cursorId) && !$(cursorId))
    [...document.querySelectorAll('#team-list button[id^="team-"]')].at(-1)?.focus({preventScroll: true});
  return true;
}
// Y on a team in the list shows its six Pokémon: item, ability, nature, spread and the four moves. The team is
// read from the account when the view opens. B or Y goes back to the list, with the cursor on the same team.
export function openTeamDetail() {
  const cell = Number(document.activeElement?.id.match(/^team-(\d+)$/)?.[1]);
  const team = cell ? vgcTeams()[teamsPage * TEAM_CELLS + cell - 1] : null;
  if (!team) return;
  app.teamDetail = {id: team.id, title: team.title, formatName: team.formatName};
  showTeamDetail();
  safe(() => app.session.viewTeam(team.id));
}
export function showTeamDetail() {
  const view = app.state.teamView?.id === app.teamDetail.id ? app.state.teamView : null;
  const sets = view?.status === 'ready' ? parseSets(view.text).slice(0, 6) : [];
  const problem = !view || view.status === 'loading' ? 'Reading the team…' : view.status !== 'ready' ? view.status : '';
  const moveType = name => {
    const move = moveInformation(name);
    return championsData.moves[move.id]?.type || move.type || '';
  };
  // Six cells that never change size: a cell is empty until its Pokémon is read.
  showModal(
    app.teamDetail.title,
    `<p id="team-detail-status" class="challenge-notice" role="status" data-quiet="${!problem}">${escape(problem || shortFormatName(app.teamDetail.formatName))}</p>
    <div id="team-detail" class="team-sets">${Array.from({length: 6}, (_, at) =>
      sets[at]
        ? `<div class="team-set"><strong>${escape(sets[at].species)}</strong>
      <span><b>Item</b> ${escape(sets[at].item || '—')}</span><span><b>Ability</b> ${escape(sets[at].ability || '—')}</span>
      <small>${escape(sets[at].nature ? `${sets[at].nature} Nature` : '—')}</small><small>${escape(sets[at].spread || '—')}</small>
      <ul class="team-moves">${Array.from({length: 4}, (_, move) => (sets[at].moves[move] ? `<li data-type="${escape(moveType(sets[at].moves[move]))}">${escape(sets[at].moves[move])}</li>` : '<li class="team-move-empty"></li>')).join('')}</ul></div>`
        : '<div class="team-set team-set-empty" aria-hidden="true"></div>',
    ).join('')}</div>`,
    'teamdetail',
  );
}
// The server's reasons for refusing the team of a VGC search, in its own words. They stay up until B closes them.
export function showTeamProblems(problems) {
  const shown = problems.slice(0, 8);
  showModal(
    'Team not accepted',
    `<ul class="team-problems">${shown.map(problem => `<li>${escape(problem)}</li>`).join('')}</ul>${problems.length > shown.length ? `<p class="small">And ${problems.length - shown.length} more.</p>` : ''}`,
    'teamproblems',
  );
}
