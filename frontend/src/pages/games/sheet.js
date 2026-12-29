/**
 * Games on a wall or tablet (#355): the shared game screen (./screen.js) in a
 * sheet of the board, opened from the house menu (window-menu.js) where the
 * house turned Games on. The screen pass is this wall's own (its device
 * token, or the signed-in person on a browser), kept for an hour so the sheet
 * closed and opened again finds its game where it was.
 */

import { lazySheet } from '../../core/lazy.js';
import { t } from '../../core/i18n.js';
import { postJson } from '../../runtime/api.js';
import { gameSocket } from './io.js';
import { createGameScreen } from './screen.js';
import sheetUrl from './games.css?url';

/** The games' stylesheet, linked once. */
export const styles = () => lazySheet(sheetUrl);

const KEEP_MS = 60 * 60 * 1000;
let kept = null; // { token, at }

/** This screen's pass: the one it has, else a new one. */
export async function wallPass({ post = postJson, now = Date.now } = {}) {
  if (kept && now() - kept.at < KEEP_MS) return kept.token;
  const { token } = await post('/api/games/screens', {});
  kept = { token, at: now() };
  return token;
}

/** Forget the pass (refused, or a test starting over). */
export function forgetPass() {
  kept = null;
}

/** How the sheet reaches the server: the crawl's page swaps in a made-up game (harness/crawl-games.js). */
export const gamesIo = { pass: () => wallPass(), socket: gameSocket };

export function gamesSheet({ pass = () => gamesIo.pass(), socket = (options) => gamesIo.socket(options), origin } = {}) {
  const screen = createGameScreen({ pass, socket, origin, onEnded: forgetPass });
  return {
    title: t('games.title'),
    icon: 'gamepad',
    wide: true,
    sections: [screen.node],
    start: () => { void screen.start(); },
    paint: () => {},
    destroy: () => screen.destroy(),
    _screen: screen,
  };
}
