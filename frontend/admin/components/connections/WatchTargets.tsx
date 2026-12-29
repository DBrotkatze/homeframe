import { useEffect, useState } from 'react';

import { api } from '../../api';
import type { WatchTarget } from '../../api';
import { Section } from '../Shell';
import { Chip, Empty, Id, Table, Skeleton } from '../ui/ad';
import { t } from '../../../src/core/i18n.js';

// --- watch targets (media center) ------------------------------------------

/**
 * Read-only, on purpose. A watch target is nine coupled fields — a Harmony
 * activity, an ADB package, a Plex media_player, library names — that only
 * mean anything against this house's real entity ids, and getting one wrong
 * powers the TV behind the Harmony's back. So they are authored through the
 * API (POST /api/media/watch/targets), and this section exists so they are
 * *discoverable* rather than invisible: it says what is configured and where
 * to change it, rather than pretending nothing is set.
 *
 * The list also holds every TV running the Homeframe app (`auto`): it needs
 * no target, so it is not counted (#332). The feature catalog says Watch
 * targets is set up only when one is written, and a chip that counted a
 * Homeframe TV said "1 target" on a form folded away as not set up.
 */
export function WatchTargets() {
  const [targets, setTargets] = useState<WatchTarget[] | null>(null);

  useEffect(() => {
    api
      .getWatchTargets()
      .then((body) => setTargets(body.targets))
      .catch(() => setTargets([]));
  }, []);

  const written = (targets ?? []).filter((target) => !target.auto).length;
  return (
    <Section
      id="connection-watch"
      title={t('admin.watchTargets.title')}
      hint={t('admin.watchTargets.hint')}
      actions={
        written > 0 ? (
          <Chip tone="ok">{t('admin.watchTargets.count', { count: written })}</Chip>
        ) : (
          <Chip>{t('admin.watchTargets.none')}</Chip>
        )
      }
    >
      {targets === null && <Skeleton label={t('admin.watchTargets.loading')} />}
      {targets !== null && written === 0 && (
        <Empty nothingToDo>
          {t('admin.watchTargets.empty')} <Id><bdi dir="ltr">/api/media/watch/targets</bdi></Id>
        </Empty>
      )}
      {targets !== null && targets.length > 0 && (
        <Table>
          <thead>
            <tr>
              <th scope="col">{t('admin.watchTargets.col.room')}</th>
              <th scope="col">{t('admin.watchTargets.col.player')}</th>
              <th scope="col">{t('admin.watchTargets.col.power')}</th>
              <th scope="col">{t('admin.watchTargets.col.app')}</th>
            </tr>
          </thead>
          <tbody>
            {targets.map((target) => (
              <tr key={target.name} data-auto={target.auto ? '' : undefined}>
                <td className="hda-table__name" dir="auto">{target.name}</td>
                {target.auto ? (
                  <td colSpan={3} className="hda-dim">{t('admin.watchTargets.auto')}</td>
                ) : (
                  <>
                    <td><Id>{target.plex_entity}</Id></td>
                    <td>{target.power_activity ? <Id>{target.power_activity}</Id> : '—'}</td>
                    <td>{target.app_activity ? <Id>{target.app_activity}</Id> : '—'}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Section>
  );
}
