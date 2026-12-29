/**
 * Household → Energy (#347, backend api/energy.py): energy on the screens.
 *
 * The switch that shows it (the `energy_screens` feature, off until it is
 * ticked here or under Features), the sensors each line reads, found from
 * Home Assistant's energy settings and the registry, each one replaceable by
 * hand, when it is a good time to run the dishwasher or laundry, and what the
 * screens say now. Hidden in a house without Home Assistant: every reading
 * comes from it.
 */

import { useCallback, useEffect, useState } from 'react';

import { api, ENERGY_ROLES } from '../api';
import type { ApiError, EnergyNow, EnergyOverview, EnergyRole, EnergySettings } from '../api';
import { formatLocale, t } from '../../src/core/i18n.js';
import { isolate } from '../../src/core/format.js';
import { useAction } from './action';
import { EntityPicker } from './EntityPicker';
import { HelpLink } from './help/HelpSheet';
import { featureById, hiddenStandalone, refreshFeatures, useFeatures } from './features/useFeatures';
import { Section } from './Shell';
import { Button, Check, Field, FieldGroup, Input, Note, Status } from './ui/ad';

/** The domains each role takes (backend energy/settings.py ROLES). */
const DOMAINS: Record<EnergyRole, string[]> = {
  house_power: ['sensor'], grid_power: ['sensor'], grid_export: ['sensor'], solar_power: ['sensor'],
  battery_level: ['sensor'], price: ['sensor', 'input_number', 'number'], car_charging: ['sensor', 'binary_sensor'],
  car_battery: ['sensor'],
};

function number(value: number, digits = 1): string {
  return new Intl.NumberFormat(formatLocale(), { maximumFractionDigits: digits }).format(value);
}

function power(watts: number): string {
  return Math.abs(watts) < 1000 ? t('admin.energy.w', { value: number(Math.round(watts), 0) })
    : t('admin.energy.kw', { value: number(watts / 1000) });
}

/** What the screens say now, a line each, in the admin's words. */
export function nowLines(now: EnergyNow): string[] {
  if (!now.on) return [];
  const out: string[] = [];
  const p = now.power ?? {};
  if (p.house !== undefined) out.push(t('admin.energy.now.house', { power: power(p.house) }));
  if (p.solar !== undefined) out.push(t('admin.energy.now.solar', { power: power(p.solar) }));
  if (p.export) out.push(t('admin.energy.now.export', { power: power(p.export) }));
  if (now.battery) out.push(t('admin.energy.now.battery', { percent: now.battery.percent }));
  if (now.today) {
    out.push(t(`admin.energy.now.today.${now.today.band}`, {
      used: number(now.today.used_kwh), normal: number(now.today.normal_kwh), percent: now.today.percent,
    }));
  }
  if (now.hint) out.push(t(`admin.energy.now.hint.${now.hint.kind}`));
  if (now.car?.done) out.push(now.car.name ? t('admin.energy.now.car', { car: isolate(now.car.name) }) : t('admin.energy.now.carPlain'));
  return out;
}

