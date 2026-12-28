// The choices made in the Options view of the Select menu, kept in local storage under one key so they last across
// tabs being closed and opened. A choice that was never made, or a value that cannot be read, falls back to its default.
const KEY = 'ps-mve-options';
// hideFoeChat: hide what the other player writes in the chat. Off by default, so chat shows.
// damageCalc: ZR and the key D open the damage calc. On by default; a player who wants a harder game turns it off
//   (v1.94.0; Martin, 2026-12-27: "LEave it enabled by default. But maybe someone wants to turn it off in order to
//   challenge themselves").
export const DEFAULT_OPTIONS = {hideFoeChat: false, damageCalc: true};

export function readOptions(storage) {
  let saved = null;
  try {
    saved = JSON.parse(storage.getItem(KEY));
  } catch {}
  const options = {...DEFAULT_OPTIONS};
  for (const name of Object.keys(DEFAULT_OPTIONS))
    if (typeof saved?.[name] === typeof DEFAULT_OPTIONS[name]) options[name] = saved[name];
  return options;
}

export function writeOption(storage, name, value) {
  if (!(name in DEFAULT_OPTIONS) || typeof value !== typeof DEFAULT_OPTIONS[name])
    throw new Error(`Unknown option: ${name}`);
  const options = {...readOptions(storage), [name]: value};
  storage.setItem(KEY, JSON.stringify(options));
  return options;
}
