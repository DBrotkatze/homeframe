import { render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { FeatureCatalog, FeatureInfo } from '../../api/features';
import { registerCatalog, setLocale } from '../../../src/core/i18n.js';
import adminWords from '../../../src/i18n/en/admin';
import { usedByList } from './ConnectionsOverview';
import { DependencyBadge, inSentence, NeedLine, stateWord } from './DependencyBadge';
import { _setFeatures } from './useFeatures';
import { translatedAdmin } from '../../../src/i18n/translated-admin';
const arAdmin = translatedAdmin('ar');
const deAdmin = translatedAdmin('de');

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

describe('the badge and the "Used by" line in the admin\'s language (#332)', () => {
  const MA = {
    id: 'music_assistant', name: 'Music Assistant', kind: 'service', core: false, state: 'missing' as const,
    checked: true, what_it_is: '', why: '', setup_link: '', help: 'music-assistant',
  };
  const music = (over: Partial<FeatureInfo>): FeatureInfo => ({
    id: 'music_mode', name: 'Whole-home music', tier: 'optional', maturity: 'stable', maturity_note: '',
    summary: '', devices: ['wall'], where: '', help: 'music-assistant', enabled: true, state: 'unavailable', builds_on: [],
    needs: [{ ids: ['music_assistant'], required: true, explanation: '', adds: '', help: 'music-assistant', satisfied: false, dependency: MA }],
    ...over,
  }) as FeatureInfo;
  const catalog = (feature: FeatureInfo) =>
    ({ migrated: 'fresh', features: [feature], attention: [], dependencies: [] }) as unknown as FeatureCatalog;

  beforeAll(() => {
    registerCatalog('de', deAdmin);
    registerCatalog('ar', arAdmin);
  });
  afterEach(async () => { await setLocale('en-US'); });

  it('says "About …" and the missing need in German', async () => {
    await setLocale('de');
    _setFeatures(catalog(music({})));
    render(<DependencyBadge feature="music_mode" />);
    expect(screen.getByRole('link', { name: 'Über Music Assistant' })).toBeTruthy();
    expect(document.body.textContent).toContain('braucht Music Assistant.');
    expect(document.body.textContent).not.toMatch(/needs|About/);
  });

  it('says "Learn more" in Arabic for a problem with no missing need', async () => {
    await setLocale('ar');
    _setFeatures(catalog(music({ state: 'problem', needs: [], problem: { state: 'not_working', message: 'مشكلة.', fix: '', help: 'music-assistant' } })));
    render(<DependencyBadge feature="music_mode" />);
    expect(screen.getByRole('link', { name: 'اعرف المزيد' })).toBeTruthy();
    expect(screen.queryByText('Learn more')).toBeNull();
  });

  it('says a missing need inside the sentence in the language, by its id', async () => {
    const plug = { ...MA, id: 'smart_plug', name: 'A smart plug for the tablet\'s charger', name_in_sentence: 'a smart plug for the tablet\'s charger', help: 'smart-plug' };
    const need = { ids: ['smart_plug'], required: true, explanation: '', adds: '', help: 'smart-plug', satisfied: false, dependency: plug };
    expect(inSentence(plug)).toBe('a smart plug for the tablet\'s charger');
    await setLocale('de');
    expect(inSentence(plug)).toBe('eine smarte Steckdose für das Tablet-Ladegerät');
    _setFeatures(catalog(music({ needs: [need] })));
    const { unmount } = render(<DependencyBadge feature="music_mode" />);
    expect(document.body.textContent).toContain('braucht eine smarte Steckdose für das Tablet-Ladegerät.');
    unmount();
    render(<ul><NeedLine feature="music_mode" need={need} /></ul>);
    expect(screen.getByRole('link', { name: 'So richtest du eine smarte Steckdose für das Tablet-Ladegerät ein' })).toBeTruthy();
    await setLocale('ar');
    expect(inSentence(plug)).toBe('مقبس ذكي لشاحن الجهاز اللوحي');
    // An id no catalog holds (a newer server) says the server's own words.
    expect(inSentence({ id: 'from_the_future', name: 'A new thing', name_in_sentence: 'a new thing' })).toBe('a new thing');
  });

  it('ends a long list with "and N more", joined the language\'s way', async () => {
    const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
    expect(usedByList(names)).toBe('A, B, C, D and 3 more');
    // Five names say all five: "and 1 more" says less than the name would.
    expect(usedByList(names.slice(0, 5))).toBe('A, B, C, D and E');
    await setLocale('de');
    expect(usedByList(names)).toBe('A, B, C, D und 3 weiteren');
    await setLocale('ar');
    const arabic = usedByList(names);
    expect(arabic).toContain('A وB وC وD و');
    expect(arabic).toContain('ميزات أخرى');
    expect(arabic).not.toContain(',');
    expect(arabic).not.toContain('more');
  });
});
