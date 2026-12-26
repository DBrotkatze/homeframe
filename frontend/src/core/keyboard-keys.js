/**
 * The on-screen keyboard's keys and its two sinks (core/keyboard.js): loaded on
 * demand (core/lazy.js), so the start-up bundle does not carry them (NFR-2,
 * #327). keyboard.js holds what every screen needs at once (which keyboard is
 * up, putting it away, the focus watch) and opens through this module once it
 * is in; it is fetched ahead in idle time after the first paint, so the first
 * focus finds it in memory and opens in the same task, as before.
 */

import { NAME, el, icon as iconEl } from './dom.js';
import { isolate } from './format.js';
import { ICONS } from './icons.js';
import { closeKeyboard, keyboardSession, lastTap, setKeyboardSession } from './keyboard.js';

/** Rows of the letter layout. Shift maps them to uppercase. */
const LETTERS = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm'],
];

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

/** The symbol layer. Two rows so the keys stay finger-sized. */
const SYMBOLS = [
  ['-', '/', ':', ';', '(', ')', '$', '&', '@', '"'],
  ['.', ',', '?', '!', "'", '#', '%', '*', '+', '='],
  ['_', '\\', '|', '~', '<', '>', '[', ']'],
];

/**
 * A key that closes the keyboard (its ×, or Enter) takes it off the glass on
 * `pointerdown`. A finger's tap is still owed a `click`, and Chromium sends it
 * to whatever is under the finger once the keyboard has gone: the sheet's
 * dimmed backdrop under the × (which closed the whole Find music sheet on the
 * kitchen panel, 2026-11-26), or a result row under Enter (which played it).
 * So the click that follows a closing key is swallowed, once, briefly.
 */
const GHOST_CLICK_MS = 700;
let ghostUntil = 0;
let ghostArmed = false;
/** A click on this (the field the keyboard opened for) is the person's own, not a ghost. */
let ghostSpares = null;

