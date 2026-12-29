// @vitest-environment jsdom
/**
 * Internet time in Screen time (#345): the switch that turns it on, a kid's
 * internet minutes with a bedtime that lasts until the morning, their devices
 * from the router's own list or added by hand, and the note on what each
 * router can block. A made-up family: Alex (a grown-up) and Robin (a kid
 * profile).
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
  saveConsoles: vi.fn(async (consoles: unknown) => ({ consoles, now: [] })),
  saveInternet: vi.fn(async (devices: unknown) => ({ devices, now: {}, on: true })),
  foundInternet: vi.fn(),
  switchFeature: vi.fn(async () => ({})),
  listTvs: vi.fn(async () => []),
  listRooms: vi.fn(async () => ({ rooms: [] })),
}));

vi.mock('../../api/allowance', () => ({ allowanceApi: mocks }));
vi.mock('../../tvhub', () => ({ tvHub: { listTvs: mocks.listTvs } }));
vi.mock('../../api', () => ({ ApiError: class extends Error {}, api: { switchFeature: mocks.switchFeature, features: vi.fn(async () => null) } }));
vi.mock('../../api/household', () => ({ roomsApi: { listRooms: mocks.listRooms } }));
vi.mock('../EntityPicker', () => ({
  EntityPicker: ({ label, value, onChange }: { label: string; value: string | null; onChange: (id: string | null) => void }) => (
    <label>{label}<input aria-label={label} value={value ?? ''} onChange={(event) => onChange(event.target.value || null)} /></label>
  ),
}));

import { registerCatalog } from '../../../src/core/i18n.js';
import adminWords from '../../../src/i18n/en/admin';
import { blockWords, fromFound, ROUTERS } from './Internet';
import { bedtimeWords, ScreenTime } from './ScreenTime';

registerCatalog('en', adminWords);

const PEOPLE = [
  { id: 'person_alex', name: 'Alex', kid: false },
  { id: 'local_robin', name: 'Robin', kid: true },
];
const TABLET = { id: 'tablet', name: 'Tablet', person: 'local_robin', online_entity: 'device_tracker.kid_tablet', rate: null,
  block: 'off', block_entity: 'switch.kid_tablet', router: 'unifi', active: true };
const FOUND = [
  { name: 'Kid laptop', online_entity: 'device_tracker.kid_laptop', block_entity: 'switch.kid_laptop_internet_access',
    block: 'off', router: 'fritz', platform: 'fritz' },
  { name: 'Tablet', online_entity: 'device_tracker.kid_tablet', block_entity: 'switch.kid_tablet', block: 'off', router: 'unifi', platform: 'unifi' },
];

function setup(on = true, devices: unknown[] = []) {
  return {
    allowances: [], warn_minutes: 5, kinds: ['tv', 'console', 'internet'], people: PEOPLE, today: {},
    tv: { tvs: [], apps: {} }, consoles: { consoles: [], now: [] },
    internet: { devices, now: {}, on },
  };
}

beforeEach(() => {
  mocks.setup.mockResolvedValue(setup());
  mocks.foundInternet.mockResolvedValue({ devices: FOUND });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('internet time (#345)', () => {
  it('is off until a person turns it on, and the switch is all there is then', async () => {
    mocks.setup.mockResolvedValue(setup(false));
    render(<ScreenTime version={0} />);
    const box = await screen.findByLabelText('Turn on Internet time');
    expect((box as HTMLInputElement).checked).toBe(false);
    expect(screen.queryByRole('button', { name: 'Add a device' })).toBeNull();
    expect(mocks.foundInternet).not.toHaveBeenCalled();
    fireEvent.click(box);
    await waitFor(() => expect(mocks.switchFeature).toHaveBeenCalledWith('internet_time', true));
  });

  it("adds a kid's internet minutes with a bedtime until the morning", async () => {
    render(<ScreenTime version={0} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add internet time' }));
    fireEvent.change(screen.getByLabelText(/Internet a day/), { target: { value: '90' } });
    expect(screen.queryByLabelText(/Back on at/)).toBeNull();
    fireEvent.change(screen.getAllByLabelText(/^Bedtime/).at(-1)!, { target: { value: '20:30' } });
    fireEvent.change(screen.getByLabelText(/Back on at/), { target: { value: '07:00' } });
    fireEvent.click(screen.getByLabelText('Chores first, then the internet'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' }).at(-1)!);
    await waitFor(() => expect(mocks.saveRule).toHaveBeenCalledWith({ person: 'local_robin', kind: 'internet', daily_minutes: 90,
      weekend_minutes: null, chores_first: true, bedtime: '20:30', morning: '07:00', active: true }));
    expect(bedtimeWords('20:30', '07:00')).toMatch(/^ · Bedtime 8:30\sPM to 7:00\sAM$/);
  });

  it("gives a kid one of the router's own devices, with its switch", async () => {
    render(<ScreenTime version={0} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Give Kid laptop to a kid' }));
    // The form says what this router can block (and the note below says it for every router).
    expect(screen.getAllByText(/Internet access switch, from FRITZ!Box Tools/).length).toBe(2);
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' }).at(-1)!);
    await waitFor(() => expect(mocks.saveInternet).toHaveBeenCalledWith([{
      id: 'kid-laptop', name: 'Kid laptop', person: 'local_robin', online_entity: 'device_tracker.kid_laptop', rate: null,
      block: 'off', block_entity: 'switch.kid_laptop_internet_access', router: 'fritz', active: true }]));
  });

  it("adds a device by hand that a firewall rule's switch blocks, and needs the switch", async () => {
    render(<ScreenTime version={0} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a device' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Game box' } });
    fireEvent.change(screen.getByLabelText(/^Router/), { target: { value: 'opnsense' } });
    expect((screen.getByLabelText(/How it is paused/) as HTMLSelectElement).value).toBe('on');
    const save = () => screen.getAllByRole('button', { name: 'Save' }).at(-1) as HTMLButtonElement;
    expect(save().disabled).toBe(true);
    fireEvent.change(screen.getAllByLabelText('Switch').at(-1)!, { target: { value: 'switch.block_game_box' } });
    fireEvent.click(save());
    await waitFor(() => expect(mocks.saveInternet).toHaveBeenCalledWith([expect.objectContaining({
      id: 'game-box', router: 'opnsense', block: 'on', block_entity: 'switch.block_game_box', online_entity: '' })]));
  });

  it("warns that a device that is only counted isn't paused", async () => {
    render(<ScreenTime version={0} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a device' }));
    fireEvent.change(screen.getByLabelText(/How it is paused/), { target: { value: 'none' } });
    expect(screen.getByText(/the internet stays on/)).toBeTruthy();
  });

  it('lists a device and leaves it out of the router list', async () => {
    mocks.setup.mockResolvedValue(setup(true, [TABLET]));
    render(<ScreenTime version={0} />);
    const row = (await screen.findByText('Turns off switch.kid_tablet')).closest('tr')!;
    expect(within(row).getByText('Tablet')).toBeTruthy();
    expect(row.textContent).toContain('UniFi Network');
    await screen.findByRole('button', { name: 'Give Kid laptop to a kid' });
    expect(screen.queryByRole('button', { name: 'Give Tablet to a kid' })).toBeNull();
  });

  it('says what each router can and cannot block', async () => {
    render(<ScreenTime version={0} />);
    const note = (await screen.findByText('What each router can block')).parentElement!;
    for (const words of ['UniFi Network', 'FRITZ!Box Tools', 'OPNsense', 'AdGuard Home', 'Pi-hole']) {
      expect(within(note).getByText(words)).toBeTruthy();
    }
    expect(note.textContent).toContain("Can't block one device on its own");
    expect(note.textContent).toContain('mobile data');
    expect(ROUTERS).toHaveLength(6);
  });

  it('says how a device is paused', () => {
    expect(blockWords({ ...TABLET, block: 'none', block_entity: '' } as never)).toBe('Only counted');
    expect(blockWords({ ...TABLET, block: 'script', block_entity: 'script.kid_internet' } as never)).toBe('Runs script.kid_internet');
    expect(fromFound(FOUND[0] as never, 'local_robin').person).toBe('local_robin');
  });
});
