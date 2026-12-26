/* The window face shown once, laid out (issue 331): held unseen until its
 * states are in and what it waits for has settled, then shown once; the
 * first face of a page only; never left unseen past the ceiling. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readRuntimeCss } from '../../tools/runtime-css.mjs';
import { REVEAL_CEILING_MS, _resetReveal, holdUntilLaidOut } from './window-reveal.js';

const html = () => document.documentElement;
/** Let the promise chain and the frame it waits for run. */
const settle = () => vi.advanceTimersByTimeAsync(100);

beforeEach(() => {
  _resetReveal();
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', (fn) => setTimeout(fn, 16));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  html().classList.remove('hd-win-assembling');
});

describe('the first window face of a page', () => {
  it('is unseen, with the photo, until its states are in and the card has settled', async () => {
    const root = document.createElement('div');
    let cardIn;
    const card = new Promise((resolve) => { cardIn = resolve; });
    const hold = holdUntilLaidOut(root, { waits: [card] });
    expect(root.classList.contains('is-assembling')).toBe(true);
    expect(html().classList.contains('hd-win-assembling')).toBe(true);
    hold.statesIn();
    await settle();
    // The card would move what is above it: still unseen.
    expect(hold.shown()).toBe(false);
    cardIn();
    await settle();
    expect(hold.shown()).toBe(true);
    expect(root.classList.contains('is-assembling')).toBe(false);
    // Not in a document, so no fade to wait for: the photo with it.
    expect(html().classList.contains('hd-win-assembling')).toBe(false);
  });

  it('is shown at the ceiling when what it waits for never comes, never left blank', async () => {
    const root = document.createElement('div');
    const hold = holdUntilLaidOut(root, { waits: [new Promise(() => {})] });
    vi.advanceTimersByTime(REVEAL_CEILING_MS - 1);
    expect(hold.shown()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(hold.shown()).toBe(true);
    expect(root.classList.contains('is-assembling')).toBe(false);
  });

  it('holds only the first face: a remount replaces a face somebody is looking at, at once', async () => {
    const first = document.createElement('div');
    holdUntilLaidOut(first).statesIn();
    await settle();
    const next = document.createElement('div');
    const hold = holdUntilLaidOut(next);
    expect(hold.shown()).toBe(true);
    expect(next.classList.contains('is-assembling')).toBe(false);
  });

  it('lets go of the page when the face goes before it was shown, and the next face holds', () => {
    const root = document.createElement('div');
    holdUntilLaidOut(root).release();
    expect(html().classList.contains('hd-win-assembling')).toBe(false);
    const next = document.createElement('div');
    expect(holdUntilLaidOut(next).shown()).toBe(false);
  });
});

describe('the sheet behind it', () => {
  const css = readRuntimeCss();
  it('enters a board on opacity alone: a transform made the wrapper the fixed card\'s box', () => {
    const at = css.indexOf('@keyframes hd-card-in');
    const block = css.slice(at, css.indexOf('}\n}', at) + 3).replace(/\/\*[\s\S]*?\*\//g, '');
    expect(block).toMatch(/opacity: 0/);
    expect(block).not.toMatch(/transform/);
  });

  it('keeps a held face and the photo off the glass, opacity only, so the face is laid out', () => {
    expect(css).toMatch(/\.hd-win\.is-assembling \{ opacity: 0; \}/);
    expect(css).toMatch(/html\.hd-win-assembling \.hd-backdrop \{ opacity: 0 !important; \}/);
  });
});
