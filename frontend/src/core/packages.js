/**
 * Packages (#348), as the server reads them from Home Assistant (backend
 * deliveries/service.py `view`): how many come today, what was delivered, and
 * a package at the door. Read once when a screen opens and on its calendar's
 * clock, and pushed by the server (a `packages` directive) whenever it
 * changes. A module-level cache like the notes', so the glance's line and a
 * Packages tile always agree. `null` until read, and with the feature off.
 */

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
