/**
 * A German screen says the window's own words in German (#332: a first-time
 * user's German wall said "All secure", "Tomorrow", "Heat" and the house menu
 * in English while the admin said 99% translated).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getLocale, registerCatalog, setLocale } from '../core/i18n.js';
import german from '../i18n/de/screens.json';
import { conditionLabel } from '../core/weather.js';
import { nextEventLines, weatherLine } from './window-day.js';
import { tileNames } from './window-names.js';
import { stateWords } from './window-parts.js';
import { tileValue } from './window-tiles.js';
import { nextAlarmLine } from './window-bedside.js';
import { soundName } from './window-sleep.js';
import { summaryParts } from '../widgets/entity-group.js';

const NOW = new Date(2026, 11, 27, 9, 0);
const at = (h, m = 0, day = 27) => new Date(2026, 11, day, h, m).toISOString();

describe('the window in German', () => {
  let was;
  beforeEach(async () => {
    was = getLocale();
    registerCatalog('de', german);
    await setLocale('de');
  });
  afterEach(async () => { await setLocale(was); });

  it('says states, tile values and default tile names in German', () => {
    expect(stateWords('heat')).toBe('Heizen');
    expect(stateWords({ state: 'off' })).toBe('Aus');
    expect(stateWords('not_home')).toBe('Weg');
    // A word no catalog has still reads as words.
    expect(stateWords('eco_mode')).toBe('Eco mode');
    const states = { 'light.a': { state: 'off' }, 'cover.b': { state: 'open' }, 'cover.c': { state: 'open' } };
    expect(tileValue({ kind: 'light', entities: ['light.a'] }, states).value).toBe('Aus');
    expect(tileValue({ kind: 'cover', entities: ['cover.b', 'cover.c'] }, states).value).toBe('2 offen');
    expect(tileNames([{ label: 'Heat' }, { label: 'On TV now' }, { label: 'Küche' }], () => null))
      .toEqual(['Heizung', 'Jetzt im TV', 'Küche']);
  });

  it('says the day lines and the weather in German', () => {
    const events = [{ summary: 'Zahnarzt', start: { dateTime: at(10, 0, 28) }, end: { dateTime: at(11, 0, 28) } }];
    expect(nextEventLines(events, NOW)[0]).toMatch(/^Morgen: \u2068?Zahnarzt\u2069? um /);
    expect(weatherLine({ state: 'partlycloudy', attributes: { temperature: 7 } }, [], NOW)).toMatch(/^7°, teils bewölkt/);
    expect(conditionLabel('pouring')).toBe('Starkregen');
  });

  it('says a safety strip with nothing open in German', () => {
    expect(summaryParts({ total: 2, open: 0, unavailable: 0 }, { domain: 'lock' })).toEqual(['Alles zu']);
    expect(summaryParts({ total: 2, open: 1, unavailable: 0 }, { domain: 'lock' })).toEqual(['1 offen']);
  });

  it("says the bedside's alarm line and the shipped sleep sounds in German", () => {
    const now = new Date(2026, 10, 2, 22, 0);
    const none = { revision: 1, now: now.getTime(), alarms: [], upcoming: [], ringing: [] };
    expect(nextAlarmLine(none, 'bedside', now, [])).toEqual({ text: 'Kein Wecker', kind: 'none' });
    const work = { id: 'work', label: 'Arbeit', time: '06:30', days: [0, 1, 2, 3, 4], panels: ['bedside'], enabled: true };
    const next = { ...none, alarms: [work], upcoming: [{ alarm_id: 'work', at: new Date(2026, 10, 3, 6, 30).getTime(), panels: ['bedside'] }] };
    expect(nextAlarmLine(next, 'bedside', now, []).text).toMatch(/^Wecker \S*6:30\b.* · \u2068?Arbeit\u2069?$/);
    expect(soundName({ id: 'rain-light', name: 'Light rain', source: 'recorded' })).toBe('Leichter Regen');
    expect(soundName({ id: 'u-1a2b3c4d5e', name: 'Oma summt', source: 'upload' })).toBe('Oma summt');
  });
});
