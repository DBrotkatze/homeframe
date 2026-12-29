/** Jump to's rooms and people (#368): a result opens its page at its own row. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./api', () => ({
  ApiError: class extends Error {},
  api: {
    listRooms: vi.fn(async () => ({ rooms: [{ id: 'kitchen', name: 'Kitchen' }] })),
    listPeople: vi.fn(async () => ({ people: [{ id: 'person_sam', name: 'Sam' }] })),
    helpArticles: vi.fn(async () => ({ articles: [] })),
  },
}));

import { loadJumpTargets } from './App';
import { SPOTLIT } from './lib/spotlight';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
  window.location.hash = '';
});

function row(id: string): HTMLElement {
  const li = document.createElement('li');
  li.id = id;
  li.scrollIntoView = vi.fn();
  document.body.append(li);
  return li;
}

describe('Jump to a room or a person', () => {
  it('opens Rooms at the room’s row and People at the person’s', async () => {
    const targets = await loadJumpTargets();
    const kitchen = targets.find((target) => target.label === 'Kitchen')!;
    const sam = targets.find((target) => target.label === 'Sam')!;

    kitchen.onPick();
    expect(window.location.hash).toBe('#/rooms');
    const roomRow = row('room-row-kitchen');
    vi.advanceTimersByTime(200);
    expect(roomRow.scrollIntoView).toHaveBeenCalled();
    expect(roomRow.classList.contains(SPOTLIT)).toBe(true);

    sam.onPick();
    expect(window.location.hash).toBe('#/people');
    const personRow = row('person-row-person_sam');
    vi.advanceTimersByTime(200);
    expect(personRow.classList.contains(SPOTLIT)).toBe(true);
  });
});
