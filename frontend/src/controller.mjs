// Y (2) opens the page of the move or Pokémon under the cursor. X (3) opens and closes the chat.
// Button 4 (the top left bumper) goes to the own side and button 5 (the top right bumper) to the opponent's side; each does nothing on its own side.
// Select (8) opens the menu modal. Start (9) opens the battle menu. Buttons 10 and 11 (R3) do nothing. iPad Chrome has also reported every bumper as button 10, depending on how iPadOS sees the controller; then no bumper changes sides.
export const BUTTONS = {
  0: 'cancel',
  1: 'confirm',
  2: 'info',
  3: 'chat',
  4: 'home',
  5: 'foe',
  // The bottom left trigger (ZL, 6) opens and closes the damage calc view. The bottom right one (ZR, 7) puts both
  // rings back on the active Pokémon (v1.83.0; Martin, 2026-12-26: "Change damage Calc button to ZL ... make ZR reset
  // both side's cursor to active mons"). In v1.82.0 both triggers opened the damage calc. In November 2026 his iPad
  // reported 7 for ZR and nothing at all for ZL; a controller that does not report 6 opens the damage calc with the
  // key D only.
  6: 'calc',
  7: 'rest',
  8: 'tools',
  9: 'battle',
  12: 'up',
  13: 'down',
  14: 'left',
  15: 'right',
};
export const risingEdges = (current, previous) =>
  current.flatMap((pressed, index) => (pressed && !previous[index] ? [index] : []));

// The keyboard has these keys and no others: the arrows, Enter (A), Escape (B), 1, 2, I, C, D, R, Tab and Space.
// Every key that opens a view also closes it: Tab the Select menu, Space the Start menu, C the chat, D the damage
// calc, and I the page of the move or Pokémon under the cursor. 1 goes to the own side and 2 to the opponent's,
// like the top bumpers, and R puts both rings back on the active Pokémon, like ZR. The Controls view in the Select menu (CONTROLS in views/select-menu.js) lists all of this; keep it in step. Y on the controller only opens that page; B closes it.
export function startController({action, diagnostic, ignored = () => new Set()}) {
  let previous = [],
    device = '',
    repeatAt = 0,
    heldDirection = '';
  const keys = {
    ArrowUp: 'up',
    ArrowDown: 'down',
    ArrowLeft: 'left',
    ArrowRight: 'right',
    Enter: 'confirm',
    Escape: 'cancel',
    i: 'infoToggle',
    Tab: 'tools',
    ' ': 'battle',
    1: 'home',
    2: 'foe',
    c: 'chat',
    d: 'calc',
    r: 'rest',
  };
  document.addEventListener('keydown', event => {
    if (/INPUT|TEXTAREA|SELECT/.test(event.target.tagName)) return;
    diagnostic(`Key ${event.code} · cancelable ${event.cancelable}`);
    if (!keys[event.key]) return;
    if (event.cancelable) event.preventDefault();
    if (!event.repeat || ['up', 'down', 'left', 'right'].includes(keys[event.key])) action(keys[event.key]);
  });
  function poll(now) {
    const gamepad = Array.from(navigator.getGamepads?.() || []).find(Boolean);
    if (!gamepad || document.hidden) {
      previous = [];
      device = '';
      requestAnimationFrame(poll);
      return;
    }
    const current = gamepad.buttons.map(button => button.pressed || button.value > 0.5);
    if (gamepad.id !== device) {
      device = gamepad.id;
      previous = current;
      diagnostic(`Connected: ${device} · mapping ${gamepad.mapping || 'custom'}`);
    }
    for (const index of risingEdges(current, previous)) {
      diagnostic(`Button ${index}${ignored().has(index) ? ' · ignored' : ''}`);
      if (!ignored().has(index) && BUTTONS[index]) action(BUTTONS[index]);
    }
    let direction = '';
    for (const index of [12, 13, 14, 15]) if (current[index] && !ignored().has(index)) direction = BUTTONS[index];
    if (!direction && Math.abs(gamepad.axes[0] || 0) > 0.65) direction = gamepad.axes[0] > 0 ? 'right' : 'left';
    if (!direction && Math.abs(gamepad.axes[1] || 0) > 0.65) direction = gamepad.axes[1] > 0 ? 'down' : 'up';
    if (direction !== heldDirection) {
      heldDirection = direction;
      repeatAt = now + 350;
      if (direction && !current.slice(12, 16).some(Boolean)) {
        diagnostic(`Axis → ${direction}`);
        action(direction);
      }
    } else if (direction && now >= repeatAt) {
      action(direction);
      repeatAt = now + 150;
    }
    previous = current;
    requestAnimationFrame(poll);
  }
  requestAnimationFrame(poll);
}

