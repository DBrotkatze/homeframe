/**
 * The words of the menu's Timers, Wi-Fi and household inbox sheets
 * (i18n/<tag>/menu-sheets.json; window-menu-sheets.js, one on-demand chunk).
 * Not in the screens.json every screen loads at start (NFR-2, #327).
 */

import { loadCatalogs, registerCatalog, registerCatalogLoaders } from '../core/i18n.js';
import words from '../i18n/en/menu-sheets.json';

registerCatalog('en', words);
registerCatalogLoaders(import.meta.glob(['../i18n/*/menu-sheets.json', '!../i18n/en/**'], { import: 'default' }));

/** The words of the language this screen speaks, fetched once (English is here already). */
export function menuSheetsWords() {
  return loadCatalogs().catch(() => {});
}
