// @vitest-environment jsdom
// Leave-by for calendar events on the window (pages/window-leave.js, backend
// leave/, #349): louder as it gets close, quiet once late, on the lines and
// on the person's face. Made-up people and places throughout.
import { afterEach, describe, expect, it } from 'vitest';
import { getLocale, registerCatalog, setLocale } from '../core/i18n.js';
import german from '../i18n/de/screens.json';
import arabic from '../i18n/ar/screens.json';
import japanese from '../i18n/ja/screens.json';
import chinese from '../i18n/zh/screens.json';
import traditional from '../i18n/zh-Hant/screens.json';
import { phonePart } from './window-phone-lazy.js';
import { faceLeave, leaveLine, leaveLines, leaveStage, saidByLeave } from './window-leave.js';

const NOW = new Date(2026, 10, 2, 8, 0);
const MIN = 60_000;
const leave = (leaveIn, extra = {}) => ({
  key: `leave-alex-${leaveIn}`, person: 'person.alex', name: 'Alex', event: 'Dentist', location: '9 Oak Ave',
  at_ms: NOW.getTime() + leaveIn * MIN, start_ms: NOW.getTime() + (leaveIn + 25) * MIN, minutes: 25, ...extra,
});

describe('how loud', () => {
  it('is nothing an hour out, quiet, then soon, then now, then nothing once late', () => {
    expect([61, 60, 16, 15, 6, 5, 0, -5, -6].map((m) => leaveStage(leave(m), NOW)))
      .toEqual(['', 'ahead', 'ahead', 'soon', 'soon', 'now', 'now', 'now', '']);
    // Once the event itself has started there is nothing to leave for.
    expect(leaveStage(leave(-3, { start_ms: NOW.getTime() - MIN }), NOW)).toBe('');
    expect(leaveStage({}, NOW)).toBe('');
  });
});

describe('the lines', () => {
  it('says when, counts down and says when it is time', () => {
    expect(leaveLine(leave(40), NOW)).toMatch(/^Alex: leave at 8:40\sAM for Dentist · 25 min drive$/);
    expect(leaveLine(leave(10), NOW)).toBe('Alex: leave in 10 min for Dentist');
    expect(leaveLine(leave(9.5), NOW)).toBe('Alex: leave in 10 min for Dentist');
    expect(leaveLine(leave(2), NOW, { named: false })).toBe('Time to leave for Dentist');
    expect(leaveLine(leave(-10), NOW)).toBe('');
  });

  it('leads with soon and now, keeps ahead quiet, and leaves out the name on their own screen', () => {
    const sam = leave(30, { key: 's', person: 'person.sam', name: 'Sam', event: 'Swim' });
    const lines = leaveLines([sam, leave(8)], NOW, { count: 2 });
    expect(lines.map((l) => [l.lead, l.entry[2], l.entry[1]])).toEqual([
      [true, 'is-leave-soon', 'Alex: leave in 8 min for Dentist'],
      [false, 'is-leave-ahead', expect.stringMatching(/^Sam: leave at 8:30\sAM for Swim/)],
    ]);
    expect(leaveLines([sam, leave(8)], NOW, { count: 1 })).toHaveLength(1);
    const own = leaveLines([leave(3)], NOW, { only: 'person.alex' });
    expect(own[0].entry[1]).toBe('Time to leave for Dentist');
    expect(leaveLines([leave(-20), leave(90)], NOW)).toEqual([]);
  });

  it('knows the brief already said it', () => {
    expect(saidByLeave({ event: 'Dentist', name: 'Alex' }, [leave(10)])).toBe(true);
    expect(saidByLeave({ event: 'Dentist' }, [leave(10)])).toBe(true);
    expect(saidByLeave({ event: 'Dentist', name: 'Sam' }, [leave(10)])).toBe(false);
    expect(saidByLeave({ event: 'Lunch' }, [leave(10)])).toBe(false);
  });
});

describe('the face', () => {
  it('is marked from 15 minutes before, with the minutes, then Go', () => {
    expect(faceLeave([leave(30)], 'person.alex', NOW)).toBeNull();
    expect(faceLeave([leave(12)], 'person.alex', NOW)).toEqual({
      stage: 'soon', text: '12 min', label: 'Alex: leave in 12 min for Dentist',
    });
    expect(faceLeave([leave(12), leave(2, { key: 'b', event: 'Pharmacy' })], 'person.alex', NOW).text).toBe('Go');
    expect(faceLeave([leave(12)], 'person.sam', NOW)).toBeNull();
  });
});

