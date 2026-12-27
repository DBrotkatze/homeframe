/** Settings' first page shows the forms in use and folds the rest (#332). */

import { describe, expect, it } from 'vitest';

import type { Integration } from '../../api';
import type { FeatureCatalog } from '../../api/features';
import { sectionsInUse } from './ConnectionsPage';

const catalog = (deps: { id: string; state: string; used_by?: string[] }[]) =>
  ({ migrated: 'fresh', features: [], attention: [], dependencies: deps }) as unknown as FeatureCatalog;

describe('which connection forms are in use', () => {
  it('is what a feature that is on uses, or what is set up', () => {
    const used = sectionsInUse(catalog([
      { id: 'immich', state: 'missing', used_by: ['photos'] },
      { id: 'mealie', state: 'configured' },
      { id: 'plex', state: 'missing', used_by: [] },
      { id: 'tunarr', state: 'found', used_by: [] },
    ]), [])!;
    expect([...used].sort()).toEqual(['connection-immich', 'connection-mealie']);
  });

  it('counts a service set up by the section its Fix it opens', () => {
    const plex = { id: 'plex', set_up: true, fix: '#/settings/plex' } as Integration;
    const mqtt = { id: 'mqtt', set_up: false, fix: '#/settings/connection-mqtt' } as Integration;
    expect([...sectionsInUse(catalog([]), [plex, mqtt])!]).toEqual(['plex']);
  });

  it('opens the form a link names, and shows everything when nothing could be read', () => {
    expect(sectionsInUse(catalog([]), null, 'connection-kroger')!.has('connection-kroger')).toBe(true);
    expect(sectionsInUse(null, null)).toBeNull();
  });
});
