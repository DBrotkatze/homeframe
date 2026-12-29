/**
 * The bedside sheets' words (i18n/<tag>/bedside.json): the alarms, their
 * editor and the sleep sounds (window-bedside-sheets.js, one on-demand chunk).
 * Not in the screens.json every screen loads at start (NFR-2, #327); the
 * alarm row on the face and the ringing alarm keep theirs there.
 */

import { loadCatalogs, registerCatalog, registerCatalogLoaders } from '../core/i18n.js';
import words from '../i18n/en/bedside.json';

registerCatalog('en', words);
registerCatalogLoaders(import.meta.glob(['../i18n/*/bedside.json', '!../i18n/en/**'], { import: 'default' }));

/** The words of the language this screen speaks, fetched once (English is here already). */
export function bedsideWords() {
  return loadCatalogs().catch(() => {});
}
