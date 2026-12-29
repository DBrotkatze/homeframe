import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

import { runtimeCssFiles } from '../../tools/runtime-css.mjs';

import { choresFor, eventLine, purseFor, screenFor, isPhoneFace, PHONE_SECTIONS, phoneCameras, phoneLayout, phoneLeave, quickTiles, roomSummary, whoIsHome } from './window-phone.js';
import { miniSource, PAUSED_KEEP_MS } from './window-phone-player.js';


function docWith(held) {
  const doc = document.implementation.createHTMLDocument('x');
  const canvas = doc.createElement('div');
  canvas.className = 'hd-canvas';
  if (held) canvas.dataset.held = held;
  doc.body.append(canvas);
  return doc;
}

describe('the phone face', () => {
  it('is the face on a phone, never on a tablet or a wall, and a board can opt out', () => {
    expect(isPhoneFace({}, docWith('phone'))).toBe(true);
    expect(isPhoneFace({}, docWith('tablet'))).toBe(false);
    expect(isPhoneFace({}, docWith(null))).toBe(false);
    expect(isPhoneFace({ phone: false }, docWith('phone'))).toBe(false);
    expect(isPhoneFace({ face: 'bedside' }, docWith('phone'))).toBe(false);
    expect(isPhoneFace({ face: 'phone' }, docWith(null))).toBe(true);
  });

  it('lays a home board and an away board out differently', () => {
    expect(phoneLayout({}).sections).toEqual(PHONE_SECTIONS.home);
    expect(phoneLayout({ phone: { context: 'away' } })).toEqual({ context: 'away', sections: PHONE_SECTIONS.away });
    expect(PHONE_SECTIONS.away).toContain('security');
    expect(PHONE_SECTIONS.home).toContain('rooms');
    expect(PHONE_SECTIONS.away.indexOf('cameras')).toBeLessThan(PHONE_SECTIONS.away.indexOf('climate'));
    expect(phoneLayout({ phone: { sections: ['cameras', 7, 'status'] } }).sections).toEqual(['cameras', 'status']);
  });

  it('says a person’s own wallet and savings goal where the house uses Allowance money (#346)', async () => {
    const io = { wallets: vi.fn(async () => ({ currency: 'USD', wallets: {
      local_robin: { balance: 325, goal: { name: 'Bike', amount: 2000, have: 325, reached: false } } } })) };
    expect(await purseFor({ money: true }, 'local_robin', io)).toEqual(['In the wallet: $3.25', 'Saving for Bike: $3.25 of $20.00']);
    expect(await purseFor({ money: true }, 'local_sam', io)).toEqual([]);
    expect(await purseFor({ wallets: true }, 'local_robin', io)).toEqual([]);
    expect(io.wallets).toHaveBeenCalledTimes(2);
    const broken = { wallets: vi.fn(async () => { throw new Error('offline'); }) };
    expect(await purseFor({ money: true }, 'local_robin', broken)).toEqual([]);
  });

  it('has a person’s own day and chores near the top (#90)', () => {
    expect(PHONE_SECTIONS.home.slice(0, 3)).toEqual(['status', 'today', 'chores']);
    expect(PHONE_SECTIONS.away).toContain('today');
    expect(PHONE_SECTIONS.away).not.toContain('chores');
    const at = new Date(2026, 11, 3, 9, 30);
    const now = new Date(2026, 11, 3, 8, 0);
    expect(eventLine({ all_day: true })).toBe('All day');
    expect(eventLine({ start_ms: at.getTime(), location: 'Clinic' }, now)).toMatch(/^9:30\s?AM · .*Clinic/);
    expect(eventLine({ start_ms: at.getTime() }, new Date(2026, 11, 3, 10, 0))).toBe('Now');
    expect(eventLine({})).toBe('');
    const view = { people: [
      { id: 'person_sam', chores: [{ id: 'a', state: 'due' }, { id: 'b', state: 'done' }, { id: 'c', state: 'late' }] },
      { id: 'person_alex', chores: [{ id: 'd', state: 'due' }] },
    ] };
    expect(choresFor(view, 'person_sam').map((c) => c.id)).toEqual(['a', 'c']);
    expect(choresFor(view, null)).toEqual([]);
    expect(choresFor(null, 'person_sam')).toEqual([]);
  });

  it("puts a kid's screen time and what is counting on their own phone (#367)", () => {
    const view = {
      people: [{ id: 'local_robin', chores: [], allowances: { console: { allowed: 60, used: 35, left: 25, open: true, gate_open: true } } },
        { id: 'local_sam', chores: [] }],
      consoles: [{ id: 'ps5', name: 'PS5', on: true, player: 'local_robin' }],
    };
    expect(screenFor(view, 'local_robin')).toEqual(['Console · 25 min left', 'Counting now: PS5']);
    expect(screenFor(view, 'local_sam')).toEqual([]);
    expect(screenFor(null, 'local_robin')).toEqual([]);
  });

  it("puts a kid's internet time and their devices online on their own phone (#345)", () => {
    const view = { people: [{ id: 'local_robin', chores: [],
      allowances: { internet: { allowed: 60, used: 20, left: 40, open: true, gate_open: true } },
      internet: { devices: 1, paused: false, blocked: false, counting: ['Tablet'], blocks: true } }] };
    expect(screenFor(view, 'local_robin')).toEqual(['Internet · 40 min left', 'Counting now: Tablet']);
  });

  it('orders the cameras as the phone says, with the board’s labels', () => {
    const config = { cameras: [{ camera: 'a', label: 'Patio' }, { camera: 'b', label: 'Front' }], phone: { cameras: ['b', { camera: 'a', label: 'Garden' }, 'c'] } };
    expect(phoneCameras(config)).toEqual([
      { camera: 'b', label: 'Front' }, { camera: 'a', label: 'Garden' }, { camera: 'c', label: 'c' },
    ]);
    expect(phoneCameras({ tiles: [{ kind: 'camera', camera: 'x', label: 'X' }] })).toEqual([{ camera: 'x', label: 'X' }]);
  });

  it('puts in Quick only what has no section of its own', () => {
    const tiles = [
      { kind: 'light', entity: 'light.a' }, { kind: 'climate', entity: 'climate.a' }, { kind: 'camera', camera: 'a' },
      { kind: 'timer', entity: 'timer.k' }, { kind: 'media', entity: 'media_player.k' },
      { kind: 'entity', entity: 'sensor.car_battery' }, { kind: 'cover', entities: ['cover.blind'] },
    ];
    const rooms = [{ label: 'A', lights: ['light.a'] }];
    const kinds = quickTiles({ tiles, rooms, car: { battery: 'sensor.car_battery' } }).map((t) => t.kind);
    expect(kinds).toEqual(['timer', 'media', 'cover']);
    expect(quickTiles({ tiles, phone: { quick: [] } })).toEqual([]);
  });

  it("shows a room board's lights in Quick, as the wall does (#360)", () => {
    const lights = { kind: 'light', label: 'Lights', entity: 'light.a', entities: ['light.a', 'light.b'] };
    // A room's own board: no house rooms, so its light tile is its lights.
    expect(quickTiles({ tiles: [lights] })).toEqual([lights]);
    // Rooms switches only one of them: the tile stays.
    expect(quickTiles({ tiles: [lights], rooms: [{ label: 'A', lights: ['light.a'] }] })).toEqual([lights]);
    // Rooms switches them all: Rooms is where they are.
    expect(quickTiles({ tiles: [lights], rooms: [{ label: 'A', lights: ['light.a', 'light.b'] }] })).toEqual([]);
    // An away phone has no Rooms section: the tile is its only switch.
    const away = { tiles: [lights], rooms: [{ label: 'A', lights: ['light.a', 'light.b'] }], phone: { context: 'away' } };
    expect(quickTiles(away)).toEqual([lights]);
  });

  it('says who is home in words', () => {
    const name = (p) => p.id;
    expect(whoIsHome([{ id: 'A', state: 'home' }, { id: 'B', state: 'home' }], name)).toBe('A and B are home');
    expect(whoIsHome([{ id: 'A', state: 'home' }, { id: 'B', state: 'home' }, { id: 'C', state: 'home' }], name))
      .toBe('A, B and C are home');
    expect(whoIsHome([{ id: 'A', state: 'home' }, { id: 'B', state: 'not_home' }], name)).toBe('A is home · B is out');
    expect(whoIsHome([{ id: 'A', state: 'not_home' }, { id: 'B', state: 'Work' }], name)).toBe('Nobody’s home');
    expect(whoIsHome([{ id: 'A', state: 'unknown' }], name)).toBe('');
  });

  it('isolates a right-to-left name and zone in who is home', () => {
    const name = (p) => p.id;
    expect(whoIsHome([{ id: 'שירה', state: 'home' }, { id: 'B', state: 'בית ספר' }], name))
      .toBe('\u2068שירה\u2069 is home · B is at \u2068בית ספר\u2069');
  });

  it('says when to leave for their next event, leading once it is close (#365)', () => {
    const now = new Date(2026, 10, 2, 8, 0);
    const at = (minutes, extra = {}) => ({
      key: `k${minutes}`, person: 'person.alex', name: 'Alex', event: 'Dentist', location: '9 Oak Ave',
      at_ms: now.getTime() + minutes * 60_000, start_ms: now.getTime() + (minutes + 25) * 60_000, minutes: 25, ...extra,
    });
    // Their own phone: no name, and "soon" leads with the screen's class.
    expect(phoneLeave([at(10)], 'person.alex', now)).toEqual({
      lead: [['car', 'Leave in 10 min for Dentist', '', 'is-leave-soon']], rest: [],
    });
    // An hour out it is a quiet line after the others, with the drive.
    const quiet = phoneLeave([at(40)], 'person.alex', now);
    expect(quiet.lead).toEqual([]);
    expect(quiet.rest[0][1]).toMatch(/^Leave at 8:40\sAM for Dentist · 25 min drive$/);
    // A phone with no person of its own (those who share everywhere): named.
    expect(phoneLeave([at(3)], '', now).lead[0][1]).toBe('Alex: time to leave for Dentist');
    // Late, or nothing to say: nothing.
    expect(phoneLeave([at(-10)], 'person.alex', now)).toEqual({ lead: [], rest: [] });
    expect(phoneLeave(undefined, '', now)).toEqual({ lead: [], rest: [] });
  });

  it('sums a room up in one line', () => {
    const states = {
      'light.a': { state: 'on' }, 'light.b': { state: 'off' },
      'sensor.t': { state: '70.6', attributes: { unit_of_measurement: '°F' } },
      'cover.c': { state: 'open', attributes: { current_position: 40 } },
    };
    expect(roomSummary({ lights: ['light.a', 'light.b'], sensors: ['sensor.t'], covers: ['cover.c'] }, states))
      .toEqual({ text: '1 of 2 on · 71° · 1 blind open', on: true });
    expect(roomSummary({ lights: ['light.b'] }, states)).toEqual({ text: 'Lights off', on: false });
  });

  it('keeps the page scrolling and its sheets fixed (the scroll root cause)', () => {
    const css = readFileSync(runtimeCssFiles().find((file) => file.endsWith('/phone.css')), 'utf8');
    expect(css).toMatch(/:root\.hd-phone \.hd-wincard \{[^}]*position: relative !important/);
    expect(css).toMatch(/container-type: normal !important/);
    expect(css).toMatch(/overscroll-behavior-y: auto/);
    expect(css).toMatch(/\.hd-win--phone \.hd-win__overlay \{[^}]*position: fixed/);
    expect(css).toMatch(/env\(safe-area-inset-bottom/);
  });
});

describe('the mini player', () => {
  const speaker = (state, extra = {}) => ({ state, attributes: { media_title: 'Song', media_artist: 'Band', friendly_name: 'Kitchen', ...extra } });

  it('follows the music mode session first', () => {
    const session = {
      active: true,
      rooms: [{ id: 'k', name: 'Kitchen', in: true }, { id: 'b', name: 'Bedroom', in: false }],
      now_playing: { title: 'T', artist: 'A', state: 'playing', image: null },
    };
    const s = miniSource(session, { 'media_player.k': speaker('playing') });
    expect(s).toMatchObject({ kind: 'session', title: 'T', where: 'Kitchen', playing: true, rooms: ['Kitchen'] });
  });

  it('shows a speaker playing, and nothing when nothing plays', () => {
    expect(miniSource(null, { 'media_player.k': speaker('playing') })).toMatchObject({ kind: 'speaker', entity: 'media_player.k', playing: true });
    expect(miniSource(null, { 'media_player.k': speaker('idle') })).toBeNull();
  });

  it('keeps a paused speaker it was showing, for a while', () => {
    const states = { 'media_player.k': speaker('paused') };
    expect(miniSource(null, states)).toBeNull();
    const now = 1_000_000;
    expect(miniSource(null, states, { kept: { id: 'media_player.k', since: now - 1000 }, now })).toMatchObject({ playing: false });
    expect(miniSource(null, states, { kept: { id: 'media_player.k', since: now - PAUSED_KEEP_MS - 1 }, now })).toBeNull();
  });

  describe('a video on a wall screen', () => {
    const wall = (state, extra = {}) => ({ state, attributes: { media_title: 'A film', friendly_name: 'Den Player', homeframe_screen: 'den', device_class: 'tv', media_content_type: 'video', ...extra } });

    it('takes the bar when no music plays, with stop in place of next', () => {
      const s = miniSource(null, { 'media_player.den': wall('playing') });
      expect(s).toMatchObject({ kind: 'wall', entity: 'media_player.den', title: 'A film', where: 'Den', playing: true });
    });

    it('lets music that plays win, and shows a paused video only with nothing else', () => {
      const states = { 'media_player.k': speaker('playing'), 'media_player.den': wall('playing') };
      expect(miniSource(null, states)).toMatchObject({ kind: 'speaker' });
      expect(miniSource(null, { 'media_player.den': wall('paused') })).toMatchObject({ kind: 'wall', playing: false });
      expect(miniSource(null, { 'media_player.den': wall('idle', { media_title: undefined }) })).toBeNull();
    });

    it('does not take a television that is not a Homeframe screen', () => {
      const tv = { state: 'playing', attributes: { media_title: 'Show', device_class: 'tv', media_content_type: 'video', friendly_name: 'Shield' } };
      expect(miniSource(null, { 'media_player.shield': tv })).toBeNull();
    });
  });
});