export function navigate(direction) {
  const scope = document.querySelector('dialog[open]') || document;
  // A container marked inert is drawn but out of use (the rows under the doubles target buttons): the cursor skips it.
  const buttons = [...scope.querySelectorAll('[data-nav]')].filter(
    el => !el.disabled && !el.closest('[inert]') && el.getClientRects().length,
  );
  if (!buttons.length) return;
  const focused = buttons.includes(document.activeElement) ? document.activeElement : null;
  if (!focused) {
    (buttons.find(el => el.dataset.row === 'moves') || buttons[0]).focus({preventScroll: true});
    return;
  }
  const rows = [...new Set(buttons.map(el => el.dataset.row))];
  const row = buttons.filter(el => el.dataset.row === focused.dataset.row);
  let target;
  if (direction === 'left' || direction === 'right') {
    target = row[(row.indexOf(focused) + (direction === 'left' ? -1 : 1) + row.length) % row.length];
  } else {
    const nextRow =
      rows[(rows.indexOf(focused.dataset.row) + (direction === 'up' ? -1 : 1) + rows.length) % rows.length];
    const x = focused.getBoundingClientRect().left + focused.offsetWidth / 2;
    // The roster has six cells and the move row five buttons, so the Tera button is the nearest one to the last roster
    // cell. From a roster cell the cursor goes to a move instead: landing on Tera drops a bench Pokémon's preview.
    const above = buttons.filter(el => el.dataset.row === nextRow);
    const moves = focused.dataset.row.startsWith('team-') ? above.filter(el => el.id !== 'tera') : above;
    // A random battle's move row names the roster button of the Pokémon whose moves it shows (data-owner, set in views/move-row.js).
    // From any roster button the cursor goes to that Pokémon's first move, wherever the button sits in its row. For
    // the active Pokémon that is the move the row marks with data-home: the first one that can be chosen, so the one
    // move a Choice item locks it into. Their move row marks the move their Pokémon is locked into the same way. From the move row it goes back to that Pokémon's roster button, whichever
    // move it was on.
    // A doubles battle has its own move row (data-doubles) and keeps the nearest-button rule.
    const owner = scope.querySelector('.moves[data-owner]:not([data-doubles])')?.dataset.owner;
    const firstMove =
      owner && focused.dataset.row.startsWith('team-') && nextRow === 'moves'
        ? moves.find(el => el.dataset.home === 'true') || moves.find(el => /^(preview-)?move-\d+$/.test(el.id))
        : null;
    const ownerButton =
      owner && focused.dataset.row === 'moves' && nextRow.startsWith('team-')
        ? above.find(el => el.id === owner)
        : null;
    target =
      firstMove ||
      ownerButton ||
      (moves.length ? moves : above).sort(
        (a, b) =>
          Math.abs(a.getBoundingClientRect().left + a.offsetWidth / 2 - x) -
          Math.abs(b.getBoundingClientRect().left + b.offsetWidth / 2 - x),
      )[0];
  }
  target?.focus({preventScroll: true});
}
