/**
 * The admin's English words as it loads them (#332, lib/adminEnglishWords.ts):
 * the groups every page says from its first paint are bundled, every other
 * group is fetched the first time a page says one of its sentences, and a page
 * whose words are on their way is held back and never shows an id.
 *
 * This file takes the lazy path, as the admin does: the flag is set before
 * anything that loads the words is imported (every other test gets them all).
 */
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ScreenWaiting } from '../api';
import adminWords, { SERVER_SAID } from '../../src/i18n/en/admin';

globalThis.homeframeLazyAdminWords = true;
const { hasMessage, setLocale, t, wordsPending } = await import('../../src/core/i18n.js');
const { CORE, coreFiles, parts } = await import('./adminEnglishWords');
const { useAdminWords, wordsHeld } = await import('../hooks/useAdminWords');
const { WaitingToBeSetUp } = await import('../components/screen/Waiting');

/** Every English group file, by path (read here, never registered). */
const english = import.meta.glob<Record<string, string>>('../../src/i18n/en/admin/*.json', { eager: true, import: 'default' });
/** What the shell, signing in, the help sheet, the shared table and the unsaved-changes dialog say. */
const shellSources = import.meta.glob<string>(
  [
    '../App.tsx', '../components/Shell.tsx', '../components/SignIn.tsx', '../components/help/HelpSheet.tsx', '../components/ui/ad.tsx',
    '../hooks/useUnsavedGuard.ts',
  ],
  { eager: true, query: '?raw', import: 'default' },
);
const groupOf = (path: string) => (path.split('/').at(-1) ?? '').replace(/\.json$/, '');
const files = Object.keys(english);

afterEach(() => setLocale('en'));

describe('the admin English words it bundles', () => {
  it('bundles CORE, fetches every other group but what the server says, and lists each file once', () => {
    expect(coreFiles.map(groupOf).sort()).toEqual([...CORE].sort());
    const fetched = Object.keys(parts).map(groupOf);
    const said = SERVER_SAID.map(groupOf);
    expect([...CORE, ...fetched, ...said].sort()).toEqual(files.map(groupOf).sort());
    expect(new Set([...CORE, ...fetched, ...said]).size).toBe(files.length);
  });

  it('says every bundled word at once, with nothing to wait for', () => {
    for (const [path, words] of Object.entries(english)) {
      if (!CORE.includes(groupOf(path))) continue;
      for (const id of Object.keys(words)) expect(hasMessage(id), id).toBe(true);
    }
    expect(wordsPending()).toBeNull();
  });

  it('bundles every group the shell, signing in, the help sheet, the shared table and the unsaved dialog say', () => {
    expect(Object.keys(shellSources)).toHaveLength(6);
    for (const [file, source] of Object.entries(shellSources)) {
      for (const [, group] of source.matchAll(/'admin\.([A-Za-z]+)\./g)) {
        expect(CORE, `${file} says admin.${group}.*: bundle its group (CORE) or move the words`).toContain(group);
      }
    }
  });

  it('leaves the rest out until a page asks, then has them', async () => {
    expect(adminWords['admin.tv.removeNamed']).toBe('Remove {name}');
    expect(hasMessage('admin.tv.removeNamed')).toBe(false);
    await wordsPending();
    expect(t('admin.tv.removeNamed', { name: 'Den' })).toBe('Remove Den');
  });
});

const pi: ScreenWaiting = {
  kind: 'agent', kind_label: 'Raspberry Pi', label: 'hall-pi', address: '192.0.2.7',
  expires_in: 600, waiting_s: 40, shown: false, why_not: 'desktop-session:user',
} as ScreenWaiting;

function Page() {
  useAdminWords();
  return <WaitingToBeSetUp waiting={[pi]} onAdopt={() => undefined} />;
}

describe('an English page whose words are fetched', () => {
  it('is held back while they come, never shows an id, then says them', async () => {
    const seen: string[] = [];
    const watch = new MutationObserver(() => seen.push(document.body.textContent ?? ''));
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    const view = render(<Page />);
    seen.push(document.body.textContent ?? '');
    expect(wordsHeld()).toBe(true);
    expect(document.body.style.visibility).toBe('hidden');
    const said = await screen.findByText(/A desktop \(or its login screen\) has this screen’s display/);
    expect(said).toBeTruthy();
    await waitFor(() => expect(wordsHeld()).toBe(false));
    expect(document.body.style.visibility).toBe('');
    seen.push(document.body.textContent ?? '');
    watch.disconnect();
    for (const text of seen) expect(text).not.toMatch(/admin\.[A-Za-z]+\./);
    view.unmount();
  });

  it('spells fetched words the British way in British English', async () => {
    await setLocale('en-GB');
    expect(t('admin.appearance.editor.color')).toBe('');
    await wordsPending();
    expect(t('admin.appearance.editor.color')).toBe('Colour');
  });
});
