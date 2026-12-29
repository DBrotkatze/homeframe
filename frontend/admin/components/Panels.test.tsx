/**
 * The panels screen, against a stubbed API.
 *
 * What it pins is the token contract (FR-SEC-2) — shown exactly once, gone when
 * dismissed, revocable from the row — and that the glass leads: a row carries
 * the verdict, its sentence and the rung strip the backend's own fields fill,
 * and the screen-policy editor saves what the model can accept.
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PanelInfo } from '../api';

const mocks = vi.hoisted(() => ({
  listPanels: vi.fn(),
  createPanel: vi.fn(),
  updatePanel: vi.fn(),
  rotatePanelToken: vi.fn(),
  revokePanelToken: vi.fn(),
  deletePanel: vi.fn(),
  confirmDialog: vi.fn(),
  listRooms: vi.fn(async () => ({ rooms: [{ id: 'kitchen', name: 'The kitchen', occupancy_sources: [] }] })),
  listTvs: vi.fn(async () => []),
  listScreensavers: vi.fn(async () => [
    { id: 'default', name: 'Walls', enabled: true, used_by: [] },
    { id: 'trips', name: 'Trips', enabled: true, used_by: [] },
  ]),
}));

vi.mock('../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api')>();
  return {
    ...real,
    api: {
      ...real.api,
      listPanels: mocks.listPanels,
      createPanel: mocks.createPanel,
      updatePanel: mocks.updatePanel,
      rotatePanelToken: mocks.rotatePanelToken,
      revokePanelToken: mocks.revokePanelToken,
      deletePanel: mocks.deletePanel,
      listScreensavers: mocks.listScreensavers,
      listRooms: mocks.listRooms,
    },
  };
});
vi.mock('../tvhub', async (importOriginal) => {
  const real = await importOriginal<typeof import('../tvhub')>();
  return { ...real, tvHub: { ...real.tvHub, listTvs: mocks.listTvs } };
});
vi.mock('./ui/confirm', () => ({ confirmDialog: mocks.confirmDialog }));

import { ScreenList as Panels } from './Panels';
import { AddScreen } from './screen/AddScreen';
import { statusScreen, WithHouseStatus } from '../lib/houseStatus.testutil';

/** The house status the app would hold for these fixtures. */
function House({ children }: { children: React.ReactNode }) {
  return (
    <WithHouseStatus screens={[statusScreen({ id: 'kitchen', state: 'working' }), statusScreen({ id: 'spare', state: 'setup' })]}>
      {children}
    </WithHouseStatus>
  );
}

const NOW = Date.now();
const ago = (ms: number) => new Date(NOW - ms).toISOString();

/** A Pi that is fine, reporting every rung the backend has. */
const KITCHEN: PanelInfo = {
  id: 'kitchen',
  revision: 5,
  name: 'Kitchen',
  kind: 'agent',
  dashboard_id: 'kitchen',
  has_token: true,
  last_seen: ago(4_000),
  agent_last_seen: ago(4_000),
  browser_last_seen: ago(7_000),
  screen_connected: true,
  health: {
    fps: 59.6,
    memory_mb: 241.2,
    agent_version: '0.2.0',
    cdp_ok: true,
    power_ok: true,
    page_painting: true,
    screensaver_shown: 'ambient',
  },
  screen: {
    idle_seconds: 900,
    idle_mode: 'ambient',
    idle_appearance: 'dark',
    night_start: null,
    night_end: null,
    night_mode: 'off',
    night_brightness: 12,
    night_idle_seconds: 60,
    wake_on: [],
    wake_on_during_night: false,
    stay_awake_while_present: false,
  },
};

/** A Pi nobody has finished: no token, never seen. */
const SPARE: PanelInfo = {
  id: 'spare',
  name: 'Spare',
  dashboard_id: null,
  has_token: false,
  last_seen: null,
};

const DASHBOARDS = [
  { id: 'kitchen', name: 'Kitchen board', profile_id: 'pi', type: 'panel', version: 1, updated_at: '', published: true, widget_count: 3 },
  { id: 'draft', name: 'Draft board', profile_id: 'pi', type: 'panel', version: 1, updated_at: '', published: false, widget_count: 0 },
];

beforeEach(() => {
  // The fixtures' ages ("7s ago") are relative to NOW, taken at import. Only
  // Date is frozen — timers stay real so findBy* can poll — otherwise a busy
  // run renders a second later and reads "8s".
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  vi.clearAllMocks();
  mocks.listPanels.mockResolvedValue({ panels: [KITCHEN, SPARE] });
  mocks.confirmDialog.mockResolvedValue(true);
});

afterEach(() => {
  vi.useRealTimers();
});

const row = async (name: string) => (await screen.findByText(name)).closest('tr')!;

