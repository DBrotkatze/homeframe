/**
 * Search, sort and filter for the long lists (#359): Screens, Rooms and
 * Boards in a house with 25 screens and 12 rooms. Plain functions, so the
 * pages and their tests share them.
 *
 * The tools show once a list is longer than `MANY`: a house with four rooms
 * reads its list at a glance and gets no search box to step over. The same
 * number puts tick boxes on the screens (components/screen/BulkScreens.tsx).
 */

/** Past this many rows a list grows its search, sort and filter, and the screens their tick boxes. */
export const MANY = 6;

/** Lower case, accents dropped: "Küche" is found by "kuche". */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
}

/** Every word typed is somewhere in the row's words (its name, room, id…), in any order. */
export function matches(query: string, ...fields: Array<string | null | undefined>): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const haystack = fold(fields.filter(Boolean).join(' '));
  return words.every((word) => haystack.includes(word));
}

/** A name order that reads right: "Screen 2" before "Screen 10", accents and case aside. */
export function byName(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/** The rows sorted by a key, ties by name; empty keys last. */
export function sortBy<T>(rows: T[], key: (row: T) => string | number | null | undefined, name: (row: T) => string, descending = false): T[] {
  return [...rows].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    const emptyA = ka === null || ka === undefined || ka === '';
    const emptyB = kb === null || kb === undefined || kb === '';
    if (emptyA !== emptyB) return emptyA ? 1 : -1;
    let order = 0;
    if (!emptyA && !emptyB) {
      order = typeof ka === 'number' && typeof kb === 'number' ? ka - kb : byName(String(ka), String(kb));
      if (descending) order = -order;
    }
    return order || byName(name(a), name(b));
  });
}
