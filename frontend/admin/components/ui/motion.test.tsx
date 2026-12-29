/**
 * The admin's motion that shows what happened (#373): the parts with behavior.
 * The toasts stack instead of replacing each other; a button that was saving
 * says Saved on itself only after a write that worked; the skeleton keeps the
 * words for a screen reader.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { registerCatalog } from '../../../src/core/i18n.js';
import adminWords from '../../../src/i18n/en/admin';
import { writes } from '../../api/http';
import { Button, Skeleton } from './ad';
import { showUndo, UndoHost } from './UndoToast';

registerCatalog('en', adminWords);

afterEach(() => vi.useRealTimers());

describe('the toast stack', () => {
  it('keeps a save and a delete both up, newest on top, each with its own Undo', () => {
    render(<UndoHost />);
    act(() => showUndo('Saved the alert.', () => Promise.resolve()));
    act(() => showUndo('Deleted the screen “Hall”.', 'trash-1'));
    const said = [...document.querySelectorAll('.hda-toast__body')].map((node) => node.textContent);
    expect(said).toEqual(['Deleted the screen “Hall”.Undo', 'Saved the alert.Undo']);
    expect(screen.getAllByRole('button', { name: 'Undo' })).toHaveLength(2);
  });

  it('holds three at most: the oldest makes way', () => {
    render(<UndoHost />);
    for (const n of [1, 2, 3, 4]) act(() => showUndo(`Change ${n}.`, null));
    const said = [...document.querySelectorAll('.hda-toast__body')].map((node) => node.textContent);
    expect(said).toEqual(['Change 4.', 'Change 3.', 'Change 2.']);
  });

  it('lets each go after its own ten seconds', () => {
    vi.useFakeTimers();
    render(<UndoHost />);
    act(() => showUndo('First.', null));
    act(() => { vi.advanceTimersByTime(6000); });
    act(() => showUndo('Second.', null));
    act(() => { vi.advanceTimersByTime(4500); });
    const said = [...document.querySelectorAll('.hda-toast__body')].map((node) => node.textContent);
    expect(said).toEqual(['Second.']);
  });

  it('says what Undo did in place of the toast it undid', async () => {
    render(<UndoHost />);
    act(() => showUndo('Saved.', () => Promise.resolve()));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Undone.')).toBeTruthy();
    expect(screen.queryByText('Saved.')).toBeNull();
  });
});

describe('Saved, on the button itself', () => {
  function Saving({ state }: { state: 'loading' | 'idle' }) {
    return <Button state={state}>{state === 'loading' ? 'Saving…' : 'Save'}</Button>;
  }

  it('draws its check after a write that worked, and keeps the button’s own name', () => {
    vi.useFakeTimers();
    const { rerender } = render(<Saving state="idle" />);
    rerender(<Saving state="loading" />);
    writes.ok += 1;
    rerender(<Saving state="idle" />);
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button.hasAttribute('data-saved')).toBe(true);
    expect(button.querySelector('.hda-btn__saved')?.getAttribute('aria-hidden')).toBe('true');
    act(() => { vi.advanceTimersByTime(1500); });
    expect(button.hasAttribute('data-saved')).toBe(false);
  });

  it('claims nothing after a write that failed, or a busy spell that wrote nothing', () => {
    const { rerender } = render(<Saving state="idle" />);
    rerender(<Saving state="loading" />);
    writes.ok += 1;
    writes.failed += 1;
    rerender(<Saving state="idle" />);
    expect(screen.getByRole('button', { name: 'Save' }).hasAttribute('data-saved')).toBe(false);

    rerender(<Saving state="loading" />);
    rerender(<Saving state="idle" />);
    expect(screen.getByRole('button', { name: 'Save' }).hasAttribute('data-saved')).toBe(false);
  });
});

describe('skeleton rows', () => {
  it('draw the shape of what is coming and keep the words as a status', () => {
    render(<Skeleton label="Loading rules…" />);
    expect(screen.getByRole('status').textContent).toBe('Loading rules…');
    expect(document.querySelectorAll('.hda-skeleton__row')).toHaveLength(3);
    expect(document.querySelector('.hda-skeleton')?.getAttribute('aria-hidden')).toBe('true');
  });
});
