// Their move row: it slides past four moves, and it fills in once the sets data has loaded.
import {base, openPage, check, flip} from './support.mjs';

export default async function () {
  // Their move row slides (v1.49.0). The demo's Corviknight has an identified role with five moves and one possible Tera type.
  const slide = await openPage({viewport: {width: 1000, height: 622}});
  await slide.goto(base);
  await slide.waitForSelector('#switch-1');
  await flip(slide);
  await slide.locator('#opponent-2').focus();
  await slide.waitForFunction(
    () => document.querySelectorAll('#choices .moves .move-preview:not(.unknown-move)').length === 4,
  );
  // ✅ marks a move we know they have, seen or not; ❓ marks a possible one. Every Bulky Support set has Brave Bird and Roost.
  const marksKnown = await slide.evaluate(() => ({
    row: [...document.querySelectorAll('#choices .moves .move-preview')].map(
      button =>
        `${button.querySelector('strong').textContent}${getComputedStyle(button.querySelector('strong'), '::after').content.replace(/["\s]/g, '')}`,
    ),
    panel: [...document.querySelectorAll('#matchup-foe .type-row')]
      .map(line => `${line.dataset.type}${line.querySelector('.row-cues').textContent}`)
      .sort(),
  }));
  check(
    marksKnown.row.join() === 'Brave Bird✅,Roost✅,Body Press❓,Defog❓' &&
      marksKnown.panel.join() === 'Bug❓,Fighting❓,Flying✅',
    `Moves every remaining set has carry ✅ without having been seen and come first; possible moves carry ❓, in their move row and in their side panel: ${JSON.stringify(marksKnown)}`,
  );
  // Before the role is known, their move row lists every move the remaining sets allow: the seen move first, then the possible ones with ❓.
  await slide.locator('#opponent-3').focus();
  await slide.waitForFunction(
    () =>
      document.querySelector('#choices .moves').dataset.owner === 'opponent-3' &&
      document.querySelectorAll('#choices .moves .move-preview').length === 4,
  );
  const unknownRole = await slide.evaluate(() => {
    const buttons = [...document.querySelectorAll('#choices .moves .move-preview')];
    return {
      role: document.querySelector('#matchup-foe .matchup-role').textContent,
      roleColor: getComputedStyle(document.querySelector('#matchup-foe .matchup-role')).color,
      blanks: buttons.filter(button => button.classList.contains('unknown-move')).length,
      first: `${buttons[0].querySelector('strong')?.textContent}|${buttons[0].dataset.seen || ''}`,
      possible: buttons.filter(button => button.dataset.candidate === 'true').length,
      after: buttons[3].querySelector('.more-mark[data-side=after]')?.textContent || '',
    };
  });
  check(
    unknownRole.roleColor === 'rgb(39, 48, 59)',
    `A role that is not identified keeps the side panel's own color: ${unknownRole.role} ${unknownRole.roleColor}`,
  );
  check(
    unknownRole.role.includes('Role Unknown') &&
      unknownRole.blanks === 0 &&
      unknownRole.first === 'Hydro Pump|true' &&
      unknownRole.possible >= 1 &&
      /^\+\d+▶$/.test(unknownRole.after),
    `Before their role is known, their move row lists the moves the remaining sets allow instead of blank slots: ${JSON.stringify(unknownRole)}`,
  );
  await slide.locator('#opponent-2').focus();
  await slide.waitForFunction(() => document.querySelector('#choices .moves').dataset.owner === 'opponent-2');
  const slideState = () =>
    slide.evaluate(() => {
      const buttons = [...document.querySelectorAll('#choices .moves .move-preview')];
      return {
        focus: document.activeElement.id,
        names: buttons.map(button => button.querySelector('strong')?.textContent || '—'),
        before: buttons[0].querySelector('.more-mark[data-side=before]')?.textContent || '',
        after: buttons[3].querySelector('.more-mark[data-side=after]')?.textContent || '',
        marks: document.querySelectorAll('#choices .moves .more-mark').length,
        boxes: buttons
          .map(button => {
            const box = button.getBoundingClientRect();
            return [box.left, box.top, box.width, box.height].map(Math.round).join(',');
          })
          .join('|'),
        inside: [...document.querySelectorAll('#choices .moves .more-mark')].every(mark => {
          const box = mark.getBoundingClientRect(),
            outer = mark.closest('button').getBoundingClientRect();
          return box.left >= outer.left && box.right <= outer.right && box.bottom <= outer.bottom;
        }),
      };
    });
  const foeTeraKnown = await slide.evaluate(() => {
    const row = document.querySelector('#matchup-foe .matchup-tera');
    return {
      text: row.textContent,
      type: row.dataset.type,
      gems: row.querySelectorAll('img.tera-gem').length,
      state: row.dataset.state,
    };
  });
  check(
    foeTeraKnown.text === '' && foeTeraKnown.type === 'Dragon' && foeTeraKnown.gems === 1,
    `A Tera type known because their sets allow only one is its gem alone, with no name and no ✅: ${JSON.stringify(foeTeraKnown)}`,
  );
  const press = async keys => {
    for (const key of keys) await slide.keyboard.press(key);
    return slideState();
  };
  const slideStart = await press(['ArrowUp', 'ArrowRight', 'ArrowRight', 'ArrowRight']);
  check(
    slideStart.focus === 'preview-move-4' &&
      slideStart.names.join() === 'Brave Bird,Roost,Body Press,Defog' &&
      slideStart.before === '' &&
      slideStart.after === '+1▶' &&
      slideStart.marks === 1 &&
      slideStart.inside,
    `Their move row shows four moves, and the fourth button counts the move hidden to its right: ${JSON.stringify(slideStart)}`,
  );
  const slid = await press(['ArrowRight']);
  check(
    slid.focus === 'preview-move-4' &&
      slid.names.join() === 'Roost,Body Press,Defog,U-turn' &&
      slid.before === '◀1' &&
      slid.after === '' &&
      slid.boxes === slideStart.boxes &&
      slid.inside,
    `Right on the fourth button slides their row one move, the cursor stays on the fourth button, the first button counts the move hidden to its left, and no button moves or changes size: ${JSON.stringify(slid)}`,
  );
  await slide.keyboard.press('i');
  await slide.waitForSelector('dialog[open]');
  const slidInfo = await slide.locator('#modal-title').innerText();
  await slide.keyboard.press('i');
  await slide.waitForFunction(() => !document.querySelector('dialog[open]'));
  const afterInfo = await slideState();
  check(
    slidInfo.includes('U-turn') && afterInfo.names.join() === slid.names.join() && afterInfo.focus === 'preview-move-4',
    `The move page opens for the move the row slid to, and the row stays where it was after the page closes: ${slidInfo.split('\n')[0]} / ${JSON.stringify(afterInfo.names)}`,
  );
  // At either end the cursor stops: right at their last move and left at their first move do nothing.
  const stopRight = await press(['ArrowRight']);
  check(
    stopRight.focus === 'preview-move-4' && stopRight.names.join() === slid.names.join(),
    `Right at their last move does nothing: ${JSON.stringify(stopRight)}`,
  );
  const atFirst = await press(['ArrowLeft', 'ArrowLeft', 'ArrowLeft']);
  const slidBack = await press(['ArrowLeft']);
  const stopLeft = await press(['ArrowLeft']);
  check(
    atFirst.focus === 'preview-move-1' &&
      atFirst.names.join() === slid.names.join() &&
      slidBack.focus === 'preview-move-1' &&
      slidBack.names.join() === slideStart.names.join() &&
      stopLeft.focus === 'preview-move-1' &&
      stopLeft.names.join() === slideStart.names.join(),
    `Left on the first button slides their row back, and left at their first move does nothing: ${JSON.stringify(slidBack.names)} / ${JSON.stringify(stopLeft)}`,
  );
  const slidAgain = await press(['ArrowRight', 'ArrowRight', 'ArrowRight', 'ArrowRight']);
  const left = await press(['ArrowDown', 'ArrowUp']);
  check(
    slidAgain.names.join() === slid.names.join() &&
      left.focus === 'preview-move-1' &&
      left.names.join() === slideStart.names.join(),
    `Their row returns to its first four moves once the cursor leaves it: ${JSON.stringify(left)}`,
  );
  await slide.close();

  // Their move row lists moves from the sets data. When the cursor is on their Pokémon before that data has loaded, the row
  // fills in as soon as it has, without the cursor moving.
  const late = await openPage({viewport: {width: 1000, height: 622}});
  await late.route('**/data/gen9randombattle.json', async route => {
    await new Promise(resolve => setTimeout(resolve, 2500));
    await route.continue();
  });
  await late.goto(base);
  await late.waitForSelector('#switch-1');
  await flip(late);
  await late.locator('#opponent-2').focus();
  const lateRow = () =>
    late.evaluate(
      () =>
        `${document.querySelectorAll('#choices .moves .move-preview:not(.unknown-move)').length} on ${document.activeElement.id}`,
    );
  const lateBefore = await lateRow();
  await late
    .waitForFunction(
      () => document.querySelectorAll('#choices .moves .move-preview:not(.unknown-move)').length === 4,
      null,
      {timeout: 15000},
    )
    .catch(() => {});
  check(
    lateBefore === '0 on opponent-2' && (await lateRow()) === '4 on opponent-2',
    `Their move row fills in once the sets data has loaded, with the cursor still on their Pokémon: ${lateBefore} / ${await lateRow()}`,
  );
  await late.close();
  // Their Pokémon locked into one move by its Choice item (v1.59.0; Martin, 2026-12-07). The battle shows their Landorus
  // holding a Choice Scarf. Until it moves nothing is grayed. Once it has used Sludge Wave, its other moves are grayed
  // in their move row and in their side panel, the cursor still reaches them, and Y still opens their pages. When it
  // leaves the field nothing is grayed any more. Nothing changes its size or its place.
  const choice = await openPage({viewport: {width: 1000, height: 622}});
  await choice.goto(`${base}/test/cancel.html`);
  await choice.waitForSelector('#switch-1');
  await choice.keyboard.press('Space');
  await choice.locator('#primary').click();
  await choice.waitForFunction(() => document.querySelector('#arena-wrap').dataset.room.includes('12345'));
  await choice.waitForFunction(() => document.querySelector('#test-commands').textContent.includes('/timer on'));
  const serverSays = text =>
    choice.evaluate(data => window.testSocket.onmessage({data: `>battle-gen9randombattle-12345\n${data}`}), text);
  const lockLook = () =>
    choice.evaluate(() => {
      const box = el => {
        const rect = el.getBoundingClientRect();
        return [rect.left, rect.top, rect.width, rect.height].map(Math.round).join(',');
      };
      const buttons = [...document.querySelectorAll('#choices .moves .move-preview:not(.unknown-move)')],
        lines = [...document.querySelectorAll('#matchup-foe .move-line')];
      return {
        owner: document.querySelector('#choices .moves').dataset.owner,
        row: buttons.map(
          button => `${button.querySelector('strong').textContent}${button.dataset.out === 'true' ? ':out' : ''}`,
        ),
        panel: lines.map(
          line =>
            `${line.dataset.type || line.querySelector('.status-name').textContent}${line.dataset.out === 'true' ? ':out' : ''}`,
        ),
        grays: [...new Set(buttons.map(button => getComputedStyle(button).backgroundColor))],
        fades: [...new Set(lines.map(line => getComputedStyle(line).opacity))],
        places: [...buttons, ...lines].map(box).join(' '),
      };
    });
  // Their Landorus has shown two moves, Earth Power first: Sludge Wave, the move it gets locked into, is the second button.
  await serverSays(
    '|move|p2a: Landorus|Sludge Wave|p1a: Grumpig\n|switch|p2a: Rotom|Rotom-Wash, L80|34/100 par\n|switch|p2a: Landorus|Landorus, L76, M|31/100\n|-item|p2a: Landorus|Choice Scarf',
  );
  await flip(choice);
  await choice.waitForFunction(
    () => document.querySelectorAll('#choices .moves .move-preview:not(.unknown-move)').length === 4,
  );
  await choice.waitForSelector('#matchup-foe .matchup-item[aria-label="Item: Choice Scarf"]');
  const free = await lockLook();
  await serverSays('|move|p2a: Landorus|Sludge Wave|p1a: Grumpig\n|turn|17');
  await choice.waitForFunction(() => document.querySelector('#matchup-foe .move-line[data-out="true"]'));
  const lockedIn = await lockLook();
  // The cursor is on their Landorus. Up goes to the move it is locked into, the second button, not to its first
  // move. Right goes to a grayed one, and I opens that move's page.
  await choice.keyboard.press('ArrowUp');
  const onLocked = await choice.evaluate(() => document.activeElement.id);
  await choice.keyboard.press('ArrowRight');
  const onGrayed = await choice.evaluate(() => ({
    id: document.activeElement.id,
    out: document.activeElement.dataset.out,
    name: document.activeElement.querySelector('strong')?.textContent,
  }));
  await choice.keyboard.press('i');
  const grayedPage = await choice.locator('#modal-title').innerText();
  await choice.keyboard.press('i');
  await serverSays('|switch|p2a: Rotom|Rotom-Wash, L80|34/100 par\n|turn|18');
  await choice.waitForFunction(() => !document.querySelector('[data-out="true"]'));
  await choice.locator(`#${lockedIn.owner}`).focus();
  await choice.waitForFunction(
    owner => document.querySelector('#choices .moves').dataset.owner === owner,
    lockedIn.owner,
  );
  const benched = await lockLook();
  check(
    free.row.length === 4 &&
      free.row.slice(0, 2).join() === 'Earth Power,Sludge Wave' &&
      !free.row.join().includes(':out') &&
      !free.panel.join().includes(':out') &&
      lockedIn.row.join() === free.row.map((name, at) => (at === 1 ? name : `${name}:out`)).join() &&
      lockedIn.panel.join() === free.panel.map(name => (name === 'Poison' ? name : `${name}:out`)).join() &&
      lockedIn.places === free.places &&
      lockedIn.grays.includes('rgb(211, 216, 221)') &&
      [...lockedIn.fades].sort().join() === '0.45,1' &&
      free.fades.join() === '1' &&
      onLocked === 'preview-move-2' &&
      onGrayed.id === 'preview-move-3' &&
      onGrayed.out === 'true' &&
      grayedPage === onGrayed.name &&
      !benched.row.join().includes(':out') &&
      !benched.panel.join().includes(':out'),
    `Their Pokémon locked into Sludge Wave by a Choice Scarf has its other moves grayed in their move row and their side panel, in the same places; up from their roster button lands on the locked move, and the cursor reaches a grayed move and opens its page; nothing is grayed before it moves or after it leaves: ${JSON.stringify({free, lockedIn, onLocked, onGrayed, grayedPage, benched})}`,
  );
  await choice.close();
}