function swallowGhostClick(event) {
  if (Date.now() > ghostUntil) {
    disarmGhost();
    return;
  }
  if (ghostSpares && event.target instanceof Node && ghostSpares.contains(event.target)) {
    if (event.type === 'click') disarmGhost();
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation?.();
  if (event.type === 'click') disarmGhost();
}

/* Not `pointerup`: the click and the mouseup are what land on the wrong thing.
 * Swallowing the pointerup as well starved every press-feedback listener of its
 * release, and a row stayed lit (`is-pressed`) until the next touch. */
const GHOST_TYPES = ['click', 'mouseup'];

function disarmGhost() {
  if (!ghostArmed) return;
  ghostArmed = false;
  for (const type of GHOST_TYPES) {
    globalThis.document?.removeEventListener(type, swallowGhostClick, true);
  }
}

function armGhost(spare = null, ms = GHOST_CLICK_MS) {
  ghostSpares = spare;
  ghostUntil = Date.now() + ms;
  if (ghostArmed) return;
  ghostArmed = true;
  for (const type of GHOST_TYPES) {
    globalThis.document?.addEventListener(type, swallowGhostClick, true);
  }
  setTimeout(() => { if (Date.now() > ghostUntil) disarmGhost(); }, ms + 50);
}

/**
 * Open the keyboard.
 *
 * @param {object} options
 * @param {(text: string) => void} options.onText   a printable string was typed
 * @param {(key: string) => void}  options.onKey    Enter / Backspace / Escape
 * @param {() => void}            [options.onClose] the user dismissed it
 * @param {string}                [options.label]   what is being typed into
 * @returns {{ close: () => void }}
 */
export function openKeyboard({ onText, onKey, onClose = null, onDismiss = null, label = '' } = {}) {
  closeKeyboard();
  // Built once and kept (prebuilt in idle time where it can be): building
  // forty keys and measuring them on the focusing tap was a 54-109 ms task,
  // and the keys came 175-285 ms after the touch (uiqa crawl, kitchen Pi 5,
  // 2026-11-27). A second open only re-attaches the same keys.
  const k = keyboardKit();
  k.h = { onText, onKey, onDismiss };
  if (k.state.shift || k.state.symbols || k.state.capsLock) {
    k.state.shift = false;
    k.state.symbols = false;
    k.state.capsLock = false;
    k.paint();
  }
  k.label.textContent = label;
  k.root.setAttribute('aria-label', label ? `Keyboard for ${isolate(label)}` : 'On-screen keyboard');
  k.root.classList.remove('is-open');
  const { root } = k;

  // Open in the same frame as the sheet's room for it (keyboard.css): no
  // frame of the board under a shrunken sheet.
  root.classList.add('is-open');
  document.body.appendChild(root);

  const session = { root, onClose };
  setKeyboardSession(session);
  k.session = session;
  /* What it covers, for whatever has to stay above it: a sheet or a full
   * screen insets its bottom by this (keyboard.css), so what is under the keys
   * scrolls up into view instead of standing unreachable behind them. The
   * layout height, not the box: the keyboard is still sliding in (a
   * transform) when this is read. Measured once per glass size: reading it
   * on every open forced a layout inside the tap. */
  const size = `${globalThis.innerWidth}x${globalThis.innerHeight}`;
  if (k.size !== size || !k.height) {
    k.height = root.offsetHeight || 0;
    k.size = size;
  }
  // Written only when it changes, and left in place on close (it only acts
  // under `hd-kbd-open`): a custom property on the root restyles every
  // element in the document, a 28-40 ms recalculation on every open.
  const px = `${k.height}px`;
  if (document.documentElement.style.getPropertyValue('--hd-kbd-height') !== px) {
    document.documentElement.style.setProperty('--hd-kbd-height', px);
  }
  document.documentElement.classList.add('hd-kbd-open');
  return { close: closeKeyboard };
}

let kit = null;

/** The keyboard's DOM and its state, built on first need and kept. */
function keyboardKit() {
  if (kit) return kit;
  const k = { h: {}, session: null, height: 0, size: '' };
  const state = { shift: false, symbols: false, capsLock: false };
  k.state = state;
  const keysHost = el('div', { class: 'hd-kbd__keys' });

  const press = (fn) => ({
    // `pointerdown` rather than `click`, and prevented: the default action of
    // pressing a button is to focus it, which would pull focus out of the field
    // being typed into and send the next key nowhere.
    pointerdown: (event) => {
      event.preventDefault();
      event.stopPropagation();
      const session = k.session;
      fn();
      // This press took the keyboard away: the tap's click is not for what is under it.
      if (keyboardSession() !== session) armGhost();
      // A key that does not visibly respond on a touchscreen gets pressed
      // twice, so it lights for long enough to be seen and then clears.
      //
      // Held in a local, not read off the event: `currentTarget` is only valid
      // while the event is being dispatched and is null by the time a timeout
      // runs. Reading it late threw inside the timer — where nothing catches it
      // — so the class was added and never removed, and every key on the board
      // stayed lit after the first touch.
      const keyEl = event.currentTarget;
      keyEl.classList.add('is-pressed');
      setTimeout(() => keyEl.classList.remove('is-pressed'), 120);
    },
  });

  const key = (label_, onPress, { wide = null, extraClass = null, aria = null } = {}) =>
    el('button', {
      class: ['hd-kbd__key', wide ? `hd-kbd__key--${wide}` : null, extraClass],
      attrs: { type: 'button', 'aria-label': aria ?? label_, tabindex: '-1' },
      children: [typeof label_ === 'string' ? el('span', { text: label_ }) : label_],
      on: press(onPress),
    });

  const typeText = (text) => {
    k.h.onText?.(text);
    // One-shot shift, the way every phone keyboard behaves. Caps lock is the
    // opt-out, reached by pressing shift twice.
    if (state.shift && !state.capsLock) {
      state.shift = false;
      paint();
    }
  };

  const paint = () => {
    const shifted = state.shift || state.capsLock;
    const rows = state.symbols ? SYMBOLS : LETTERS;

    const numberRow = el('div', {
      class: 'hd-kbd__row',
      children: DIGITS.map((digit) => key(digit, () => typeText(digit))),
    });

    const letterRows = rows.map((row, index) =>
      el('div', {
        class: 'hd-kbd__row',
        children: [
          // Shift and backspace flank the last letter row, where a thumb
          // expects them.
          index === rows.length - 1
            ? key(
                '⇧',
                () => {
                  if (state.shift && !state.capsLock) {
                    state.capsLock = true;
                  } else if (state.capsLock) {
                    state.capsLock = false;
                    state.shift = false;
                  } else {
                    state.shift = true;
                  }
                  paint();
                },
                {
                  wide: 'mod',
                  extraClass: state.capsLock
                    ? 'is-locked'
                    : state.shift
                      ? 'is-active'
                      : null,
                  aria: state.capsLock ? 'Caps lock on' : 'Shift',
                },
              )
            : null,
          ...row.map((character) => {
            const shown = shifted ? character.toUpperCase() : character;
            return key(shown, () => typeText(shown));
          }),
          index === rows.length - 1
            ? key(iconEl(ICONS.backspace, { size: 22 }), () => k.h.onKey?.('Backspace'), {
                wide: 'mod',
                aria: 'Backspace',
              })
            : null,
        ].filter(Boolean),
      }),
    );

    const bottomRow = el('div', {
      class: 'hd-kbd__row',
      children: [
        key(state.symbols ? 'ABC' : '?123', () => {
          state.symbols = !state.symbols;
          paint();
        }, { wide: 'mod' }),
        key('space', () => typeText(' '), { wide: 'space', aria: 'Space' }),
        key('Enter', () => k.h.onKey?.('Enter'), { wide: 'enter', extraClass: 'hd-kbd__key--go' }),
      ],
    });

    keysHost.replaceChildren(numberRow, ...letterRows, bottomRow);
  };
  k.paint = paint;
  paint();

  k.label = el('div', { class: 'hd-kbd__label', attrs: { ...NAME } });
  k.root = el('div', {
    class: 'hd-kbd',
    attrs: { role: 'group', 'aria-label': 'On-screen keyboard' },
    children: [
      el('div', {
        class: 'hd-kbd__bar',
        children: [
          k.label,
          el('button', {
            class: 'hd-kbd__close',
            attrs: { type: 'button', 'aria-label': 'Close keyboard', tabindex: '-1' },
            children: [iconEl(ICONS.close, { size: 22 })],
            on: press(() => {
              const dismiss = k.h.onDismiss;
              closeKeyboard();
              dismiss?.();
            }),
          }),
        ],
      }),
      keysHost,
    ],
  });

  // The whole panel refuses focus, not just the keys: a stray tap on the gap
  // between two keys would otherwise blur the field.
  k.root.addEventListener('pointerdown', (event) => event.preventDefault());
  kit = k;
  return k;
}

/** Build the keyboard ahead, in idle time, so its first open only attaches it. */
export function prepareKeyboard() {
  keyboardKit();
}

/** Tests: forget the kept keys. */
export function _resetKit() {
  kit = null;
}

/** Whether a field can still be typed into: in the page, not inert, not hidden. */
export function fieldUsable(field) {
  if (!field.isConnected) return false;
  if (field.closest('[inert], [hidden]')) return false;
  // Hidden by a class (a sheet closed by CSS): only where the engine can tell.
  if (typeof field.checkVisibility === 'function' && !field.checkVisibility()) return false;
  return true;
}

/**
 * Close the keyboard when the field it is typing into goes away: its sheet
 * closed, its tile rebuilt, its layer made inert. Without this the keys stood
 * over the page typing into nothing, with the page still lifted and inset.
 * Checked once per frame at most, after the mutations that could matter.
 * Returns the stop.
 */
function guardField(field) {
  const MO = globalThis.MutationObserver;
  if (!MO || !document.body) return () => {};
  let frame = 0;
  const check = () => {
    frame = 0;
    if (keyboardSession()?.field === field && !fieldUsable(field)) closeKeyboard();
  };
  const observer = new MO(() => {
    if (!frame) frame = requestAnimationFrame(check);
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['hidden', 'inert', 'class', 'style'],
  });
  return () => {
    observer.disconnect();
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  };
}

/**
 * Open the keyboard for one of our own fields.
 *
 * Everything here is what makes a synthetic key indistinguishable from a real
 * one to a widget: the value is spliced at the caret rather than appended, the
 * caret moves, and `input` fires so a listener sees the change. `change` is
 * only fired on Enter, matching what a real keyboard does — firing it per
 * character would make an `input_text` widget call a service on every letter.
 *
 * Called by keyboard.js, which has already turned a phone away (hasNativeKeyboard).
 */
export function openKeyboardFor(field, { label = '' } = {}) {
  // Asked twice for one field (its own focus listener and the panel's
  // focusin both fire): one keyboard, not a rebuilt one.
  if (keyboardSession()?.field === field) return { close: closeKeyboard };
  /* Put away by the user (its ×, or Enter), the field lets go of focus too:
   * a field that keeps it never fires `focus` again, so a second tap on it
   * would bring no keyboard back. */
  const letGo = () => {
    if (document.activeElement === field) field.blur();
  };
  const splice = (text) => {
    const start = field.selectionStart ?? field.value.length;
    const end = field.selectionEnd ?? start;
    field.value = field.value.slice(0, start) + text + field.value.slice(end);
    const caret = start + text.length;
    field.setSelectionRange?.(caret, caret);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  };

  const session = openKeyboard({
    label: label || field.getAttribute('aria-label') || field.placeholder || '',
    onDismiss: letGo,
    onText: splice,
    onKey: (name) => {
      if (name === 'Backspace') {
        const start = field.selectionStart ?? field.value.length;
        const end = field.selectionEnd ?? start;
        if (end > start) {
          field.value = field.value.slice(0, start) + field.value.slice(end);
          field.setSelectionRange?.(start, start);
        } else if (start > 0) {
          field.value = field.value.slice(0, start - 1) + field.value.slice(start);
          field.setSelectionRange?.(start - 1, start - 1);
        }
        field.dispatchEvent(new Event('input', { bubbles: true }));
        return;
      }
      if (name === 'Enter') {
        field.dispatchEvent(new Event('change', { bubbles: true }));
        // A field inside a form should submit it, which is how the to-do tile
        // adds an item.
        field.form?.requestSubmit?.();
        closeKeyboard();
        letGo();
      }
    },
  });
  const current = keyboardSession();
  if (current) {
    current.field = field;
    current.guard = guardField(field);
  }
  /* The same thing the other way: the tap that focused the field still owes
   * its click, and the sheet it is in has just made room for the keys (it
   * shrank or moved, keyboard.css), so that click can land on the backdrop
   * that now stands where the field was (an 800x480 sheet closed itself the
   * moment its search field was tapped). Only a click on the field is let by. */
  // The focusing tap's click follows its focus within a frame or two. A
  // focus no tap made (a dialog's autofocus, a script) owes no click.
  const { at: lastPointerDown, target: lastPointerTarget } = lastTap();
  const tapped = lastPointerTarget instanceof Node
    && (field.contains(lastPointerTarget) || Boolean(field.labels?.[0]?.contains(lastPointerTarget)));
  if (tapped && Date.now() - lastPointerDown < 400) armGhost(field, 450);

  // On the next frame, with that frame's own layout: measured here, inside the
  // tap, it forced a second layout of the whole page.
  requestAnimationFrame(() => {
    if (keyboardSession()?.field === field) liftAboveKeyboard(field);
  });
  return session;
}

/**
 * Slide the page up far enough to see the field being typed into.
 *
 * A panel's canvas is exactly the size of the screen — it does not scroll — so
 * a to-do tile in the bottom third would sit underneath the keyboard, and you
 * would be typing into something you cannot see. `scrollIntoView` does nothing
 * on a page with nowhere to scroll; a transform is the only thing that moves it.
 */
function liftAboveKeyboard(field) {
  const panel = document.querySelector('.hd-kbd');
  if (!panel) return;
  /* A field in a sheet or a full screen that scrolls (now inset above the
   * keys, keyboard.css) is scrolled into view there first; only what still
   * sits under the keys lifts the page. */
  try {
    field.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  } catch {
    // jsdom and old engines: the lift below still applies.
  }
  /* Where the keyboard WILL stand: the layout height off the viewport's foot.
   * Its box is no use here: it is still translated off-screen, sliding in,
   * so `top` read the viewport's bottom and the page never lifted. */
  const height = kit?.height || panel.offsetHeight;
  const keyboardTop = height > 0 && globalThis.innerHeight
    ? globalThis.innerHeight - height
    : panel.getBoundingClientRect().top;
  const fieldBottom = field.getBoundingClientRect().bottom;
  // A margin, so the field is *comfortably* clear rather than touching the
  // top row of keys.
  const overlap = fieldBottom + 16 - keyboardTop;
  if (overlap > 0) setLift(overlap);
}

function setLift(pixels) {
  // Cleared by `closeKeyboard`, which runs whoever dismissed the keyboard —
  // the user, the screensaver, a directive — so the lift cannot outlive it.
  document.documentElement.style.setProperty('--hd-kbd-lift', `${Math.round(pixels)}px`);
  // The class is what lets the canvas carry a transform *only while lifted*.
  // An unconditional `transform: translateY(0)` still computes to an identity
  // matrix, and any transformed ancestor is the containing block for fixed
  // descendants — it was one of the wrappers trapping the expanded camera in
  // its own grid cell. No lift, no transform, no containment.
  document.documentElement.classList.add('hd-kbd-lifted');
}
