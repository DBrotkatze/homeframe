/**
 * Small pieces the games' views share: a player's face (their picture on a
 * shared screen, else their initial in their color) and the answers' marks.
 */

import { el } from '../../core/dom.js';
import { firstChars } from '../../core/format.js';

/** A player's face: their picture where the screen was given one, else their initial. */
export function face(player, { big = false } = {}) {
  const ring = player?.colour && /^#[0-9a-f]{6}$/i.test(player.colour) ? player.colour : null;
  const style = ring ? { '--hd-games-ring': ring } : null;
  const cls = ['hd-games__face', big ? 'is-big' : null];
  if (player?.photo) {
    return el('span', { class: cls, style, attrs: { 'aria-hidden': 'true' }, children: [
      el('img', { attrs: { src: player.photo, alt: '', loading: 'lazy', decoding: 'async' } }),
    ] });
  }
  return el('span', { class: [...cls, 'is-initial'], style, attrs: { 'aria-hidden': 'true' }, text: firstChars(player?.name ?? '', 1) || '?' });
}

/** The four answers' marks: a shape each, so they read without color too. */
export const MARKS = ['▲', '◆', '●', '■'];

/*
 * The pieces every view builds, in one place: the games' screens are one
 * component spread over a few files, and these are its shared parts.
 * `tag` is the element; `options` are el()'s, an extra `class` added.
 */
/** The games' root: the shared screen's or a phone's. */
export const frame = (tag, o = {}) => el(tag, { ...o, class: ['hd-games', o.class] });
export const ask = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__ask', o.class] });
export const big = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__big', o.class] });
export const btn = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__btn', o.class] });
export const chip = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__chip', o.class] });
export const chips = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__chips', o.class] });
export const heading = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__heading', o.class] });
export const label = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__label', o.class] });
export const mine = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__mine', o.class] });
export const name = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__name', o.class] });
export const note = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__note', o.class] });
export const options = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__options', o.class] });
export const row = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__row', o.class] });
export const rows = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__rows', o.class] });
export const said = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__said', o.class] });
export const score = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__score', o.class] });
export const status = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__status', o.class] });
export const sub = (tag, o = {}) => el(tag, { ...o, class: ['hd-games__sub', o.class] });
