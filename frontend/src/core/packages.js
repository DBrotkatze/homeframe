/**
 * Packages (#348), as the server reads them from Home Assistant (backend
 * deliveries/service.py `view`): how many come today, what was delivered, and
 * a package at the door. Read once when a screen opens and on its calendar's
 * clock, and pushed by the server (a `packages` directive) whenever it
 * changes. A module-level cache like the notes', so the glance's line and a
 * Packages tile always agree. `null` until read, and with the feature off.
 */

import { withBase } from './base.js';

const listeners = new Set();
let packages = null;

export function setPackages(next) {
  packages = next && typeof next === 'object' && next.on ? next : null;
  for (const listener of [...listeners]) {
    try {
      listener(packages);
    } catch (error) {
      console.error('homeframe: packages listener threw', error);
    }
  }
}

/** What the server last said, or null. */
export function getPackages() {
  return packages;
}

/** Called on every change. Returns an unsubscribe. */
export function onPackages(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The picture of a package at the door (#372, backend deliveries/service.py
 * `porch.snapshot`): Frigate's still of the package event, which never
 * changes, or a camera's latest, asked for again each snapshot tick. null for
 * none, as for a screen that may not see the cameras (the server sends none).
 */
export function porchPicture(porch, tick = 0) {
  const path = porch?.snapshot;
  if (typeof path !== 'string' || !path.startsWith('/api/')) return null;
  const url = withBase(path);
  return /\/events\/[^/]+\/snapshot$/.test(path) ? url : `${url}${url.includes('?') ? '&' : '?'}t=${tick}`;
}
