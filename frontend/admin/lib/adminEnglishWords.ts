/**
 * The admin's English words, as the admin loads them (#332).
 *
 * Bundled: the groups every page says from its first paint, whatever page it
 * opens on (CORE): the rail and tabs (nav), Jump to's words, the language picker, signing in,
 * the help sheet, a table's caption and the unsaved-changes dialog (it opens
 * over whatever page somebody leaves). Every other group is a part, fetched
 * the first time one of its sentences is asked for, as another language's are
 * (core/i18n.js registerEnglishParts): the admin holds the page back until
 * they are in (hooks/useAdminWords.ts) and fetches the rest in idle moments
 * once it shows, so a page opened later has its words already. A sentence
 * whose part is still on its way says nothing, never its id.
 *
 * About 130 KB gzipped of words left the admin's start bundle this way. What
 * the server says in English (i18n/en/admin.ts SERVER_SAID) is neither
 * bundled nor fetched, as before.
 *
 * The globs are literal (Vite reads them when it builds), so the lists are
 * written twice; admin/lib/adminEnglishWords.test.ts holds them to CORE and
 * SERVER_SAID, and to the folder.
 *
 * Tests get every English word at once, as before the split: a page's test
 * is not about when its words arrive (`import.meta.env.MODE` is 'test' only
 * under vitest, and a build drops that branch with the words it imports).
 * A test of the lazy path sets `globalThis.homeframeLazyAdminWords` first.
 */
import { registerCatalog, registerEnglishParts } from '../../src/core/i18n.js';

/** The groups bundled with the admin (i18n/en/admin/<group>.json). */
export const CORE = ['help', 'jump', 'language', 'nav', 'signIn', 'table', 'unsaved'];

const core = import.meta.glob<Record<string, string>>(
  [
    '../../src/i18n/en/admin/help.json', '../../src/i18n/en/admin/jump.json', '../../src/i18n/en/admin/language.json',
    '../../src/i18n/en/admin/nav.json', '../../src/i18n/en/admin/signIn.json', '../../src/i18n/en/admin/table.json', '../../src/i18n/en/admin/unsaved.json',
  ],
  { eager: true, import: 'default' },
);

/** Every English group the admin fetches when it is first said, by path. */
export const parts = import.meta.glob<Record<string, string>>(
  [
    '../../src/i18n/en/admin/*.json',
    '!../../src/i18n/en/admin/help.json', '!../../src/i18n/en/admin/jump.json', '!../../src/i18n/en/admin/language.json', '!../../src/i18n/en/admin/nav.json',
    '!../../src/i18n/en/admin/signIn.json', '!../../src/i18n/en/admin/table.json', '!../../src/i18n/en/admin/unsaved.json',
    '!../../src/i18n/en/admin/depWhat.json', '!../../src/i18n/en/admin/depWhy.json', '!../../src/i18n/en/admin/featureAdds.json',
    '!../../src/i18n/en/admin/featureBeta.json', '!../../src/i18n/en/admin/featureNeed.json', '!../../src/i18n/en/admin/featureSolo.json',
    '!../../src/i18n/en/admin/featureSummary.json', '!../../src/i18n/en/admin/featureWhere.json',
  ],
  { import: 'default' },
);

/** The bundled words, by path. */
export const coreFiles = Object.keys(core);

const words: Record<string, string> = {};
for (const path of Object.keys(core).sort()) Object.assign(words, core[path]);
registerCatalog('en', words);

declare global {
  // eslint-disable-next-line no-var
  var homeframeLazyAdminWords: boolean | undefined;
}

if (import.meta.env.MODE === 'test' && !globalThis.homeframeLazyAdminWords) {
  const everything = import.meta.glob<Record<string, string>>(
    [
      '../../src/i18n/en/admin/*.json',
      '!../../src/i18n/en/admin/depWhat.json', '!../../src/i18n/en/admin/depWhy.json', '!../../src/i18n/en/admin/featureAdds.json',
      '!../../src/i18n/en/admin/featureBeta.json', '!../../src/i18n/en/admin/featureNeed.json', '!../../src/i18n/en/admin/featureSolo.json',
      '!../../src/i18n/en/admin/featureSummary.json', '!../../src/i18n/en/admin/featureWhere.json',
    ],
    { eager: true, import: 'default' },
  );
  const all: Record<string, string> = {};
  for (const path of Object.keys(everything).sort()) Object.assign(all, everything[path]);
  registerCatalog('en', all);
} else {
  registerEnglishParts(parts);
}
