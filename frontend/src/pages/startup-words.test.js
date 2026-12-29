/**
 * The words of on-demand parts come with their code (#327): each part's
 * English and the screen's language are in once the part loads, and not in
 * the screens.json every screen carries at start. Also the two parts whose
 * stylesheet this change touched: the phone face asks for its stylesheet with
 * its code, and the bedside sheets link the Alarms sheet's styles.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import screens from '../i18n/en/screens.json';

/** Each catalog, the part that brings it, and one sentence of it (English, German). */
const PARTS = [
  ['chores', async () => (await import('./window-menu.js')).choresPart, 'chores.grabs.title', 'Up for grabs', 'Zu vergeben'],
  ['bedside', async () => (await import('./window-bedside.js')).bedsideSheets, 'window.sleep.volumeLabel', 'Sleep sound volume', 'Lautstärke der Schlafgeräusche'],
  ['sheets', async () => (await import('./window-open.js')).sheetsPart, 'window.sheet.lights', 'Lights and blinds', 'Licht und Rollos'],
  ['menu-sheets', async () => (await import('./window-menu.js')).menuSheetsPart, 'wifi.network', 'Network', 'Netzwerk'],
  ['media-center', async () => (await import('../widgets/media-center-lazy.js')).mediaCenterPart, 'watch.play', 'Play', 'Abspielen'],
  ['photo', async () => (await import('./window-photo-menu.js')).photoSheetPart, 'photo.library.open', 'From the library', 'Aus der Mediathek'],
  ['todo-details', async () => (await import('../widgets/tier2/todo.js')).taskDetailsPart, 'todo.details.due', 'Due', 'Fällig'],
  ['device-sheets', async () => (await import('./window-open.js')).deviceSheetsPart, 'tiles.energy.title', 'Energy', 'Energie'],
];

beforeEach(() => {
  vi.resetModules();
  document.head.querySelectorAll('link[data-hd-lazy-sheet]').forEach((link) => link.remove());
});

afterEach(async () => {
  const { setLocale } = await import('../core/i18n.js');
  await setLocale('en');
});

describe("an on-demand part's words", () => {
  it.each(PARTS)('%s: not at start, in English once its part loads', async (_name, partOf, id, english) => {
    expect(screens[id]).toBeUndefined();
    const { hasMessage, t } = await import('../core/i18n.js');
    const part = await partOf();
    expect(hasMessage(id)).toBe(false);
    await part.load();
    expect(hasMessage(id)).toBe(true);
    expect(t(id)).toBe(english);
  });

  it.each(PARTS)('%s: in the screen\'s language, in before the part resolves', async (_name, partOf, id, _english, german) => {
    const { setLocale, t } = await import('../core/i18n.js');
    await setLocale('de');
    const part = await partOf();
    await part.load();
    expect(t(id)).toBe(german);
  });
});

describe('the stylesheets', () => {
  /** Every lazySheet call, in order, beside the real one (a test page links no files). */
  let sheets;
  beforeEach(() => {
    sheets = [];
    vi.doMock('../core/lazy.js', async (original) => {
      const real = await original();
      return { ...real, lazySheet: (href, options) => { sheets.push(href); return real.lazySheet(href, options); } };
    });
  });
  afterEach(() => vi.doUnmock('../core/lazy.js'));

  it("asks for the phone face's stylesheet with its code, not after it", async () => {
    const { phonePart } = await import('./window-phone-lazy.js');
    expect(sheets).toEqual([]);
    const loading = phonePart.load();
    // In the same turn as the code is asked for: one round trip, not two.
    const asked = sheets.length;
    const module = await loading;
    expect(asked).toBe(1);
    expect(typeof module.installPhone).toBe('function');
  });

  it("links the Alarms sheet's styles with the bedside sheets", async () => {
    const { bedsideSheets } = await import('./window-bedside.js');
    const before = sheets.length;
    const module = await bedsideSheets.load();
    expect(sheets.length).toBe(before + 1);
    expect(typeof module.alarmsSheet).toBe('function');
  });
});
