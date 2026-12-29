/** Jump to's row spotlight (#368): found when the list arrives, scrolled to, marked, unmarked. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { rowId, SPOTLIGHT_MS, SPOTLIT, spotlight } from './spotlight';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('spotlight', () => {
  it('makes a safe element id from any row id', () => {
    expect(rowId('room', 'kitchen')).toBe('room-row-kitchen');
    expect(rowId('person', 'person.sam o"k')).toBe('person-row-person-sam-o-k');
  });

  it('waits for the row, scrolls it to the middle and marks it for a moment', () => {
    const scroll = vi.fn();
    spotlight('room-row-office');
    vi.advanceTimersByTime(450);
    // The page's list arrives later than the address.
    const row = document.createElement('li');
    row.id = 'room-row-office';
    row.scrollIntoView = scroll;
    document.body.append(row);
    vi.advanceTimersByTime(150);
    expect(scroll).toHaveBeenCalledWith({ block: 'center' });
    expect(row.classList.contains(SPOTLIT)).toBe(true);
    vi.advanceTimersByTime(SPOTLIGHT_MS);
    expect(row.classList.contains(SPOTLIT)).toBe(false);
  });

  it('gives up quietly on a row that never comes', () => {
    spotlight('room-row-gone', { tries: 3, every: 10 });
    vi.advanceTimersByTime(1000);
    expect(vi.getTimerCount()).toBe(0);
  });
});
