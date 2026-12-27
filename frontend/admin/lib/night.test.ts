/**
 * A board's night in words (night.ts, #332): "Follow the sun" with the Night
 * box off says the evening look and no night screen, never "night from dusk";
 * with Night on, the night screen comes in each screen's night hours; a board
 * pinned to one look says so.
 */

import { describe, expect, it } from 'vitest';

import { registerCatalog } from '../../src/core/i18n.js';
import adminWords from '../../src/i18n/en/admin';
import { nightSummary } from './night';

registerCatalog('en', adminWords);

describe('nightSummary', () => {
  it('follows the sun to the evening look, and says the night screen is off', () => {
    expect(nightSummary('auto', ['day', 'evening'])).toBe(
      'From sunset to sunrise it uses its evening look. Its night screen is off.');
    // An older board with no set behaves as day and evening.
    expect(nightSummary(undefined, undefined)).toBe(nightSummary('auto', ['day', 'evening']));
  });

  it('brings the night screen in each screen\'s night hours when Night is on', () => {
    expect(nightSummary('auto', ['day', 'evening', 'night'])).toBe(
      'From sunset to sunrise it uses its evening look. In each screen\'s night hours it shows the night screen.');
    // No evening: after dark is the night screen itself.
    expect(nightSummary('auto', ['day', 'night'])).toBe('From sunset to sunrise it uses its night screen.');
  });

  it('says a pin either way, and a board with one look', () => {
    expect(nightSummary('day', ['day', 'evening'])).toMatch(/^It keeps its day look after sunset\./);
    expect(nightSummary('night', ['day', 'evening'])).toMatch(/^It uses its evening look all day\./);
    expect(nightSummary('auto', ['night'])).toBe('This board always uses its night look, whatever the hour.');
  });
});
