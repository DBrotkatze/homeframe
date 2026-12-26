/**
 * The on-screen keyboard — FR-P-1 (a panel is a touchscreen with no keyboard).
 *
 * A wall panel has no keys. Every text field on it — a to-do item, an
 * `input_text`, and above all the recipe site's search box — was unreachable
 * unless someone carried a keyboard to the kitchen. So the panel brings its own.
 *
 * Two sinks, because the panel has two kinds of text field and they cannot be
 * typed into the same way:
 *
 * - **local** — one of our own inputs. The keyboard writes into the element and
 *   fires `input`/`change`, so a widget cannot tell the difference between this
 *   and a USB keyboard.
 * - **remote** — anything inside a cross-origin iframe. Synthetic events do not
 *   cross a frame boundary and never will; no amount of DOM work reaches the
 *   recipe site's search box. Those keys go to the panel's agent, which injects
 *   them into the kiosk browser through DevTools — at which point they *are*
 *   real input, indistinguishable from a keyboard plugged into the Pi.
 *
 * The keyboard never takes focus. Every key is `preventDefault`ed on
 * `pointerdown`, because a field that loses focus the moment you press a key is
 * the classic on-screen-keyboard bug and it makes the whole thing useless.
 *
 * The keys themselves and both sinks are a part of the runtime loaded on demand
 * (keyboard-keys.js, core/lazy.js; NFR-2, #327): most screens never type. What
 * stays here is what any screen needs at once: whether a keyboard is up and for
 * which field, putting it away, and the focus watch that raises it. The part is
 * fetched ahead in idle time after the first paint, so a focus finds it in
 * memory and the keys open in the same task. A focus that beats the fetch (in
 * the first moments of a boot) waits for it, with the field already focused:
 * the keys come up the moment they land, unless the field lost focus or a
 * close came first. Nothing is typed before the keys are on the glass (they
 * are the only input a panel has; a plugged-in keyboard types into the field
 * natively), so there is nothing to lose or replay meanwhile.
 */

import { refreshGlass } from './glass.js';
import { lazyPart } from './lazy.js';

/** The keys and both sinks (keyboard-keys.js): on demand, fetched ahead (#327). */
export const keyboardPart = lazyPart('keyboard', () => import('./keyboard-keys.js'));

/** Tests and the part: the keys in, so every open after this is synchronous. */
export const loadKeyboard = () => keyboardPart.load();

/** The keyboard on the glass: `{ root, onClose, field?, guard? }`, or null. */
let current = null;

/**
 * An open that came before the keys were in: `{ field }` (null for a bare
 * `openKeyboard`). Only the latest one counts, and `closeKeyboard` drops it.
 */
let waiting = null;

/** keyboard-keys.js: the session on the glass. */
export function keyboardSession() {
  return current;
}

/** keyboard-keys.js: the session it just put on the glass. */
export function setKeyboardSession(session) {
  current = session;
}

/** When a finger (or a mouse) last went down anywhere: a focus right after it is a tap's. */
let lastPointerDown = -Infinity;
let lastPointerTarget = null;
let watchingPointers = false;
function watchPointers() {
  if (watchingPointers || !globalThis.document) return;
  watchingPointers = true;
  document.addEventListener('pointerdown', (event) => {
    lastPointerDown = Date.now();
    lastPointerTarget = event.target;
  }, true);
}

/** keyboard-keys.js: the last press anywhere, to tell a focusing tap from a script's focus. */
export function lastTap() {
  return { at: lastPointerDown, target: lastPointerTarget };
}

export function isKeyboardOpen() {
  return current !== null;
}

/** The field the keyboard is up for, if any (core/layer.js lets it go with its layer). */
export function keyboardField() {
  return current?.field ?? null;
}

/**
 * Do `open(keys)` once the keys are in: at once when they are, else when they
 * land, unless another open or a close came first, or `still()` says no.
 */
function whenKeys(target, open, still = () => true) {
  const loaded = keyboardPart.loaded;
  if (loaded) return open(loaded);
  if (waiting && target && waiting.field === target) return waiting.handle;
  const ticket = {
    field: target,
    handle: {
      close: () => {
        if (waiting === ticket) waiting = null;
        else closeKeyboard();
      },
    },
  };
  waiting = ticket;
  keyboardPart.load().then((keys) => {
    if (waiting !== ticket) return;
    waiting = null;
    if (still(keys)) open(keys);
  }, (error) => {
    if (waiting === ticket) waiting = null;
    console.error('homeframe: the on-screen keyboard could not be loaded', error);
  });
  return ticket.handle;
}

/**
 * Open the keyboard.
 *
 * @param {object} options
 * @param {(text: string) => void} options.onText   a printable string was typed
 * @param {(key: string) => void}  options.onKey    Enter / Backspace / Escape
 * @param {() => void}            [options.onClose] the user dismissed it
 * @param {() => void}            [options.onDismiss] put away by its × key
 * @param {string}                [options.label]   what is being typed into
 * @returns {{ close: () => void }}
 */
