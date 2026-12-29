/**
 * A swiped row presses its own button (#373, core/swipe.js): on a phone, for a
 * finger, past the mark — and the button is still there and still the way a
 * keyboard, a screen reader and a wall do the same thing.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { swipeRow } from './swipe.js';

function pointer(type, target, { x = 0, y = 0, kind = 'touch', id = 1 } = {}) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { clientX: x, clientY: y, pointerType: kind, pointerId: id, isPrimary: true, buttons: 1 });
  target.dispatchEvent(event);
}

function swipe(row, dx, { dy = 0, kind = 'touch' } = {}) {
  pointer('pointerdown', row, { kind });
  for (let step = 1; step <= 4; step += 1) pointer('pointermove', row, { x: (dx * step) / 4, y: (dy * step) / 4, kind });
  pointer('pointerup', row, { x: dx, y: dy, kind });
}

let row;
let done;
let pressed;

beforeEach(() => {
  document.documentElement.classList.add('hd-phone');
  row = document.createElement('div');
  Object.defineProperty(row, 'offsetWidth', { configurable: true, value: 360 });
  pressed = vi.fn();
  done = document.createElement('button');
  done.textContent = 'Done';
  done.addEventListener('click', pressed);
  row.append(done);
  document.body.append(row);
  swipeRow(row, { forward: () => done.click() });
});

afterEach(() => {
  document.documentElement.classList.remove('hd-phone');
  document.body.replaceChildren();
});

describe('a swipeable row', () => {
  it('keeps its button, which still works by itself', () => {
    expect(row.contains(done)).toBe(true);
    done.click();
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it('presses the button when swept past the mark toward its end', () => {
    swipe(row, 140);
    expect(pressed).toHaveBeenCalledTimes(1);
    // The row is back where it rests: nothing it moved is left on it.
    expect(row.style.transform).toBe('');
    expect(row.dataset.swipeArmed).toBeUndefined();
  });

  it('goes back without pressing anything when let go short of the mark', () => {
    swipe(row, 60);
    expect(pressed).not.toHaveBeenCalled();
    expect(row.style.transform).toBe('');
  });

  it('leaves a vertical drag to the page’s scroll', () => {
    swipe(row, 20, { dy: 200 });
    expect(pressed).not.toHaveBeenCalled();
    expect(row.classList.contains('is-swiping')).toBe(false);
  });

  it('does nothing toward a side with nothing behind it', () => {
    swipe(row, -200);
    expect(pressed).not.toHaveBeenCalled();
  });

  it('is for a finger on a phone only: not a mouse, not a wall', () => {
    swipe(row, 200, { kind: 'mouse' });
    expect(pressed).not.toHaveBeenCalled();
    document.documentElement.classList.remove('hd-phone');
    swipe(row, 200);
    expect(pressed).not.toHaveBeenCalled();
  });

  it('runs toward the start on a right-to-left page', () => {
    row.dir = 'rtl';
    row.style.direction = 'rtl';
    swipe(row, -140);
    expect(pressed).toHaveBeenCalledTimes(1);
  });
});