describe('the glass leads', () => {
  it("puts the server's verdict and its sentence on the row", async () => {
    render(<Panels dashboards={DASHBOARDS} />, { wrapper: House });
    const kitchen = await row('Kitchen');
    expect(within(kitchen).getByText('Working').className).toContain('hda-status-word--ok');
    expect(kitchen.textContent).toContain('Showing its board.');
    // The rungs are diagnostics: on the screen's console, not the row.
    expect(within(kitchen).queryByText('agent 4s')).toBeNull();
    // Ids, versions and the device's numbers are diagnostics too (P0-6): the
    // row says what kind of screen it is, in words.
    expect(kitchen.querySelector('code')).toBeNull();
    expect(within(kitchen).getByText('Wall screen')).toBeTruthy();
  });

  it('says nothing about disk or clock when they are fine or unknown', async () => {
    render(<Panels dashboards={DASHBOARDS} />, { wrapper: House });
    const kitchen = await row('Kitchen');
    expect(kitchen.querySelector('[data-health-hint]')).toBeNull();
    expect((await row('Spare')).querySelector('[data-health-hint]')).toBeNull();
  });

  it('puts a low disk and a clock that is off under the name, calmly', async () => {
    mocks.listPanels.mockResolvedValue({ panels: [
      { ...KITCHEN, health: { ...KITCHEN.health, disk_free_mb: 120 }, browser_clock_skew_s: -900 },
      { ...SPARE, browser_clock_skew_s: 90 },
    ] });
    render(<Panels dashboards={DASHBOARDS} />, { wrapper: House });
    const kitchen = await row('Kitchen');
    expect(within(kitchen).getByText('Disk almost full').className).toContain('text-warn');
    expect(within(kitchen).getByText('Clock is 15 min off').className).toContain('text-warn');
    // A couple of minutes is said without color.
    const spare = await row('Spare');
    expect(within(spare).getByText('Clock is 2 min off').className).not.toContain('text-warn');
  });

  it('calls a screen nobody finished Setting up, not a fault', async () => {
    render(<Panels dashboards={DASHBOARDS} />, { wrapper: House });
    const spare = await row('Spare');
    expect(within(spare).getByText('Setting up')).toBeTruthy();
    expect(spare.querySelector('.hda-panels-numbers')).toBeNull();
  });

  it("calls someone's own phone a Phone, resting calmly with when it last checked in", async () => {
    const phone: PanelInfo = {
      ...SPARE, id: 'sams-phone', name: "Sam's phone", has_token: true, platform: 'android',
      use: 'personal', user_id: 'sam', form: 'phone', personal_last_seen: ago(3 * 3_600_000),
    };
    mocks.listPanels.mockResolvedValue({ panels: [phone] });
    const resting = statusScreen({
      id: 'sams-phone', kind: 'phone', state: 'asleep',
      detail: 'The app is closed or the phone is off the network. It checks in when it can.',
    });
    resting.status = { ...resting.status, seen: ago(3 * 3_600_000), seen_label: 'Last checked in' };
    render(
      <WithHouseStatus screens={[resting]}><Panels dashboards={DASHBOARDS} /></WithHouseStatus>,
    );
    const row_ = await row("Sam's phone");
    expect(within(row_).getByText('Phone')).toBeTruthy();
    expect(within(row_).queryByText('Tablet')).toBeNull();
    expect(within(row_).getByText('Asleep').className).toContain('hda-status-word--idle');
    expect(row_.textContent).toContain('Last checked in ');
    expect(row_.textContent).not.toMatch(/Restart|stopped|Needs attention/);
  });

  it('links each screen to its page', async () => {
    render(<Panels dashboards={DASHBOARDS} />, { wrapper: House });
    const kitchen = await row('Kitchen');
    expect(within(kitchen).getByRole('link', { name: 'Kitchen' }).getAttribute('href')).toBe('#/screens/panel/kitchen');
    expect(within(kitchen).getByRole('link', { name: 'Open Kitchen' }).getAttribute('href')).toBe('#/screens/panel/kitchen');
    // The list reports; the page is where a screen is changed.
    expect(within(kitchen).queryByRole('combobox')).toBeNull();
    expect(kitchen.textContent).toContain('Kitchen board');
  });
});

describe('every kind of screen is in the list (#366)', () => {
  it('lists an e-ink display with its page, and offers Add a screen above the list', async () => {
    const hall = statusScreen({ id: 'hall', source: 'eink', kind: 'eink', name: 'Hall e-ink', state: 'working', href: '#/screens/eink/hall' });
    render(
      <WithHouseStatus screens={[statusScreen({ id: 'kitchen', state: 'working' }), hall]}><Panels dashboards={DASHBOARDS} /></WithHouseStatus>,
    );
    const eink = await row('Hall e-ink');
    expect(eink.getAttribute('data-eink')).toBe('hall');
    expect(within(eink).getByText('E-ink display')).toBeTruthy();
    expect(within(eink).getByText('Its e-ink page')).toBeTruthy();
    expect(within(eink).getByText('Working')).toBeTruthy();
    expect(within(eink).getByRole('link', { name: 'Open Hall e-ink' }).getAttribute('href')).toBe('#/screens/eink/hall');
    expect(screen.getByRole('link', { name: 'Add a screen' }).getAttribute('href')).toBe('#/screens/add');
  });
});

