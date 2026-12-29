/**
 * The admin's motion that shows what happened (#373), on every page at once.
 *
 * The admin is forty pages of lists and tables. Deleting a screen, putting a
 * rule back with Undo, moving a tile up: each used to redraw the list in one
 * frame, and the eye had to find what changed by comparing. These helpers
 * show the change instead, from the same engine and tokens the wall screens
 * use (src/core/list-motion.js, tokens/root.css), and they are installed once
 * (`installListMotion`, App.tsx) rather than page by page, so a page written
 * next year moves the same way without asking.
 *
 * - A row that goes fades where it stood while the rows under it close up; a
 *   table row (which cannot leave its table) simply goes and the rest close up.
 * - A row put back (Undo) fades in, and the rows make room for it.
 * - A row moved (Move up, the arrow keys on a handle) glides to its place,
 *   lifted (raise and shadow, `.hda-lifted`) while it travels.
 *
 * Only a change somebody just made: the rows are measured on a press or a
 * key, and a list that changes more than a few seconds later (a poll, a
 * reload) or by more than a few rows at once (a filter, a new page) is drawn
 * as it is. Everything here is off with reduced motion (core/list-motion.js
 * motionOn): the change is made and nothing moves.
 */

import { glidesOn, measure, motionEase, motionMs, motionOn, play } from '../../src/core/list-motion.js';

/** The containers whose rows are a list. */
const LISTS = 'ul, ol, tbody, .hda-rows, .hda-list, [data-motion-list]';
/** Not these: the toast stack moves itself, the jump palette's rows are re-filtered as you type. */
const OWN_MOTION = '.hda-toast, .hda-palette, [data-motion-own]';
/** A change this long after the press that made it is not that press's. */
const FRESH_MS = 4000;
/** More rows than this changed at once is a new list, drawn at once. */
const MAX_CHANGED = 6;

type Rows = Map<Element, { element: Element; x: number; y: number; width: number; height: number }>;

const self = (element: Element) => element;

/**
 * Watch `root`'s lists and show each change a press or a key makes to them.
 * Returns the way to stop. Does nothing where motion is off.
 */
export function installListMotion(root: HTMLElement): () => void {
  const doc = root.ownerDocument;
  if (!motionOn(doc) || typeof MutationObserver === 'undefined') return () => undefined;
  let before = new Map<Element, Rows>();
  let taken = 0;
  /** What was pressed: the row it is in is the one a move lifts. */
  let pressed: Element | null = null;

  const snapshot = (event: Event) => {
    if (!motionOn(doc)) return;
    pressed = event.target instanceof Element ? event.target : null;
    before = new Map();
    for (const list of root.querySelectorAll(LISTS)) {
      if (list.closest(OWN_MOTION) || !list.children.length) continue;
      const rows = measure(list as HTMLElement, self);
      if (rows.size) before.set(list, rows);
    }
    taken = performance.now();
  };
  const keys = new Set(['Enter', ' ', 'Delete', 'Backspace', 'ArrowUp', 'ArrowDown']);
  const onKey = (event: KeyboardEvent) => { if (keys.has(event.key)) snapshot(event); };
  /* A drag (a tile carried by its handle) shows its own way there while it is
   * carried: what was measured when it was picked up is not where the rows are
   * when it is put down, so a drag forgets it. */
  let down: { x: number; y: number } | null = null;
  const onDown = (event: PointerEvent) => { down = { x: event.clientX, y: event.clientY }; snapshot(event); };
  const onMove = (event: PointerEvent) => {
    if (!down || !event.buttons) return;
    if (Math.abs(event.clientX - down.x) + Math.abs(event.clientY - down.y) > 8) { before = new Map(); down = null; }
  };
  doc.addEventListener('pointerdown', onDown, true);
  doc.addEventListener('pointermove', onMove, true);
  doc.addEventListener('keydown', onKey, true);

  const observer = new MutationObserver((records) => {
    if (!before.size || performance.now() - taken > FRESH_MS) return;
    const changed = new Map<Element, { added: Set<Node>; removed: Set<Node> }>();
    for (const record of records) {
      const list = record.target as Element;
      if (!before.has(list)) continue;
      const entry = changed.get(list) ?? { added: new Set(), removed: new Set() };
      for (const node of record.addedNodes) if (node instanceof Element && (node as HTMLElement).dataset.motionGhost === undefined) entry.added.add(node);
      for (const node of record.removedNodes) if (node instanceof Element && (node as HTMLElement).dataset.motionGhost === undefined) entry.removed.add(node);
      changed.set(list, entry);
    }
    for (const [list, { added, removed }] of changed) {
      const rows = before.get(list)!;
      before.delete(list); // one press, one change shown
      if (!list.isConnected || added.size + removed.size === 0) continue;
      // React moves a row by taking it out and putting it back: that is one change, not two.
      const moved = [...added].filter((node) => removed.has(node));
      const net = added.size + removed.size - moved.length * 2;
      if (net > MAX_CHANGED) continue;
      play(list as HTMLElement, rows, { key: self, enter: 'fade' });
      const lifted = pressed ? [...list.children].find((row) => row.contains(pressed)) : null;
      if (lifted && rows.has(lifted) && moved.length) lift(lifted as HTMLElement, motionMs('--hd-motion-base', 220, doc));
    }
  });
  observer.observe(root, { childList: true, subtree: true });

  return () => {
    observer.disconnect();
    doc.removeEventListener('pointerdown', onDown, true);
    doc.removeEventListener('pointermove', onMove, true);
    doc.removeEventListener('keydown', onKey, true);
  };
}

