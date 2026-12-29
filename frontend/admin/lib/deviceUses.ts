/**
 * Where each device is used (#359, backend core/device_uses.py): read once
 * and shared by Jump to and every device picker on the page, read again
 * after a while so a board saved since is counted.
 */

import { useEffect, useState } from 'react';

import { api, type DeviceUse } from '../api';
import { formatLocale, t } from '../../src/core/i18n.js';

const FRESH_MS = 60_000;
let cache: Record<string, DeviceUse[]> | null = null;
let loadedAt = 0;
let inflight: Promise<Record<string, DeviceUse[]>> | null = null;

/** Every device something names, and what names it; {} when it cannot be read. */
export function loadDeviceUses(): Promise<Record<string, DeviceUse[]>> {
  if (cache && Date.now() - loadedAt < FRESH_MS) return Promise.resolve(cache);
  if (!inflight) {
    inflight = Promise.resolve()
      .then(() => api.deviceUses())
      .then(({ uses }) => { cache = uses ?? {}; loadedAt = Date.now(); return cache; })
      .catch(() => cache ?? {})
      .finally(() => { inflight = null; });
  }
  return inflight;
}

/** The shared answer, once it is in (null before). */
export function useDeviceUses(on = true): Record<string, DeviceUse[]> | null {
  const [uses, setUses] = useState(cache);
  useEffect(() => {
    if (!on) return undefined;
    let live = true;
    void loadDeviceUses().then((found) => { if (live) setUses(found); });
    return () => { live = false; };
  }, [on]);
  return uses;
}

const KINDS: DeviceUse['kind'][] = ['board', 'rule', 'alert', 'screen'];

/** "On 2 boards and 1 rule", "Not used anywhere here": one line for a row. */
export function usesLine(uses: DeviceUse[] | undefined): string {
  if (!uses?.length) return t('admin.jump.uses.none');
  const parts = KINDS.map((kind) => {
    const count = new Set(uses.filter((use) => use.kind === kind).map((use) => use.id)).size;
    return count ? t(`admin.jump.uses.count.${kind}`, { count }) : null;
  }).filter((part): part is string => part !== null);
  return t('admin.jump.uses.line', { list: new Intl.ListFormat(formatLocale(), { type: 'conjunction' }).format(parts) });
}

/** Where on a thing a device is named, in words ("the tile Front door", "its trigger"). */
export function whereSaid(use: DeviceUse): string {
  if (use.kind === 'board') return use.where === 'settings' ? t('admin.jump.uses.where.boardSettings') : t('admin.jump.uses.where.tile', { label: use.where });
  return t(`admin.jump.uses.where.${use.kind}.${use.where}`);
}

/** Test seam: forget the shared answer. */
export function _resetDeviceUses(): void {
  cache = null;
  loadedAt = 0;
  inflight = null;
}
