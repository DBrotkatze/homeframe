/**
 * Another language's whole admin catalog, its parts merged: for tests that
 * say a page in that language at once. The admin itself fetches it a part at
 * a time (core/i18n.js registerCatalogParts, admin/hooks/useAdminWords.ts);
 * nothing the admin ships imports this.
 */
const parts = import.meta.glob<Record<string, string>>(['./*/admin/*.json', '!./en/**'], { eager: true, import: 'default' });

export function translatedAdmin(tag: string): Record<string, string> {
  const words: Record<string, string> = {};
  for (const path of Object.keys(parts).sort()) {
    if (path.split('/').at(-3) === tag) Object.assign(words, parts[path]);
  }
  return words;
}
