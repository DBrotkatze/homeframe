/**
 * One remembered "Show ids" switch (#359): names everywhere by default; with
 * it on, the ids Home Assistant and Homeframe know things by are shown beside
 * them (a device's `light.kitchen_lamp`, a board's `kitchen`, a screen's
 * `hall`), for somebody who writes automations and wants the exact id.
 *
 * Remembered in this browser (localStorage), not on the server: it is how one
 * person likes to read the admin, not a setting of the house. Every place that
 * shows an id asks `useShowIds()` and re-renders when it is switched. A shown
 * id is marked `data-advanced`: the admin crawl's plain-words rules leave ids
 * there alone (tools/admincrawl/crawl.py).
 */

import { useEffect, useState } from 'react';

const KEY = 'homeframe.admin.showIds';
export const SHOW_IDS_EVENT = 'hda-show-ids';

export function showIds(): boolean {
  try {
    return globalThis.localStorage?.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function setShowIds(on: boolean): void {
  try {
    if (on) globalThis.localStorage?.setItem(KEY, '1');
    else globalThis.localStorage?.removeItem(KEY);
  } catch {
    /* a browser that keeps nothing: on for this page only */
  }
  current = on;
  globalThis.dispatchEvent?.(new Event(SHOW_IDS_EVENT));
}

/** Read once per page; the switch moves it. */
let current: boolean | null = null;

export function useShowIds(): boolean {
  const [on, setOn] = useState(() => current ?? (current = showIds()));
  useEffect(() => {
    const changed = () => setOn(current ?? showIds());
    window.addEventListener(SHOW_IDS_EVENT, changed);
    return () => window.removeEventListener(SHOW_IDS_EVENT, changed);
  }, []);
  return on;
}

/** Test seam: forget the remembered answer. */
export function _resetShowIds(): void {
  current = null;
}
