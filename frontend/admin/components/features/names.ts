/**
 * A feature's or a connection's name in the admin's language (#239, #332).
 * The catalog sends the registry's English names; the admin's catalogs hold
 * them by id (`admin.featureName.<id>`, `admin.depName.<id>`, written from
 * features/registry.yaml and held to it by a backend test). An id no catalog
 * holds, from a newer server, says the registry's own words.
 */

import { hasMessage, isTranslated, t } from '../../../src/core/i18n.js';

export function featureName(feature: { id: string; name: string }): string {
  const id = `admin.featureName.${feature.id}`;
  return hasMessage(id) ? t(id) : feature.name;
}

export function depName(dep: { id: string; name: string }): string {
  const id = `admin.depName.${dep.id}`;
  return hasMessage(id) ? t(id) : dep.name;
}

/** Each feature's name by its id, for the "Used by …" lines. */
export function featureNames(features: readonly { id: string; name: string }[] = []): Map<string, string> {
  return new Map(features.map((feature) => [feature.id, featureName(feature)]));
}

/**
 * A connection's name inside a sentence ("How to set up a smart plug",
 * German "So richtest du eine smarte Steckdose ein"): `admin.depNameInSentence.<id>`
 * (English written from the server's `in_sentence`, held to it by a backend
 * test). A language without that form says its plain name (`admin.depName`)
 * rather than the English sentence form; an id no catalog holds says the
 * server's own words.
 */
export function depNameInSentence(dep: { id: string; name: string; name_in_sentence?: string }): string {
  const own = `admin.depNameInSentence.${dep.id}`;
  if (isTranslated(own)) return t(own);
  const name = `admin.depName.${dep.id}`;
  if (isTranslated(name)) return t(name);
  return hasMessage(own) ? t(own) : dep.name_in_sentence || dep.name;
}

/**
 * What the server says of a feature in English (registry.yaml): its summary,
 * where it is set up and why it needs a connection. Another language says them
 * from `admin.featureSummary.<id>`, `admin.featureWhere.<id>` and
 * `admin.featureNeed.<feature>.<dependency>` (#332; English held to the
 * registry by a backend test, and not bundled: the server sends the same
 * words). An id a language does not hold says the server's English.
 */
function serverSaid(id: string, english: string): string {
  return english && isTranslated(id) ? t(id) : english;
}

export function featureSummary(feature: { id: string; summary: string }): string {
  return serverSaid(`admin.featureSummary.${feature.id}`, feature.summary);
}

export function featureWhere(feature: { id: string; where: string }): string {
  return serverSaid(`admin.featureWhere.${feature.id}`, feature.where);
}

/** A need's "why", by its feature and its (first) dependency. */
export function needExplanation(feature: string, need: { ids: readonly string[]; explanation: string }): string {
  return serverSaid(`admin.featureNeed.${feature}.${need.ids[0]}`, need.explanation);
}
