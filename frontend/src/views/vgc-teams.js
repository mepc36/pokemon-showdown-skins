// The VGC team list, one team's six Pokémon, and the server's reasons for refusing a team.
import {isVgcFormat} from '../protocol.mjs';
import {shortFormatName, parseSets} from '../teams.mjs';
import championsData from '../champions-moves.json';
import {moveInformation} from '../information.mjs';
import {app} from '../app-state.js';
import {$, escape, btn, modal, showModal} from '../ui.js';
import {safe} from './errors.js';

// VGC team: the teams uploaded to the Showdown account, in alphabetical order, 2 columns of 5 like the recent users.
// The order runs down the left column from the top, then down the right column (v1.60.0; Martin, 2026-12-07: "in
// alphabetical order, starting in top left, down the column, then resuming top right column"; newest first before). The
// teambuilder runs in its own tab on Showdown's site; a team built there reaches this app once it is uploaded to the
// account. A on a team marks it as the team every VGC battle uses, and B goes back to the Start menu, where the
// team's name now sits. Only its number and name are kept in this browser: each search, challenge and accept reads
// the team itself from the account again, so an edit made in the teambuilder is never missed.
const VGC_TEAM_KEY = 'ps-mve-vgc-team';
export const TEAM_CELLS = 10;
export function readVgcTeam() {
  try {
    const team = JSON.parse(localStorage.getItem(VGC_TEAM_KEY));
    return Number.isInteger(team?.id) && typeof team.title === 'string' ? team : null;
  } catch {
    return null;
  }
}
// The list holds ten teams a page. Down on the last row shows the next ten and up on the first row the ten before;
// the status line says which page is showing. `teamsPage` is the page on screen.
let teamsCursorPlaced = false;
let teamsPage = 0; // the cursor goes to the chosen team once, when the list first shows
// Alphabetical by name, whatever the case of the letters, with numbers in their order ("Team 2" before "Team 10").
// Two teams of the same name keep the server's order, newest first.
const byName = new Intl.Collator('en', {sensitivity: 'base', numeric: true});
const vgcTeams = () =>
  (app.state.teams || [])
    .filter(team => isVgcFormat(team.format))
    .sort((first, second) => byName.compare(first.title, second.title));
// `focusTeam` is the number of a team to put the cursor on: the one whose Pokémon were just looked at.
export function showTeams(load = true, focusTeam = null) {
  const reopen = modal.open && modal.dataset.view === 'teams';
  if (!reopen) teamsCursorPlaced = false;
  const all = vgcTeams(),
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
    `<p id="teams-status" class="challenge-notice" role="status" data-quiet="${!problem}">${escape(status)}</p>
    <div id="team-list" class="recent-users" aria-label="Your uploaded VGC teams, in alphabetical order">${Array.from(
      {length: TEAM_CELLS},
      (_, at) =>
        teams[at]
          ? btn(
              `team-${at + 1}`,
              `<span class="team-title">${escape(teams[at].title)}</span><small>${escape(shortFormatName(teams[at].formatName).replace(/^VGC /, ''))}</small>`,
              `team-${(at % 5) + 1}`,
              false,
              `data-chosen="${teams[at].id === chosen?.id}"`,
            )
          : `<button class="recent-empty" disabled aria-hidden="true"></button>`,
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
    $(`team-${at + 1}`).onclick = () => {
      localStorage.setItem(VGC_TEAM_KEY, JSON.stringify({id: team.id, title: team.title, format: team.format}));
      showTeams(false);
    };
  });
  const listed = wantedAt >= 0 ? $(`team-${(wantedAt % TEAM_CELLS) + 1}`) : teamsCursorPlaced ? null : $('team-1');
  const target = listed || $(focusId);
  if (all.length) teamsCursorPlaced = true;
  if (target && !target.disabled) target.focus({preventScroll: true});
  // Asked for after the view is up, so the list that arrives is drawn into this view.
  if (load) safe(() => app.session.loadTeams());
}
// Up on the first row or down on the last row of the team list turns its page, and the cursor stays in its column.
// It answers false when there is no page that way, and the d-pad then moves as in any other view.
export function turnTeamsPage(direction) {
  const cell = Number(document.activeElement?.id.match(/^team-(\d+)$/)?.[1]);
  if (!cell) return false;
  const row = (cell - 1) % 5,
    column = Math.floor((cell - 1) / 5),
    pages = Math.ceil(vgcTeams().length / TEAM_CELLS);
  if (direction === 'down' && row === 4 && teamsPage < pages - 1) teamsPage++;
  else if (direction === 'up' && row === 0 && teamsPage > 0) teamsPage--;
  else return false;
  showTeams(false);
  ($(`team-${column * 5 + (direction === 'down' ? 1 : 5)}`) || $('team-1'))?.focus({preventScroll: true});
  return true;
}
// A finger's swipe on the team list turns its page (v1.61.0; Martin, 2026-12-07): `step` is 1 for the next ten teams
// and -1 for the ten before. The cursor goes to the same cell of the new page, or to its first team when that cell is
// empty. It answers false when there is no page that way.
export function turnTeamsPageBy(step) {
  const pages = Math.ceil(vgcTeams().length / TEAM_CELLS);
  if (teamsPage + step < 0 || teamsPage + step >= pages) return false;
  const cursorId = document.activeElement?.id || '';
  teamsPage += step;
  showTeams(false);
  if (/^team-\d+$/.test(cursorId) && !$(cursorId)) $('team-1')?.focus({preventScroll: true});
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
