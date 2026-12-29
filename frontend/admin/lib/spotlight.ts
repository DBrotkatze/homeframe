/**
 * Brings one row of a list into view and marks it for a moment (#368): Jump
 * to's room or person result opens Rooms or People and shows which row it
 * meant, rather than leaving the reader to find it again on a long page.
 *
 * The page loads its own list, so the row may not be there on the first
 * paint: it is looked for a few times (as FocusSection does), then given up
 * on. The mark is a class (`hda-spotlit`, styles/primitives.css) that fades
 * and is taken off again, so the row looks like the others afterwards.
 */

const TRIES = 20;
const EVERY_MS = 150;
/** How long the row stays marked: the fade in the stylesheet is as long. */
export const SPOTLIGHT_MS = 2400;
export const SPOTLIT = 'hda-spotlit';

/** A row's element id from what it is and its own id: `room-row-kitchen`. */
export function rowId(kind: 'room' | 'person', id: string): string {
  return `${kind}-row-${id.replace(/[^A-Za-z0-9_-]/g, '-')}`;
}

/** Find the row with this element id, scroll it to the middle and mark it; a cancel function. */
export function spotlight(id: string, { tries = TRIES, every = EVERY_MS } = {}): () => void {
  let left = tries;
  let unmark: number | undefined;
  const timer = window.setInterval(() => {
    left -= 1;
    const row = document.getElementById(id);
    if (row) {
      window.clearInterval(timer);
      row.scrollIntoView?.({ block: 'center' });
      row.classList.remove(SPOTLIT);
      // A second jump to the same row starts the fade again.
      void row.offsetWidth;
      row.classList.add(SPOTLIT);
      unmark = window.setTimeout(() => row.classList.remove(SPOTLIT), SPOTLIGHT_MS);
    } else if (left <= 0) {
      window.clearInterval(timer);
    }
  }, every);
  return () => {
    window.clearInterval(timer);
    if (unmark !== undefined) window.clearTimeout(unmark);
  };
}
