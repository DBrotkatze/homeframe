/**
 * The admin in another language, a part of its catalog at a time (#332,
 * hooks/useAdminWords.ts): a page that asks for words still on their way is
 * held back (hidden) until the redraw with them, so its English never paints;
 * a part that fails lets the page show in English.
 */
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { registerCatalog, registerCatalogParts, setLocale, t } from '../../src/core/i18n.js';
import { useAdminWords, wordsHeld } from './useAdminWords';

registerCatalog('en', { 'admin.omega.title': 'Omega', 'admin.sigma.title': 'Sigma' });
registerCatalogParts({
  '../i18n/sv/admin/omega.json': () => Promise.resolve({ 'admin.omega.title': 'Omega på svenska' }),
  '../i18n/sv/admin/sigma.json': () => Promise.reject(new Error('offline')),
});

function Page({ id }: { id: string }) {
  useAdminWords();
  return <p>{t(id)}</p>;
}

afterEach(() => setLocale('en'));

describe('useAdminWords', () => {
  it('holds the page back until the words it asked for are in, then shows them', async () => {
    await setLocale('sv');
    const { unmount } = render(<Page id="admin.omega.title" />);
    expect(wordsHeld()).toBe(true);
    expect(document.body.style.visibility).toBe('hidden');
    expect(await screen.findByText('Omega på svenska')).toBeTruthy();
    await waitFor(() => expect(wordsHeld()).toBe(false));
    expect(document.body.style.visibility).toBe('');
    unmount();
  });

  it('shows the page in English when a part does not arrive', async () => {
    await setLocale('sv');
    const { unmount } = render(<Page id="admin.sigma.title" />);
    await waitFor(() => expect(wordsHeld()).toBe(false));
    expect(screen.getByText('Sigma')).toBeTruthy();
    expect(document.body.style.visibility).toBe('');
    unmount();
  });

  it('holds nothing back in English', async () => {
    await setLocale('en');
    const { unmount } = render(<Page id="admin.omega.title" />);
    expect(wordsHeld()).toBe(false);
    expect(screen.getByText('Omega')).toBeTruthy();
    unmount();
  });
});
