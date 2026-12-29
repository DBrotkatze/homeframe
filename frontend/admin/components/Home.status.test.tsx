/** Home says when the house status could not be read, instead of waiting forever. */

import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api')>();
  return {
    ...real,
    api: {
      ...real.api,
      liveAlerts: vi.fn(async () => ({ alerts: [] })),
      getSetupProgress: vi.fn(async () => null),
      deviceHealth: vi.fn(async () => ({ screens: [HALL_HEALTH], counts: {}, ha: {} })),
    },
  };
});
vi.mock('../tvhub', async (importOriginal) => {
  const real = await importOriginal<typeof import('../tvhub')>();
  return { ...real, tvHub: { ...real.tvHub, health: vi.fn(async () => ({ checkin: null })) } };
});

import type { HouseStatus, ScreenHealth, StatusScreen } from '../api';
import { HouseStatusContext } from '../lib/houseStatus';
import { Home } from './Home';

const HALL: StatusScreen = {
  id: 'hall', source: 'panel', kind: 'wall', name: 'Hall screen', room_id: null, href: '#/screens/panel/hall',
  status: { state: 'offline', word: 'Offline', tone: 'alert', detail: 'It stopped answering.', seen: null },
};
const DEN: StatusScreen = {
  ...HALL, id: 'den', name: 'Den screen', href: '#/screens/panel/den',
  status: { state: 'working', word: 'Working', tone: 'ok', detail: '', seen: null },
};
const NEW: StatusScreen = {
  ...HALL, id: 'new', name: 'New screen', href: '#/screens/panel/new',
  status: { state: 'setup', word: 'Setting up', tone: 'idle', detail: '', seen: null },
};
// What the mocked Device health read above hands out (read when it is called, after this).
const HALL_HEALTH = { ...HALL, actions: { refresh: true, restart: true, update: false } } as unknown as ScreenHealth;

describe('Home without a house status', () => {
  it('says the read failed and that it keeps trying', async () => {
    render(
      <HouseStatusContext.Provider value={{ status: undefined, error: 'Server error', refresh: () => undefined }}>
        <Home />
      </HouseStatusContext.Provider>,
    );
    expect(await screen.findByText(/Could not read the screens: Server error/)).toBeTruthy();
  });
});

describe('Home with a screen that is offline (#357)', () => {
  const status: HouseStatus = {
    screens: [HALL, DEN, NEW],
    counts: { total: 3, working: 1, attention: 1, setup: 1 },
    ha: { configured: true, connected: true },
  };
  const home = () => render(
    <HouseStatusContext.Provider value={{ status, refresh: () => undefined }}>
      <Home />
    </HouseStatusContext.Provider>,
  );

  it('puts Diagnose and Restart beside it', async () => {
    home();
    const row = (await screen.findByText('Hall screen isn’t responding')).closest('li') as HTMLElement;
    expect(await within(row).findByRole('button', { name: 'Diagnose Hall screen' })).toBeTruthy();
    expect(within(row).getByRole('button', { name: 'Restart Hall screen' })).toBeTruthy();
  });

  it('counts the screen being set up, and opens the one that needs attention', async () => {
    home();
    const link = await screen.findByRole('link', { name: '1 of 3 screens working, 1 setting up' });
    expect(link.getAttribute('href')).toBe('#/screens/panel/hall');
  });
});
