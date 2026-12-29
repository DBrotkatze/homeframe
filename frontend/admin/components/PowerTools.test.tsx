/**
 * The power-user tools on the page (#359): "?" lists the shortcuts, ⌘S / Ctrl+S
 * presses the page's Save, ⌘Z / Ctrl+Z the newest Undo, Jump to gives the
 * cursor back and finds devices by kind or exact id, where a device is used,
 * the board's history with who and what and a look before rolling back, a
 * board duplicated from its row, and the nightly backup.
 */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  deviceUses: vi.fn(),
  searchEntities: vi.fn(),
  listAreas: vi.fn(async () => ({ areas: [] })),
  listHaGroups: vi.fn(async () => ({ groups: {} })),
  getVersion: vi.fn(),
  duplicateDashboard: vi.fn(),
  backupSchedule: vi.fn(),
  saveBackupSchedule: vi.fn(),
  backupCopy: vi.fn(),
  whoSeesWhat: vi.fn(async () => ({ screens: [], people: [], guest_board_id: null })),
}));

vi.mock('../api', () => {
  class MockApiError extends Error {
    constructor(message: string, readonly status: number) { super(message); }
  }
  return {
    ApiError: MockApiError,
    api: new Proxy(mocks as Record<string, unknown>, {
      get: (target, key: string) => target[key] ?? (() => new Promise(() => undefined)),
    }),
  };
});

import { registerCatalog } from '../../src/core/i18n.js';
import adminWords from '../../src/i18n/en/admin';
import { _resetDeviceUses } from '../lib/deviceUses';
import { _resetEntityCache } from './EntityPicker';
import { _resetShowIds, setShowIds } from '../lib/showIds';
import { BackupSchedule } from './BackupSchedule';
import { VersionBar } from './BoardHistory';
import { DashboardList } from './Boards';
import { DeviceUsesHost, openDeviceUses } from './DeviceUses';
import { choose } from './menu.testutil';
import { pressSave, Shell, useSection } from './Shell';
import { ShortcutsHost } from './Shortcuts';
import { showUndo, UndoHost } from './ui/UndoToast';

registerCatalog('en', adminWords);

function Harness({ children }: { children?: React.ReactNode }) {
  const [section, setSection] = useSection();
  return (
    <>
      <Shell section={section} onSection={setSection}>{children ?? <p>page</p>}</Shell>
      <ShortcutsHost />
      <DeviceUsesHost />
    </>
  );
}

beforeEach(() => {
  window.location.hash = '';
  localStorage.clear();
  _resetShowIds();
  _resetDeviceUses();
  _resetEntityCache();
  mocks.deviceUses.mockResolvedValue({ uses: {
    'camera.front_door': [{ kind: 'board', id: 'porch', name: 'Porch', where: 'Front door', href: '#/design/board/porch' }],
  } });
  mocks.searchEntities.mockResolvedValue({ total: 2, entities: [
    { entity_id: 'camera.front_door', name: 'Front door', domain: 'camera', state: 'idle' },
    { entity_id: 'camera.garage', name: 'Garage', domain: 'camera', state: 'idle' },
  ] });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('the keys (#359)', () => {
  it('lists the shortcuts on "?", but not while typing', async () => {
    render(<Harness><input aria-label="Notes" /></Harness>);
    fireEvent.keyDown(screen.getByLabelText('Notes'), { key: '?' });
    expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).toBeNull();
    fireEvent.keyDown(window, { key: '?' });
    const dialog = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(dialog).getByText('Save the page you are on')).toBeTruthy();
    expect(within(dialog).getByText('Undo the last change')).toBeTruthy();
    expect(within(dialog).getByRole('switch', { name: 'Show ids' })).toBeTruthy();
  });

  it('presses the page’s Save on Ctrl S, and nothing when it cannot be pressed', () => {
    const saved = vi.fn();
    const { rerender } = render(<Harness><button type="button" data-save-shortcut="" onClick={saved}>Save</button></Harness>);
    const event = new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true });
    window.dispatchEvent(event);
    expect(saved).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
    rerender(<Harness><button type="button" data-save-shortcut="" disabled onClick={saved}>Save</button></Harness>);
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    expect(saved).toHaveBeenCalledTimes(1);
    expect(pressSave(document.createElement('div'))).toBe(false);
  });

  it('undoes the newest change on Ctrl Z, outside a field', async () => {
    const restore = vi.fn(async () => undefined);
    render(<><UndoHost /><input aria-label="Name" /></>);
    act(() => showUndo('Removed Hall', restore));
    await screen.findByText('Removed Hall');
    fireEvent.keyDown(screen.getByLabelText('Name'), { key: 'z', ctrlKey: true });
    expect(restore).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    await waitFor(() => expect(restore).toHaveBeenCalledTimes(1));
  });
});

