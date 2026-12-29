import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const confirm = vi.hoisted(() => vi.fn());
vi.mock('../components/ui/confirm', () => ({ confirmDialog: confirm }));

import { _resetUnsaved, installUnsavedGuard, okToLeave, passDraft, useUnsaved } from './useUnsavedGuard';
import { registerCatalog, setLocale } from '../../src/core/i18n.js';
import adminWords from '../../src/i18n/en/admin';
import { translatedAdmin } from '../../src/i18n/translated-admin';

registerCatalog('en', adminWords);
registerCatalog('de', translatedAdmin('de'));

function Form({ dirty }: { dirty: boolean }) {
  useUnsaved(dirty, 'the night settings');
  return <a href="#/rooms">Rooms</a>;
}

let uninstall: () => void = () => undefined;
beforeEach(() => { window.location.hash = '#/screens'; uninstall = installUnsavedGuard(); confirm.mockReset(); });
afterEach(() => { uninstall(); _resetUnsaved(); });

describe('the unsaved-changes guard', () => {
  it('asks in the admin\'s language, naming each form the language\'s way (#332)', async () => {
    confirm.mockResolvedValue(false);
    await setLocale('de');
    try {
      function Two() {
        useUnsaved(true, 'die Nachteinstellungen');
        useUnsaved(true, 'dieses Board');
        return null;
      }
      render(<Two />);
      await okToLeave();
      expect(confirm).toHaveBeenCalledWith({
        title: 'Ohne Speichern verlassen?',
        body: 'Noch nicht gespeichert: die Nachteinstellungen und dieses Board. Wenn du gehst, gehen die Änderungen verloren.',
        action: 'Ohne Speichern verlassen',
      });
    } finally {
      await setLocale('en-US');
    }
  });

  it('lets a clean page go without asking', async () => {
    expect(await okToLeave()).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('asks before a link leaves unsaved changes, and stays when told to', async () => {
    confirm.mockResolvedValue(false);
    render(<Form dirty />);
    fireEvent.click(screen.getByRole('link', { name: 'Rooms' }));
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
      body: expect.stringContaining('the night settings'),
    })));
    expect(window.location.hash).toBe('#/screens');
  });

  it('goes when told to leave', async () => {
    confirm.mockResolvedValue(true);
    render(<Form dirty />);
    fireEvent.click(screen.getByRole('link', { name: 'Rooms' }));
    await waitFor(() => expect(window.location.hash).toBe('#/rooms'));
  });

  it('forgets a form that is saved or gone', async () => {
    const { rerender, unmount } = render(<Form dirty />);
    rerender(<Form dirty={false} />);
    expect(await okToLeave()).toBe(true);
    rerender(<Form dirty />);
    unmount();
    await act(async () => { expect(await okToLeave()).toBe(true); });
  });

  it('moves between the tabs of the page holding the draft without asking (#356)', async () => {
    function Tabs() {
      useUnsaved(true, 'the TV settings');
      return (
        <>
          <a href="#/screens/tv/office/home" data-keeps-draft="" onClick={(event) => { event.preventDefault(); passDraft('#/screens/tv/office/home'); }}>Home screen</a>
          <a href="#/rooms">Rooms</a>
        </>
      );
    }
    confirm.mockResolvedValue(false);
    render(<Tabs />);
    fireEvent.click(screen.getByRole('link', { name: 'Home screen' }));
    await waitFor(() => expect(window.location.hash).toBe('#/screens/tv/office/home'));
    // The hash change has been seen, and let through.
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(window.location.hash).toBe('#/screens/tv/office/home');
    expect(confirm).not.toHaveBeenCalled();
    // Leaving the page still asks.
    fireEvent.click(screen.getByRole('link', { name: 'Rooms' }));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    expect(window.location.hash).toBe('#/screens/tv/office/home');
  });
});
