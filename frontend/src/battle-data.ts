import $ from 'jquery';
import {Dex} from '@pkmn/dex';
import {DefaultText} from '../vendor/text/default';
import {MovesText} from '../vendor/text/moves';
import {AbilitiesText} from '../vendor/text/abilities';
import {ItemsText} from '../vendor/text/items';
import {PokedexText} from '../vendor/text/pokedex';
import {TagsText} from '../vendor/text/tags';
import * as Names from '../vendor/text/names';
import standIns from './sprite-stand-ins.json';

// Pokémon whose only picture on Showdown's server is a stand-in (v1.60.0; Martin, 2026-12-07: his opponent's Mega
// Staraptor showed no picture, and the Errors view said sprites/gen5/staraptor-mega.png could not be loaded).
// The app shows the still pictures of sprites/gen5. For eleven Mega Evolutions from Pokémon Legends: Z-A's Mega
// Dimension, Showdown has no picture there. Its one picture of each is a still, one-frame GIF in sprites/ani, which
// the bucket has too. Showdown's renderer reads a picture from sprites/ani when the table BattlePokemonSprites has
// the Pokémon's id with the picture's size, so that table is set here with those eleven and nothing else. Every other
// Pokémon is not in it and keeps its still picture from sprites/gen5.
// Only the front picture exists. Showdown has no back picture of these eleven in any folder; src/renderer.js gives
// your own side the front picture in its place.
// src/sprite-stand-ins.json holds the pictures' names and sizes (`frontInAni`), read from Showdown's server on the day
// it names. When Showdown adds a picture to sprites/gen5, take the Pokémon out of that file after the next sync of
// the bucket. The table's keys are Pokémon ids, which are the pictures' names without the dash.
const BattlePokemonSprites = Object.fromEntries(
  Object.entries(standIns.frontInAni).map(([name, size]) => [name.replaceAll('-', ''), {front: size}]),
);

// The upstream replay engine expects these data tables before module evaluation.
Object.assign(window, {
  $,
  jQuery: $,
  BattlePokedex: structuredClone(Dex.data.Species),
  BattleMovedex: structuredClone(Dex.data.Moves),
  BattleAbilities: structuredClone(Dex.data.Abilities),
  BattleItems: structuredClone(Dex.data.Items),
  BattleTypeChart: structuredClone(Dex.data.Types),
  BattleAliases: structuredClone(Dex.data.Aliases),
  BattlePokemonSprites,
  BattlePokemonIconIndexes: {},
  BattlePokemonIconIndexesLeft: {},
  BattleAvatarNumbers: {'1': 'lucas', '2': 'dawn'},
  BattleText: {
    en: {
      ...Names,
      Default: DefaultText,
      Moves: MovesText,
      Abilities: AbilitiesText,
      Items: ItemsText,
      Pokedex: PokedexText,
      Tags: TagsText,
    },
  },
});
