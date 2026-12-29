/**
 * How far the blinds are allowed to go.
 *
 * The Big Main Window sits at 83% and calls itself open. Driving it to 100 is
 * not more open, it is wrong — and "open all" did exactly that, because
 * `cover.open_cover` takes no argument and means *fully*.
 *
 * One default and a list of covers that disagree, because most houses have one
 * answer for every blind and one blind with its own opinion. The panel then maps
 * the visible 0-100 onto whatever range a cover has, so a card reading 100% is a
 * blind at its own maximum rather than at somebody else's.
 *
 * Edits are a draft until "Save limits": a limit is typed as two numbers, and
 * saving every keystroke meant a half-typed "8" reached the panels as an 8%
 * ceiling for the half-second before the "3" landed.
 */

import { useEffect, useState } from 'react';

import { api, ApiError, type CoverLimits as Limits, type PositionRange } from '../api';
import { Button, Input, Status, Table } from './ui/ad';
import { Section } from './Shell';
import { EntityPicker } from './EntityPicker';
import { useUnsaved } from '../hooks/useUnsavedGuard';
import { isolate } from '../../src/core/format.js';
import { t } from '../../src/core/i18n.js';

type Feedback = { tone: 'ok' | 'error'; message: string } | null;

/** One row: the two bounds as inputs, the span drawn so a typo is visible before it is saved. */
function RangeCells({
  value,
  onChange,
  label,
}: {
  value: PositionRange;
  onChange: (next: PositionRange) => void;
  label: string;
}) {
  const invalid = value.min >= value.max;
  const clamp = (raw: string) => Math.min(100, Math.max(0, Number(raw) || 0));
  return (
    <>
      <td className="hda-num">
        <Input
          className="hda-input--sm w-22 text-end tabular-nums"
          type="number"
          inputMode="numeric"
          min={0}
          max={100}
          aria-label={t('admin.coverLimits.closedAtFor', { name: isolate(label) })}
          aria-invalid={invalid || undefined}
          value={value.min}
          onChange={(event) => onChange({ ...value, min: clamp(event.target.value) })}
        />
      </td>
      <td className="hda-num">
        <Input
          className="hda-input--sm w-22 text-end tabular-nums"
          type="number"
          inputMode="numeric"
          min={0}
          max={100}
          aria-label={t('admin.coverLimits.openAtFor', { name: isolate(label) })}
          aria-invalid={invalid || undefined}
          value={value.max}
          onChange={(event) => onChange({ ...value, max: clamp(event.target.value) })}
        />
      </td>
      <td>
        {/* The range drawn as the span it is, so a typo shows before it is saved. */}
        <div className="relative h-2 min-w-30 rounded-[4px] bg-paper-3" aria-hidden="true">
          <i className={`absolute inset-y-0 rounded-[4px] ${invalid ? 'bg-alert' : 'bg-accent'}`} style={{ insetInlineStart: `${Math.min(value.min, value.max)}%`, insetInlineEnd: `${100 - Math.max(value.min, value.max)}%` }} />
        </div>
      </td>
    </>
  );
}

function sameLimits(a: Limits, b: Limits): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function CoverLimits() {
  const [saved, setSaved] = useState<Limits | null>(null);
  const [draft, setDraft] = useState<Limits | null>(null);
  const [status, setStatus] = useState<Feedback>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .coverLimits()
      .then((body) => {
        setSaved(body);
        setDraft(body);
      })
      .catch((error) => setStatus({ tone: 'error', message: (error as ApiError).message }));
  }, []);

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const next = await api.saveCoverLimits(draft);
      setSaved(next);
      setDraft(next);
      setStatus({ tone: 'ok', message: t('admin.coverLimits.saved') });
    } catch (error) {
      setStatus({ tone: 'error', message: (error as ApiError).message });
    } finally {
      setSaving(false);
    }
  };

  const dirty = draft !== null && saved !== null && !sameLimits(draft, saved);
  // Typed limits wait for "Save limits": leaving with one asks (#356).
  useUnsaved(dirty, t('admin.coverLimits.unsavedWhat'));
  const invalid = draft !== null && (
    draft.default.min >= draft.default.max
    || Object.values(draft.per_entity).some((range) => range.min >= range.max)
  );

  const overrides = draft ? Object.entries(draft.per_entity) : [];

  return (
    <Section
      id="travel-limits"
      title={t('admin.coverLimits.title')}
      hint={t('admin.coverLimits.hint')}
      actions={
        <Button
          variant="primary"
          state={saving ? 'loading' : 'idle'}
          disabled={!dirty || invalid || saving}
          onClick={() => void save()}
        >
          {saving ? t('admin.coverLimits.saving') : t('admin.coverLimits.save')}
        </Button>
      }
    >
      {draft === null && !status && <p className="hda-empty">{t('admin.coverLimits.loading')}</p>}

      {draft !== null && (
        <Table className="min-[641px]:[&_td:nth-child(4)]:w-[32%]">
          <thead>
            <tr>
              <th scope="col">{t('admin.coverLimits.col.cover')}</th>
              <th scope="col" className="hda-num">{t('admin.coverLimits.col.closed')}</th>
              <th scope="col" className="hda-num">{t('admin.coverLimits.col.open')}</th>
              <th scope="col">{t('admin.coverLimits.col.range')}</th>
              <th scope="col"><span className="hda-sr-only">{t('admin.coverLimits.col.actions')}</span></th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <span className="hda-table__name">{t('admin.coverLimits.every')}</span>
                <span className="hda-table__meta">{t('admin.coverLimits.everyHint')}</span>
              </td>
              <RangeCells
                label={t('admin.coverLimits.every')}
                value={draft.default}
                onChange={(next) => setDraft({ ...draft, default: next })}
              />
              <td />
            </tr>
            {overrides.map(([entityId, range]) => (
              <tr key={entityId}>
                <td><code className="hda-id">{entityId}</code></td>
                <RangeCells
                  label={entityId}
                  value={range}
                  onChange={(next) =>
                    setDraft({ ...draft, per_entity: { ...draft.per_entity, [entityId]: next } })
                  }
                />
                <td>
                  <div className="hda-table__actions">
                    <Button
                      size="tiny"
                      variant="quiet"
                      onClick={() => {
                        const { [entityId]: _dropped, ...rest } = draft.per_entity;
                        setDraft({ ...draft, per_entity: rest });
                      }}
                    >
                      {t('admin.coverLimits.useDefault')}
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      {draft !== null && (
        <div className="hda-fields hda-fields--pair">
          <EntityPicker
            label={t('admin.coverLimits.addOne')}
            value={null}
            domains={['cover']}
            onChange={(entityId) => {
              if (!entityId || draft.per_entity[entityId]) return;
              setDraft({
                ...draft,
                per_entity: { ...draft.per_entity, [entityId]: { ...draft.default } },
              });
            }}
          />
        </div>
      )}

      {invalid && (
        <p className="hda-field__error" role="alert">{t('admin.coverLimits.invalid')}</p>
      )}
      <Status status={status} />
    </Section>
  );
}
