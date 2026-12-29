/**
 * The bedside's two sheets as one chunk (./window-bedside.js `bedsideSheets`):
 * the alarms with their editor, and the sleep sounds. A person opens them at
 * the bedside; the start-up bundle does not carry them (NFR-2, core/lazy.js).
 */

import { lazySheet } from '../core/lazy.js';
import { bedsideWords } from './window-bedside-words.js';
import sheetUrl from './window-bedside-sheets.css?url';

export { alarmsSheet } from './window-alarms.js';
export { sleepSheet } from './window-sleep.js';

/** The Alarms sheet's stylesheet (window-bedside-sheets.css) and the sheets'
 *  words in the screen's language: `bedsideSheets` waits for both (#327). */
export const styles = () => Promise.all([lazySheet(sheetUrl), bedsideWords()]);