export function openKeyboard(options = {}) {
  return whenKeys(null, (keys) => keys.openKeyboard(options));
}

/**
 * Open the keyboard for one of our own fields (keyboard-keys.js splices the
 * keys into it). A phone or a tablet raises its own, so nothing opens there.
 * Waiting for the keys, it opens only if the field still has focus.
 *
 * @param {HTMLInputElement | HTMLTextAreaElement} field
 * @param {{ label?: string }} [options]
 * @returns {{ close: () => void }}
 */
export function openKeyboardFor(field, options = {}) {
  watchPointers();
  if (hasNativeKeyboard()) return { close: () => {} };
  return whenKeys(
    field,
    (keys) => keys.openKeyboardFor(field, options),
    (keys) => globalThis.document?.activeElement === field && keys.fieldUsable(field),
  );
}

/** Fetch the keys and build them ahead, so the first open only attaches them. */
export function prepareKeyboard() {
  keyboardPart.load().then((keys) => keys.prepareKeyboard(), () => {});
}

/** Tests: forget the kept keyboard. */
export function _resetKeyboard() {
  closeKeyboard();
  keyboardPart.loaded?._resetKit();
}

/**
 * Put the keyboard away, and everything it did to the page with it.
 *
 * Safe to call any number of times, from anybody (a layer closing, the
 * screensaver, a directive, the field-gone guard below): with no keyboard up it
 * only clears a lift or an inset left behind, and touches nothing otherwise.
 */
export function closeKeyboard() {
  // An open still waiting for the keys is called off: they must not pop up later.
  waiting = null;
  const html = globalThis.document?.documentElement;
  if (!current) {
    if (!html) return;
    if (html.classList.contains('hd-kbd-open')) html.classList.remove('hd-kbd-open');
    if (html.classList.contains('hd-kbd-lifted')) html.classList.remove('hd-kbd-lifted');
    if (html.style.getPropertyValue('--hd-kbd-lift')) html.style.removeProperty('--hd-kbd-lift');
    return;
  }
  const { root, onClose, guard } = current;
  current = null;
  guard?.();
  root.remove();
  // The keys left the glass: every buffer drawn again, or the Pi walls keep them (core/glass.js).
  refreshGlass();
  // Unconditional: the lift is only ever set by the local sink, but a keyboard
  // dismissed by the screensaver or a directive must not leave the dashboard
  // sitting 200px up the screen.
  html.style.removeProperty('--hd-kbd-lift');
  html.classList.remove('hd-kbd-lifted');
  html.classList.remove('hd-kbd-open');
  onClose?.();
}

/**
 * Does this device raise its own keyboard for a focused field? A phone and the
 * Fully tablet (Android) do; a Pi's kiosk Chromium has none. Opening ours there
 * as well put two keyboards over the field (uicrawl review, 2026-10-29).
 */
export function hasNativeKeyboard(nav = globalThis.navigator) {
  const ua = nav?.userAgent ?? '';
  // iPadOS reports itself as a Mac; its touch points give it away.
  return /Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && (nav?.maxTouchPoints ?? 0) > 1);
}

/**
 * Show the keyboard whenever a text field on the panel takes focus.
 *
 * Capture-phase and delegated, so it covers fields that do not exist yet — a
 * to-do tile rebuilds its add row on every refresh, and a more-info sheet is
 * created on demand.
 *
 * Only the panel calls this. The builder runs on a machine with a keyboard, and
 * a virtual one covering the bottom third of the inspector would be a hindrance.
 */
export function attachAutoKeyboard(root = document) {
  watchPointers();
  // The keys are fetched and built before anybody needs them (a panel has idle time).
  globalThis.requestIdleCallback?.(() => prepareKeyboard(), { timeout: 10000 });
  const TYPES = new Set(['text', 'search', 'url', 'email', 'tel', 'number', 'password']);

  const onFocusIn = (event) => {
    const field = event.target;
    if (!(field instanceof HTMLElement)) return;
    const tag = field.tagName;
    if (tag !== 'INPUT' && tag !== 'TEXTAREA') return;
    if (tag === 'INPUT' && !TYPES.has(field.type)) return;
    if (field.readOnly || field.disabled) return;
    // An explicit opt-out for a field that manages its own input — the
    // keyboard's own keys are buttons, but a plugin might not be.
    if (field.dataset.noKeyboard !== undefined) return;
    openKeyboardFor(field);
  };

  const onFocusOut = (event) => {
    // Only close when focus has genuinely left every field — moving between
    // two inputs should swap the keyboard's target, not flap it shut and open.
    setTimeout(() => {
      const active = document.activeElement;
      if (!active) return closeKeyboard();
      const tag = active.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA') closeKeyboard();
    }, 0);
    void event;
  };

  root.addEventListener('focusin', onFocusIn);
  root.addEventListener('focusout', onFocusOut);

  return () => {
    root.removeEventListener('focusin', onFocusIn);
    root.removeEventListener('focusout', onFocusOut);
  };
}
