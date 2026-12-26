import { describe, expect, it } from 'vitest';
import { boardRoom, tileNames, withoutRoom } from './window-names.js';

/** The demo house's living room board (frontend/demo/fixtures/capture.json). */
const AREAS = {
  'media_player.living_room_tv': 'Living Room',
  'media_player.living_room_speaker': 'Living Room',
  'light.living_room_ceiling': 'Living Room',
  'light.living_room_floor_lamp': 'Living Room',
  'cover.living_room_blinds': 'Living Room',
  'climate.living_room': 'Living Room',
  'light.kitchen': 'Kitchen',
  'media_player.kitchen_speaker': 'Kitchen',
};
const areaOf = (id) => AREAS[id] ?? null;
const LIVING = [
  { kind: 'media', label: 'Living Room TV', entity: 'media_player.living_room_tv' },
  { kind: 'media', label: 'Living Room Speaker', entity: 'media_player.living_room_speaker' },
  { kind: 'light', label: 'Living Room lights', entity: 'light.living_room_ceiling', entities: ['light.living_room_ceiling', 'light.living_room_floor_lamp'] },
  { kind: 'cover', label: 'Blinds', entity: 'cover.living_room_blinds', entities: ['cover.living_room_blinds'] },
  { kind: 'climate', label: 'Heat', entity: 'climate.living_room' },
  { kind: 'live_tv', label: 'On TV now' },
];

describe('tile names on a room\'s own board (issue 331)', () => {
  it('drops the room from its own tiles, as the room sheets do', () => {
    expect(tileNames(LIVING, areaOf)).toEqual(['TV', 'Speaker', 'Lights', 'Blinds', 'Heat', 'On TV now']);
  });

  it('knows the board\'s room from where most of its tiles are, and a house board has none', () => {
    expect(boardRoom(LIVING, areaOf)).toBe('Living Room');
    const house = [
      { label: 'Kitchen lights', entity: 'light.kitchen' },
      { label: 'Living Room TV', entity: 'media_player.living_room_tv' },
      { label: 'Kitchen Speaker', entity: 'media_player.kitchen_speaker' },
      { label: 'Living Room lights', entity: 'light.living_room_ceiling' },
    ];
    expect(boardRoom(house, areaOf)).toBeNull();
    expect(tileNames(house, areaOf)).toEqual(house.map((t) => t.label));
    // Without the areas (an older server, a cached first paint): every name whole.
    expect(tileNames(LIVING, () => null)).toEqual(LIVING.map((t) => t.label));
  });

  it('keeps a name whole where the short one would be empty or another tile\'s', () => {
    const board = [
      ...LIVING.slice(0, 3),
      { kind: 'light', label: 'Living Room', entity: 'light.living_room_floor_lamp' },
      { kind: 'light', label: 'Kitchen lights', entity: 'light.kitchen' },
      { kind: 'media', label: 'Speaker', entity: 'media_player.kitchen_speaker' },
    ];
    expect(tileNames(board, areaOf)).toEqual(['TV', 'Living Room Speaker', 'Lights', 'Living Room', 'Kitchen lights', 'Speaker']);
  });

  it('takes the room off whole words only, in any case, with what joins it', () => {
    expect(withoutRoom('Living Room TV', 'Living Room')).toBe('TV');
    expect(withoutRoom('living room - lamp', 'Living Room')).toBe('Lamp');
    expect(withoutRoom('Kitchen: lights', 'Kitchen')).toBe('Lights');
    expect(withoutRoom('Kitchenette lights', 'Kitchen')).toBe('Kitchenette lights');
    expect(withoutRoom('Kitchen', 'Kitchen')).toBe('Kitchen');
    expect(withoutRoom('Den lamp', 'Kitchen')).toBe('Den lamp');
    expect(withoutRoom('', 'Kitchen')).toBe('');
  });
});
