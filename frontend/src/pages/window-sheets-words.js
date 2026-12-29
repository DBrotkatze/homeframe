/**
 * The words of one thing's sheet and a room's sheets (i18n/<tag>/sheets.json):
 * window-sheets.js and window-room-sheets.js, one on-demand chunk. Not in the
 * screens.json every screen loads at start (NFR-2, #327).
 *
 * Asked for as soon as the chunk is in (the prefetch, or a phone face that
 * draws a lock's sheet itself), so a tap finds them; `sheetsPart` waits for
 * them too (window-open.js).
 */

import { loadCatalogs, registerCatalog, registerCatalogLoaders } from '../core/i18n.js';
import words from '../i18n/en/sheets.json';

registerCatalog('en', words);
registerCatalogLoaders(import.meta.glob(['../i18n/*/sheets.json', '!../i18n/en/**'], { import: 'default' }));

/** The words of the language this screen speaks, fetched once (English is here already). */
export function sheetsWords() {
  return loadCatalogs().catch(() => {});
}

void sheetsWords();
