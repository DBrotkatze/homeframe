/**
 * "How long ago" in the words' language (#332): core/format.js formatRelative
 * (and formatRelativeSeconds, for the server's epoch seconds) say it through
 * Intl.RelativeTimeFormat for the active locale, "just now", "in a moment" and
 * "never" from the screens' catalog. The admin's Seasons, Plex, TV notes,
 * e-ink and Connections lines all say it this way.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { formatDuration, formatRelative, formatRelativeSeconds } from './format.js';
import { setLocale } from './i18n.js';

const now = Date.UTC(2026, 11, 28, 12, 0, 0);
const ago = (seconds) => formatRelative(now - seconds * 1000, now);

afterEach(() => setLocale('en'));

describe('relative times in the active language', () => {
  it('in US English', async () => {
    await setLocale('en-US');
    expect(ago(10)).toBe('just now');
    expect(formatRelative(now + 10_000, now)).toBe('in a moment');
    expect(ago(120)).toBe('2 minutes ago');
    expect(ago(3 * 3600)).toBe('3 hours ago');
    expect(formatRelative(now + 5 * 60_000, now)).toBe('in 5 minutes');
    expect(formatRelativeSeconds(now / 1000 - 4 * 60, now)).toBe('4 minutes ago');
    expect(formatRelativeSeconds(0, now)).toBe('never');
    expect(formatRelative(null, now)).toBe('never');
  });

  it('in German', async () => {
    await setLocale('de');
    expect(ago(10)).toBe('gerade eben');
    expect(formatRelative(now + 10_000, now)).toBe('gleich');
    expect(ago(120)).toBe('vor 2 Minuten');
    expect(ago(3 * 86_400)).toBe('vor 3 Tagen');
    expect(formatRelative(now + 5 * 60_000, now)).toBe('in 5 Minuten');
    expect(formatRelativeSeconds(null, now)).toBe('nie');
  });

  it('in Arabic', async () => {
    await setLocale('ar');
    expect(ago(10)).toBe('قبل لحظات');
    expect(formatRelative(now + 10_000, now)).toBe('بعد لحظات');
    expect(ago(3 * 3600)).toBe(new Intl.RelativeTimeFormat('ar', { numeric: 'always' }).format(-3, 'hour'));
    expect(ago(3 * 3600)).toMatch(/^قبل /);
    expect(formatRelativeSeconds(now / 1000 - 2 * 86_400, now)).toMatch(/^قبل /);
    expect(formatRelativeSeconds(0, now)).toBe('أبدًا');
  });

  it('keeps the digits a locale asks for', async () => {
    await setLocale('ar-u-nu-arab');
    expect(ago(3 * 3600)).toContain('٣');
  });
});

describe('how long, in the active language', () => {
  const unit = (locale, value, u) =>
    new Intl.NumberFormat(locale, { style: 'unit', unit: u, unitDisplay: 'long' }).format(value);

  it('in US English', async () => {
    await setLocale('en-US');
    expect(formatDuration(30)).toBe('30 seconds');
    expect(formatDuration(600)).toBe('10 minutes');
    expect(formatDuration(2 * 3600)).toBe('2 hours');
    expect(formatDuration(600, { unitDisplay: 'short' })).toBe('10 min');
    expect(formatDuration(-5)).toBe('0 seconds');
  });

  it('in German', async () => {
    await setLocale('de');
    expect(formatDuration(600)).toBe('10 Minuten');
    expect(formatDuration(2 * 3600)).toBe('2 Stunden');
    expect(formatDuration(600, { unitDisplay: 'short' })).toBe('10 Min.');
  });

  it('in Arabic', async () => {
    await setLocale('ar');
    expect(formatDuration(600)).toBe(unit('ar', 10, 'minute'));
    expect(formatDuration(600)).toMatch(/دقائق/);
    expect(formatDuration(2 * 3600)).toBe(unit('ar', 2, 'hour'));
    expect(formatDuration(600)).not.toMatch(/min/);
  });
});
