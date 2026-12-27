/**
 * A feature's or a connection's name in the admin's language (#239, #332).
 * The catalog sends the registry's English names; the admin's catalogs hold
 * them by id (`admin.featureName.<id>`, `admin.depName.<id>`, written from
 * features/registry.yaml and held to it by a backend test). An id no catalog
 * holds, from a newer server, says the registry's own words.
 */

import { hasMessage, t } from '../../../src/core/i18n.js';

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
