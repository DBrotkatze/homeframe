/**
 * Homeframe for TV's game page (`/games/screen`, backend api/games.py): the
 * shared game screen (./screen.js) full screen in the TV app's web view
 * (tv-app GamesActivity). The app opens it with a one-use ticket from its own
 * socket; the page trades the ticket for a screen pass at once, keeps the
 * pass for this tab (a reload finds the game again), and takes the ticket out
 * of its address.
 *
 * The remote's arrows move between the buttons (`arrowFocus`): a web view on
 * a TV has no pointer, and its own arrow keys only scroll.
 */

import { deviceLocales, loadCatalogs, resolveLocale, setLocale, t } from '../../core/i18n.js';
import { postJson } from '../../runtime/api.js';
import { createGameScreen } from './screen.js';
import { styles } from './sheet.js';

const KEY = 'hd.games.pass';

/** The screen pass for this TV: kept in the tab, else from the ticket in the address. */
export async function tvPass({ win = globalThis.window, post = postJson } = {}) {
  const params = new URLSearchParams(win.location.search);
  const ticket = params.get('ticket');
  if (ticket) {
    // Out of the address first: never in the history, whatever happens next.
    win.history?.replaceState?.(null, '', win.location.pathname);
    const { token } = await post('/api/games/screens', { ticket });
    try { win.sessionStorage?.setItem(KEY, token); } catch { /* storage off: no reload */ }
    return token;
  }
  let kept = null;
  try { kept = win.sessionStorage?.getItem(KEY); } catch { /* storage off */ }
  if (kept) return kept;
  throw new Error('no ticket');
}

const FOCUSABLE = 'button:not([disabled]), [tabindex="0"]';

/** The nearest button from `from` in the arrow's direction, or null. */
export function nextInDirection(root, from, key) {
  const here = from.getBoundingClientRect();
  const cx = here.left + here.width / 2;
  const cy = here.top + here.height / 2;
  let best = null;
  let bestScore = Infinity;
  for (const node of root.querySelectorAll(FOCUSABLE)) {
    if (node === from) continue;
    const r = node.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const dx = x - cx;
    const dy = y - cy;
    const ahead = { ArrowRight: dx > 1, ArrowLeft: dx < -1, ArrowDown: dy > 1, ArrowUp: dy < -1 }[key];
    if (!ahead) continue;
    const along = key === 'ArrowLeft' || key === 'ArrowRight' ? Math.abs(dx) : Math.abs(dy);
    const across = key === 'ArrowLeft' || key === 'ArrowRight' ? Math.abs(dy) : Math.abs(dx);
    const score = along + across * 2;
    if (score < bestScore) { best = node; bestScore = score; }
  }
  return best;
}

/** Arrow keys move the focus between `root`'s buttons; the first gets it when none has. */
export function arrowFocus(root, doc = globalThis.document) {
  const onKey = (event) => {
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    const from = root.contains(doc.activeElement) ? doc.activeElement : null;
    const to = from ? nextInDirection(root, from, event.key) : root.querySelector(FOCUSABLE);
    if (to) {
      event.preventDefault();
      to.focus();
    }
  };
  doc.addEventListener('keydown', onKey);
  return () => doc.removeEventListener('keydown', onKey);
}

export async function mountGameScreen(mountPoint) {
  await setLocale(resolveLocale({ device: deviceLocales() }));
  await Promise.all([styles(), loadCatalogs()]);
  document.title = t('games.title');
  document.documentElement.classList.add('hd-games-page');
  const screen = createGameScreen({ pass: () => tvPass() });
  const main = document.createElement('main');
  main.className = 'hd-games-tv';
  main.append(screen.node);
  mountPoint.replaceChildren(main);
  arrowFocus(screen.node);
  await screen.start();
  return screen;
}
