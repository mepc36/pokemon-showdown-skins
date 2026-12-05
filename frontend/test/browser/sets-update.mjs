// The sets data keeps itself up to date from GitHub, and carries on when GitHub cannot be reached.
import {base, fromGitHub, openPage, check, readFile} from './support.mjs';

export default async function () {
  // v1.53.0 (Martin, 2026-12-03): the sets data keeps itself up to date. After the app has opened, the browser asks GitHub whether
  // the sets file is newer than ours. Here it is: their Landorus has gained Surf. The app downloads the sets and the rules they were
  // made from, saves them in the browser, uses them at once, and says "Sets data updated." with the ⚠️ mark.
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
  const hasNewer = route => {
    const url = route.request().url();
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
    updatedLines.length === 1 && updatedLines[0] === 'warning|Sets data updated.' && (await markOf(updates)) === '',
    `The Errors view says "Sets data updated.", and opening it takes the mark away: ${JSON.stringify(updatedLines)}`,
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
  const unreachable = await openPage({viewport: {width: 1000, height: 622}}, route => route.abort());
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
}
