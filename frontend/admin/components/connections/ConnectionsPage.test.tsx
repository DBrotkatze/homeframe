import { describe, expect, it } from 'vitest';

import type { FeatureCatalog } from '../../api/features';
import { sectionsInUse } from './ConnectionsPage';

/* Kroger and Watch targets have a catalog entry each (#332): set up, their
 * forms show with the others instead of always under More connections. */

const catalog = (deps: { id: string; state: string; used_by?: string[] }[]) =>
  ({ features: [], dependencies: deps.map((dep) => ({ used_by: [], ...dep })) }) as unknown as FeatureCatalog;

describe('the connections in use', () => {
  it('shows Kroger and Watch targets once they are set up', () => {
    const used = sectionsInUse(catalog([
      { id: 'kroger', state: 'working' },
      { id: 'watch_targets', state: 'working' },
    ]), null);
    expect(used?.has('connection-kroger')).toBe(true);
    expect(used?.has('connection-watch')).toBe(true);
  });

  it('folds them while nothing uses them and nobody set them up', () => {
    const used = sectionsInUse(catalog([
      { id: 'kroger', state: 'found' },
      { id: 'watch_targets', state: 'found' },
    ]), null);
    expect(used?.has('connection-kroger')).toBe(false);
    expect(used?.has('connection-watch')).toBe(false);
  });
});
