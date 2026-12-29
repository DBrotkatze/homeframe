/**
 * A tile's device swapped by its exact id (#359): the light behind "Reading
 * lamp" was replaced in Home Assistant and has a new id, and the tile should
 * keep its place, size, pin, rule and copies rather than be taken off and
 * added again. The admin's side of the server's re-bind (core/board_proposals.py
 * `rebind`): the same kind of device only, never a tile the board already has.
 *
 * Plain functions over the board: the editor commits the result as one change
 * (one undo step, saved and published like any other).
 */

import { tileKeys } from '../../src/core/arrange.js';
import type { Arrange, ArrangeLayer, Dashboard } from '../types';

const ENTITY_ID = /^[a-z0-9_]+\.[a-z0-9_]+$/;

type Tile = Record<string, unknown> & { kind?: string; entity?: string; entities?: unknown };

export type SwapRefused = 'notAnId' | 'otherKind' | 'same' | 'onBoard' | 'noTile' | 'unknown';

/** The tile's device, when it has one a swap can change: a tile naming one entity (not a camera, not a custom tile). */
export function tileDevice(tile: Tile): string | null {
  const kind = String(tile.kind || 'entity');
  if (kind === 'camera' || kind === 'custom' || kind === 'page' || kind === 'tv') return null;
  return typeof tile.entity === 'string' && ENTITY_ID.test(tile.entity) ? tile.entity : null;
}

/** The layer with each key in `renamed` (old → new) under its new key. */
function renameIn(layer: ArrangeLayer | undefined, renamed: Map<string, string>): ArrangeLayer | undefined {
  if (!layer) return layer;
  const to = (key: string) => renamed.get(key) ?? key;
  const tiles = Object.fromEntries(Object.entries(layer.tiles ?? {}).map(([key, own]) => [to(key), own]));
  const copies = Object.fromEntries(Object.entries(layer.copies ?? {}).map(([copy, source]) => [copy, to(source)]));
  return {
    ...layer,
    order: (layer.order ?? []).map(to),
    tiles,
    ...(layer.copies ? { copies } : {}),
  };
}

/**
 * The board's pages and arrangement with the tile `key` showing `entityId`
 * instead, or why not. `known`: the ids Home Assistant has, when the list is
 * in (an id it does not have is refused); `label`: the new device's name, put
 * on the tile when given.
 */
export function swapTileDevice(
  dashboard: Dashboard,
  key: string,
  entityId: string,
  { known, label }: { known?: Set<string> | null; label?: string } = {},
): { pages: Dashboard['pages']; arrange: Arrange | null; key: string } | { refused: SwapRefused } {
  const wanted = entityId.trim();
  if (!ENTITY_ID.test(wanted)) return { refused: 'notAnId' };
  if (known && known.size && !known.has(wanted)) return { refused: 'unknown' };
  const pages = JSON.parse(JSON.stringify(dashboard.pages ?? [])) as Dashboard['pages'];
  for (const page of pages ?? []) {
    for (const widget of page.widgets ?? []) {
      if (widget.type !== 'window') continue;
      const config = (widget.config ?? {}) as { tiles?: Tile[] };
      const tiles = Array.isArray(config.tiles) ? config.tiles : [];
      const keys = tileKeys(tiles) as string[];
      const index = keys.indexOf(key);
      if (index < 0) return { refused: 'noTile' };
      const old = tiles[index]!;
      const was = tileDevice(old);
      if (!was) return { refused: 'noTile' };
      if (was === wanted) return { refused: 'same' };
      if (was.split('.')[0] !== wanted.split('.')[0]) return { refused: 'otherKind' };
      // A tile the board has already: two would be one tile twice (Arrange's copies are for that).
      if (tiles.some((other, at) => at !== index && other.entity === wanted && String(other.kind || 'entity') === String(old.kind || 'entity'))) {
        return { refused: 'onBoard' };
      }
      const next: Tile = { ...old, entity: wanted };
      if (Array.isArray(old.entities)) next.entities = old.entities.map((one) => (one === was ? wanted : one));
      if (label) next.label = label;
      const after = [...tiles];
      after[index] = next;
      const afterKeys = tileKeys(after) as string[];
      const newKey = afterKeys[index]!;
      // Every key that moves: this tile's, and a same-device tile's after it ("#2" becomes the first).
      const renamed = new Map(keys.flatMap((was, at) => (afterKeys[at] !== was ? [[was, afterKeys[at]!] as [string, string]] : [])));
      if (newKey !== key && keys.includes(newKey) && !renamed.has(newKey)) return { refused: 'onBoard' };
      config.tiles = after;
      widget.config = config;
      const arrange = dashboard.arrange ?? null;
      if (!arrange || !renamed.size) return { pages, arrange, key: newKey };
      const base = renameIn(arrange, renamed) as Arrange;
      const shapes = arrange.shapes
        ? Object.fromEntries(Object.entries(arrange.shapes).map(([shape, layer]) => [shape, renameIn(layer, renamed)]))
        : undefined;
      return { pages, arrange: { ...base, ...(shapes ? { shapes } : {}) }, key: newKey };
    }
  }
  return { refused: 'noTile' };
}
