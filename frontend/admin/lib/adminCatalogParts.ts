/**
 * Every other language's admin words, one file per feature as English's
 * (i18n/<tag>/admin/<group>.json), registered as parts: each fetched the first
 * time one of its sentences is said (core/i18n.js registerCatalogParts,
 * hooks/useAdminWords.ts).
 *
 * A module of its own, fetched before a language but English is first said
 * (components/Shell.tsx registerCatalogPartsIndex): the list of a few hundred
 * files is not carried by an admin that speaks English.
 */
import { registerCatalogParts } from '../../src/core/i18n.js';

registerCatalogParts(import.meta.glob(['../../src/i18n/*/admin/*.json', '!../../src/i18n/en/**'], { import: 'default' }));
