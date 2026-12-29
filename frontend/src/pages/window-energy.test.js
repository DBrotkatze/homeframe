// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';

import { getLocale, registerCatalog, setLocale } from '../core/i18n.js';
import german from '../i18n/de/screens.json';
import arabic from '../i18n/ar/screens.json';
import { briefText, carText, energyLines, energyTileValue, hintText, powerText, todayText } from './window-energy.js';
import { energySheet } from './window-device-sheets.js';
import { tileValue } from './window-tiles.js';
import { installGlance } from './window-glance.js';

// Energy on the screens (#347), as the server's snapshot (backend
// energy/service.py) says it. Made-up house throughout.
const strip = (text) => text.replace(/[⁦-⁩]/g, '');

describe('the energy words', () => {
  const was = getLocale();
  afterEach(async () => { await setLocale(was); });

  it('says power, today, the good time and the car in plain words', () => {
    expect(powerText(850)).toBe('850 W');
    expect(powerText(1234)).toBe('1.2 kW');
    expect(powerText(12_400)).toBe('12 kW');
    expect(powerText(null)).toBe('');
    expect(powerText(undefined)).toBe('');
    expect(todayText({ used_kwh: 9.2, band: 'more', percent: 20 })).toBe('Today 9.2 kWh so far, 20% more than usual');
    expect(todayText({ used_kwh: 9.2, band: 'about', percent: 4 })).toBe('Today 9.2 kWh so far, about normal');
    expect(todayText({ band: 'about' })).toBe('');
    expect(hintText({ kind: 'solar', spare_w: 1500 })).toBe('Good time to run the dishwasher or laundry: the sun is covering it');
    expect(hintText({ kind: 'cheap' })).toBe('Good time to run the dishwasher or laundry: power is cheap now');
    expect(hintText({ kind: 'wind' })).toBe('');
    expect(strip(carText({ done: true, name: 'Model 3' }))).toBe('Model 3 is done charging');
    expect(carText({ done: true })).toBe('The car is done charging');
    expect(carText({ done: false, name: 'Model 3' })).toBe('');
  });

  it('says yesterday for the morning brief, with the solar made', () => {
    expect(briefText({ used_kwh: 18.4, band: 'less', percent: 12, solar_kwh: 11.6 }))
      .toBe('Yesterday 18.4 kWh, 12% less than usual · solar made 11.6 kWh');
    expect(briefText({ used_kwh: 18 })).toBe('Yesterday 18 kWh');
    expect(briefText(null)).toBe('');
  });

  it('in German and Arabic', async () => {
    registerCatalog('de', german);
    await setLocale('de');
    expect(powerText(1234)).toBe('1,2 kW');
    expect(hintText({ kind: 'cheap' })).toBe('Gute Zeit für Spülmaschine oder Wäsche: Strom ist gerade günstig');
    registerCatalog('ar', arabic);
    await setLocale('ar');
    expect(carText({ done: true })).toBe('اكتمل شحن السيارة');
  });
});

describe('energy on the glance and the tile', () => {
  it('says the car and the good time while they hold, and yesterday in the morning', () => {
    const now = { on: true, hint: { kind: 'solar', spare_w: 1200 }, car: { done: true } };
    expect(energyLines(now).map(([, text]) => text)).toEqual([
      'The car is done charging', 'Good time to run the dishwasher or laundry: the sun is covering it',
    ]);
    expect(energyLines({ on: false, hint: { kind: 'solar' } })).toEqual([]);
    expect(energyLines(null, { used_kwh: 20, band: 'about', percent: 2 })).toEqual([['flash', 'Yesterday 20 kWh, about normal']]);
    expect(energyLines(null, null)).toEqual([]);
  });

  it('shows the power now on the tile, and today’s use without it', () => {
    expect(energyTileValue({ on: true, power: { house: 1500 } })).toEqual({ value: '1.5 kW', on: false });
    expect(energyTileValue({ on: true, power: { house: 1500 }, hint: { kind: 'cheap' } }).on).toBe(true);
    expect(energyTileValue({ on: true, power: { solar: 900 } })).toBeNull();
    expect(energyTileValue({ on: false })).toBeNull();
    const tile = { kind: 'energy', label: 'Energy' };
    const summary = { configured: true, consumption: { today: 9.24, unit: 'kWh' }, cost: null };
    expect(tileValue(tile, {}, { energy: summary, energyNow: { on: true, power: { house: 640 } } }).value).toBe('640 W');
    expect(tileValue(tile, {}, { energy: summary, energyNow: { on: false } }).value).toBe('9.2');
  });

  it('puts the lines on the wall’s glance', () => {
    const states = { 'weather.home': { state: 'cloudy', attributes: { temperature: 12 } } };
    const mk = () => document.createElement('div');
    const w = {
      config: { morning: false, weather: 'weather.home' },
      root: { classList: { toggle() {} }, clientHeight: 800 },
      timeNode: mk(), ampmNode: mk(), dateNode: mk(), linesNode: mk(), hoursNode: mk(), quietNode: mk(),
      live: { states, dashboard: {} }, alerts: [], hourly: [], daily: [], events: [], countdowns: [],
      energyNow: { on: true, hint: { kind: 'cheap' } },
      roomy: () => false, nowPlaying: () => null, changed: () => true,
    };
    installGlance(w);
    w.paintLines(states);
    expect([...w.linesNode.children].map((node) => node.textContent)).toEqual([
      '12°, cloudy', 'Good time to run the dishwasher or laundry: power is cheap now',
    ]);
  });
});

describe('the energy card', () => {
  it('leads with the power now, and leaves out what the house does not have', () => {
    const summary = { configured: true, consumption: { today: 9.2, week: 40, unit: 'kWh' }, cost: null };
    let now = { on: true, power: { house: 2000, solar: 3200, export: 800 }, battery: { percent: 76 },
      today: { used_kwh: 9.2, band: 'about', percent: 3 } };
    const sheet = energySheet(() => summary, () => now);
    const root = document.createElement('div');
    root.append(...sheet.sections);
    sheet.paint();
    const shown = () => [...root.querySelectorAll('.hd-win__row, .hd-sleep__now')].filter((n) => !n.hidden).map((n) => n.textContent).filter(Boolean);
    expect(shown()).toEqual(['Using now2 kW', 'Solar3.2 kW', 'To the grid800 W', 'Home battery76%',
      'Today 9.2 kWh so far, about normal', 'This week40 kWh']);
    now = { on: true, power: { house: 500, export: 0 } };
    sheet.paint();
    expect(shown()).toEqual(['Using now500 W', 'This week40 kWh']);
    now = null;
    sheet.paint();
    expect(shown()).toEqual(['This week40 kWh']);
  });
});
