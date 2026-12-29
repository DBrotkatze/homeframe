// @vitest-environment jsdom
/**
 * Screen time on the Chores page (#344): a kid's daily TV minutes, "chores
 * first", their apps, and the TVs that ask "Who's watching?". A made-up
 * family: Alex (a grown-up) and Robin (a kid profile), one TV in the den.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  setup: vi.fn(),
  saveRule: vi.fn(async (item: unknown) => item),
  deleteRule: vi.fn(async () => ({ deleted: 'x' })),
  adjust: vi.fn(async () => ({})),
  saveOptions: vi.fn(async (warn: number) => ({ warn_minutes: warn })),
  saveTv: vi.fn(async (tv: unknown) => tv),
  listTvs: vi.fn(),
}));

vi.mock('../../api/allowance', () => ({ allowanceApi: mocks }));
vi.mock('../../tvhub', () => ({ tvHub: { listTvs: mocks.listTvs } }));
vi.mock('../../api', () => ({ ApiError: class extends Error {} }));

import { registerCatalog } from '../../../src/core/i18n.js';
import adminWords from '../../../src/i18n/en/admin';
import { appsOf, minutesWords, ScreenTime } from './ScreenTime';

registerCatalog('en', adminWords);

const PEOPLE = [
  { id: 'person_alex', name: 'Alex', kid: false },
  { id: 'local_robin', name: 'Robin', kid: true },
];
const DEN = { id: 'den', name: 'Den', room: 'den', apps: [
  { package: 'com.example.chat', label: 'Chat' }, { package: 'org.example.reading', label: 'Reading' }] };

function setup(withRule = true) {
  return {
    allowances: withRule ? [{ person: 'local_robin', kind: 'tv', daily_minutes: 60, weekend_minutes: 90, chores_first: true, active: true }] : [],
    warn_minutes: 5,
    kinds: ['tv', 'console', 'internet'],
    people: PEOPLE,
    today: withRule ? { local_robin: { tv: { limited: true, allowed: 60, used: 25, left: 35, open: true, gate_open: true, chores_left: 0 } } } : {},
    tv: { tvs: [], apps: withRule ? { local_robin: { blocked: ['com.example.chat'], free: [] } } : {} },
  };
}

beforeEach(() => {
  mocks.setup.mockResolvedValue(setup());
  mocks.listTvs.mockResolvedValue([DEN]);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('minutes as a parent reads them', () => {
  it('says hours and minutes', () => {
    expect(minutesWords(45)).toBe('45 min');
    expect(minutesWords(60)).toBe('1 h');
    expect(minutesWords(90)).toBe('1 h 30 min');
  });

  it('lists each app the TVs have once, by name', () => {
    const other = { ...DEN, id: 'bedroom', apps: [{ package: 'com.example.chat', label: 'Chat' }, { package: 'com.example.art', label: 'Art' }] };
    expect(appsOf([DEN, other] as never).map((a) => a.label)).toEqual(['Art', 'Chat', 'Reading']);
  });
});

describe('screen time', () => {
  it("shows a kid's day: their minutes, weekends, chores first, today and their apps", async () => {
    render(<ScreenTime version={0} />);
    const row = (await screen.findByText('Robin')).closest('tr')!;
    expect(row.textContent).toContain('chores first');
    expect(row.textContent).toContain('1 h, weekends 1 h 30 min');
    expect(row.textContent).toContain('25 min used, 35 min left');
    expect(row.textContent).toContain('1 blocked, 0 free');
  });

  it("adds a kid's TV time with their apps marked", async () => {
    mocks.setup.mockResolvedValue(setup(false));
    render(<ScreenTime version={0} />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Add screen time' }))[0]!);
    fireEvent.change(screen.getByLabelText(/TV a day/), { target: { value: '45' } });
    fireEvent.click(screen.getByLabelText('Chores first, then TV'));
    fireEvent.change(screen.getByLabelText('Reading for them'), { target: { value: 'free' } });
    fireEvent.change(screen.getByLabelText('Chat for them'), { target: { value: 'blocked' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' })[0]!);
    await waitFor(() => expect(mocks.saveTv).toHaveBeenCalled());
    expect(mocks.saveRule).toHaveBeenCalledWith({ person: 'local_robin', kind: 'tv', daily_minutes: 45, weekend_minutes: null, chores_first: true, active: true });
    expect(mocks.saveTv).toHaveBeenCalledWith({ tvs: [], apps: { local_robin: { blocked: ['com.example.chat'], free: ['org.example.reading'] } } });
  });

  it('refuses minutes that are not a number', async () => {
    mocks.setup.mockResolvedValue(setup(false));
    render(<ScreenTime version={0} />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Add screen time' }))[0]!);
    fireEvent.change(screen.getByLabelText(/TV a day/), { target: { value: '' } });
    expect((screen.getAllByRole('button', { name: 'Save' })[0] as HTMLButtonElement).disabled).toBe(true);
  });

  it('picks the TVs that ask who is watching', async () => {
    render(<ScreenTime version={0} />);
    fireEvent.click(await screen.findByLabelText('Den'));
    await waitFor(() => expect(mocks.saveTv).toHaveBeenCalledWith({ tvs: ['den'], apps: setup().tv.apps }));
  });

  it('says screen time is for kids in a house without one', async () => {
    mocks.setup.mockResolvedValue({ ...setup(false), people: [PEOPLE[0]] });
    render(<ScreenTime version={0} />);
    expect(await screen.findByText(/Screen time is for kids/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add screen time' })).toBeNull();
  });

  it('saves how early the heads-up comes', async () => {
    render(<ScreenTime version={0} />);
    const field = await screen.findByLabelText(/Heads-up before/);
    fireEvent.change(field, { target: { value: '10' } });
    const section = field.closest('section') ?? document.body;
    const saves = within(section as HTMLElement).getAllByRole('button', { name: 'Save' });
    fireEvent.click(saves[saves.length - 1]!);
    await waitFor(() => expect(mocks.saveOptions).toHaveBeenCalledWith(10));
  });
});