describe('Jump to (#359)', () => {
  it('gives the cursor back where it was when it closes without going anywhere', async () => {
    render(<Harness><button type="button">Where I was</button></Harness>);
    const before = screen.getByRole('button', { name: 'Where I was' });
    before.focus();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const input = await screen.findByRole('combobox');
    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(input, { key: 'Escape' });
    await waitFor(() => expect(document.activeElement).toBe(before));
  });

  it('lists the devices of a kind, finds one by its exact id, and opens where it is used', async () => {
    render(<Harness />);
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const input = await screen.findByRole('combobox');
    fireEvent.change(input, { target: { value: 'camera' } });
    expect(await screen.findByRole('option', { name: /Front door/ })).toBeTruthy();
    expect(screen.getByRole('option', { name: /Garage/ })).toBeTruthy();
    fireEvent.change(input, { target: { value: 'camera.front_door' } });
    await waitFor(() => expect(screen.queryByRole('option', { name: /Garage/ })).toBeNull());
    const front = screen.getByRole('option', { name: /Front door/ });
    expect(front.textContent).toContain('Used on 1 board');
    // Names by default: the id is not shown.
    expect(front.textContent).not.toContain('camera.front_door');
    fireEvent.click(front);
    const dialog = await screen.findByRole('dialog', { name: /Front door/ });
    expect(within(dialog).getByRole('link', { name: 'Porch' }).getAttribute('href')).toBe('#/design/board/porch');
    expect(within(dialog).getByText('the tile Front door')).toBeTruthy();
  });
});

describe('where a device is used (#359)', () => {
  it('says so plainly when nothing uses it, and shows its id only with Show ids on', async () => {
    mocks.deviceUses.mockResolvedValue({ uses: {} });
    render(<DeviceUsesHost />);
    act(() => openDeviceUses('light.attic', 'Attic light'));
    const dialog = await screen.findByRole('dialog', { name: /Attic light/ });
    expect(await within(dialog).findByText('Not used on any board, rule, alert or screen')).toBeTruthy();
    expect(dialog.querySelector('[data-shown-id]')).toBeNull();
    act(() => setShowIds(true));
    expect(dialog.querySelector('[data-shown-id]')!.textContent).toBe('light.attic');
  });
});

describe('the board’s history (#359)', () => {
  const VERSIONS = [
    { version: 3, updated_at: '2026-12-01T10:00:00Z', name: 'Kitchen', by: 'u1', by_name: 'Sam', live: true, restored_from: 1, changes: { count: 1, removed: ['Lamp'] } },
    { version: 2, updated_at: '2026-11-30T10:00:00Z', name: 'Kitchen', by: 'u2', by_name: 'Alex', live: false, changes: { count: 1, added: ['Lamp'] } },
    { version: 1, updated_at: '2026-11-29T10:00:00Z', name: 'Kitchen', by: null, by_name: null, live: false, changes: { first: true, count: 0 } },
  ];

  it('says who published each version and what it changed', () => {
    render(<VersionBar boardId="kitchen" boardName="Kitchen" versions={VERSIONS as never} profile={undefined} onRollback={() => undefined} onDismiss={() => undefined} />);
    const three = document.querySelector('[data-version="3"]') as HTMLElement;
    expect(within(three).getByText('by Sam')).toBeTruthy();
    expect(within(three).getByText('On the screens now')).toBeTruthy();
    expect(three.textContent).toContain('Put back version 1. took off Lamp');
    // The live one has nothing to roll back to.
    expect(within(three).queryByRole('button', { name: 'Roll back' })).toBeNull();
    const two = document.querySelector('[data-version="2"]') as HTMLElement;
    expect(within(two).getByText('by Alex')).toBeTruthy();
    expect(within(two).getByText('added Lamp')).toBeTruthy();
    const one = document.querySelector('[data-version="1"]') as HTMLElement;
    expect(within(one).getByText('who published it was not kept')).toBeTruthy();
  });

  it('looks at a version in the device frame before rolling back, and says what rolling back would change', async () => {
    mocks.getVersion.mockResolvedValue({
      version: 2, name: 'Kitchen', updated_at: '', by: 'u2', by_name: 'Alex', profile_id: null,
      window: { tiles: [{ kind: 'light', entity: 'light.lamp' }] }, arrange: null, named_pages: null,
      entity_ids: ['light.lamp'], rollback_changes: { count: 1, added: ['Lamp'] },
    });
    const rollback = vi.fn();
    render(<VersionBar boardId="kitchen" boardName="Kitchen" versions={VERSIONS as never} profile={undefined} onRollback={rollback} onDismiss={() => undefined} />);
    const two = document.querySelector('[data-version="2"]') as HTMLElement;
    fireEvent.click(within(two).getByRole('button', { name: 'Look at it' }));
    const look = await waitFor(() => {
      const found = document.querySelector('[data-version-look="2"]') as HTMLElement | null;
      if (!found) throw new Error('no look yet');
      return found;
    });
    expect(mocks.getVersion).toHaveBeenCalledWith('kitchen', 2);
    const frame = within(look).getByTitle('Kitchen, version 2');
    // The draft frame with the version's arrangement posted to it: nothing saved.
    expect(frame.getAttribute('src')).toContain('draft=1');
    expect(frame.getAttribute('src')).toContain('arrange=draft');
    expect(look.textContent).toContain('Rolling back would: added Lamp');
    fireEvent.click(within(look).getByRole('button', { name: 'Roll back to v2' }));
    expect(rollback).toHaveBeenCalledWith(2);
  });
});