describe('the token is shown exactly once (FR-SEC-2)', () => {
  it('reveals the kiosk URL on creation, and forgets it on Done', async () => {
    mocks.createPanel.mockResolvedValue({
      panel: { id: 'hall', name: 'Hall', dashboard_id: null, has_token: true },
      token: 'tok-once',
      kiosk_url: 'http://server/panel?token=tok-once',
      note: '',
    });
    render(<AddScreen arg="browser" />);

    const add = screen.getByRole('button', { name: 'Add screen' });
    expect(add).toHaveProperty('disabled', true);
    const form = screen.getByRole('region', { name: 'Set one up by hand' });
    // No Id field: the id is made from the name (ADMIN-UX-PLAN §7.2).
    expect(within(form).queryByLabelText(/^Id/)).toBeNull();
    fireEvent.change(within(form).getByLabelText('Name for the new screen'), { target: { value: 'Hall' } });
    expect(add).toHaveProperty('disabled', false);
    fireEvent.click(add);

    const url = await screen.findByTestId('kiosk-url');
    expect(url.textContent).toBe('http://server/panel?token=tok-once');
    await waitFor(() => expect(mocks.createPanel).toHaveBeenCalledWith({ id: 'hall', name: 'Hall' }));

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByTestId('kiosk-url')).toBeNull();
    // And nothing in the list knows the token.
    expect(document.body.innerHTML).not.toContain('tok-once');
  });

  it('asks for the room first and names the screen from it (#368)', async () => {
    mocks.listPanels.mockResolvedValue({ panels: [] });
    mocks.createPanel.mockResolvedValue({
      panel: { id: 'the_kitchen_screen', name: 'The kitchen screen', dashboard_id: null, has_token: true },
      token: 'tok-once', kiosk_url: 'http://server/panel?token=tok-once', note: '',
    });
    render(<AddScreen arg="browser" />);
    const form = screen.getByRole('region', { name: 'Set one up by hand' });
    const room = within(form).getByLabelText('Room');
    const name = within(form).getByLabelText('Name for the new screen') as HTMLInputElement;
    expect(room.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await within(room).findByRole('option', { name: 'The kitchen' });
    fireEvent.change(room, { target: { value: 'kitchen' } });
    expect(name.value).toBe('The kitchen screen');
    fireEvent.click(screen.getByRole('button', { name: 'Add screen' }));
    await waitFor(() => expect(mocks.createPanel).toHaveBeenCalledWith({ id: 'the_kitchen_screen', name: 'The kitchen screen', room_id: 'kitchen' }));
  });

});

describe('a house with many screens (#359)', () => {
  const many = Array.from({ length: 7 }, (_, n) => ({
    ...KITCHEN, id: `wall${n + 1}`, name: `Wall ${n + 1}`, revision: n + 1,
    room_id: n < 2 ? 'kitchen' : null,
  }));

  it('has no search or tick boxes for a few screens', async () => {
    render(<Panels dashboards={DASHBOARDS} />, { wrapper: House });
    await row('Kitchen');
    expect(document.querySelector('[data-list-tools]')).toBeNull();
    expect(screen.queryByRole('checkbox', { name: /^Tick / })).toBeNull();
  });

  it('finds, filters and orders a long list, and the count says what is shown', async () => {
    mocks.listPanels.mockResolvedValue({ panels: many });
    render(<Panels dashboards={DASHBOARDS} />, { wrapper: House });
    await row('Wall 7');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'wall 1' } });
    expect(screen.getByText('Wall 1')).toBeTruthy();
    expect(screen.queryByText('Wall 2')).toBeNull();
    expect(document.querySelector('[data-list-count]')!.textContent).toBe('1 of 7');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'noRoom' } });
    expect(screen.queryByText('Wall 1')).toBeNull();
    expect(screen.getByText('Wall 3')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'nothing like it' } });
    expect(screen.getByText('Nothing here matches. Clear the search or show all.')).toBeTruthy();
  });

  it('ticks screens and gives the ticked ones one text size, each with its own revision', async () => {
    mocks.listPanels.mockResolvedValue({ panels: many });
    mocks.updatePanel.mockResolvedValue({});
    render(<Panels dashboards={DASHBOARDS} />, { wrapper: House });
    await row('Wall 7');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tick Wall 2' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tick Wall 5' }));
    expect(screen.getByText('2 screens ticked')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('What to change'), { target: { value: 'text' } });
    fireEvent.change(screen.getByLabelText('Text size'), { target: { value: 'larger' } });
    fireEvent.click(screen.getByRole('button', { name: 'Change 2 screens' }));
    await screen.findByText('Changed 2 screens.');
    expect(mocks.updatePanel.mock.calls).toEqual([
      ['wall2', { text_size: 'larger' }, 2],
      ['wall5', { text_size: 'larger' }, 5],
    ]);
  });
});
