/**
 * A list row you can swipe, on a phone (#373).
 *
 * A phone is held in one hand, and the thumb that holds it sweeps sideways far
 * more easily than it reaches a small button at the row's end. So a row that
 * has a "Done" (or a tick) can be swept toward its end to press it, and one
 * that has a "Remove" swept toward its start. The swipe is only another way to
 * press the button that is already there: the button stays, it is what a
 * screen reader, a keyboard and a wall use, and the swipe calls exactly it.
 *
 * Phones only (`:root.hd-phone`, pages/window-phone.js), and only for a finger
 * or a pen: a wall is pressed, not swept, and a mouse drag is a text
 * selection. The browser keeps the vertical scroll (`touch-action: pan-y`,
 * motion.css), so a row is only taken once the drag is plainly sideways.
 *
 * The row follows the finger with a transform and nothing else. Let go past
 * the mark and the button is pressed; short of it, the row goes back. The way
 * back glides where the panel has motion to spend (core/list-motion.js) and
 * is a cut where it has not.
 */

import { motionEase, motionMs, motionOn } from './list-motion.js';

/** How far a finger moves before the row decides it is a swipe, or a scroll. */
const DECIDE_PX = 12;
/** A sideways drag must be this much more sideways than vertical. */
const SIDEWAYS = 1.5;
/** The mark: this share of the row's width, but never more than this many pixels. */
const MARK_SHARE = 0.35;
const MARK_MAX_PX = 120;

/**
 * Make `row` swipeable. `forward` runs on a swipe toward the row's end (right,
 * or left on a right-to-left page): a tick, a Done. `back` on a swipe toward
 * its start: a Remove. A direction with nothing to run only gives a little.
 */
export function swipeRow(row, { forward = null, back = null } = {}) {
  if (!row || (!forward && !back)) return row;
  row.dataset.swipe = '';
  let drag = null;

  const doc = row.ownerDocument;
  const onPhone = () => doc.documentElement.classList.contains('hd-phone');
  const rtl = () => (doc.defaultView?.getComputedStyle?.(row)?.direction ?? doc.documentElement.dir) === 'rtl';

  const settle = (from) => {
    row.style.transform = '';
    delete row.dataset.swipeArmed;
    row.classList.remove('is-swiping');
    if (!from || !motionOn(doc)) return;
    row.animate?.([{ transform: `translateX(${from}px)` }, { transform: 'none' }], {
      duration: motionMs('--hd-motion-exit', 140, doc),
      easing: motionEase('--hd-ease', undefined, doc),
    });
  };

  /** The press a swipe made is the button's, not the row's: the click the lift
   *  would send to whatever is under the finger is swallowed. */
  const swallowClick = () => {
    const stop = (event) => { event.preventDefault(); event.stopPropagation(); };
    row.addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => row.removeEventListener('click', stop, { capture: true }), 400);
  };

  row.addEventListener('pointerdown', (event) => {
    if (!onPhone() || event.pointerType === 'mouse' || !event.isPrimary) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, sideways: false, dx: 0, sign: rtl() ? -1 : 1 };
  });

  row.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.sideways) {
      if (Math.abs(dy) > DECIDE_PX && Math.abs(dy) >= Math.abs(dx)) { drag = null; return; }
      if (Math.abs(dx) < DECIDE_PX || Math.abs(dx) < Math.abs(dy) * SIDEWAYS) return;
      drag.sideways = true;
      row.setPointerCapture?.(event.pointerId);
      row.classList.add('is-swiping');
    }
    const along = dx * drag.sign;
    const allowed = along > 0 ? forward : back;
    // A way with nothing behind it gives a little, so the row still feels held.
    drag.dx = allowed ? dx : dx / 4;
    const mark = Math.min(MARK_MAX_PX, (row.offsetWidth || 0) * MARK_SHARE) || MARK_MAX_PX;
    drag.armed = Boolean(allowed) && Math.abs(dx) >= mark ? (along > 0 ? 'forward' : 'back') : null;
    if (drag.armed) row.dataset.swipeArmed = drag.armed;
    else delete row.dataset.swipeArmed;
    row.style.transform = `translateX(${drag.dx}px)`;
  });

  const end = (event, cancelled) => {
    if (!drag || event.pointerId !== drag.id) return;
    const { sideways, armed, dx } = drag;
    drag = null;
    if (!sideways) return;
    row.releasePointerCapture?.(event.pointerId);
    settle(dx);
    // The button first (its own click), then the lift's stray click is swallowed.
    if (!cancelled && armed) (armed === 'forward' ? forward : back)();
    swallowClick();
  };
  row.addEventListener('pointerup', (event) => end(event, false));
  row.addEventListener('pointercancel', (event) => end(event, true));
  return row;
}
