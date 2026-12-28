/**
 * A feature's or a connection's name in the admin's language (#239, #332).
 * The catalog sends the registry's English names; the admin's catalogs hold
 * them by id (`admin.featureName.<id>`, `admin.depName.<id>`, written from
 * features/registry.yaml and held to it by a backend test). An id no catalog
 * holds, from a newer server, says the registry's own words.
 */

import { hasMessage, isTranslated, t } from '../../../src/core/i18n.js';
import { statusFix, statusMessage, type StatusWords } from '../../lib/statusWords';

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
 * where it is set up, why it needs a connection and what a met one adds, its
 * notes, and what a connection is. Another language says them from
 * `admin.featureSummary.<id>`, `admin.featureWhere.<id>`,
 * `admin.featureNeed.<feature>.<dependency>` and the groups below (#332; English held to the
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

/** What a met need adds (`admin.featureAdds.<feature>.<dependency>`). */
export function needAdds(feature: string, need: { ids: readonly string[]; adds: string }): string {
  return serverSaid(`admin.featureAdds.${feature}.${need.ids[0]}`, need.adds);
}

/** What a connection is (`admin.depWhat.<id>`), when a need says nothing of its own. */
export function depWhat(dep: { id: string; what_it_is: string }): string {
  return serverSaid(`admin.depWhat.${dep.id}`, dep.what_it_is);
}

/** Why somebody might want a connection (`admin.depWhy.<id>`), when a met need says nothing of its own. */
export function depWhy(dep: { id: string; why: string }): string {
  return serverSaid(`admin.depWhy.${dep.id}`, dep.why);
}

/** A beta feature's note (`admin.featureBeta.<id>`). */
export function betaNote(feature: { id: string; maturity_note: string }): string {
  return serverSaid(`admin.featureBeta.${feature.id}`, feature.maturity_note);
}

/** What a feature keeps with no Home Assistant (`admin.featureSolo.<id>`). */
export function soloNote(feature: { id: string; standalone_note?: string }): string {
  return serverSaid(`admin.featureSolo.${feature.id}`, feature.standalone_note ?? '');
}

/**
 * A Home row for features that are on and stopped (/api/features `attention`),
 * in the admin's language (#332): "Camera popups can't work right now", then
 * what is wrong and what to do. What the broken thing's own check said
 * (`said`, the status board's words) is said from its word ids
 * (lib/statusWords.ts), else kept as it came; the server's own
 * fallbacks are `admin.home.feature.*`. A feature or connection no catalog
 * names (a newer server), or an older server with no `said`, keeps the
 * server's English.
 */
export function attentionLine(item: {
  feature: string; features?: string[]; dependency: string | null;
  text: string; detail: string; fix: string; said?: { message: string; fix: string } & StatusWords;
}): { title: string; detail: string } {
  const english = { title: item.text, detail: item.detail || item.fix };
  const ids = item.features?.length ? item.features : [item.feature];
  const said = item.said;
  if (!said || ids.some((id) => !hasMessage(`admin.featureName.${id}`))) return english;
  if (item.dependency && !said.message && !hasMessage(`admin.depName.${item.dependency}`)) return english;
  const names = ids.map((id) => t(`admin.featureName.${id}`));
  const title = names.length === 1 ? t('admin.home.feature.one', { name: names[0] })
    : names.length === 2 ? t('admin.home.feature.two', { first: names[0], second: names[1] })
      : t('admin.home.feature.more', { first: names[0], second: names[1], count: names.length - 2 });
  if (item.dependency) {
    const wrong = statusMessage(said) || t('admin.home.feature.notAnswering', { name: t(`admin.depName.${item.dependency}`) });
    return { title, detail: `${wrong} ${statusFix(said) || t('admin.home.feature.checkRunning')}` };
  }
  const action = statusFix(said) || t('admin.home.feature.open');
  return { title, detail: said.message ? `${statusMessage(said)} ${action}` : action };
}
