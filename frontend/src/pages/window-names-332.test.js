// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { _resetSurfaceManager } from '../core/surface-manager.js';
import { phonePart } from './window-phone-lazy.js';
import { sheetsPart } from './window-open.js';

/* The phone's Quick grid and the room sheets name things the way a room's
 * board names its tiles (window-names.js, #332): the room comes off by Home
 * Assistant's areas, never by a list of room names. */

beforeAll(() => Promise.all([phonePart.load(), sheetsPart.load()]));

const STATES = {
  'media_player.tv': { state: 'off', attributes: { friendly_name: 'Den TV' } },
  'light.a': { state: 'on', attributes: { friendly_name: 'Den Lamp', brightness: 200 } },
  'light.b': { state: 'off', attributes: { friendly_name: 'Den Ceiling' } },
  'fan.f': { state: 'off', attributes: { friendly_name: 'Den Fan' } },
};
const TILES = [
  { kind: 'media', label: 'Den TV', entity: 'media_player.tv' },
  { kind: 'light', label: 'Den lights', entities: ['light.a', 'light.b'] },
  { kind: 'fan', label: 'Den Fan', entity: 'fan.f' },
];
const IN_DEN = { 'media_player.tv': { area_name: 'Den' }, 'light.a': { area_name: 'Den' }, 'light.b': { area_name: 'Den' }, 'fan.f': { area_name: 'Den' } };

const mounted = [];
async function mount({ registry = IN_DEN, face = null } = {}) {
  _resetSurfaceManager();
  const { default: widget } = await import('./window.js');
  const root = widget.render({ states: STATES, registry, config: { tiles: TILES, ...(face ? { face } : {}) }, dashboard: { id: 'den' }, api: {}, callService: () => {} });
  document.body.append(root);
  mounted.push(root);
  return root;
}
afterEach(() => {
  for (const root of mounted.splice(0)) {
    root._face?.destroy();
    root.remove();
  }
});

const quickNames = (root) => [...root.querySelectorAll('.hd-ph__tile .hd-win__tile-label span')].map((n) => n.textContent);

describe('the phone Quick grid on a room’s board', () => {
  it('says "TV" and "Fan", not the room again', async () => {
    const root = await mount({ face: 'phone' });
    // A room's board has no house rooms: its lights are in the grid, as on the wall (#360).
    expect(quickNames(root)).toEqual(['TV', 'Lights', 'Fan']);
  });

  it('keeps every name whole where the tiles are in no one area', async () => {
    const root = await mount({ face: 'phone', registry: {} });
    expect(quickNames(root)).toEqual(['Den TV', 'Den lights', 'Den Fan']);
  });
});

describe('a room sheet’s rows', () => {
  const rowNames = (root) => {
    root.querySelector('.hd-win__tiles .hd-win__tile--light').dispatchEvent(new Event('contextmenu', { bubbles: true, cancelable: true }));
    const sheet = root.querySelector('.hd-win__overlay:not(.is-closing):not(.is-under) .hd-win__sheet');
    return [...sheet.querySelectorAll('.hd-win__row-open .hd-win__row-name')].map((n) => n.textContent);
  };

  it('drop the room every member shares, by its area', async () => {
    expect(rowNames(await mount())).toEqual(['Lamp', 'Ceiling']);
  });

  it('keep it when the area is unknown', async () => {
    expect(rowNames(await mount({ registry: {} }))).toEqual(['Den Lamp', 'Den Ceiling']);
  });
});
