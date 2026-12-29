/**
 * What every screen needs of list motion at start (#327): whether it moves
 * at all, the house's timings, and the two calls the lists make. The motion
 * itself (measuring the rows, the glides, the fades, the ghosts of rows that
 * went: core/list-motion.js) is an on-demand part, fetched ahead after the
 * first paint (core/lazy.js), so the start-up bundle does not carry it.
 *
 * Until it is in, a change is simply made, as it is on a screen that does not
 * move (reduced motion, e-paper, the low tier, the saver): the list ends the
 * same, only without the motion. A board's first draw never moves anyway (no
 * rows to move from), and the part is in long before most first changes.
 */

import { lazyPart } from './lazy.js';
import { currentTier, prefersReducedMotion } from './motion.js';

/** The FLIP itself (core/list-motion.js). */
export const listMotionPart = lazyPart('list motion', () => import('./list-motion.js'));

/** Whether this screen moves things at all (core/list-motion.js says when it does not). */
export function motionOn(doc = globalThis.document, view = doc?.defaultView ?? globalThis) {
  if (!doc?.documentElement || typeof view?.Element?.prototype?.animate !== 'function') return false;
  if (prefersReducedMotion(view)) return false;
  if (view.matchMedia?.('(update: slow)')?.matches === true) return false;
  if (currentTier(doc) === 'low') return false;
  if (doc.querySelector?.('.hd-root[data-saver]')) return false;
  return true;
}

/** Whether things may also travel (a glide, a fan) or only fade. */
export function glidesOn(doc = globalThis.document, view = doc?.defaultView ?? globalThis) {
  return motionOn(doc, view) && doc.documentElement.dataset.thMotion !== 'minimal';
}

/** A motion token in milliseconds (`--hd-motion-base` → 220), or the fallback. */
export function motionMs(name, fallback, doc = globalThis.document) {
  const view = doc?.defaultView;
  const raw = view?.getComputedStyle?.(doc.documentElement)?.getPropertyValue(name)?.trim() ?? '';
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) return fallback;
  return raw.endsWith('ms') ? value : raw.endsWith('s') ? value * 1000 : value;
}

/** The house curve (`--hd-ease`), or the given fallback. */
export function motionEase(name = '--hd-ease', fallback = 'cubic-bezier(0.2, 0.7, 0.3, 1)', doc = globalThis.document) {
  const view = doc?.defaultView;
  return view?.getComputedStyle?.(doc.documentElement)?.getPropertyValue(name)?.trim() || fallback;
}

/** A row's key: `data-key` (written by the code that draws the list). Unkeyed rows never move. */
export const keyOf = (element) => element?.dataset?.key ?? null;

/** Make a change to a list (`mutate`), and show it (core/list-motion.js `flipChange`). The change is made whatever happens. */
export function flipChange(container, mutate, options = {}) {
  const motion = listMotionPart.loaded;
  if (motion) return motion.flipChange(container, mutate, options);
  mutate();
  return [];
}

/**
 * The list drawn again with `children`, shown as a change only when the rows
 * themselves changed (core/list-motion.js `replaceKeyed`).
 */
export function replaceKeyed(container, children, options = {}) {
  const motion = listMotionPart.loaded;
  if (motion) return motion.replaceKeyed(container, children, options);
  container.replaceChildren(...children.filter(Boolean));
  return [];
}
