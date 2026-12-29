/**
 * Lists that show what happened (#373).
 *
 * A row ticked off a list, a toast arriving over two others, a face joining
 * the row of who is home: before this, the list was simply drawn again, and
 * everything under the change jumped to its new place in one frame. The eye
 * then has to work out what changed by comparing two pictures it only saw one
 * of. Here the rows that stay glide from where they were to where they are, a
 * row that went fades out where it stood while the gap closes, and a row that
 * came fades in — so the change itself is what you see.
 *
 * FLIP, on the compositor: every row is measured before the change and after
 * it, and the difference is played back as a `transform` that ends at none,
 * with `opacity` for what arrives and leaves. Nothing animates a height, a
 * margin or a position, so the layout the fit tests measure is the layout the
 * list has from the first frame after the change: the motion is drawn over the
 * end state, never on the way to it. Animations are Web Animations, so a
 * finished one leaves nothing behind (no `fill`, no retained transform that
 * would make a row the containing block of something fixed inside it — the
 * lesson `.hd-widget--settled` in motion.css records).
 *
 * Off — the change is made and nothing moves — when:
 *   - the person asked for less motion (`prefers-reduced-motion`);
 *   - the screen is slow to update (`update: slow`: an e-paper browser);
 *   - the panel paints at the low tier (core/tier.js, measured at boot);
 *   - the saver is up (nobody is looking, and a frame spent is a frame spent);
 *   - the browser has no Web Animations (the change is still made).
 * The `minimal` theme personality (themes/motion.css) keeps the fades and
 * drops the glides: it never moves anything.
 *
 * The durations and the curve are the house's tokens (tokens/root.css), read
 * from the document so the admin, the screens and a theme that retimes them
 * all move alike.
 */

import { currentTier, prefersReducedMotion } from './motion.js';

/** Past this many rows a change is a new list, not a change to one: drawn at once. */
const MAX_ROWS = 60;
/** A moved row this far or less is where it was (sub-pixel layout noise). */
const STILL_PX = 0.5;

/** Whether this screen moves things at all (see the list above). */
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

/** How much the container's own box is scaled on the glass (a `zoom`, a transform): 1 when it is not. */
function scaleOf(container) {
  const width = container.offsetWidth;
  if (!width) return 1;
  const shown = container.getBoundingClientRect().width;
  return shown > 0 ? shown / width : 1;
}

/**
 * Where each keyed row of `container` is now, relative to the container (so a
 * page scrolled between the two measurements is not a move), in the
 * container's own pixels.
 */
export function measure(container, key = keyOf) {
  const rows = new Map();
  if (!container?.children || container.children.length > MAX_ROWS) return rows;
  const box = container.getBoundingClientRect();
  const scale = scaleOf(container);
  for (const element of container.children) {
    if (element.dataset?.motionGhost !== undefined) continue;
    const id = key(element);
    if (id === null || id === undefined || rows.has(id)) continue;
    const rect = element.getBoundingClientRect();
    rows.set(id, {
      element,
      x: (rect.left - box.left) / scale,
      y: (rect.top - box.top) / scale,
      width: rect.width / scale,
      height: rect.height / scale,
    });
  }
  return rows;
}

const ANIMATION_ID = 'hd-list-motion';

function stopMotion(element) {
  for (const running of element.getAnimations?.() ?? []) {
    if (running.id === ANIMATION_ID) running.cancel();
  }
}

function animate(element, frames, options) {
  const animation = element.animate(frames, options);
  animation.id = ANIMATION_ID;
  return animation;
}

/** The transform a row rests at, so a glide starts from it and ends on it. */
function restingTransform(element) {
  const value = element.ownerDocument.defaultView?.getComputedStyle?.(element)?.transform ?? 'none';
  return value && value !== 'none' ? value : '';
}

/**
 * Put a row that has gone back where it stood, unseen by everything but the
 * eye, and fade it out there. A table row is not: out of its table it loses
 * its columns, so it simply goes and the rows below close the gap.
 */