describe('in German and Arabic', () => {
  let was;
  afterEach(async () => { await setLocale(was); });

  it('says it in the screen language', async () => {
    was = getLocale();
    registerCatalog('de', german);
    await setLocale('de');
    expect(leaveLine(leave(10), NOW)).toBe('Alex: in 10 Min. losfahren · Dentist');
    expect(leaveLine(leave(1), NOW, { named: false })).toBe('Jetzt losfahren · Dentist');
    expect(faceLeave([leave(2)], 'person.alex', NOW).text).toBe('Los');
    registerCatalog('ar', arabic);
    await setLocale('ar');
    expect(leaveLine(leave(1), NOW, { named: false })).toContain('حان وقت المغادرة');
    expect(faceLeave([leave(2)], 'person.alex', NOW).text).toBe('انطلق');
  });
});

describe('in Japanese and Chinese (#365)', () => {
  let was;
  afterEach(async () => { await setLocale(was); });

  it('has its own words for every leave-by line, not English', async () => {
    was = getLocale();
    const keys = Object.keys(german).filter((k) => k.startsWith('leave.'));
    expect(keys).toHaveLength(9);
    for (const catalog of [japanese, chinese, traditional]) {
      for (const key of keys) expect(catalog[key], key).toBeTruthy();
    }
    registerCatalog('ja', japanese);
    await setLocale('ja');
    expect(leaveLine(leave(10), NOW)).toBe('Alex: Dentistのためあと10分で出発');
    expect(faceLeave([leave(2)], 'person.alex', NOW).text).toBe('出発');
    registerCatalog('zh', chinese);
    await setLocale('zh');
    expect(leaveLine(leave(1), NOW, { named: false })).toBe('该出发去Dentist了');
    registerCatalog('zh-Hant', traditional);
    await setLocale('zh-Hant');
    expect(faceLeave([leave(12)], 'person.alex', NOW).text).toBe('12 分鐘');
  });
});

describe('on the phone (#365)', () => {
  afterEach(() => { document.body.replaceChildren(); });

  it('says their own leave-by in the status card, and marks their face', async () => {
    await phonePart.load();
    const soon = { ...leave(0), at_ms: Date.now() + 10 * MIN, start_ms: Date.now() + 35 * MIN };
    const { default: widget } = await import('./window.js');
    const root = widget.render({
      states: { 'person.alex': { state: 'home', attributes: { friendly_name: 'Alex' } } },
      config: { face: 'phone', tiles: [], people: { entities: ['person.alex'] }, morning: false },
      api: { leaveBy: async () => [soon], brief: async () => ({ person: { entity_id: 'person.alex', id: 'person_alex', name: 'Alex' }, events: [] }) },
      callService: () => {},
    });
    document.body.append(root);
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
    const line = root.querySelector('.hd-ph__status .hd-ph__line.is-leave-soon');
    expect(line).not.toBeNull();
    // Their own phone (the brief says whose): no name.
    expect(line.textContent).toMatch(/^Leave in (10|9) min for Dentist$/);
    expect(root.querySelector('.hd-win__face')?.classList.contains('is-leaving')).toBe(true);
    root._destroy?.();
  });
});

describe('on the wall', () => {
  afterEach(() => { document.body.replaceChildren(); });

  it('puts the leave-by first and marks the face', async () => {
    const soon = { ...leave(0), at_ms: Date.now() + 10 * MIN, start_ms: Date.now() + 35 * MIN };
    const { default: widget } = await import('./window.js');
    const root = widget.render({
      states: { 'person.alex': { state: 'home', attributes: { friendly_name: 'Alex' } } },
      config: { tiles: [], people: { entities: ['person.alex'] }, morning: false },
      api: { leaveBy: async () => [soon] },
      callService: () => {},
    });
    document.body.append(root);
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
    const first = root.querySelector('.hd-win__lines .hd-win__line');
    expect(first.classList.contains('is-leave-soon')).toBe(true);
    expect(first.textContent).toMatch(/Alex: leave in (10|9) min for Dentist/);
    const face = root.querySelector('.hd-win__face');
    expect(face.classList.contains('is-leaving')).toBe(true);
    expect(face.querySelector('.hd-win__face-leave').textContent).toMatch(/^(10|9) min$/);
    expect(face.getAttribute('aria-description')).toMatch(/Alex: leave in/);
    root._destroy();
  });
});
