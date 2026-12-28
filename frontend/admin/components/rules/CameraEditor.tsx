import type { ReactNode } from 'react';

import { Check, Field, FieldGroup, Input, Note, Segmented, Select } from '../ui/ad';
import type { CameraWatch } from '../../api';
import type { FrigateCamera } from '../../types';
import { EntityPicker } from '../EntityPicker';
import { CAMERA_LABELS, cameraLabels, verifyChoices } from './model';
import { t } from '../../../src/core/i18n.js';

/**
 * The camera rule's settings (rules/camera.py): someone at a camera, shown on
 * the screens of the rooms people are in.
 *
 * Laid out in the order the rule asks its questions — which cameras and what,
 * how sure, checked how, paused when, shown where — with the extras last and
 * empty, because an announcement through the house or a buzz on a phone is a
 * choice, not a default. No camera, entity or provider is ever filled in for
 * the author: each is picked from this house's own lists.
 */

function Group({ legend, hint, children }: { legend: string; hint?: string; children: ReactNode }) {
  return <FieldGroup legend={legend} hint={hint} className="border-t border-rule pt-md">{children}</FieldGroup>;
}

const score = (value: string, fallback: number) => {
  const number = Number(value);
  return Number.isFinite(number) && value !== '' ? Math.min(1, Math.max(0.3, number)) : fallback;
};

