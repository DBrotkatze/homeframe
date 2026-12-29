import { afterEach, describe, expect, it } from 'vitest';

import { getLocale, registerCatalog, setLocale } from '../core/i18n.js';
import { getPackages, onPackages, porchPicture, setPackages } from '../core/packages.js';
import german from '../i18n/de/screens.json';
import { packagesLine } from './window-day.js';
import { tileValue } from './window-tiles.js';

// Packages (#348, backend deliveries/service.py `view`) as the glance and the tile say them.
const strip = (text) => text.replace(/[⁦-⁩]/g, '');
const line = (view) => {
  const said = packagesLine(view);
  return said ? { ...said, text: strip(said.text) } : said;
};

describe('the packages line', () => {
  it('says today’s and names what was delivered', () => {
    expect(line({ on: true, today: 2, delivered: [], delivered_count: 0 })).toEqual({ text: '2 packages today', porch: false });
    expect(line({ on: true, today: 1 })).toEqual({ text: '1 package today', porch: false });
    expect(line({ on: true, today: 3, delivered: ['UPS', 'Amazon', 'UPS'], delivered_count: 3 }).text)
      .toBe('3 packages today · Delivered: UPS and Amazon');
    expect(line({ on: true, today: null, delivered: ['Shoes'] }).text).toBe('Delivered: Shoes');
    expect(line({ on: true, today: 2, delivered: [], delivered_count: 1 }).text).toBe('2 packages today · 1 delivered');
  });

  it('puts a package at the door first', () => {
    expect(line({ on: true, today: 2, porch: { since: 1, camera: 'front_door' } })).toEqual({ text: 'A package is at the door', porch: true });
  });

  it('says nothing with nothing to say, the feature off or no read yet', () => {
    expect(packagesLine(null)).toBeNull();
    expect(packagesLine({ on: false, today: 3 })).toBeNull();
    expect(packagesLine({ on: true, today: 0, delivered: [] })).toBeNull();
    expect(packagesLine({ on: true, today: null, sources: 0 })).toBeNull();
  });
});

describe('the Packages tile', () => {
  afterEach(() => setPackages(null));
  const tile = { kind: 'packages', label: 'Packages' };

  it('lights up for a package at the door, else counts what is coming', () => {
    expect(tileValue(tile, {}).value).toBe('—');
    setPackages({ on: true, today: 0, porch: { camera: 'front_door' } });
    expect(tileValue(tile, {})).toMatchObject({ value: 'At the door', on: true, attention: true });
    setPackages({ on: true, today: 3, delivered_count: 1 });
    expect(tileValue(tile, {})).toMatchObject({ value: '2 coming', on: true });
    setPackages({ on: true, today: 1, delivered_count: 1 });
    expect(tileValue(tile, {}).value).toBe('1 delivered');
    setPackages({ on: true, today: null, delivered_count: 0, on_the_way: 4 });
    expect(tileValue(tile, {}).value).toBe('4 on the way');
    setPackages({ on: true, today: 0, delivered_count: 0 });
    expect(tileValue(tile, {}).value).toBe('None today');
  });

  it('shows the package’s picture at the door, and none without one (#372)', () => {
    setPackages({ on: true, today: 0, porch: { camera: 'front_door', snapshot: '/api/frigate/events/abc.123/snapshot' } });
    expect(tileValue(tile, {}, { snapTick: 7 }).image).toBe('/api/frigate/events/abc.123/snapshot');
    setPackages({ on: true, today: 0, porch: { camera: 'camera.porch', snapshot: '/api/ha-camera/snapshot/camera.porch' } });
    expect(tileValue(tile, {}, { snapTick: 7 }).image).toBe('/api/ha-camera/snapshot/camera.porch?t=7');
    // A screen that may not see the cameras is sent no camera and no picture.
    setPackages({ on: true, today: 0, porch: { camera: null, snapshot: null } });
    expect(tileValue(tile, {})).toMatchObject({ value: 'At the door', image: null });
    setPackages({ on: true, today: 2 });
    expect(tileValue(tile, {}).image).toBeUndefined();
    expect(porchPicture({ snapshot: 'https://elsewhere/x.jpg' })).toBeNull();
  });

  it('keeps one copy every surface reads, and tells them when it changes', () => {
    const heard = [];
    const stop = onPackages((view) => heard.push(view));
    setPackages({ on: true, today: 1 });
    setPackages({ on: false });
    stop();
    setPackages({ on: true, today: 2 });
    expect(heard).toEqual([{ on: true, today: 1 }, null]);
    expect(getPackages()).toEqual({ on: true, today: 2 });
  });
});

describe('packages in German', () => {
  let was;
  afterEach(async () => { await setLocale(was); });

  it('says the line and the tile in German', async () => {
    was = getLocale();
    registerCatalog('de', german);
    await setLocale('de');
    expect(line({ on: true, today: 2, delivered: ['UPS'] }).text).toBe('Heute 2 Pakete · Zugestellt: UPS');
    setPackages({ on: true, porch: { camera: 'x' } });
    expect(tileValue({ kind: 'packages' }, {}).value).toBe('Vor der Tür');
    setPackages(null);
  });
});
