/**
 * Shared calendars and who their events are for (#365): a house calendar is
 * nobody's own under People, so here it says who its leave-bys reach.
 * Made-up people and calendars.
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api', () => ({
  ApiError: class extends Error {},
  api: {
    listPeople: vi.fn(),
    searchEntities: vi.fn(),
  },
}));

import { api } from '../api';
import type { Appearance } from '../types';
import { _resetEntityCache } from './EntityPicker';
import { HouseCalendarGoers, ownersOf } from './HouseCalendarGoers';

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;

const PEOPLE = [
  { id: 'person_alex', entity_id: 'person.alex', name: 'Alex', calendars: ['calendar.alex'] },
  { id: 'person_sam', entity_id: 'person.sam', name: 'Sam', calendars: ['calendar.sam', 'calendar.family'] },
  { id: 'kid_local', entity_id: '', name: 'Local', calendars: [] },
];

let latest: Appearance | null = null;
function Harness({ start }: { start: Appearance }) {
  const [settings, setSettings] = useState(start);
  latest = settings;
  return <HouseCalendarGoers settings={settings} patch={(change) => setSettings({ ...settings, ...change })} />;
}

beforeEach(() => {
  _resetEntityCache();
  latest = null;
  mocked.searchEntities?.mockResolvedValue({ total: 0, entities: [] });
  mocked.listPeople?.mockResolvedValue({ people: PEOPLE });
});

describe('shared calendars', () => {
  it('says who a shared calendar is for, and saves the people chosen', async () => {
    render(<Harness start={{ calendar_goers: { 'calendar.house': { who: 'everyone', people: [] } } } as unknown as Appearance} />);
    expect(screen.getByText('calendar.house')).toBeTruthy();
    const who = screen.getByLabelText('Who its events are for') as HTMLSelectElement;
    expect(who.value).toBe('everyone');
    expect([...who.options].map((o) => o.textContent)).toEqual([
      'Everyone in People', 'The people chosen here', 'Only the people named in the title',
    ]);
    fireEvent.change(who, { target: { value: 'people' } });
    // Only household people with a Home Assistant person, and a warning while nobody is chosen.
    await waitFor(() => expect(screen.getByLabelText('Sam')).toBeTruthy());
    expect(screen.queryByLabelText('Local')).toBeNull();
    expect(screen.getByText(/Nobody is chosen/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Sam'));
    expect(latest?.calendar_goers).toEqual({ 'calendar.house': { who: 'people', people: ['person.sam'] } });
    expect(screen.queryByText(/Nobody is chosen/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Stop using calendar.house as a shared calendar' }));
    expect(latest?.calendar_goers).toEqual({});
  });

  it('says when the calendar is already someone’s own', async () => {
    render(<Harness start={{ calendar_goers: { 'calendar.family': { who: 'title', people: [] } } } as unknown as Appearance} />);
    await waitFor(() => expect(screen.getByText(/Already a calendar of Sam under People/)).toBeTruthy());
    expect(ownersOf('calendar.family', PEOPLE as never)).toEqual(['Sam']);
    expect(ownersOf('calendar.house', PEOPLE as never)).toEqual([]);
  });
});
