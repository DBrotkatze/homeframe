/**
 * Every page opens at its top (#356, the sixth rule of the one page design):
 * moving to another section, tab or item puts the page's top in view, rather
 * than leaving the window where the last page was scrolled to.
 *
 * A layout effect, so it runs before any page's own effects: a page that
 * brings something into view itself (FocusSection, a room's row, a form a
 * link opened) still wins, because it scrolls afterwards.
 */

import { useLayoutEffect, useRef } from 'react';

export function usePageTop(page: string): void {
  const last = useRef(page);
  useLayoutEffect(() => {
    if (last.current === page) return;
    last.current = page;
    // `scrollTo` with a position, not `{ behavior }`: a new page is not a move to watch.
    window.scrollTo?.(0, 0);
  }, [page]);
}
