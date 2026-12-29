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
