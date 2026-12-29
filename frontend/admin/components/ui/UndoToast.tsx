/**
 * The undo toast (ADMIN-UX-PLAN §9.1, §9.3): after a delete, "Deleted the
 * screen “Hall screen”. Undo" rises for 10 seconds. Undo puts it back from the
 * trash (backend storage/trash.py); after the toast, Settings → Activity still
 * can, for 7 days (screens, rooms, rules) or 30 (boards).
 *
 * `showUndo(message, restoreId)` from anywhere; one `<UndoHost />` per page.
 * A field that saves itself passes its own undo instead: `showUndo("Saved.",
 * () => save(before))`, the toast half of the save model's autosave row.
 * A put-back thing announces itself with the `hda-restored` window event, so
 * lists that hold it read again.
 *
 * A stack, not a slot (#373): a save and then a delete are two things that
 * happened, and the second used to wipe the first (and its Undo) away. Up to
 * three at once, newest on top, each with its own ten seconds; the ones under
 * a newcomer step down to make room rather than jump, and one that times out
 * fades while the rest close up (core/list-motion.js, the screens' own engine
 * and tokens). Hovering or focusing the stack holds all of it. ⌘Z / Ctrl+Z
 * presses the newest one's Undo (#359).
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { api } from '../../api';
import type { ApiError } from '../../api';
import { t } from '../../../src/core/i18n.js';
// Its words are the admin's bundled ones (table.json), wherever it is mounted.
import '../../lib/adminEnglishWords';
import { measure, play } from '../../../src/core/list-motion.js';

export const RESTORED_EVENT = 'hda-restored';
const SHOW_MS = 10_000;
/** The most toasts at once: past this the oldest makes way. */
const MAX_TOASTS = 3;

type Undo = string | (() => Promise<unknown>);
type Toast = { id: number; message: string; restore: Undo | null; tone: 'ok' | 'error' };
let host: ((toast: Omit<Toast, 'id'>, replaces?: number) => void) | null = null;

/** After a delete: the sentence, and the trash entry Undo restores (none: no Undo). */
export function showUndo(message: string, restore: Undo | null | undefined): void {
  host?.({ message, restore: restore ?? null, tone: 'ok' });
}

let nextId = 0;

export function UndoHost() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [busy, setBusy] = useState<number | null>(null);
  const timers = useRef(new Map<number, number>());
  const held = useRef(false);
  /** The two live regions' stacks (polite, assertive), and where each toast in
   *  them stood before the last change, so the change can be shown. */
  const stacks = useRef<Array<HTMLDivElement | null>>([null, null]);
  const before = useRef<Array<ReturnType<typeof measure>> | null>(null);
  const measureAll = () => { before.current = stacks.current.map((node) => (node ? measure(node) : new Map())); };

  const drop = (id: number) => {
    timers.current.delete(id);
    measureAll();
    setToasts((all) => all.filter((toast) => toast.id !== id));
  };
  const arm = (id: number) => {
    const old = timers.current.get(id);
    if (old !== undefined) window.clearTimeout(old);
    timers.current.set(id, window.setTimeout(() => { if (!held.current) drop(id); }, SHOW_MS));
  };

  useEffect(() => {
    host = (next, replaces) => {
      nextId += 1;
      const toast = { ...next, id: nextId };
      measureAll();
      setToasts((all) => {
        const kept = all.filter((old) => old.id !== replaces);
        const gone = kept.slice(MAX_TOASTS - 1);
        for (const old of gone) {
          window.clearTimeout(timers.current.get(old.id));
          timers.current.delete(old.id);
        }
        return [toast, ...kept.slice(0, MAX_TOASTS - 1)];
      });
      arm(toast.id);
    };
    const all = timers.current;
    return () => {
      host = null;
      for (const timer of all.values()) window.clearTimeout(timer);
      all.clear();
    };
  }, []);

  // The change, shown: measured before it (above), played once it is drawn.
  useLayoutEffect(() => {
    const was = before.current;
    before.current = null;
    if (!was) return;
    stacks.current.forEach((node, index) => { if (node) play(node, was[index]!, { enter: 'rise', first: true }); });
  }, [toasts]);

  async function undo(toast: Toast) {
    const restore = toast.restore!;
    setBusy(toast.id);
    try {
      if (typeof restore === 'string') {
        const { sentence } = await api.restoreDeleted(restore);
        host?.({ message: sentence, restore: null, tone: 'ok' }, toast.id);
        window.dispatchEvent(new Event(RESTORED_EVENT));
      } else {
        await restore();
        host?.({ message: t('admin.table.undone'), restore: null, tone: 'ok' }, toast.id);
      }
    } catch (cause) {
      host?.({ message: (cause as ApiError).message, restore: null, tone: 'error' }, toast.id);
    } finally {
      setBusy(null);
    }
  }

  // ⌘Z / Ctrl+Z (#359) is the newest notice's Undo, outside a field and
  // outside the board editor (which has its own undo).
  const latest = useRef(toasts);
  latest.current = toasts;
  const undoRef = useRef(undo);
  undoRef.current = undo;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return;
      if (event.key.toLowerCase() !== 'z') return;
      const target = event.target as HTMLElement | null;
      if (target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)) return;
      if (document.querySelector('[data-board-editor]')) return;
      const newest = latest.current.find((toast) => toast.restore && toast.tone === 'ok');
      if (!newest) return;
      event.preventDefault();
      void undoRef.current(newest);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // While a pointer is over it or focus is in it, it stays: a keyboard or
  // screen-reader user on their way to Undo must not lose it mid-way.
  const hold = () => { held.current = true; };
  const release = () => {
    held.current = false;
    for (const toast of toasts) arm(toast.id);
  };
  const body = (toast: Toast) => (
    <p key={toast.id} className="hda-toast__body" data-tone={toast.tone} data-key={`toast:${toast.id}`}>
      <span>{toast.message}</span>
      {toast.restore ? (
        <button type="button" className="hda-toast__undo" disabled={busy === toast.id} onClick={() => void undo(toast)}>
          {t('admin.table.undo')}
        </button>
      ) : null}
    </p>
  );
  // Two live regions, always mounted: an error is announced assertively, the
  // rest politely. Each holds its own toasts, so a new one is announced and
  // the ones already up are not read again.
  const ok = toasts.filter((toast) => toast.tone === 'ok');
  const errors = toasts.filter((toast) => toast.tone === 'error');
  return (
    <div className="hda-toast" onMouseEnter={hold} onMouseLeave={release} onFocus={hold} onBlur={release}>
      <div className="hda-toast__stack" ref={(node) => { stacks.current[0] = node; }} role="status" aria-live="polite">{ok.map(body)}</div>
      <div className="hda-toast__stack" ref={(node) => { stacks.current[1] = node; }} role="alert" aria-live="assertive">{errors.map(body)}</div>
    </div>
  );
}