export function Energy() {
  const catalog = useFeatures();
  const [overview, setOverview] = useState<EnergyOverview | null>(null);
  const [form, setForm] = useState<EnergySettings | null>(null);
  const [on, setOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = useAction();

  const took = useCallback((body: EnergyOverview) => {
    setOverview(body);
    setForm(body.settings);
    setOn(body.on);
  }, []);

  useEffect(() => {
    Promise.resolve().then(() => api.energy()).then((body) => {
      took(body);
      setError(null);
    }).catch((cause: ApiError) => setError(cause.message));
  }, [took]);

  const feature = featureById(catalog, 'energy_screens');
  if (feature && hiddenStandalone(catalog, feature)) return null;
  if (error) {
    return <Section id="energy" title={t('admin.energy.title')}><Status status={{ tone: 'error', message: error }} /></Section>;
  }
  if (!overview || !form) return null;

  const set = <K extends keyof EnergySettings>(key: K, value: EnergySettings[K]) => setForm({ ...form, [key]: value });
  const pick = (role: EnergyRole, entity: string | null) => {
    const entities = { ...form.entities };
    if (entity) entities[role] = entity;
    else delete entities[role];
    set('entities', entities);
  };
  const submit = () => {
    void save.run(t('admin.energy.saving'), async () => {
      took(await api.saveEnergy({ ...form, on }));
      await refreshFeatures();
      return on ? t('admin.energy.saved') : t('admin.energy.savedOff');
    });
  };
  const dashboard = overview.energy_dashboard;
  const lines = nowLines(overview.now);

  return (
    <Section id="energy" title={t('admin.energy.title')}
      hint={<>{t('admin.energy.hint')} <HelpLink article="energy-on-screens">{t('admin.energy.help')}</HelpLink></>}>
      <Check label={t('admin.energy.on')} checked={on} onChange={(event) => setOn(event.target.checked)} />
      {!dashboard.configured && (
        <Note tone="accent"><p>{t('admin.energy.dashboard.none')}</p></Note>
      )}
      {dashboard.configured && (
        <p className="hda-hint">
          {t('admin.energy.dashboard.found', { solar: dashboard.solar ? 'yes' : 'no', battery: dashboard.battery ? 'yes' : 'no' })}
        </p>
      )}
      <FieldGroup legend={t('admin.energy.sensors.title')} hint={t('admin.energy.sensors.hint')}>
        <ul className="m-0 grid list-none gap-sm p-0" aria-label={t('admin.energy.sensors.title')}>
          {ENERGY_ROLES.map((role) => {
            const found = overview.found[role];
            const reading = found?.state && !['unknown', 'unavailable'].includes(found.state)
              ? `${found.state}${found.unit ? ` ${found.unit}` : ''}` : t('admin.energy.sensor.noReading');
            return (
              <li key={role} className="grid gap-2xs">
                <div>{t(`admin.energy.role.${role}`)}</div>
                <p className="hda-hint" dir="auto">
                  {found && found.source === 'found'
                    ? t('admin.energy.sensor.found', { name: isolate(found.name || found.entity_id), reading })
                    : found ? t('admin.energy.sensor.picked', { reading }) : t('admin.energy.sensor.none')}
                </p>
                <EntityPicker value={form.entities[role] ?? null} onChange={(next) => pick(role, next)}
                  domains={DOMAINS[role]} label={t('admin.energy.sensor.pick', { role: t(`admin.energy.role.${role}`) })} allowClear />
              </li>
            );
          })}
        </ul>
      </FieldGroup>
      <FieldGroup legend={t('admin.energy.goodTime.title')} hint={t('admin.energy.goodTime.hint')}>
        <div className="hda-fields hda-fields--pair">
          <Field label={t('admin.energy.goodTime.spare')} htmlFor="energy-spare" hint={t('admin.energy.goodTime.spareHint')}>
            <Input id="energy-spare" type="number" min={100} max={20000} step={100} value={form.solar_spare_w}
              onChange={(event) => set('solar_spare_w', Math.min(20000, Math.max(100, Number(event.target.value) || 1000)))} />
          </Field>
          <Field label={t('admin.energy.goodTime.cheap')} htmlFor="energy-cheap" hint={t('admin.energy.goodTime.cheapHint')}>
            <Input id="energy-cheap" type="number" step="any" value={form.cheap_below ?? ''}
              onChange={(event) => set('cheap_below', event.target.value === '' ? null : Number(event.target.value))} />
          </Field>
        </div>
      </FieldGroup>
      <Field label={t('admin.energy.car.name')} htmlFor="energy-car" hint={t('admin.energy.car.hint')}>
        <Input id="energy-car" maxLength={40} value={form.car_name} onChange={(event) => set('car_name', event.target.value)} />
      </Field>
      {overview.on && (
        <div>
          <p className="hda-hint">{t('admin.energy.now.title')}</p>
          {lines.length ? (
            <ul className="m-0 grid list-none gap-2xs p-0" aria-label={t('admin.energy.now.title')}>
              {lines.map((line) => <li key={line} dir="auto">{line}</li>)}
            </ul>
          ) : <p>{t('admin.energy.now.nothing')}</p>}
        </div>
      )}
      <div className="hda-row">
        <Button variant="primary" onClick={submit} disabled={save.busy}>{t('admin.energy.save')}</Button>
        {save.status ? <Status status={save.status} className="hda-grow" /> : null}
      </div>
    </Section>
  );
}