export function CameraEditor({
  watch,
  cameras,
  onChange,
}: {
  watch: CameraWatch;
  cameras: FrigateCamera[];
  onChange: (watch: CameraWatch) => void;
}) {
  const patch = (fields: Partial<CameraWatch>) => onChange({ ...watch, ...fields });
  const nameOf = (camera: string) => cameras.find((c) => c.name === camera)?.label ?? camera;
  // Frigate's list, plus any camera the rule names that Frigate no longer lists
  // (kept, so saving does not quietly drop it).
  const known = [...cameras.map((c) => c.name), ...watch.cameras.filter((c) => !cameras.some((k) => k.name === c))];
  const labels = [...cameraLabels(), ...watch.labels
    .filter((l) => !CAMERA_LABELS.includes(l))
    .map((l) => ({ value: l, label: l }))];

  const toggle = (list: string[], item: string, on: boolean) =>
    on ? [...list.filter((x) => x !== item), item] : list.filter((x) => x !== item);

  const setCamera = (camera: string, on: boolean) => {
    const next = toggle(watch.cameras, camera, on);
    // A camera taken off the list takes its "show instead" with it.
    const pairs = Object.fromEntries(
      Object.entries(watch.show_instead).filter(([from]) => next.includes(from)),
    );
    patch({ cameras: next, show_instead: pairs });
  };

  const setShown = (camera: string, shown: string) => {
    const pairs = { ...watch.show_instead };
    if (!shown || shown === camera) delete pairs[camera];
    else pairs[camera] = shown;
    patch({ show_instead: pairs });
  };

  return (
    <>
      <Group legend={t('admin.ruleCamera.cameras')} hint={t('admin.ruleCamera.cameras.hint')}>
        {known.length ? (
          <div className="grid gap-xs" role="group" aria-label={t('admin.ruleCamera.list')}>
            {known.map((camera) => (
              <Check
                key={camera}
                checked={watch.cameras.includes(camera)}
                label={nameOf(camera)}
                onChange={(event) => setCamera(camera, event.target.checked)}
              />
            ))}
          </div>
        ) : (
          <Note>{t('admin.ruleCamera.none')}</Note>
        )}
        {!watch.cameras.length ? (
          <p className="hda-field__hint">{t('admin.ruleCamera.pick')}</p>
        ) : null}
        <div className="grid gap-xs" role="group" aria-label={t('admin.ruleCamera.watchesFor')}>
          <span className="hda-field__label">{t('admin.ruleCamera.watchesFor')}</span>
          <div className="hda-row gap-sm">
            {labels.map((label) => (
              <Check
                key={label.value}
                checked={watch.labels.includes(label.value)}
                label={label.label}
                onChange={(event) => {
                  const next = toggle(watch.labels, label.value, event.target.checked);
                  if (next.length) patch({ labels: next });
                }}
              />
            ))}
          </div>
        </div>
        <div className="hda-fields hda-fields--pair items-end">
          <Field label={t('admin.ruleCamera.minScore')} hint={t('admin.ruleCamera.minScore.hint')}>
            <Input
              type="number"
              min={0.3}
              max={1}
              step={0.05}
              value={watch.min_score}
              onChange={(event) => patch({ min_score: score(event.target.value, watch.min_score) })}
            />
          </Field>
          <Check
            checked={watch.require_zone}
            label={t('admin.ruleCamera.zone')}
            onChange={(event) => patch({ require_zone: event.target.checked })}
          />
        </div>
      </Group>

      <Group legend={t('admin.ruleCamera.checking')} hint={t('admin.ruleCamera.checking.hint')}>
        <Segmented
          label={t('admin.ruleCamera.verification')}
          value={watch.verify}
          options={verifyChoices()}
          onChange={(verify) => patch({ verify })}
        />
        {watch.verify === 'ai' ? (
          <Field
            label={t('admin.ruleCamera.provider')}
            hint={t('admin.ruleCamera.provider.hint')}
          >
            <Input
              type="text"
              mono
              value={watch.ai_provider ?? ''}
              placeholder={t('admin.ruleCamera.provider.placeholder')}
              onChange={(event) => patch({ ai_provider: event.target.value.trim() || null })}
            />
          </Field>
        ) : null}
        {watch.verify !== 'off' ? (
          <Field
            label={t('admin.ruleCamera.strict')}
            hint={t('admin.ruleCamera.strict.hint')}
          >
            <Input
              type="number"
              min={0.3}
              max={1}
              step={0.05}
              value={watch.strict_score}
              onChange={(event) => patch({ strict_score: score(event.target.value, watch.strict_score) })}
            />
          </Field>
        ) : null}
        <Check
          checked={watch.skip_known_faces}
          label={t('admin.ruleCamera.faces')}
          onChange={(event) => patch({ skip_known_faces: event.target.checked })}
        />
        {watch.skip_known_faces ? (
          <Field label={t('admin.ruleCamera.faceWindow')} hint={t('admin.ruleCamera.faceWindow.hint')}>
            <Input
              type="number"
              min={0}
              max={900}
              value={watch.face_window_seconds}
              onChange={(event) =>
                patch({ face_window_seconds: Math.min(900, Math.max(0, Number(event.target.value) || 0)) })
              }
            />
          </Field>
        ) : null}
      </Group>

      <Group legend={t('admin.ruleCamera.showing')} hint={t('admin.ruleCamera.showing.hint')}>
        {watch.cameras.length > 1 ? (
          <div className="grid gap-xs" role="group" aria-label={t('admin.ruleCamera.showInstead')}>
            <span className="hda-field__label">{t('admin.ruleCamera.asOne')}</span>
            <p className="hda-field__hint">{t('admin.ruleCamera.asOne.hint')}</p>
            {watch.cameras.map((camera) => (
              <Field key={camera} label={t('admin.ruleCamera.shows', { camera: nameOf(camera) })}>
                <Select
                  value={watch.show_instead[camera] ?? camera}
                  onChange={(event) => setShown(camera, event.target.value)}
                >
                  {watch.cameras.map((other) => (
                    <option key={other} value={other}>{other === camera ? t('admin.ruleCamera.itself') : nameOf(other)}</option>
                  ))}
                </Select>
              </Field>
            ))}
          </div>
        ) : null}
        <Field label={t('admin.ruleCamera.onScreenFor')} hint={t('admin.ruleCamera.onScreenFor.hint')}>
          <Input
            type="number"
            min={10}
            max={3600}
            value={watch.seconds}
            onChange={(event) => patch({ seconds: Math.min(3600, Math.max(10, Number(event.target.value) || 10)) })}
          />
        </Field>
        <Check
          checked={watch.popup_on_walls}
          label={t('admin.ruleCamera.walls')}
          onChange={(event) => patch({ popup_on_walls: event.target.checked })}
        />
        <div className="hda-fields hda-fields--pair items-end">
          <EntityPicker
            label={t('admin.ruleCamera.pauseWhile')}
            value={watch.pause_while ?? null}
            onChange={(entityId) => patch({ pause_while: entityId })}
          />
          <Field label={t('admin.ruleCamera.pauseIs')}>
            <Input
              type="text"
              mono
              value={watch.pause_state}
              placeholder="on"
              onChange={(event) => patch({ pause_state: event.target.value || 'on' })}
            />
          </Field>
        </div>
        <p className="hda-field__hint">{t('admin.ruleCamera.pause.hint')}</p>
      </Group>

      <Group legend={t('admin.ruleCamera.extras')} hint={t('admin.ruleCamera.extras.hint')}>
        <EntityPicker
          label={t('admin.ruleCamera.announce')}
          domains={['script']}
          value={watch.announce_script ?? null}
          onChange={(entityId) => patch({ announce_script: entityId })}
        />
        {watch.announce_script ? (
          <Field label={t('admin.ruleCamera.saying')} hint={t('admin.ruleCamera.saying.hint')}>
            <Input
              type="text"
              value={watch.announce_message}
              maxLength={200}
              onChange={(event) => patch({ announce_message: event.target.value })}
            />
          </Field>
        ) : null}
        <Field label={t('admin.ruleCamera.push')} hint={t('admin.ruleCamera.push.hint')}>
          <Input
            type="text"
            mono
            value={watch.notify_service ?? ''}
            placeholder="notify.…"
            onChange={(event) => patch({ notify_service: event.target.value.trim() || null })}
          />
        </Field>
      </Group>
    </>
  );
}
