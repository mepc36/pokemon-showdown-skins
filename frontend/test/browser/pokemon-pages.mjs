// Every Pokémon of the real sets data on an opponent's page, and every move of the game on a move page.
import {base, engineName, openPage, check, settled, flip} from './support.mjs';

export default async function () {
  // Render every real candidate role at the smallest supported landscape size.
  const pools = await openPage({viewport: {width: 1024, height: 540}, hasTouch: true, isMobile: true});
  await pools.goto(base);
  await pools.waitForSelector('#switch-1');
  await flip(pools);
  await pools.locator('#opponent-1').focus();
  await pools.keyboard.press('i');
  await pools.waitForSelector('.overview-layout');
  // v1.54.0 (Martin, 2026-12-04 and 2026-12-05): every Pokémon in the snapshot, built as the app builds its page before any move is seen
  // (the state with the most moves), at the short test screen and at his iPad Chrome size. Both move sections are on the one page with
  // the facts and the stats, so the ability page is always page 2. The moves stand in four columns that sit in the middle of the page
  // as a block; every row fills from the left column, a row of one move too; no name is cut; no box carries ✅ or ❓; a section with no
  // move reads "None" in the middle.
  // v1.57.0 and v1.58.0 (Martin, 2026-12-05): each page is then fitted the way the app fits it (fitFoePage), and everything above
  // must still hold. The page takes the roomiest sizes at which it fits (tight 0 is roomy, 1 is the small page of v1.54.0), and room
  // that is left enlarges it, never past 1.5 times. Mew's page is the tightest of all, Snorlax's is far roomier, and on the iPad's
  // screen size most pages are in the roomy half.
  for (const viewport of [
    {width: 1024, height: 540},
    {width: 1000, height: 622},
  ]) {
    await pools.setViewportSize(viewport);
    const coverage = await settled(pools, async () => {
      const {rolePages, fitFoePage, FOE_PAGE_LIMIT} = await import('/src/info-components.mjs');
      const {narrowSets, certainMoves} = await import('/src/possible-sets.mjs');
      const snapshot = await fetch('/data/gen9randombattle.json').then(r => r.json());
      const el = document.querySelector('#info-content'),
        stats = el.querySelector('.stats-layout').outerHTML;
      const failures = [],
        fitted = {};
      let count = 0,
        most = 0,
        none = 0,
        lone = 0,
        roomy = 0,
        tightest = 0;
      for (const [name, pokemon] of Object.entries(snapshot.pokemon)) {
        const inference = narrowSets(snapshot, name, pokemon.level);
        const pages = rolePages({snapshot}, name, pokemon.level, stats, inference, {
          certain: certainMoves(snapshot, inference),
        });
        el.innerHTML = pages[0].content;
        count++;
        const {tight, size} = fitFoePage(el);
        fitted[name] = {tight, size};
        if (tight <= 0.5) roomy++;
        tightest = Math.max(tightest, tight);
        const page = el.getBoundingClientRect(),
          groups = [...el.querySelectorAll('.role-group')];
        const problems = [];
        if (pages.length !== 1) problems.push(`${pages.length} pages`);
        if (
          !(size >= 1 && size <= FOE_PAGE_LIMIT) ||
          !(tight >= 0 && tight <= 1) ||
          (Number(el.querySelector('.overview-layout').style.zoom) || 1) !== size
        )
          problems.push(`tight ${tight}, enlarged ${size} times`);
        if (
          groups.map(group => group.dataset.section).join() !== 'always,could' ||
          groups.some(group => !group.firstElementChild.matches('.role-heading'))
        )
          problems.push('both headings');
        if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)
          problems.push(`runs over by ${el.scrollHeight - el.clientHeight}px`);
        let columns = null;
        for (const group of groups) {
          const boxes = [...group.querySelectorAll('.compact-move')].map(box => box.getBoundingClientRect()),
            empty = group.querySelector('.no-moves');
          most = Math.max(most, boxes.length);
          if (!boxes.length) {
            none++;
            const word = empty?.getBoundingClientRect();
            if (
              !empty ||
              empty.textContent !== 'None' ||
              Math.abs(word.left + word.width / 2 - (page.left + page.width / 2)) > 1 ||
              getComputedStyle(empty).justifyContent !== 'center'
            )
              problems.push(`${group.dataset.section}: None in the middle`);
            continue;
          }
          if (empty) problems.push(`${group.dataset.section}: None beside moves`);
          if (boxes.length < 4) lone++;
          // The four columns, read from this page's fullest list, or from the list's own grid when no list has four moves.
          const lefts = getComputedStyle(group.querySelector('.compact-moves')).gridTemplateColumns.split(' ');
          if (lefts.length !== 4) problems.push(`${group.dataset.section}: ${lefts.length} columns`);
          // The boxes are measured as they show, enlarged; the gap is read from the list's own rule, so it is enlarged here.
          const width = boxes[0].width,
            gap = parseFloat(getComputedStyle(group.querySelector('.compact-moves')).columnGap) * size,
            first = page.left + (page.width - 4 * width - 3 * gap) / 2;
          columns ??= first;
          if (Math.abs(first - columns) > 1) problems.push(`${group.dataset.section}: columns moved`);
          boxes.forEach((box, at) => {
            if (Math.abs(box.left - (first + (at % 4) * (width + gap))) > 1 || Math.abs(box.width - width) > 1)
              problems.push(`${group.dataset.section}: box ${at + 1} out of its column`);
          });
          if (gap < 20 * size || width > 210 * size + 1)
            problems.push(`${group.dataset.section}: ${width}px boxes, ${gap}px apart`);
          for (const move of group.querySelectorAll('.move-name')) {
            if (move.scrollWidth > move.clientWidth + 1) problems.push(`${move.textContent} is cut`);
          }
          if (
            [...group.querySelectorAll('.compact-move strong')].some(
              move => !['none', 'normal', '""'].includes(getComputedStyle(move, '::after').content),
            )
          )
            problems.push(`${group.dataset.section}: a mark in a box`);
        }
        if (problems.length) failures.push(`${name}: ${[...new Set(problems)].join(', ')}`);
      }
      return {
        count,
        most,
        none,
        lone,
        failures,
        roomy,
        tightest,
        limit: FOE_PAGE_LIMIT,
        mew: fitted.Mew,
        snorlax: fitted.Snorlax,
      };
    });
    check(
      !coverage.failures.length &&
        coverage.count > 500 &&
        coverage.most === 20 &&
        coverage.none > 0 &&
        coverage.lone > 0 &&
        coverage.limit === 1.5 &&
        coverage.mew.tight === coverage.tightest &&
        coverage.mew.tight >= 0.8 &&
        coverage.snorlax.tight <= coverage.mew.tight - 0.5 &&
        (viewport.height < 600 || coverage.roomy > coverage.count / 2),
      `All ${coverage.count} Pokémon show facts, stats and both move sections on one page at ${viewport.width}×${viewport.height}: four columns in the middle of the page, every row filled from the left, no name cut, no mark in a box, and "None" under an empty heading (most moves in a section: ${coverage.most}; sections reading None: ${coverage.none}; sections with fewer than four moves: ${coverage.lone}). Each page takes the roomiest sizes at which it fits and is then enlarged, never past ${coverage.limit} times: Mew's is the tightest (${JSON.stringify(coverage.mew)}), Snorlax's is ${JSON.stringify(coverage.snorlax)}, and ${coverage.roomy} pages are in the roomy half: ${coverage.failures.slice(0, 10).join(' | ')}`,
    );
  }
  await pools.setViewportSize({width: 1024, height: 540});
  await settled(pools, async () => {
    const {rolePages} = await import('/src/info-components.mjs');
    const snapshot = await fetch('/data/gen9randombattle.json').then(r => r.json());
    document.querySelector('#info-content').innerHTML = rolePages(
      {snapshot},
      'Mew',
      snapshot.pokemon.Mew.level,
      document.querySelector('#info-content .stats-layout').outerHTML,
    )[0].content;
  });
  await pools.screenshot({path: `test-results/${engineName}-largest-pool.png`});
  // Every move in the game, in a real move page, at the short test screen and at Martin's iPad Chrome size.
  await pools.keyboard.press('i');
  await flip(pools);
  for (const viewport of [
    {width: 1024, height: 540},
    {width: 1000, height: 622},
  ]) {
    await pools.setViewportSize(viewport);
    await pools.locator('#move-1').focus();
    await pools.keyboard.press('i');
    await pools.waitForSelector('dialog[data-view=move] .move-detail-layout');
    const onePage = await settled(pools, async () => {
      const {movePages, fitMoveDescription} = await import('/src/info-components.mjs');
      const {moveInformation} = await import('/src/information.mjs');
      const {Dex} = await import('/node_modules/@pkmn/dex/build/index.mjs');
      const el = document.querySelector('#info-content'),
        chrome = document.querySelectorAll('[data-info-tab], #prev-info-page, .inspection-note').length;
      const opened = el.scrollHeight <= el.clientHeight;
      const overflowing = [];
      let count = 0,
        smallest = Infinity,
        pages = 0;
      for (const move of Dex.moves.all()) {
        const information = moveInformation(move.id),
          cards = movePages(information);
        count++;
        pages = Math.max(pages, cards.length);
        el.innerHTML = cards[0].content;
        fitMoveDescription(el);
        if (el.scrollHeight > el.clientHeight || !el.textContent.includes(information.description))
          overflowing.push(move.name);
        smallest = Math.min(smallest, parseFloat(getComputedStyle(el.querySelector('.move-description')).fontSize));
      }
      return {count, pages, chrome, opened, overflowing, smallest};
    });
    check(
      onePage.opened && onePage.chrome === 0 && onePage.pages === 1 && !onePage.overflowing.length,
      `All ${onePage.count} moves show their whole description on one page at ${viewport.width}×${viewport.height}, with no tabs, paging or footnote (smallest text ${onePage.smallest}px): ${onePage.overflowing.slice(0, 10)}`,
    );
    await pools.keyboard.press('i');
  }
  await pools.close();
}
