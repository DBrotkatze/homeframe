/**
 * The window face is shown once, laid out (issue 331).
 *
 * A first-time user saw the clock, the player and the tiles drawn on top of
 * each other for a moment at every load, and the bedside's bright look before
 * its night. What the glass showed, frame by frame, while the board started
 * (the demo's living room, 2026-12-26):
 *
 * - The card's entrance rose on a transform (runtime/css/motion.css), and a
 *   transform on the wrapper made it the containing block of the window's
 *   `position: fixed` card: the whole face was laid out in a box of no height
 *   until the entrance ended, everything at the top of the glass. (Fixed
 *   there: the entrance is a fade now.)
 * - A board drawn on `hello` is drawn before the house's states, which come
 *   in the next message: the tiles said "—" and "Closed", then the real
 *   values, and music "started" (the new-song chip, window-playing.js).
 * - The Now Playing card is fetched after the first paint (core/lazy.js), and
 *   put above the tiles when it comes, moving what is above it.
 *
 * So the first window face of the page is held unseen (opacity only: its
 * boxes are laid out, its fonts and pictures load) with the room's photo,
 * until the states are in, the card is mounted or failed, and its fonts have
 * loaded; then it fades in once. The ground under it stays the page's own,
 * dark at night (wall-boot.js, `hd-win-night`). Not a timer: what it waits
 * for usually comes within a few frames. The ceiling is for what never comes
 * (a card that cannot load with the server away), so a screen is never left
 * blank by it.
 *
 * Only the first face: a remount (a republish, a phase that changes the
 * tiles) replaces a face somebody is looking at, and is drawn at once, as is
 * a board painted from the cache before the socket (its states are there).
 */

/** The longest the face waits for what it waits for, before it is shown anyway. */
export const REVEAL_CEILING_MS = 1500;
/** The fade it is shown with (the card's entrance, tokens/root.css --hd-motion-base). */
const FADE_MS = 220;

let shownOnce = false;
const holding = new Set();

function frame() {
  return new Promise((resolve) => {
    if (typeof globalThis.requestAnimationFrame === 'function') globalThis.requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 0);
  });
}

function stillMotion(doc) {
  if (doc?.documentElement?.dataset?.tier === 'low') return true;
  try {
    return Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  } catch {
    return false;
  }
}

/**
 * Hold `root` (a window face) unseen until `waits` have settled and its states
 * are in (`statesIn()`, called by the face once they are), at most
 * `ceilingMs`. Returns `{ statesIn, shown, release }`.
 */
export function holdUntilLaidOut(root, { waits = [], ceilingMs = REVEAL_CEILING_MS, doc = globalThis.document } = {}) {
  let statesIn;
  const states = new Promise((resolve) => { statesIn = resolve; });
  if (shownOnce) {
    return { statesIn: () => {}, shown: () => true, release: () => {} };
  }
  const html = doc?.documentElement;
  root.classList.add('is-assembling');
  holding.add(root);
  html?.classList.add('hd-win-assembling');
  let done = false;
  let timer = null;
  const letGo = () => {
    holding.delete(root);
    if (!holding.size) html?.classList.remove('hd-win-assembling');
  };
  const show = () => {
    if (done) return;
    done = true;
    shownOnce = true;
    clearTimeout(timer);
    root.classList.remove('is-assembling');
    if (root.isConnected && !stillMotion(doc) && typeof root.animate === 'function') {
      // The photo after the face: the face's own shade (window.css ::before) is
      // what dims it, and under a shade still fading in, the night's sky lit
      // the bedside for a moment.
      const fade = root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, easing: 'ease-out' });
      Promise.resolve(fade.finished).catch(() => {}).then(letGo);
    } else {
      letGo();
    }
  };
  timer = setTimeout(show, ceilingMs);
  Promise.allSettled([states, ...waits])
    // A frame on the glass, so its text has been laid out and asked for its fonts.
    .then(frame)
    .then(() => doc?.fonts?.ready)
    .catch(() => {})
    .then(show);
  return {
    statesIn: () => statesIn(),
    shown: () => done,
    release: () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      root.classList.remove('is-assembling');
      letGo();
    },
  };
}

/** For tests: as on a page that has shown nothing yet. */
export function _resetReveal() {
  shownOnce = false;
  holding.clear();
}
