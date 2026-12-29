/**
 * The power-user tools' plain parts (#359): the long lists' search and order,
 * the ticked screens' one change, Jump to's devices, where a device is used
 * in words, a tile's device swapped by its exact id, and the Show ids switch.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api', () => ({ api: {} }));

import { registerCatalog } from '../../src/core/i18n.js';
import adminWords from '../../src/i18n/en/admin';
import type { DeviceUse, PanelInfo } from '../api';
import type { Dashboard, EntityInfo } from '../types';
import { applyToScreens } from './bulkScreens';
import { usesLine, whereSaid } from './deviceUses';
import { deviceMatches, MAX_DEVICES } from './jumpDevices';
import { matches, sortBy } from './listTools';
import { _resetShowIds, setShowIds, showIds, SHOW_IDS_EVENT } from './showIds';
import { swapTileDevice } from './swapTile';
import { shownScreens } from '../components/Panels';
import { shownRooms } from '../components/Rooms';
import { shownBoards } from '../components/Boards';
import { changesLine } from '../components/BoardHistory';

registerCatalog('en', adminWords);

describe('search and order (#359)', () => {
  it('finds every typed word in any order, accents and case aside', () => {
    expect(matches('kuche tablet', 'Küche', 'Tablet by the fridge')).toBe(true);
    expect(matches('kitchen hall', 'Kitchen')).toBe(false);
    expect(matches('  ', 'anything')).toBe(true);
  });

  it('orders by a key with ties by name, numbers the way they read, empty keys last', () => {
    const rows = [{ name: 'Screen 10', room: 'Hall' }, { name: 'Screen 2', room: '' }, { name: 'Screen 1', room: 'Hall' }];
    expect(sortBy(rows, (row) => row.room, (row) => row.name).map((row) => row.name)).toEqual(['Screen 1', 'Screen 10', 'Screen 2']);
    expect(sortBy(rows, (row) => row.name, (row) => row.name).map((row) => row.name)).toEqual(['Screen 1', 'Screen 2', 'Screen 10']);
  });

  it('narrows the Screens list to what needs a look, a kind, or no room', () => {
    const rows = [
      { family: 'panel' as const, name: 'Hall', id: 'hall', roomId: 'hall', roomName: 'Hall', shows: 'Hall board', attention: false },
      { family: 'tv' as const, name: 'Den TV', id: 'den', roomId: null, roomName: '', shows: '', attention: true },
      { family: 'small' as const, name: 'Desk', id: 'desk', roomId: 'office', roomName: 'Office', shows: '', attention: false },
    ];
    expect(shownScreens(rows, '', 'attention', 'name').map((row) => row.id)).toEqual(['den']);
    expect(shownScreens(rows, '', 'tvs', 'name').map((row) => row.id)).toEqual(['den']);
    expect(shownScreens(rows, '', 'noRoom', 'name').map((row) => row.id)).toEqual(['den']);
    expect(shownScreens(rows, 'office', 'all', 'name').map((row) => row.id)).toEqual(['desk']);
    expect(shownScreens(rows, '', 'all', 'status').map((row) => row.id)[0]).toBe('den');
    // By room: rooms by name, a screen with none last.
    expect(shownScreens(rows, '', 'all', 'room').map((row) => row.id)).toEqual(['hall', 'desk', 'den']);
  });

  it('narrows Rooms and Boards the same way', () => {
    const rooms = [
      { id: 'hall', name: 'Hall', board_id: 'hall-window', screens: [{ name: 'Hall screen' }] },
      { id: 'attic', name: 'Attic', board_id: null, screens: [] },
    ] as never;
    expect(shownRooms(rooms, [], '', 'noBoard', 'name').map((room) => room.id)).toEqual(['attic']);
    expect(shownRooms(rooms, [], 'hall screen', 'all', 'name').map((room) => room.id)).toEqual(['hall']);
    expect(shownRooms(rooms, [], '', 'all', 'screens').map((room) => room.id)).toEqual(['hall', 'attic']);
    const boards = [
      { id: 'a', name: 'Alpha', published: true, has_unpublished_changes: true, updated_at: '2026-01-02' },
      { id: 'b', name: 'Beta', published: false, updated_at: '2026-01-03' },
      { id: 'c', name: 'Gamma', published: true, has_unpublished_changes: false, updated_at: '2026-01-01' },
    ] as never;
    const showing = (board: { id: string }) => (board.id === 'c' ? [{ name: 'Hall screen' }] : []) as never;
    expect(shownBoards(boards, showing, '', 'changed', 'name').map((board) => board.id)).toEqual(['a']);
    expect(shownBoards(boards, showing, '', 'draft', 'name').map((board) => board.id)).toEqual(['b']);
    expect(shownBoards(boards, showing, '', 'unshown', 'name').map((board) => board.id)).toEqual(['a', 'b']);
    expect(shownBoards(boards, showing, '', 'all', 'changed').map((board) => board.id)).toEqual(['b', 'a', 'c']);
    expect(shownBoards(boards, showing, 'hall', 'all', 'name').map((board) => board.id)).toEqual(['c']);
  });
});

describe('one change for the ticked screens (#359)', () => {
  const panels = [
    { id: 'a', name: 'A', revision: 3 },
    { id: 'b', name: 'B', revision: 5 },
  ] as PanelInfo[];

  it('puts the same night hours on each, with its own revision, and names any that failed', async () => {
    const updatePanel = vi.fn(async (id: string, _patch?: unknown, _revision?: number) => {
      if (id === 'b') throw new Error('It changed meanwhile');
      return {};
    });
    const result = await applyToScreens(panels, { kind: 'night', start: '22:00', end: '06:30', mode: 'dim' }, { updatePanel } as never);
    expect(updatePanel).toHaveBeenCalledTimes(2);
    expect(updatePanel.mock.calls[0]![2]).toBe(3);
    expect(updatePanel.mock.calls[1]![2]).toBe(5);
    expect(result.changed).toEqual(['A']);
    expect(result.failed).toEqual([{ name: 'B', error: 'It changed meanwhile' }]);
  });

  it('sets the text size and the theme, and the profile in one save', async () => {
    const updatePanel = vi.fn(async () => ({}));
    await applyToScreens(panels, { kind: 'text', size: 'large' }, { updatePanel } as never);
    expect(updatePanel.mock.calls.map((call) => (call as unknown[])[1])).toEqual([{ text_size: 'large' }, { text_size: 'large' }]);
    const assignTheme = vi.fn(async () => ({}));
    await applyToScreens(panels, { kind: 'theme', theme: null }, { assignTheme } as never);
    expect(assignTheme.mock.calls).toEqual([['screen', 'a', null], ['screen', 'b', null]]);
    const savePermissions = vi.fn(async () => ({}));
    const getPermissions = vi.fn(async () => ({ config: { screens: { 'panel:a': { profile: 'guest', expires: 'x' } } } }));
    const result = await applyToScreens(panels, { kind: 'profile', profile: 'kid' }, { getPermissions, savePermissions } as never);
    expect(savePermissions).toHaveBeenCalledTimes(1);
    const saved = (savePermissions.mock.calls[0] as unknown[])[0] as { screens: Record<string, { profile: string; expires?: string }> };
    expect(saved.screens['panel:a']).toEqual({ profile: 'kid' });
    expect(saved.screens['panel:b']!.profile).toBe('kid');
    expect(result.changed).toHaveLength(2);
  });
});

describe('devices in Jump to and where each is used (#359)', () => {
  const entities = [
    { entity_id: 'camera.front_door', name: 'Front door', domain: 'camera' },
    { entity_id: 'camera.garage', name: 'Garage', domain: 'camera' },
    { entity_id: 'light.kitchen', name: 'Kitchen lights', domain: 'light' },
    { entity_id: 'light.kitchen_lamp', name: 'Kitchen lamp', domain: 'light' },
  ] as EntityInfo[];
  const uses: Record<string, DeviceUse[]> = {
    'light.kitchen': [
      { kind: 'board', id: 'k', name: 'Kitchen', where: 'Lights', href: '#/design/board/k' },
      { kind: 'board', id: 'k', name: 'Kitchen', where: 'settings', href: '#/design/board/k' },
      { kind: 'rule', id: 'r', name: 'Dusk', where: 'trigger', href: '#/automations/rules' },
    ],
  };

  it('lists a kind, finds an exact id, and says where each is used', () => {
    expect(deviceMatches('camera', entities, uses).map((found) => found.label)).toEqual(['Front door', 'Garage']);
    const exact = deviceMatches('light.kitchen', entities, uses);
    expect(exact.map((found) => found.id)).toEqual(['light.kitchen']);
    expect(exact[0]!.detail).toBe('Used on 1 board and 1 rule');
    expect(deviceMatches('light.kitchen_', entities, uses).map((found) => found.id)).toEqual(['light.kitchen_lamp']);
    expect(deviceMatches('two words', entities, uses)).toEqual([]);
    // The id beside it only with Show ids on.
    expect(deviceMatches('light.kitchen', entities, uses, true)[0]!.detail).toBe('Used on 1 board and 1 rule · light.kitchen');
    const many = Array.from({ length: MAX_DEVICES + 5 }, (_, n) => ({ entity_id: `sensor.s${n}`, name: `S${n}`, domain: 'sensor' })) as EntityInfo[];
    expect(deviceMatches('sensor', many, null)).toHaveLength(MAX_DEVICES);
  });

  it('says each place in words', () => {
    expect(usesLine(undefined)).toBe('Not used on any board, rule, alert or screen');
    expect(whereSaid(uses['light.kitchen']![0]!)).toBe('the tile Lights');
    expect(whereSaid(uses['light.kitchen']![1]!)).toBe('in its settings');
    expect(whereSaid(uses['light.kitchen']![2]!)).toBe('what starts it');
    expect(whereSaid({ kind: 'screen', id: 'p', name: 'Hall', where: 'wake', href: '' })).toBe('wakes it');
    expect(whereSaid({ kind: 'alert', id: 'a', name: 'Doors', where: 'kind', href: '' })).toBe('by its kind');
  });
});

describe('a tile’s device swapped by its exact id (#359)', () => {
  const board = (arrange?: unknown) => ({
    id: 'k', name: 'Kitchen',
    pages: [{ id: 'home', widgets: [{ id: 'w', type: 'window', config: { tiles: [
      { kind: 'switch', entity: 'switch.old_lamp', label: 'Lamp' },
      { kind: 'switch', entity: 'switch.fan', label: 'Fan' },
      { kind: 'camera', entity: 'camera.door', label: 'Door' },
    ] } }] }],
    arrange,
  }) as unknown as Dashboard;
  const tiles = (dashboard: { pages: Dashboard['pages'] }) => (dashboard.pages![0]!.widgets[0]!.config as { tiles: Array<{ entity: string; label: string }> }).tiles;

  it('keeps the tile’s place, size and copies under its new key, on every shape', () => {
    const arrange = {
      order: ['switch:switch.fan', 'switch:switch.old_lamp'],
      tiles: { 'switch:switch.old_lamp': { size: 'l', pinned: true } },
      copies: { 'switch:switch.old_lamp~2': 'switch:switch.old_lamp' },
      shapes: { phone: { order: ['switch:switch.old_lamp'], tiles: {} } },
    };
    const swapped = swapTileDevice(board(arrange), 'switch:switch.old_lamp', 'switch.new_lamp', { known: new Set(['switch.new_lamp']), label: 'Reading lamp' });
    if ('refused' in swapped) throw new Error(swapped.refused);
    expect(swapped.key).toBe('switch:switch.new_lamp');
    expect(tiles(swapped)[0]).toEqual({ kind: 'switch', entity: 'switch.new_lamp', label: 'Reading lamp' });
    expect(swapped.arrange).toEqual({
      order: ['switch:switch.fan', 'switch:switch.new_lamp'],
      tiles: { 'switch:switch.new_lamp': { size: 'l', pinned: true } },
      copies: { 'switch:switch.old_lamp~2': 'switch:switch.new_lamp' },
      shapes: { phone: { order: ['switch:switch.new_lamp'], tiles: {} } },
    });
  });

  it('refuses another kind, a device the board has, one Home Assistant does not, and a camera', () => {
    const refused = (key: string, id: string, known?: Set<string>) => {
      const swapped = swapTileDevice(board(), key, id, { known });
      return 'refused' in swapped ? swapped.refused : 'swapped';
    };
    expect(refused('switch:switch.old_lamp', 'light.lamp')).toBe('otherKind');
    expect(refused('switch:switch.old_lamp', 'switch.fan')).toBe('onBoard');
    expect(refused('switch:switch.old_lamp', 'switch.old_lamp')).toBe('same');
    expect(refused('switch:switch.old_lamp', 'Reading lamp')).toBe('notAnId');
    expect(refused('switch:switch.old_lamp', 'switch.gone', new Set(['switch.new_lamp']))).toBe('unknown');
    expect(refused('camera:camera.door', 'camera.yard')).toBe('noTile');
  });
});

describe('the board’s history in words (#359)', () => {
  it('says what a version changed, a few names and a count of the rest', () => {
    expect(changesLine({ first: true, count: 0 })).toBe('The first version.');
    expect(changesLine({ count: 0 })).toBe('Nothing the screens show changed.');
    expect(changesLine({ count: 6, added: ['A', 'B', 'C', 'D', 'E'], moved: ['F'] }))
      .toBe('added A, B, C, and 2 more; moved F');
    expect(changesLine({ count: 1, renamed: { from: 'Old', to: 'New' }, settings: true }))
      .toBe('renamed from Old to New; changed its settings');
  });
});

describe('Show ids (#359)', () => {
  beforeEach(() => {
    localStorage.clear();
    _resetShowIds();
  });

  it('is off by default, remembered, and says when it changes', () => {
    expect(showIds()).toBe(false);
    const heard = vi.fn();
    window.addEventListener(SHOW_IDS_EVENT, heard);
    setShowIds(true);
    expect(showIds()).toBe(true);
    expect(localStorage.getItem('homeframe.admin.showIds')).toBe('1');
    expect(heard).toHaveBeenCalledTimes(1);
    window.removeEventListener(SHOW_IDS_EVENT, heard);
  });
});
