/**
 * The 12-hour marker, set small on the side the language writes it (#332):
 * after the digits in English and Arabic, before them in Korean, Chinese and
 * Japanese. Every clock that splits the marker goes through splitClock.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { _resetClockFormat, setClockFormat } from '../core/format.js';
import { setLocale } from '../core/i18n.js';
import { AmbientScreen } from '../runtime/ambient.js';
import { PhotoFrame } from '../runtime/photoframe.js';
import { timeParts } from '../runtime/clock-faces/common.js';
import { paintClock } from '../widgets/status/chrome.js';
import { clockNodes, placeMarker, splitClock } from './window-day.js';

/** The clock's children as [class or 'digits', text], in order. */
const order = (node) => [...node.childNodes].map((child) => [
  child.nodeType === 3 || !child.className ? 'digits' : 'mark',
  child.textContent.trim(),
]);

describe('splitClock', () => {
  it('reads a marker written before the digits as the marker, and says so', () => {
    expect(splitClock('오후 5:40')).toEqual(['5:40', '오후', true]);
    expect(splitClock('下午5:40')).toEqual(['5:40', '下午', true]);
    expect(splitClock('午前1:17')).toEqual(['1:17', '午前', true]);
    expect(splitClock('5:40 PM')).toEqual(['5:40', 'PM', false]);
    expect(splitClock('٥:٤٠ م')).toEqual(['٥:٤٠', 'م', false]);
    expect(splitClock('17:40')).toEqual(['17:40', '', false]);
    expect(splitClock('')).toEqual(['', '', false]);
  });

  it('builds the nodes in the written order', () => {
    const make = (mark) => Object.assign(document.createElement('span'), { className: 'm', textContent: mark });
    const [mark, digits] = clockNodes('오후 5:40', make);
    expect(mark.textContent).toBe('오후');
    expect(mark.classList.contains('is-before')).toBe(true);
    expect(digits).toBe('5:40');
    const after = clockNodes('5:40 م', make);
    expect(after[0]).toBe('5:40');
    expect(after[1].classList.contains('is-before')).toBe(false);
    expect(clockNodes('17:40', make)).toEqual(['17:40']);
  });

  it('moves a fixed marker node to the side it belongs on, and back', () => {
    const row = document.createElement('div');
    const digits = document.createElement('span');
    const mark = document.createElement('small');
    row.append(digits, mark);
    placeMarker(mark, digits, true);
    expect(row.firstChild).toBe(mark);
    expect(mark.classList.contains('is-before')).toBe(true);
    placeMarker(mark, digits, false);
    expect(row.lastChild).toBe(mark);
    expect(mark.classList.contains('is-before')).toBe(false);
  });
});

describe('the faces that used their own AM/PM pattern', () => {
  beforeEach(() => {
    document.body.replaceChildren();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 6, 28, 15, 4));
    setClockFormat({ hour12: true });
  });

  afterEach(() => {
    setLocale('en-US');
    _resetClockFormat();
    vi.useRealTimers();
  });

  it('the ambient clock sets an Arabic marker small after the digits and a Korean one before', () => {
    setLocale('ar');
    let root = new AmbientScreen({ getStates: () => ({}), config: () => ({}) }).render();
    let time = root.querySelector('.hd-ambient__time');
    expect(time.querySelector('.hd-ambient__ampm')?.textContent).toBe('م');
    expect(order(time)[0][0]).toBe('digits');

    setLocale('ko');
    root = new AmbientScreen({ getStates: () => ({}), config: () => ({}) }).render();
    time = root.querySelector('.hd-ambient__time');
    expect(order(time)).toEqual([['mark', '오후'], ['digits', '3:04']]);
    expect(time.querySelector('.hd-ambient__ampm').classList.contains('is-before')).toBe(true);
  });

  it('the photo frame clock does the same', () => {
    setLocale('ar');
    let frame = new PhotoFrame({ api: { async getPhotoManifest() { return []; } } });
    let time = frame.render().querySelector('.hd-photoframe__time');
    expect(time.querySelector('.hd-photoframe__ampm')?.textContent).toBe('م');
    frame.destroy();

    setLocale('zh-Hant');
    frame = new PhotoFrame({ api: { async getPhotoManifest() { return []; } } });
    time = frame.render().querySelector('.hd-photoframe__time');
    expect(order(time)).toEqual([['mark', '下午'], ['digits', '3:04']]);
    frame.destroy();
  });

  it('the strip clock sets the marker small in any language, on its side', () => {
    const node = document.createElement('span');
    setLocale('ar');
    paintClock(node);
    expect(node.querySelector('.hd-summary__clock-suffix')?.textContent.trim()).toBe('م');
    expect(node.lastElementChild.classList.contains('hd-summary__clock-suffix')).toBe(true);

    setLocale('ja');
    paintClock(node);
    expect(node.firstElementChild.className).toContain('hd-summary__clock-suffix');
    expect(node.firstElementChild.textContent.trim()).toBe('午後');
    expect(node.lastElementChild.textContent).toBe('3:04');

    setClockFormat({ hour12: false });
    paintClock(node);
    expect(node.querySelector('.hd-summary__clock-suffix')).toBeNull();
    expect(node.textContent).toBe('15:04');
  });

  it('the clock faces know when the period comes first', () => {
    setLocale('ko');
    expect(timeParts(new Date())).toMatchObject({ digits: '3:04', period: '오후', before: true });
    setLocale('en-US');
    expect(timeParts(new Date())).toMatchObject({ digits: '3:04', period: 'PM', before: false });
  });
});
