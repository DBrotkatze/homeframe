// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';

import { getLocale, registerCatalog, setLocale } from '../core/i18n.js';
import german from '../i18n/de/screens.json';
import arabic from '../i18n/ar/screens.json';
import { airLines, airText } from './window-air.js';
import { installGlance } from './window-glance.js';

// The air, pollen and UV on the glance (#350), as the server's notices
// (backend air/levels.py) say them. Made-up house throughout.
const strip = (text) => text.replace(/[⁦-⁩]/g, '');

describe('the air lines', () => {
  const was = getLocale();
  afterEach(async () => { await setLocale(was); });

  it('says each kind of notice in plain words', () => {
    expect(airText({ kind: 'outdoor', band: 'unhealthy', aqi: 162 })).toBe('Air unhealthy, keep windows shut · AQI 162');
    expect(airText({ kind: 'outdoor', band: 'sensitive', aqi: 120 })).toBe('Air poor for sensitive groups · AQI 120');
    expect(strip(airText({ kind: 'indoor', band: 'unhealthy', aqi: 154, room: 'Kitchen' }))).toBe('Kitchen: air poor · AQI 154');
    expect(airText({ kind: 'indoor', band: 'unhealthy', aqi: 154 })).toBe('Indoor air poor · AQI 154');
    expect(strip(airText({ kind: 'stuffy', ppm: 1400, room: 'Bedroom' }))).toBe('Bedroom: stuffy, open a window');
    expect(airText({ kind: 'pollen', band: 'high', pollen: 'grass' })).toBe('Grass pollen high today');
    expect(airText({ kind: 'pollen', band: 'very_high', pollen: '' })).toBe('Pollen very high today');
    expect(airText({ kind: 'uv', band: 'high', uv: 7 })).toBe('UV high (7), wear sunscreen');
    expect(airText({ kind: 'uv', band: 'low', uv: 1 })).toBe('');
    expect(airText({ kind: 'smoke' })).toBe('');
    expect(airText(null)).toBe('');
  });

  it('keeps the most pressing, and in the morning adds the day’s from the brief', () => {
    const now = [{ kind: 'uv', band: 'high', uv: 6 }, { kind: 'outdoor', band: 'unhealthy', aqi: 160 }];
    expect(airLines(now).map(([, text]) => text)).toEqual(['Air unhealthy, keep windows shut · AQI 160']);
    expect(airLines(now, null, 2).map(([icon]) => icon)).toEqual(['window', 'sunRays']);
    const brief = [{ kind: 'pollen', band: 'high', pollen: 'tree' }, { kind: 'uv', band: 'very_high', uv: 9 }];
    expect(airLines([], brief, 2).map(([, text]) => text)).toEqual(['Tree pollen high today', 'UV very high (9), wear sunscreen']);
    // The reading now wins over the brief's of the same kind.
    expect(airLines(now, brief, 3).map(([, text]) => text).at(-1)).toBe('UV high (6), wear sunscreen');
    expect(airLines(null)).toEqual([]);
  });

  it('in German and Arabic', async () => {
    registerCatalog('de', german);
    await setLocale('de');
    expect(airText({ kind: 'pollen', band: 'high', pollen: 'grass' })).toBe('Gräserpollen heute stark');
    expect(airText({ kind: 'uv', band: 'very_high', uv: 9 })).toBe('UV sehr hoch (9), denk an Sonnencreme');
    registerCatalog('ar', arabic);
    await setLocale('ar');
    expect(airText({ kind: 'stuffy' })).toBe('الهواء خانق في الداخل، افتح نافذة');
  });
});

describe('the air on the glance', () => {
  function lines({ air = [], height = 800 }) {
    const states = { 'weather.home': { state: 'cloudy', attributes: { temperature: 12 } } };
    const mk = () => document.createElement('div');
    const w = {
      config: { morning: false, weather: 'weather.home' },
      root: { classList: { toggle() {} }, clientHeight: height },
      timeNode: mk(), ampmNode: mk(), dateNode: mk(), linesNode: mk(), hoursNode: mk(), quietNode: mk(),
      live: { states, dashboard: {} }, alerts: [], hourly: [], daily: [], events: [], countdowns: [],
      trash: { when: 'today', recycling: false }, air,
      roomy: () => false, nowPlaying: () => null, changed: () => true,
    };
    installGlance(w);
    w.paintLines(states);
    return [...w.linesNode.children].map((node) => node.textContent);
  }

  it('sits under the weather, and a good day says nothing', () => {
    expect(lines({ air: [{ kind: 'uv', band: 'high', uv: 7 }] })).toEqual(
      ['12°, cloudy', 'UV high (7), wear sunscreen', 'Trash day today']);
    expect(lines({})).toEqual(['12°, cloudy', 'Trash day today']);
  });
});
