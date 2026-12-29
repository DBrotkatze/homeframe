/**
 * Household → Packages (#348): what the screens say of the house's deliveries,
 * from the sensors Home Assistant already has (backend deliveries/sources.py):
 * Mail and Packages, 17TRACK, and a camera that spots a package at the door.
 * Found on their own; one can be set aside, or another picked by hand. The
 * alerts (a delivery, a package at the door, a reminder to bring it in) are
 * each off until switched on, and so is sending them to the adults' phones
 * too (#372). Homeframe never asks for a carrier, shop or
 * email sign-in itself.
 */

import { useEffect, useState } from 'react';

import { deliveriesApi } from '../api/deliveries';
import type { PackageRole, PackageSettings, PackageSource, PackagesAdmin, PackagesView, PickedSource } from '../api/deliveries';
import { t } from '../../src/core/i18n.js';
import { useAction, StatusLine } from './action';
import { EntityPicker } from './EntityPicker';
import { HelpLink } from './help/HelpSheet';
import { Section } from './Shell';
import { Button, Check, Empty, Field, Id, Input, Note, RowForm, Select } from './ui/ad';

const ROLE_KEY: Record<PackageRole, string> = {
  coming: 'admin.packages.role.coming',
  delivered: 'admin.packages.role.delivered',
  on_the_way: 'admin.packages.role.onTheWay',
  porch: 'admin.packages.role.porch',
};

/** Where a sensor comes from, in the household's words. */
export function kindWords(kind: string): string {
  if (kind === 'mail_and_packages') return t('admin.packages.kind.mailAndPackages');
  if (kind === 'seventeentrack') return t('admin.packages.kind.seventeentrack');
  if (kind === 'frigate') return t('admin.packages.kind.frigate');
  if (kind === 'picked') return t('admin.packages.kind.picked');
  return t('admin.packages.kind.camera');
}

/** What the screens show now, in a line for the admin. */
export function nowWords(view: PackagesView): string {
  if (!view.on) return t('admin.packages.now.off');
  if (!view.sources) return t('admin.packages.now.noSources');
  if (view.porch) return t('admin.packages.now.porch');
  const parts: string[] = [];
  if (typeof view.today === 'number') parts.push(t('admin.packages.now.today', { count: view.today }));
  if (view.delivered?.length) parts.push(t('admin.packages.now.delivered', { names: view.delivered.join(', ') }));
  if (typeof view.on_the_way === 'number' && view.on_the_way > 0) parts.push(t('admin.packages.now.onTheWay', { count: view.on_the_way }));
  return parts.length ? parts.join(' · ') : t('admin.packages.now.nothing');
}

const REMIND_AFTER = [60, 120, 180, 240, 0];

