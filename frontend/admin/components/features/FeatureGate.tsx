/**
 * A page that belongs to a feature: shown while the feature is on; while it
 * is off, one sentence that says so and the switch to turn it on, never a
 * page of dead controls (ADMIN-UX-PLAN §16.2). The nav has already dropped
 * the tab; this is for somebody arriving by an old link or a bookmark.
 */

import { useState } from 'react';

import { api, ApiError } from '../../api';
import { Button, EmptyState, Status } from '../ui/ad';
import { isBeta } from './BetaBadge';
import { betaNote, featureName, featureSummary } from './names';
import { featureById, isOn, refreshFeatures, useFeatures } from './useFeatures';
import { t } from '../../../src/core/i18n.js';

export function FeatureGate({ feature, children }: { feature: string; children: React.ReactNode }) {
  const catalog = useFeatures();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (isOn(catalog, feature)) return <>{children}</>;
  const info = featureById(catalog, feature)!;
  const name = featureName(info);
  return (
    <EmptyState
      title={t('admin.features.gate.off', { name })}
      action={(
        <Button
          variant="primary"
          state={busy ? 'loading' : 'idle'}
          onClick={async () => {
            setBusy(true);
            try {
              await api.switchFeature(feature, true);
              await refreshFeatures();
            } catch (cause) {
              setError((cause as ApiError).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? t('admin.features.gate.turningOn') : t('admin.features.gate.turnOn', { name })}
        </Button>
      )}
    >
      {featureSummary(info)} <a href={`#/features/${info.id}`}>{t('admin.features.whatItNeeds')}</a>
      {/* Inside the empty state's one line (a <p>), so a span, not the row's note;
          a line of its own (#358), not run on after "What it needs". */}
      {isBeta(info) ? <span className="hda-gate__beta"><strong>{t('admin.features.gate.beta')}</strong> {betaNote(info)}</span> : null}
      {error ? <Status status={{ tone: 'error', message: error }} /> : null}
    </EmptyState>
  );
}