/** Raise a row for the length of its move (`.hda-lifted`: a shadow and a hair of scale). */
function lift(row: HTMLElement, ms: number) {
  // A row its page already lifts (a tile held by its handle) is its page's to put down.
  if (row.classList.contains('hda-lifted')) return;
  row.classList.add('hda-lifted');
  window.setTimeout(() => row.classList.remove('hda-lifted'), ms);
}

/**
 * Flash `element` once, so you see what moved or what you arrived at: a soft
 * wash of the accent that fades (`.hda-flash`). Off with reduced motion; the
 * thing itself is the same either way.
 */
export function flashOnce(element: Element | null | undefined): void {
  if (!element || !motionOn(element.ownerDocument)) return;
  element.classList.remove('hda-flash');
  // Restart the one-shot animation on an element already flashing.
  void (element as HTMLElement).offsetWidth;
  element.classList.add('hda-flash');
  element.addEventListener('animationend', () => element.classList.remove('hda-flash'), { once: true });
}

/** The thing a changed setting belongs to: its field, its row, its section line. */
export function settingOf(element: Element | null): Element | null {
  return element?.closest('.hda-field, .hda-rowitem, .hda-list__row, tr, li, .hda-row') ?? null;
}

/**
 * After a jump (⌘K, the More menu), highlight what it landed on once it is
 * drawn: the element the address names (`#/settings/language/clock` → the
 * `clock` section, when there is one), else the page's heading.
 */
export function highlightArrival(doc: Document = document): void {
  if (!motionOn(doc)) return;
  const started = performance.now();
  const look = () => {
    const last = doc.defaultView?.location.hash.split('/').filter(Boolean).pop() ?? '';
    const named = last ? doc.getElementById(decodeURIComponent(last)) : null;
    const target = named ?? doc.querySelector('.hda-main .hda-pagehead, .hda-main h1, .hda-main h2');
    if (target) {
      flashOnce(target);
      return;
    }
    if (performance.now() - started < 1500) requestAnimationFrame(look);
  };
  // Two frames: the hash listener, then the page it draws.
  requestAnimationFrame(() => requestAnimationFrame(look));
}

/**
 * A value that changed in place (a status word: Online → Offline) arrives with
 * a short fade rather than a jump. Opacity only.
 */
export function fadeIn(element: Element | null | undefined): void {
  if (!element || !motionOn(element.ownerDocument)) return;
  element.animate?.([{ opacity: 0.25 }, { opacity: 1 }], {
    duration: motionMs('--hd-motion-base', 220, element.ownerDocument),
    easing: 'ease-out',
  });
}

/**
 * A set of rows that is new (the jump palette's results for what you typed):
 * each rises a few pixels and fades in, the first eight a breath apart and
 * the rest together, so the set reads as new without a wait.
 */
export function slideIn(rows: Iterable<Element> | null | undefined): void {
  if (!rows) return;
  const list = [...rows];
  const doc = list[0]?.ownerDocument;
  if (!doc || !motionOn(doc)) return;
  const travel = glidesOn(doc);
  const duration = motionMs('--hd-motion-base', 220, doc);
  const easing = motionEase('--hd-ease', undefined, doc);
  list.forEach((row, index) => {
    row.animate?.(
      travel ? [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }] : [{ opacity: 0 }, { opacity: 1 }],
      { duration, easing, delay: Math.min(index, 8) * 18, fill: 'backwards' },
    );
  });
}