describe('duplicate a board from its row (#359)', () => {
  it('makes a copy, says it is a draft, and opens it', async () => {
    mocks.duplicateDashboard.mockResolvedValue({ id: 'kitchen-copy', name: 'Kitchen (copy)' });
    const opened = vi.fn();
    const refreshed = vi.fn(async () => undefined);
    render(
      <>
        <UndoHost />
        <DashboardList
          dashboards={[{ id: 'kitchen', name: 'Kitchen', kind: 'window', published: true, profile_id: 'p', pages: [] }] as never}
          profiles={[]}
          panels={[]}
          error={null}
          onOpen={opened}
          onDeleted={refreshed}
        />
      </>,
    );
    const row = (await screen.findByRole('button', { name: 'More for Kitchen' })).closest('li') as HTMLElement;
    choose(row, 'Duplicate');
    await waitFor(() => expect(opened).toHaveBeenCalledWith('kitchen-copy'));
    expect(mocks.duplicateDashboard).toHaveBeenCalledWith('kitchen');
    expect(refreshed).toHaveBeenCalled();
    expect(await screen.findByText('Made Kitchen (copy). It is a draft until you publish it.')).toBeTruthy();
  });

  it('grows a search past six boards', async () => {
    const boards = Array.from({ length: 7 }, (_, n) => ({ id: `b${n}`, name: `Board ${n + 1}`, kind: 'window', published: n % 2 === 0, profile_id: 'p', pages: [], updated_at: '' }));
    render(<DashboardList dashboards={boards as never} profiles={[]} panels={[]} error={null} onOpen={() => undefined} onDeleted={() => undefined} />);
    fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'board 7' } });
    expect(document.querySelector('[data-list-count]')!.textContent).toBe('1 of 7');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'draft' } });
    expect(document.querySelector('[data-list-count]')!.textContent).toBe('3 of 7');
  });
});

describe('the nightly backup (#359)', () => {
  const SCHEDULE = {
    enabled: true, at: '03:00', keep: 7, next_at: '2026-12-30T03:00:00+00:00',
    copies: [{ name: 'homeframe-backup-2026-12-29.json', day: '2026-12-29', at: '2026-12-29T03:00:00+00:00', size: 20480 }],
    last_copy: { name: 'homeframe-backup-2026-12-29.json', day: '2026-12-29', at: '2026-12-29T03:00:00+00:00', size: 20480 },
    last_download: { at: '2026-12-20T18:00:00+00:00', by_name: 'Sam' },
  };

  it('says when the next and last ones are, who downloaded one last, and that a copy elsewhere is still wanted', async () => {
    mocks.backupSchedule.mockResolvedValue(SCHEDULE);
    render(<BackupSchedule />);
    expect(await screen.findByRole('switch', { name: 'Make a backup each night' })).toBeTruthy();
    expect(screen.getByText('Next')).toBeTruthy();
    expect(screen.getByText(/by Sam$/)).toBeTruthy();
    expect(screen.getByText('20 KB')).toBeTruthy();
    expect(screen.getByText(/keep one somewhere else too/)).toBeTruthy();
  });

  it('turns it off and moves its time', async () => {
    mocks.backupSchedule.mockResolvedValue(SCHEDULE);
    mocks.saveBackupSchedule.mockImplementation(async (enabled: boolean, at: string) => ({ ...SCHEDULE, enabled, at }));
    render(<BackupSchedule />);
    const time = await screen.findByLabelText('At');
    fireEvent.change(time, { target: { value: '04:30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save time' }));
    expect(await screen.findByText('A backup is made each night at 04:30.')).toBeTruthy();
    expect(mocks.saveBackupSchedule).toHaveBeenCalledWith(true, '04:30');
    fireEvent.click(screen.getByRole('switch', { name: 'Make a backup each night' }));
    expect(await screen.findByText('No nightly backup. The kept ones stay.')).toBeTruthy();
    expect(mocks.saveBackupSchedule).toHaveBeenLastCalledWith(false, '04:30');
    expect(screen.getByText('None, it is off')).toBeTruthy();
  });
});