export function Packages() {
  const [state, setState] = useState<PackagesAdmin | null>(null);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [pick, setPick] = useState<PickedSource>({ entity_id: '', role: 'coming', name: '' });
  const { status, run } = useAction();

  useEffect(() => {
    deliveriesApi.get().then(setState, () => setFailed(true));
  }, []);
  if (failed) return <Note tone="alert">{t('admin.packages.loadFailed')}</Note>;
  if (state === null) return null;

  const settings = state.settings;
  const save = (patch: Partial<PackageSettings>, done: string) => run(t('admin.packages.saving'), async () => {
    setState(await deliveriesApi.save(patch));
    return done;
  });
  const setAside = (source: PackageSource) => (source.kind === 'picked'
    ? save({ picked: settings.picked.filter((p) => p.entity_id !== source.entity_id) }, t('admin.packages.removed'))
    : save({ ignored: [...settings.ignored, source.entity_id] }, t('admin.packages.setAside')));
  const useAgain = (source: PackageSource) => save(
    { ignored: settings.ignored.filter((id) => id !== source.entity_id) }, t('admin.packages.usedAgain'));
  const add = async () => {
    const ok = await save({
      picked: [...settings.picked.filter((p) => p.entity_id !== pick.entity_id), pick],
      ignored: settings.ignored.filter((id) => id !== pick.entity_id),
    }, t('admin.packages.added'));
    if (ok) {
      setAdding(false);
      setPick({ entity_id: '', role: 'coming', name: '' });
    }
  };
  const row = (source: PackageSource, action: { label: string; aria: string; onClick: () => void }) => (
    <li key={source.entity_id} className="hda-rowitem">
      <span>
        <strong className="hda-rowitem__title" dir="auto">{source.name || source.entity_id}</strong>
        <span className="hda-rowitem__meta">{t(ROLE_KEY[source.role])} · {kindWords(source.kind)}</span>
        <span className="hda-rowitem__meta"><Id>{source.entity_id}</Id></span>
      </span>
      <span className="hda-rowitem__actions">
        <Button variant="quiet" aria-label={action.aria} onClick={action.onClick}>{action.label}</Button>
      </span>
    </li>
  );

  return (
    <>
      <Section id="packages" title={t('admin.packages.title')}
        hint={<>{t('admin.packages.hint')} <HelpLink article="packages">{t('admin.packages.help')}</HelpLink></>}>
        <p className="hda-dim" role="status" data-packages-now>{nowWords(state.view)}</p>
        {state.sources.length ? (
          <ul className="hda-rows" aria-label={t('admin.packages.sources')}>
            {state.sources.map((source) => row(source, source.kind === 'picked'
              ? { label: t('admin.packages.remove'), aria: t('admin.packages.remove.name', { name: source.name || source.entity_id }), onClick: () => void setAside(source) }
              : { label: t('admin.packages.ignore'), aria: t('admin.packages.ignore.name', { name: source.name || source.entity_id }), onClick: () => void setAside(source) }))}
          </ul>
        ) : <Empty>{t('admin.packages.empty')}</Empty>}
        {adding ? (
          <RowForm title={t('admin.packages.form.title')} hint={t('admin.packages.form.hint')}>
            <div className="hda-fields hda-fields--pair">
              <EntityPicker label={t('admin.packages.form.sensor')} value={pick.entity_id || null}
                domains={pick.role === 'porch' ? ['binary_sensor'] : ['sensor', 'counter', 'input_number']}
                onChange={(id) => setPick({ ...pick, entity_id: id ?? '' })} />
              <Field label={t('admin.packages.form.role')}>
                <Select value={pick.role} onChange={(event) => setPick({ ...pick, role: event.target.value as PickedSource['role'], entity_id: '' })}>
                  <option value="coming">{t('admin.packages.role.coming')}</option>
                  <option value="delivered">{t('admin.packages.role.delivered')}</option>
                  <option value="porch">{t('admin.packages.role.porch')}</option>
                </Select>
              </Field>
              <Field label={t('admin.packages.form.name')} hint={t('admin.packages.form.name.hint')}>
                <Input value={pick.name} maxLength={40} onChange={(event) => setPick({ ...pick, name: event.target.value })} />
              </Field>
            </div>
            <div className="flex flex-wrap gap-sm">
              <Button variant="primary" disabled={!pick.entity_id} onClick={() => void add()}>{t('admin.packages.form.add')}</Button>
              <Button variant="quiet" onClick={() => setAdding(false)}>{t('admin.packages.form.cancel')}</Button>
            </div>
          </RowForm>
        ) : (
          <div><Button onClick={() => setAdding(true)}>{t('admin.packages.addSensor')}</Button></div>
        )}
        {state.ignored.length ? (
          <ul className="hda-rows" aria-label={t('admin.packages.ignored')}>
            {state.ignored.map((source) => row(source, {
              label: t('admin.packages.useAgain'), aria: t('admin.packages.useAgain.name', { name: source.name || source.entity_id }), onClick: () => void useAgain(source),
            }))}
          </ul>
        ) : null}
        <StatusLine status={status} />
      </Section>
      <Section id="packages-alerts" title={t('admin.packages.alerts.title')} hint={t('admin.packages.alerts.hint')}>
        <Check label={t('admin.packages.alerts.delivered')} checked={settings.alert_delivered}
          onChange={(event) => void save({ alert_delivered: event.target.checked }, t('admin.packages.saved'))} />
        <Check label={t('admin.packages.alerts.porch')} checked={settings.alert_porch}
          onChange={(event) => void save({ alert_porch: event.target.checked }, t('admin.packages.saved'))} />
        <Check label={t('admin.packages.alerts.remind')} checked={settings.remind}
          onChange={(event) => void save({ remind: event.target.checked }, t('admin.packages.saved'))} />
        {settings.remind ? (
          <Field label={t('admin.packages.alerts.after')} hint={t('admin.packages.alerts.after.hint')}>
            <Select value={String(settings.remind_after_minutes)}
              onChange={(event) => void save({ remind_after_minutes: Number(event.target.value) }, t('admin.packages.saved'))}>
              {REMIND_AFTER.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {minutes ? t('admin.packages.alerts.hours', { count: minutes / 60 }) : t('admin.packages.alerts.never')}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <Check label={t('admin.packages.alerts.phones')} checked={settings.phones} aria-describedby="packages-phones-hint"
          onChange={(event) => void save({ phones: event.target.checked }, t('admin.packages.saved'))} />
        <p id="packages-phones-hint" className="hda-dim">{t('admin.packages.alerts.phones.hint')}</p>
      </Section>
    </>
  );
}
