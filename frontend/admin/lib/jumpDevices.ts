/**
 * Devices in Jump to (#359): typing a kind ("camera", "light") lists every
 * device of that kind, and an exact id (`light.kitchen_lamp`) finds that one,
 * each with where it is used (lib/deviceUses.ts); picking one opens the list
 * of places (components/DeviceUses.tsx). Names are found by the device
 * picker; Jump to takes the words a Home Assistant person types.
 */

import type { DeviceUse } from '../api';
import type { EntityInfo } from '../types';
import { entityLabel } from '../components/EntityPicker';
import { usesLine } from './deviceUses';

/** At most this many devices of one kind: past it, the picker is the place to browse. */
export const MAX_DEVICES = 50;

export interface DeviceTarget {
  id: string;
  label: string;
  detail: string;
  keywords: string[];
}

export function deviceMatches(
  typed: string,
  entities: EntityInfo[],
  uses: Record<string, DeviceUse[]> | null,
  withIds = false,
): DeviceTarget[] {
  const needle = typed.trim().toLocaleLowerCase();
  if (!needle || /\s/.test(needle)) return [];
  let found: EntityInfo[];
  const exact = entities.find((entity) => entity.entity_id === needle);
  if (exact) found = [exact];
  else if (!needle.includes('.')) found = entities.filter((entity) => entity.domain === needle);
  else found = entities.filter((entity) => entity.entity_id.startsWith(needle));
  return found
    .map((entity) => ({ entity, label: entityLabel(entity, entity.entity_id) }))
    .sort((a, b) => a.label.localeCompare(b.label))
    .slice(0, MAX_DEVICES)
    .map(({ entity, label }) => {
      const line = uses ? usesLine(uses[entity.entity_id]) : (entity.area_name ?? '');
      return {
        id: entity.entity_id,
        label,
        detail: withIds ? [line, entity.entity_id].filter(Boolean).join(' · ') : line,
        keywords: [entity.domain, entity.entity_id],
      };
    });
}
