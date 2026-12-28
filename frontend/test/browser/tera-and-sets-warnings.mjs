// A Terastallization changes both side panels; then the warnings about sets data that is out of date
// (the line in the Errors view and the ⚠️ mark over the field).
import {base, engineName, openPage, check, ASSETS_BASE, missingAssetWarning} from './support.mjs';

export default async function () {
  // A Terastallization on either side changes both panels at once (Martin, 2026-11-30), on the simulated server's battle.
  // Their Raichu has used Thunder Wave, Tera Blast and Thunderbolt against your Grumpig (Psychic, Thick Fat).
  const tera = await openPage({viewport: {width: 1000, height: 622}});
  await tera.goto(`${base}/test/cancel.html`);
  await tera.waitForSelector('#switch-1');
  await tera.keyboard.press('Space');
  await tera.locator('#primary').click();
  await tera.waitForFunction(() => document.querySelector('#arena-wrap').dataset.room.includes('12345'));
  await tera.waitForFunction(() => document.querySelector('#test-commands').textContent.includes('/timer on'));
  const teraLines = lines =>
    tera.evaluate(
      lines => window.testSocket.onmessage({data: `>battle-gen9randombattle-12345\n${lines.join('\n')}`}),
      lines,
    );
  // Waits until their panel holds every row in `wanted` (the animations take a few seconds), then returns both panels' rows.
  const teraRows = async wanted => {
    const read = () =>
      Object.fromEntries(
        ['own', 'foe'].map(side => [
          side,
          [...document.querySelectorAll(`#matchup-${side} .move-line`)].map(
            line =>
              `${line.querySelector('.factor').textContent.trim()} ${line.matches('.type-row') ? line.dataset.type : line.querySelector('.status-name').textContent}`,
          ),
        ]),
      );
    await tera
      .waitForFunction(`(${read})().foe.join('|').includes(${JSON.stringify(wanted)})`, null, {timeout: 30000})
      .catch(() => {});
    return tera.evaluate(read);
  };
  await teraLines([
    '|switch|p2a: Raichu|Raichu, L88, M|100/100',
    '|move|p2a: Raichu|Thunder Wave|p1a: Grumpig|[miss]',
    '|move|p2a: Raichu|Tera Blast|p1a: Grumpig|[miss]',
    '|move|p2a: Raichu|Thunderbolt|p1a: Grumpig|[miss]',
    '|turn|17',
  ]);
  const teraBefore = await teraRows('🌀 Thunder Wave');
  // v1.52.0 (Martin, 2026-12-03): it should be easier to tell that their Tera is used up. One string per Tera badge on the Foe row:
  // the Pokémon, the type, whether the badge has the used-up look, then what decides its look and its size.
  const foeTeraBadges = () =>
    tera.evaluate(() =>
      [...document.querySelectorAll('#opponent-roster .roster-tera')].map(badge => {
        const css = getComputedStyle(badge);
        return {
          who: badge.closest('button').querySelector('.mon-name').textContent,
          type: badge.dataset.type,
          spent: badge.dataset.spent,
          line: css.textDecorationLine,
          background: css.backgroundColor,
          color: css.color,
          size: [
            css.fontSize,
            css.fontWeight,
            css.paddingTop,
            css.paddingLeft,
            css.borderTopWidth,
            css.lineHeight,
          ].join(),
        };
      }),
    );
  const badgesOpen = await foeTeraBadges();
  await teraLines(['|-terastallize|p2a: Raichu|Ice']);
  const teraTheirs = await teraRows('.5x Ice');
  const badgesSpent = await foeTeraBadges(),
    badgeOf = (list, who) => list.find(badge => badge.who === who);
  check(
    badgesOpen.length >= 1 &&
      badgesOpen.every(badge => badge.spent === 'false' && badge.line === 'none') &&
      !!badgeOf(badgesOpen, 'Corviknight'),
    `While their side can still Terastallize, no Tera badge on the Foe row is grayed or struck through: ${JSON.stringify(badgesOpen.map(badge => `${badge.who} ${badge.type} ${badge.spent}`))}`,
  );
  check(
    badgeOf(badgesSpent, 'Raichu')?.type === 'Ice' &&
      badgeOf(badgesSpent, 'Raichu').spent === 'false' &&
      badgeOf(badgesSpent, 'Raichu').line === 'none' &&
      badgesSpent.filter(badge => badge.who !== 'Raichu').length >= 1 &&
      badgesSpent
        .filter(badge => badge.who !== 'Raichu')
        .every(
          badge =>
            badge.spent === 'true' &&
            badge.line === 'line-through' &&
            badge.background === 'rgb(227, 230, 234)' &&
            badge.color === 'rgb(123, 135, 148)',
        ),
    `Once their Raichu has Terastallized, its Tera badge keeps its color, and every other Tera badge on the Foe row is gray with its type struck through, like your own used Tera button: ${JSON.stringify(badgesSpent.map(badge => `${badge.who} ${badge.type} ${badge.spent} ${badge.line}`))}`,
  );
  check(
    badgeOf(badgesSpent, 'Corviknight').size === badgeOf(badgesOpen, 'Corviknight').size,
    `A used-up Tera badge keeps its size: ${badgeOf(badgesSpent, 'Corviknight').size}`,
  );
  // Their Pokémon that Terastallized: the Tera row is a box tinted in the type's color with the type's name inside, as on your side.
  const foeUsed = await tera.evaluate(() => {
    const row = document.querySelector('#matchup-foe .matchup-tera'),
      css = getComputedStyle(row),
      probe = document.createElement('span');
    probe.dataset.type = 'Ice';
    probe.style.cssText = 'background:var(--type-tint);border:1px solid var(--type-border)';
    row.parentElement.append(probe);
    const tint = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return {
      state: row.dataset.state,
      text: row.textContent,
      gems: row.querySelectorAll('img.tera-gem').length,
      background: css.backgroundColor,
      tint,
    };
  });
  check(
    foeUsed.state === 'used' &&
      foeUsed.text === 'Ice' &&
      foeUsed.gems === 1 &&
      foeUsed.background !== 'rgba(0, 0, 0, 0)' &&
      foeUsed.background === foeUsed.tint,
    `Their Pokémon that Terastallized has its type's name inside a box in that type's color: ${JSON.stringify(foeUsed)}`,
  );
  await teraLines(['|-terastallize|p1a: Grumpig|Ground']);
  const teraYours = await teraRows('0x Thunder Wave');
  check(
    teraBefore.foe.includes('1x Normal') &&
      teraBefore.foe.includes('1x Electric') &&
      teraBefore.foe.includes('🌀 Thunder Wave') &&
      teraTheirs.foe.includes('.5x Ice') &&
      !teraTheirs.foe.includes('1x Normal'),
    `Once their Pokémon Terastallizes, their Tera Blast row takes the Tera type (Ice, halved by Thick Fat): ${JSON.stringify(teraBefore.foe)} / ${JSON.stringify(teraTheirs.foe)}`,
  );
  check(
    teraYours.foe.includes('0x Electric') &&
      teraYours.foe.includes('0x Thunder Wave') &&
      teraYours.foe.includes('1x Ice'),
    `Once your Pokémon Terastallizes into Ground, their Electric moves and their Thunder Wave read 0x and their Ice move is recalculated: ${JSON.stringify(teraYours.foe)}`,
  );
  await teraLines(['|-terastallize|p2a: Raichu|Dark']);
  await tera
    .waitForFunction(
      () =>
        [...document.querySelectorAll('#matchup-own .type-row')].some(
          line => line.dataset.type === 'Psychic' && line.dataset.factor === '0x',
        ),
      null,
      {timeout: 30000},
    )
    .catch(() => {});
  const teraOwn = await teraRows('0x Thunder Wave');
  check(
    teraOwn.own.includes('0x Psychic') && teraOwn.own.includes('2x Fairy') && teraOwn.own.includes('.5x Ghost'),
    `Once their Pokémon Terastallizes into Dark, your Psychic move reads 0x and your other moves are recalculated: ${JSON.stringify(teraOwn.own)}`,
  );
  // v1.53.0 (Martin, 2026-12-03). A Pokémon that the sets data does not have means Showdown has added it to random battles since.
  // The app carries on and looks for newer sets data at once. Here GitHub has nothing newer, so the app says that it could not update:
  // one line in the Errors view, and a small ⚠️ mark with the number of warnings not looked at yet, the size and look of the 💬 chat mark.
  const fieldPlace = () =>
    tera.evaluate(() => {
      const box = document.querySelector('#arena-wrap').getBoundingClientRect();
      return [box.left, box.top, box.width, box.height].map(Math.round).join();
    });
  const warningMark = () =>
    tera.evaluate(() => {
      const mark = document.querySelector('#warning-mark');
      return mark.hidden ? '' : mark.textContent;
    });
  const fieldBeforeWarning = await fieldPlace();
  // The test battle's Pokémon have made-up levels (Landorus at 76, where the sets data has 75). A level raises no warning.
  check(
    (await warningMark()) === '',
    `No warning mark while every Pokémon of the battle is in the sets data, whatever its level: ${await warningMark()}`,
  );
  await teraLines(['|switch|p2a: Newmon|Newmon, L80|100/100']);
  await tera
    .waitForFunction(
      () => {
        const mark = document.querySelector('#warning-mark');
        return !mark.hidden && mark.textContent === '⚠️1';
      },
      null,
      {timeout: 30000},
    )
    .catch(() => {});
  const markLook = await tera.evaluate(() => {
    const look = el => {
      const css = getComputedStyle(el);
      return [
        css.fontSize,
        css.paddingTop,
        css.paddingLeft,
        css.borderTopWidth,
        css.borderTopColor,
        css.borderTopLeftRadius,
        css.backgroundColor,
      ].join();
    };
    const mark = document.querySelector('#warning-mark'),
      chat = document.querySelector('#chat-unread'),
      chatHidden = chat.hidden;
    chat.hidden = false;
    const box = mark.getBoundingClientRect(),
      chatBox = chat.getBoundingClientRect(),
      field = document.querySelector('#arena-wrap').getBoundingClientRect();
    const result = {
      text: mark.hidden ? '' : mark.textContent,
      sameLook: look(mark) === look(chat),
      sameHeight: Math.abs(box.height - chatBox.height) < 1,
      // v1.61.0 (Martin, 2026-12-07): the ⚠️ mark stands in the 💬 mark's row, at its left, 10px away. Each has a width of
      // its own that does not follow what it holds. Before, the ⚠️ mark stood right above the 💬 mark.
      row: Math.abs(box.top - chatBox.top) < 1 && Math.abs(chatBox.left - box.right - 10) < 1,
      widths: `${Math.round(box.width)},${Math.round(chatBox.width)}`,
      inside: box.left >= field.left && box.right <= field.right && box.top >= field.top && box.bottom <= field.bottom,
      dialog: !!document.querySelector('dialog[open]'),
      foe: [...document.querySelectorAll('#opponent-roster .mon-name')].map(el => el.textContent).includes('Newmon'),
    };
    chat.hidden = chatHidden;
    return result;
  });
  check(
    markLook.text === '⚠️1' && markLook.foe && !markLook.dialog && (await fieldPlace()) === fieldBeforeWarning,
    `A Pokémon that the sets data does not have comes in: the battle carries on, no view opens, the field keeps its place and size, and a ⚠️ mark with the count 1 shows: ${JSON.stringify(markLook)}`,
  );
  check(
    markLook.sameLook && markLook.sameHeight && markLook.row && markLook.widths === '84,104' && markLook.inside,
    `The ⚠️ mark has the look and the height of the 💬 chat mark and stands at its left in the same row, inside the field, each with its own fixed width: ${JSON.stringify(markLook)}`,
  );
  await teraLines(['|switch|p2a: Othermon|Othermon, L99|100/100']);
  await tera
    .waitForFunction(
      () => document.querySelector('#opponent-roster button[data-active="true"] .mon-name')?.textContent === 'Othermon',
      null,
      {timeout: 30000},
    )
    .catch(() => {});
  await tera.waitForTimeout(500);
  check(
    (await warningMark()) === '⚠️1',
    `A second missing Pokémon adds no line: the app looks for newer data once per page load: ${await warningMark()}`,
  );
  await tera.keyboard.press('Tab');
  await tera.locator('#admin').click();
  await tera.locator('#errors').click();
  const warningLines = await tera.evaluate(() =>
    [...document.querySelectorAll('.error-entry')].map(
      entry =>
        `${entry.querySelector('small').textContent.includes('warning') ? 'warning' : 'error'}|${entry.querySelector('p').textContent}`,
    ),
  );
  check(
    warningLines.length === 1 &&
      warningLines[0] === 'warning|Sets data is out of date: Newmon is missing. Could not update.' &&
      (await warningMark()) === '',
    `The Errors view of the Select menu lists the warning as one line, and no error; opening it takes the ⚠️ mark away: ${JSON.stringify(warningLines)}`,
  );
  for (let presses = 0; presses < 3 && (await tera.locator('dialog[open]').count()); presses++)
    await tera.keyboard.press('Escape');
  check(
    (await tera.locator('dialog[open]').count()) === 0 &&
      (await warningMark()) === '' &&
      (await fieldPlace()) === fieldBeforeWarning,
    'After the Errors view closes the mark stays away and the field is where it was',
  );
  // v1.55.0 (Martin, 2026-12-05): sprites come from the assets bucket, and the app has no second place to load one from. The app
  // shows the still sprites of sprites/gen5 (it never loads the size table that the renderer needs for the moving ones). Here the
  // bucket answers for Garchomp's sprites as it answers for a file it does not have. Garchomp comes in: the battle carries on, and
  // one warning line names the file. A second sprite that fails adds no line.
  await tera.route(`${ASSETS_BASE}sprites/**/garchomp*`, route =>
    route.fulfill({status: 403, contentType: 'application/xml', body: '<Error><Code>AccessDenied</Code></Error>'}),
  );
  await tera.route(`${ASSETS_BASE}sprites/**/dragonite*`, route =>
    route.fulfill({status: 403, contentType: 'application/xml', body: '<Error><Code>AccessDenied</Code></Error>'}),
  );
  await teraLines(['|switch|p2a: Garchomp|Garchomp, L77, M|100/100']);
  await tera
    .waitForFunction(
      () => {
        const mark = document.querySelector('#warning-mark');
        return !mark.hidden && mark.textContent === '⚠️1';
      },
      null,
      {timeout: 30000},
    )
    .catch(() => {});
  const missingSprite = await tera.evaluate(() => ({
    mark: document.querySelector('#warning-mark').hidden ? '' : document.querySelector('#warning-mark').textContent,
    dialog: !!document.querySelector('dialog[open]'),
    asked: [...document.querySelectorAll('#arena img')].map(img => img.src).filter(src => src.includes('garchomp')),
  }));
  check(
    missingSprite.mark === '⚠️1' &&
      !missingSprite.dialog &&
      (await fieldPlace()) === fieldBeforeWarning &&
      missingSprite.asked.every(src => src.startsWith(ASSETS_BASE)) &&
      missingSprite.asked.length > 0,
    `A sprite that the bucket does not have: the battle carries on, no view opens, the field keeps its place and size, and the ⚠️ mark shows the count 1: ${JSON.stringify(missingSprite)}`,
  );
  await teraLines(['|switch|p2a: Dragonite|Dragonite, L74, M|100/100']);
  await tera
    .waitForFunction(
      () => [...document.querySelectorAll('#arena img')].some(img => img.src.includes('dragonite')),
      null,
      {timeout: 30000},
    )
    .catch(() => {});
  await tera.waitForTimeout(500);
  check((await warningMark()) === '⚠️1', `A second sprite that does not load adds no line: ${await warningMark()}`);
  await tera.keyboard.press('Tab');
  await tera.locator('#admin').click();
  await tera.locator('#errors').click();
  const spriteLines = await tera.evaluate(() =>
    [...document.querySelectorAll('.error-entry')].map(
      entry =>
        `${entry.querySelector('small').textContent.includes('warning') ? 'warning' : 'error'}|${entry.querySelector('p').textContent}`,
    ),
  );
  check(
    spriteLines.length === 2 &&
      spriteLines[0] === `warning|${missingAssetWarning('sprites/gen5/garchomp.png')}` &&
      spriteLines[1].startsWith('warning|Sets data is out of date') &&
      (await warningMark()) === '',
    `The Errors view names the file that did not load, above the earlier warning, and no error: ${JSON.stringify(spriteLines)}`,
  );
  for (let presses = 0; presses < 3 && (await tera.locator('dialog[open]').count()); presses++)
    await tera.keyboard.press('Escape');
  // v1.56.0 (Martin, 2026-12-05): tunes and cries come from the assets bucket too, and a sound that does not load is
  // shown the way a picture is. Here the bucket answers for Pikachu's cry as it answers for a file it does not have.
  // Pikachu comes in: the battle carries on, and one warning line names the cry. A second cry that fails adds no line.
  // Chromium only: a key press starts the audio there, and without audio the app asks for no cry.
  if (engineName === 'chromium') {
    const denied = route =>
      route.fulfill({
        status: 403,
        contentType: 'application/xml',
        headers: {'access-control-allow-origin': '*'},
        body: '<Error><Code>AccessDenied</Code></Error>',
      });
    const asked = [];
    tera.on('request', request => {
      const cry = request.url().match(/\/audio\/cries\/([a-z0-9-]+)\.mp3/);
      if (cry) asked.push(request.url());
    });
    await tera.route(`${ASSETS_BASE}audio/cries/pikachu.mp3`, denied);
    await tera.route(`${ASSETS_BASE}audio/cries/snorlax.mp3`, denied);
    await teraLines(['|switch|p2a: Pikachu|Pikachu, L92, M|100/100']);
    await tera
      .waitForFunction(
        () => {
          const mark = document.querySelector('#warning-mark');
          return !mark.hidden && mark.textContent === '⚠️1';
        },
        null,
        {timeout: 30000},
      )
      .catch(() => {});
    const missingCry = {
      mark: await warningMark(),
      dialog: (await tera.locator('dialog[open]').count()) > 0,
      asked: asked.filter(address => address.includes('pikachu')),
    };
    check(
      missingCry.mark === '⚠️1' &&
        !missingCry.dialog &&
        (await fieldPlace()) === fieldBeforeWarning &&
        missingCry.asked.length === 1 &&
        missingCry.asked[0] === `${ASSETS_BASE}audio/cries/pikachu.mp3`,
      `A cry that the bucket does not have: the battle carries on, no view opens, the field keeps its place and size, and the ⚠️ mark shows the count 1: ${JSON.stringify(missingCry)}`,
    );
    await teraLines(['|switch|p2a: Snorlax|Snorlax, L82, M|100/100']);
    for (let wait = 0; wait < 100 && !asked.some(address => address.includes('snorlax')); wait++)
      await tera.waitForTimeout(100);
    await tera.waitForTimeout(500);
    check(
      asked.some(address => address.includes('snorlax')) && (await warningMark()) === '⚠️1',
      `A second cry that does not load adds no line: ${await warningMark()}`,
    );
    await tera.keyboard.press('Tab');
    await tera.locator('#admin').click();
    await tera.locator('#errors').click();
    const cryLines = await tera.evaluate(() =>
      [...document.querySelectorAll('.error-entry')].map(
        entry =>
          `${entry.querySelector('small').textContent.includes('warning') ? 'warning' : 'error'}|${entry.querySelector('p').textContent}`,
      ),
    );
    check(
      cryLines.length === 3 &&
        cryLines[0] === `warning|${missingAssetWarning('audio/cries/pikachu.mp3')}` &&
        cryLines[1] === `warning|${missingAssetWarning('sprites/gen5/garchomp.png')}` &&
        (await warningMark()) === '',
      `The Errors view names the cry that did not load, above the picture's line, and no error: ${JSON.stringify(cryLines)}`,
    );
    for (let presses = 0; presses < 3 && (await tera.locator('dialog[open]').count()); presses++)
      await tera.keyboard.press('Escape');
  }
  await tera.close();
  // v1.96.0 (Martin, 2026-12-28: "When their tera has been sued also gray out all their side panels tera icons just
  // like we do on mine"). Their Tera gems and Tera badges went gray when one of theirs Terastallized, and went back to
  // color the moment that Pokémon fainted, because Showdown empties a fainted Pokémon's Tera. Now they stay gray for
  // the rest of the battle, as yours do. Their Raichu Terastallizes and faints, and their Corviknight comes in.
  const faint = await openPage({viewport: {width: 1000, height: 622}});
  await faint.goto(`${base}/test/cancel.html`);
  await faint.waitForSelector('#switch-1');
  await faint.keyboard.press('Space');
  await faint.locator('#primary').click();
  await faint.waitForFunction(() => document.querySelector('#arena-wrap').dataset.room.includes('12345'));
  await faint.waitForFunction(() => document.querySelector('#test-commands').textContent.includes('/timer on'));
  const faintLines = lines =>
    faint.evaluate(
      lines => window.testSocket.onmessage({data: `>battle-gen9randombattle-12345\n${lines.join('\n')}`}),
      lines,
    );
  // Their panel's Tera row: its state, the words in it, and each gem's type with whether it is gray.
  const theirTera = () =>
    faint.evaluate(() => {
      const row = document.querySelector('#matchup-foe .matchup-tera');
      return {
        who: document.querySelector('#matchup-foe .matchup-names > span')?.textContent || '',
        state: row.dataset.state,
        possible: row.dataset.possible === 'true',
        text: row.textContent,
        gems: [...row.querySelectorAll('.tera-gem')].map(
          gem => `${gem.title}:${getComputedStyle(gem).filter.includes('grayscale') ? 'gray' : 'color'}`,
        ),
      };
    });
  const theirBadges = () =>
    faint.evaluate(() =>
      [...document.querySelectorAll('#opponent-roster .roster-tera')]
        .map(badge => `${badge.closest('button').querySelector('.mon-name').textContent} ${badge.dataset.spent}`)
        .sort(),
    );
  const theirButton = name =>
    faint.evaluate(
      name =>
        [...document.querySelectorAll('#opponent-roster button')].find(
          button => button.querySelector('.mon-name')?.textContent === name,
        )?.id || '',
      name,
    );
  const panelIs = (who, state) =>
    faint
      .waitForFunction(
        ([who, state]) =>
          document.querySelector('#matchup-foe .matchup-names > span')?.textContent === who &&
          document.querySelector('#matchup-foe .matchup-tera')?.dataset.state === state,
        [who, state],
        {timeout: 30000},
      )
      .catch(() => {});
  await faintLines(['|switch|p2a: Raichu|Raichu, L88, M|100/100', '|turn|17', '|-terastallize|p2a: Raichu|Ice']);
  await panelIs('Raichu', 'used');
  const whileAlive = await theirTera();
  await faintLines(['|faint|p2a: Raichu', '|switch|p2a: Corviknight|Corviknight, L80, M|100/100', '|turn|18']);
  await panelIs('Corviknight', 'spent');
  const afterFaint = await theirTera(),
    badgesAfterFaint = await theirBadges();
  check(
    whileAlive.state === 'used' &&
      whileAlive.gems.join() === 'Ice:color' &&
      afterFaint.who === 'Corviknight' &&
      afterFaint.state === 'spent' &&
      afterFaint.gems.length >= 1 &&
      afterFaint.gems.every(gem => gem.endsWith(':gray')),
    `Once their Raichu has Terastallized and fainted, the Tera gem in their Corviknight's side panel stays gray: ${JSON.stringify(whileAlive)} / ${JSON.stringify(afterFaint)}`,
  );
  check(
    badgesAfterFaint.length >= 2 &&
      badgesAfterFaint.includes('Raichu true') &&
      badgesAfterFaint.every(badge => badge.endsWith(' true')),
    `Once their Raichu has Terastallized and fainted, every Tera badge on the Foe row stays gray, the fainted Raichu's too: ${JSON.stringify(badgesAfterFaint)}`,
  );
  // Each of their other Pokémon's panels: the fainted Raichu's gem is gray with no type's name, as your own fainted
  // Pokémon's is, and a Pokémon whose Tera type is not known has every possible gem gray.
  await faint.keyboard.press('2');
  const others = [];
  for (const name of ['Raichu', 'Landorus', 'Rotom-Wash']) {
    await faint.locator(`#${await theirButton(name)}`).focus();
    await panelIs(name, 'spent');
    others.push(await theirTera());
  }
  check(
    others.map(panel => panel.who).join() === 'Raichu,Landorus,Rotom-Wash' &&
      others.every(
        panel => panel.state === 'spent' && panel.text === '' && panel.gems.every(gem => gem.endsWith(':gray')),
      ) &&
      others[0].gems.join() === 'Ice:gray' &&
      others.some(panel => panel.possible && panel.gems.length > 1),
    `With their Tera used up, every Tera gem in their side panel is gray whichever of their Pokémon the panel is about: the fainted one that Terastallized, and one whose Tera type is not known: ${JSON.stringify(others)}`,
  );
  await faint.close();
}
