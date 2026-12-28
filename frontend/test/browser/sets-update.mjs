// The sets data keeps itself up to date from GitHub, and carries on when GitHub cannot be reached.
import {base, fromGitHub, openPage, check, readFile} from './support.mjs';

export default async function () {
  // v1.53.0 (Martin, 2026-12-03): the sets data keeps itself up to date. After the app has opened, the browser asks GitHub whether
  // the sets file is newer than ours. Here it is: their Landorus has gained Surf. The app downloads the sets and the rules they were
  // made from, saves them in the browser, uses them at once, and says which Pokémon's moves changed with the ⚠️ mark.
  const shippedSets = JSON.parse(
    await readFile(new URL('../../public/data/gen9randombattle.json', import.meta.url), 'utf8'),
  );
  const newerSets = structuredClone(shippedSets.pokemon);
  newerSets.Landorus.roles['Fast Attacker'].moves.Surf = 0.5;
  const newerRules = structuredClone(
    JSON.parse(await readFile(new URL('../../src/set-rules.json', import.meta.url), 'utf8')).pokemon,
  );
  newerRules.landorus.sets[0].movepool.push('Surf');
  const githubAsked = [];
  // The app also asks GitHub about the VGC sets data (v1.82.0). Up to the last part of this file that look is answered
  // with "nothing newer", so every check before it is about the random battle sets alone.
  const aboutVgcSets = route => route.request().url().includes('/repos/smogon/damage-calc/');
  const noNewerVgcSets = route =>
    route.fulfill(fromGitHub([{sha: '0'.repeat(40), commit: {committer: {date: '2020-01-01T00:00:00Z'}}}]));
  const hasNewer = route => {
    const url = route.request().url();
    if (aboutVgcSets(route)) return noNewerVgcSets(route);
    githubAsked.push(url);
    if (url.includes('/commits?'))
      return route.fulfill(fromGitHub([{sha: 'a'.repeat(40), commit: {committer: {date: '2030-01-01T00:00:00Z'}}}]));
    if (url.includes('/contents/vendor/pokemon-showdown?ref=' + 'a'.repeat(40)))
      return route.fulfill(fromGitHub({type: 'submodule', sha: 'b'.repeat(40)}));
    return route.abort();
  };
  const updates = await openPage({viewport: {width: 1000, height: 622}}, hasNewer);
  await updates.route('https://raw.githubusercontent.com/**', route => {
    const url = route.request().url();
    githubAsked.push(url);
    return route.fulfill(
      fromGitHub(
        url.includes(`/pkmn/randbats/${'a'.repeat(40)}/`)
          ? newerSets
          : url.includes(`/smogon/pokemon-showdown/${'b'.repeat(40)}/`)
            ? newerRules
            : {},
      ),
    );
  });
  const markOf = opened =>
    opened.evaluate(() => {
      const mark = document.querySelector('#warning-mark');
      return mark.hidden ? '' : mark.textContent;
    });
  const markShows = opened =>
    opened
      .waitForFunction(() => !document.querySelector('#warning-mark').hidden, null, {timeout: 30000})
      .catch(() => {});
  // Every move on the pages of their first Pokémon, Landorus, in the offline preview.
  const landorusMoves = async opened => {
    await opened.keyboard.press('2');
    await opened.locator('#opponent-1').focus();
    await opened.keyboard.press('i');
    await opened.waitForSelector('.role-group');
    const moves = [];
    for (let turned = 0; turned < 3; turned++) {
      moves.push(
        ...(await opened.evaluate(() =>
          [...document.querySelectorAll('.role-group .compact-move[data-move]')].map(move => move.dataset.move),
        )),
      );
      await opened.keyboard.press('ArrowDown');
    }
    await opened.keyboard.press('i');
    await opened.keyboard.press('1');
    return [...new Set(moves)];
  };
  const errorLines = async opened => {
    await opened.keyboard.press('Tab');
    await opened.locator('#admin').click();
    await opened.locator('#errors').click();
    const lines = await opened.evaluate(() =>
      [...document.querySelectorAll('.error-entry')].map(
        entry =>
          `${entry.querySelector('small').textContent.includes('warning') ? 'warning' : 'error'}|${entry.querySelector('p').textContent}`,
      ),
    );
    for (let presses = 0; presses < 3 && (await opened.locator('dialog[open]').count()); presses++)
      await opened.keyboard.press('Escape');
    return lines;
  };
  const savedSets = opened =>
    opened.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem('ps-mve-sets') || 'null');
      return {
        commit: saved?.snapshot?.source?.commit || '',
        rulesFor: saved?.rules?.source?.randbatsCommit || '',
        looked: !!localStorage.getItem('ps-mve-sets-check'),
      };
    });
  await updates.goto(base);
  await updates.waitForSelector('#switch-1');
  await markShows(updates);
  const afterUpdate = {
    mark: await markOf(updates),
    asked: githubAsked.length,
    saved: await savedSets(updates),
    dialog: await updates.locator('dialog[open]').count(),
  };
  check(
    afterUpdate.mark === '⚠️1' &&
      afterUpdate.asked === 4 &&
      afterUpdate.saved.commit === 'a'.repeat(40) &&
      afterUpdate.saved.rulesFor === 'a'.repeat(40) &&
      afterUpdate.saved.looked &&
      afterUpdate.dialog === 0,
    `Newer sets data on GitHub: the app asks once, downloads the sets and their rules, saves both in the browser, opens no view, and shows the ⚠️ mark with the count 1: ${JSON.stringify(afterUpdate)}`,
  );
  const updatedMoves = await landorusMoves(updates);
  check(
    updatedMoves.includes('surf') && updatedMoves.includes('earthpower'),
    `The newer data is in use at once: their Landorus now lists Surf among its moves: ${updatedMoves}`,
  );
  const updatedLines = await errorLines(updates);
  check(
    updatedLines.length === 1 &&
      updatedLines[0] === 'warning|Sets data updated: Landorus added Surf.' &&
      (await markOf(updates)) === '',
    `The Errors view says which Pokémon's moves changed, "Sets data updated: Landorus added Surf." (v1.94.0; "Sets data updated." before), and opening it takes the mark away: ${JSON.stringify(updatedLines)}`,
  );
  // The next page load on the same day: the saved copy is used, GitHub is asked nothing, and nothing is said.
  githubAsked.length = 0;
  await updates.reload();
  await updates.waitForSelector('#switch-1');
  await updates.waitForFunction(() => !!document.querySelector('#opponent-1 .mon-name'));
  const reloadedMoves = await landorusMoves(updates);
  check(
    reloadedMoves.includes('surf') &&
      githubAsked.length === 0 &&
      (await markOf(updates)) === '' &&
      (await errorLines(updates)).length === 0,
    `After a reload the same day, the saved sets data is used without asking GitHub again, and no mark shows: asked ${githubAsked.length} times; ${reloadedMoves}`,
  );
  await updates.close();
  // GitHub cannot be reached: the app carries on with the sets data it has and says so.
  const unreachable = await openPage({viewport: {width: 1000, height: 622}}, route =>
    aboutVgcSets(route) ? noNewerVgcSets(route) : route.abort(),
  );
  await unreachable.goto(base);
  await unreachable.waitForSelector('#switch-1');
  await markShows(unreachable);
  const failedMark = await markOf(unreachable),
    failedSaved = await savedSets(unreachable),
    failedMoves = await landorusMoves(unreachable),
    failedLines = await errorLines(unreachable);
  check(
    failedMark === '⚠️1' &&
      failedLines.length === 1 &&
      failedLines[0] === 'warning|Could not check for a sets data update.' &&
      !failedSaved.commit &&
      !failedSaved.looked,
    `When GitHub cannot be reached the app says "Could not check for a sets data update.", saves nothing, and will look again on the next page load: ${JSON.stringify(failedLines)} ${JSON.stringify(failedSaved)}`,
  );
  check(
    failedMoves.includes('earthpower') && !failedMoves.includes('surf'),
    `It carries on with the sets data shipped with the app: their Landorus lists its moves, without Surf: ${failedMoves}`,
  );
  await unreachable.close();

  // v1.82.0 (Martin, 2026-12-22): the VGC sets data, which the damage calc view's set buttons come from, keeps itself
  // up to date the same way. Here Smogon's sets file on GitHub is newer than the copy shipped with the app: it is
  // downloaded, saved in the browser, and the app says "VGC sets data updated." with the ⚠️ mark.
  const newerFile = `var SETDEX_CHAMPIONS = ${JSON.stringify({
    Sandaconda: {
      'VGC 2030 Reg Z-A Coil Sweeper': {
        level: 50,
        ability: 'Sand Spit',
        item: 'Lum Berry',
        nature: 'Adamant',
        sps: {hp: 2, at: 32, sp: 32},
        moves: ['Coil', 'High Horsepower', 'Rock Slide', 'Protect'],
      },
    },
  })};`;
  const vgcAsked = [];
  const newerVgc = await openPage({viewport: {width: 1000, height: 622}}, route => {
    if (!aboutVgcSets(route))
      return route.fulfill(fromGitHub([{sha: '0'.repeat(40), commit: {committer: {date: '2020-01-01T00:00:00Z'}}}]));
    vgcAsked.push(route.request().url());
    return route.fulfill(fromGitHub([{sha: 'c'.repeat(40), commit: {committer: {date: '2030-01-01T00:00:00Z'}}}]));
  });
  await newerVgc.route('https://raw.githubusercontent.com/**', route => {
    vgcAsked.push(route.request().url());
    return route.fulfill({
      contentType: 'text/plain',
      headers: {'access-control-allow-origin': '*'},
      body: route
        .request()
        .url()
        .includes(`/smogon/damage-calc/${'c'.repeat(40)}/src/js/data/sets/champions.js`)
        ? newerFile
        : '',
    });
  });
  const savedVgc = opened =>
    opened.evaluate(() => {
      const saved = JSON.parse(localStorage.getItem('ps-mve-vgc-sets') || 'null');
      return {
        commit: saved?.source?.commit || '',
        pokemon: Object.keys(saved?.pokemon || {}).join(),
        label: saved?.pokemon?.Sandaconda?.[0]?.label || '',
        looked: !!localStorage.getItem('ps-mve-vgc-sets-check'),
      };
    });
  await newerVgc.goto(base);
  await newerVgc.waitForSelector('#switch-1');
  await markShows(newerVgc);
  const vgcUpdate = {mark: await markOf(newerVgc), asked: vgcAsked.length, saved: await savedVgc(newerVgc)};
  const vgcLines = await errorLines(newerVgc);
  check(
    // v1.94.0: one line for each Pokémon that changed, 20 at the most, and one line that counts the rest. The newer
    // file here has Sandaconda alone, so every other Pokémon of the shipped file is gone.
    vgcUpdate.mark === '⚠️21' &&
      vgcUpdate.asked === 2 &&
      vgcUpdate.saved.commit === 'c'.repeat(40) &&
      vgcUpdate.saved.pokemon === 'Sandaconda' &&
      vgcUpdate.saved.label === 'Coil Sweeper' &&
      vgcUpdate.saved.looked &&
      vgcLines.join(' / ') ===
        'warning|VGC sets data updated: Absol is gone. / warning|VGC sets data updated: Absol-Mega-Z is gone. / warning|VGC sets data updated: Aegislash is gone. / warning|VGC sets data updated: Aegislash-Blade is gone.',
    `A newer VGC sets file on GitHub: the app asks once, downloads the file, saves its sets in the browser, and writes a line for each Pokémon that changed, by name, 20 and one line that counts the rest, with the ⚠️ mark: ${JSON.stringify([vgcUpdate, vgcLines])}`,
  );
  // The next page load on the same day uses the saved copy and asks GitHub nothing about it.
  vgcAsked.length = 0;
  await newerVgc.reload();
  await newerVgc.waitForSelector('#switch-1');
  await newerVgc.waitForFunction(() => !!document.querySelector('#opponent-1 .mon-name'));
  check(
    vgcAsked.length === 0 && (await markOf(newerVgc)) === '' && (await savedVgc(newerVgc)).commit === 'c'.repeat(40),
    `After a reload the same day, the saved VGC sets are kept and GitHub is not asked again: asked ${vgcAsked.length} times`,
  );
  await newerVgc.close();
  // GitHub cannot be reached for the VGC sets: the app carries on with the copy it has and says so.
  const vgcUnreachable = await openPage({viewport: {width: 1000, height: 622}}, route =>
    aboutVgcSets(route)
      ? route.abort()
      : route.fulfill(fromGitHub([{sha: '0'.repeat(40), commit: {committer: {date: '2020-01-01T00:00:00Z'}}}])),
  );
  await vgcUnreachable.goto(base);
  await vgcUnreachable.waitForSelector('#switch-1');
  await markShows(vgcUnreachable);
  const vgcFailedMark = await markOf(vgcUnreachable),
    vgcFailedSaved = await savedVgc(vgcUnreachable),
    vgcFailedLines = await errorLines(vgcUnreachable);
  check(
    vgcFailedMark === '⚠️1' &&
      vgcFailedLines.length === 1 &&
      vgcFailedLines[0] === 'warning|Could not check for a VGC sets data update.' &&
      !vgcFailedSaved.commit &&
      !vgcFailedSaved.looked,
    `When GitHub cannot be reached for the VGC sets the app says "Could not check for a VGC sets data update.", saves nothing, and will look again on the next page load: ${JSON.stringify([vgcFailedLines, vgcFailedSaved])}`,
  );
  await vgcUnreachable.close();
}
