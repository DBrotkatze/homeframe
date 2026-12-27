import { describe, expect, it } from 'vitest';
import { registerCatalog } from '../../../src/core/i18n.js';
import adminWords from '../../../src/i18n/en/admin';
import { stateWord } from './DependencyBadge';

// The words are the admin's catalog's (#332); the Shell registers it in the app.
registerCatalog('en', adminWords);

describe('stateWord', () => {
  it('says "Not set up", not "Found", when nothing can tell whether the house has it', () => {
    expect(stateWord({ state: 'found', checked: true, presence_known: false })).toBe('Not set up');
  });

  it('keeps "Found, not set up" for something that was seen', () => {
    expect(stateWord({ state: 'found', checked: true })).toBe('Found, not set up');
  });

  it('says "Not checked" when the stage could not be told', () => {
    expect(stateWord({ state: 'missing', checked: false })).toBe('Not checked');
  });
});
