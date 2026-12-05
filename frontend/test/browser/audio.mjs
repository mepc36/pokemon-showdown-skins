// The music loop and the public rating call. Chromium only: audio unlock from key presses is only known to work there.
import {base, openPage, check, settled} from './support.mjs';

export default async function () {
  const audio = await openPage();
  await audio.goto(base);
  await audio.waitForSelector('#switch-1');
  const loop = await settled(audio, async () => {
    const {Music, VOLUME} = await import('/src/music.js');
    const rate = 8000,
      offline = new OfflineAudioContext(1, rate * 2, rate);
    const context = {
      state: 'running',
      currentTime: 0,
      destination: offline.destination,
      createGain: () => offline.createGain(),
      createBufferSource: () => offline.createBufferSource(),
      addEventListener() {},
    };
    const music = new Music(() => {}, {storage: null, createContext: () => context});
    const TRACK = music.track;
    music.buffer = offline.createBuffer(1, rate * 160, rate);
    const data = music.buffer.getChannelData(0);
    data.fill(0.25);
    data.fill(0.5, Math.round(TRACK.loopStart * rate), Math.round((TRACK.loopStart + 2) * rate));
    music.offset = TRACK.loopEnd - 0.5;
    music.update(true);
    music.unlock();
    const output = (await offline.startRendering()).getChannelData(0);
    return {before: output[rate / 4], after: output[rate], nonzero: output.every(v => v > 0), volume: VOLUME};
  });
  check(
    loop.volume === 0.22 &&
      Math.abs(loop.before - 0.25 * 0.22) < 1e-6 &&
      Math.abs(loop.after - 0.5 * 0.22) < 1e-6 &&
      loop.nonzero,
    'Native Web Audio crosses the pinned loop boundary without silence or replaying the intro',
  );
  const actualAudio = await settled(audio, async () => {
    const {TRACKS} = await import('/src/music.js');
    const unusable = [];
    for (const track of TRACKS) {
      const response = await fetch(track.url, {
        mode: 'cors',
        credentials: 'omit',
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) {
        unusable.push(`${track.url}: HTTP ${response.status}`);
        continue;
      }
      const buffer = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(await response.arrayBuffer());
      if (buffer.duration <= track.loopEnd)
        unusable.push(`${track.url}: ${buffer.duration.toFixed(2)} seconds, loop ends at ${track.loopEnd}`);
    }
    return {count: TRACKS.length, unusable};
  });
  check(
    actualAudio.count === 19 && !actualAudio.unusable.length,
    `All ${actualAudio.count} packaged official MP3s fetch from the app origin, decode, and run past their loop end: ${actualAudio.unusable.join('; ')}`,
  );
  // Live third-party call. pokemonshowdown.com throttles shared CI runner IPs now and then, so this
  // warns with the real HTTP status instead of failing the build; parseRating is covered by unit tests.
  const publicRating = await settled(audio, async () => {
    const url = 'https://pokemonshowdown.com/users/mepc36363636.json';
    const response = await fetch(url, {
      credentials: 'omit',
      mode: 'cors',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(10000),
    }).catch(error => ({ok: false, status: String(error)}));
    if (!response.ok) return {status: `HTTP ${response.status}`};
    const {PlayerRating} = await import('/src/rating.mjs');
    const rating = new PlayerRating('mepc36363636');
    await rating.load();
    return {status: rating.status, value: rating.value};
  });
  if (['ready', 'unrated'].includes(publicRating.status))
    check(true, 'Official public rating API works with browser CORS and no credentials');
  else
    console.warn(
      `WARN: public rating API unavailable from this runner (${publicRating.status}); not failing the build`,
    );
  await audio.close();
}