function ghost(container, row, { duration, easing }) {
  const { element } = row;
  if (element.isConnected || element.tagName === 'TR') return null;
  const view = container.ownerDocument.defaultView;
  const style = view?.getComputedStyle?.(container);
  const lifted = !style?.position || style.position === 'static';
  if (lifted) container.style.position = 'relative';
  element.dataset.motionGhost = '';
  element.setAttribute('aria-hidden', 'true');
  element.inert = true;
  Object.assign(element.style, {
    position: 'absolute',
    left: `${row.x - (container.clientLeft || 0) + (container.scrollLeft || 0)}px`,
    top: `${row.y - (container.clientTop || 0) + (container.scrollTop || 0)}px`,
    width: `${row.width}px`,
    height: `${row.height}px`,
    margin: '0',
    boxSizing: 'border-box',
    pointerEvents: 'none',
  });
  container.append(element);
  const fade = animate(element, [{ opacity: 1 }, { opacity: 0 }], { duration, easing, fill: 'forwards' });
  const done = () => {
    element.remove();
    if (lifted && !container.querySelector(':scope > [data-motion-ghost]')) container.style.position = '';
  };
  fade.onfinish = done;
  fade.oncancel = done;
  return fade;
}

/**
 * Play the change from `before` (a `measure` taken before it) to the list as
 * it is now.
 *
 * `enter`: how a new row arrives — `fade` (default), `rise` (a few pixels up
 * as it fades: a toast), `fan` (out from behind the row before it: a face
 * joining a row of faces), or `none`. Nothing enters on a list that had no
 * keyed rows before: that is a list being drawn, not changed — unless `first`
 * says the list is one whose every row is news (a stack of toasts).
 */
export function play(container, before, { key = keyOf, enter = 'fade', exit = true, first = false } = {}) {
  const doc = container?.ownerDocument;
  if (!doc || !motionOn(doc)) return [];
  const glide = glidesOn(doc);
  for (const element of container.children) stopMotion(element);
  const after = measure(container, key);
  const base = motionMs('--hd-motion-base', 220, doc);
  const out = motionMs('--hd-motion-exit', 140, doc);
  const easing = motionEase('--hd-ease', undefined, doc);
  const exitEase = motionEase('--hd-ease-exit', 'cubic-bezier(0.4, 0, 1, 1)', doc);
  const played = [];
  const order = [...after.keys()];

  order.forEach((id, index) => {
    const now = after.get(id);
    const was = before.get(id);
    const rest = restingTransform(now.element);
    if (was) {
      const dx = was.x - now.x;
      const dy = was.y - now.y;
      if (!glide || (Math.abs(dx) <= STILL_PX && Math.abs(dy) <= STILL_PX)) return;
      played.push(animate(now.element, [
        { transform: `translate(${dx}px, ${dy}px) ${rest}`.trim() },
        { transform: rest || 'none' },
      ], { duration: base, easing }));
      return;
    }
    if ((!before.size && !first) || enter === 'none') return;
    let from = '';
    if (glide && enter === 'rise') from = 'translateY(6px)';
    if (glide && enter === 'fan') {
      // Out from behind its neighbor: the face before it in the row (or the
      // one after it, for the first), so a newcomer reads as joining.
      const neighbor = after.get(order[index - 1]) ?? after.get(order[index + 1]);
      if (neighbor) from = `translate(${neighbor.x - now.x}px, ${neighbor.y - now.y}px) scale(0.6)`;
    }
    played.push(animate(now.element, [
      { opacity: 0, ...(from ? { transform: `${from} ${rest}`.trim() } : {}) },
      { opacity: 1, ...(from ? { transform: rest || 'none' } : {}) },
    ], { duration: base, easing }));
  });

  if (exit) {
    for (const [id, was] of before) {
      if (after.has(id)) continue;
      const fade = ghost(container, was, { duration: out, easing: exitEase });
      if (fade) played.push(fade);
    }
  }
  return played;
}

/** Make a change to a list (`mutate`), and show it (`play`). The change is made whatever happens. */
export function flipChange(container, mutate, options = {}) {
  const doc = container?.ownerDocument;
  if (!doc || !motionOn(doc)) {
    mutate();
    return [];
  }
  const before = measure(container, options.key ?? keyOf);
  mutate();
  return play(container, before, options);
}

/**
 * The list drawn again with `children`, shown as a change only when the rows
 * themselves changed (one came, one went, they moved): a repaint with the same
 * rows in the same order — a value ticking, a word changing — measures
 * nothing and moves nothing, which is most repaints.
 */
export function replaceKeyed(container, children, options = {}) {
  const key = options.key ?? keyOf;
  const list = children.filter(Boolean);
  const was = [...container.children].filter((element) => element.dataset?.motionGhost === undefined).map(key).join('\u0000');
  const next = list.map(key).join('\u0000');
  if (was === next) {
    container.replaceChildren(...list);
    return [];
  }
  return flipChange(container, () => container.replaceChildren(...list), options);
}
