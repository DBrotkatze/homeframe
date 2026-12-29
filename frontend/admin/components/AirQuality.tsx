/**
 * Settings → Calendars & weather → Air, pollen and UV (#350, backend api/air.py).
 *
 * The switch that shows them on the screens (the `air_quality` feature, off
 * until it is ticked here or under Features), the sensors found in Home
 * Assistant with their readings, each one placeable by hand, the limits the
 * lines start from, the morning brief and the opt-in alert. Hidden in a house
 * without Home Assistant: every reading comes from it.
 */

import { useCallback, useEffect, useState } from 'react';

import { api } from '../api';
import type { AirNotice, AirOverview, AirRole, AirSensor, AirSettings, ApiError } from '../api';
import { formatLocale, t } from '../../src/core/i18n.js';
import { isolate } from '../../src/core/format.js';
import { useAction } from './action';
import { EntityPicker } from './EntityPicker';
import { HelpLink } from './help/HelpSheet';
import { featureById, hiddenStandalone, refreshFeatures, useFeatures } from './features/useFeatures';
import { Section } from './Shell';
import { Button, Check, Field, FieldGroup, Input, Note, Select, Status } from './ui/ad';

/** Where each US AQI band starts (backend air/levels.py AQI_BANDS). */
const AQI_FROM = [51, 101, 151, 201, 301] as const;
const AQI_BAND: Record<number, string> = { 51: 'moderate', 101: 'sensitive', 151: 'unhealthy', 201: 'very_unhealthy', 301: 'hazardous' };
/** Where each UV band starts (WHO). */
const UV_FROM = [3, 6, 8, 11] as const;
const UV_BAND: Record<number, string> = { 3: 'moderate', 6: 'high', 8: 'very_high', 11: 'extreme' };

function number(value: number | undefined): string {
  return new Intl.NumberFormat(formatLocale(), { maximumFractionDigits: 1 }).format(value ?? 0);
}

/** A sensor's reading now, in the admin's words. */
export function readingWords(sensor: AirSensor): string {
  if (sensor.value === undefined) return t('admin.air.sensor.noReading');
  switch (sensor.measure) {
    case 'aqi':
    case 'pm25':
      return t('admin.air.sensor.aqi', { aqi: number(sensor.aqi), band: t(`admin.air.band.${sensor.band ?? 'good'}`) });
    case 'co2':
      return t('admin.air.sensor.co2', { ppm: number(sensor.value) });
    case 'humidity':
      return t('admin.air.sensor.humidity', { humidity: number(sensor.value) });
    case 'pollen':
      return t(`admin.air.pollen.${sensor.band ?? 'none'}`);
    default:
      return t('admin.air.sensor.uv', { uv: number(sensor.value), band: t(`admin.air.uv.${sensor.band ?? 'low'}`) });
  }
}

/** What the screens say now, in the admin's words. */
export function noticeWords(notice: AirNotice): string {
  const room = notice.room ? isolate(notice.room) : '';
  switch (notice.kind) {
    case 'outdoor':
      return t('admin.air.now.outdoor', { band: t(`admin.air.band.${notice.band}`), aqi: number(notice.aqi) });
    case 'indoor':
      return room ? t('admin.air.now.indoorRoom', { room, aqi: number(notice.aqi) }) : t('admin.air.now.indoor', { aqi: number(notice.aqi) });
    case 'stuffy':
      return room ? t('admin.air.now.stuffyRoom', { room, ppm: number(notice.ppm) }) : t('admin.air.now.stuffy', { ppm: number(notice.ppm) });
    case 'damp':
      return room ? t('admin.air.now.dampRoom', { room, humidity: number(notice.humidity) }) : t('admin.air.now.damp', { humidity: number(notice.humidity) });
    case 'dry':
      return room ? t('admin.air.now.dryRoom', { room, humidity: number(notice.humidity) }) : t('admin.air.now.dry', { humidity: number(notice.humidity) });
    case 'pollen':
      return t('admin.air.now.pollen', { level: t(`admin.air.pollen.${notice.band}`), pollen: notice.pollen || 'any' });
    default:
      return t('admin.air.now.uv', { uv: number(notice.uv), band: t(`admin.air.uv.${notice.band}`) });
  }
}

export function AirQuality() {
  const catalog = useFeatures();
  const [overview, setOverview] = useState<AirOverview | null>(null);
  const [form, setForm] = useState<AirSettings | null>(null);
  const [on, setOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [addRole, setAddRole] = useState<AirRole>('outdoor');
  const save = useAction();

  const took = useCallback((body: AirOverview) => {
    setOverview(body);
    setForm(body.settings);
    setOn(body.on);
  }, []);

  useEffect(() => {
    Promise.resolve().then(() => api.air()).then((body) => {
      took(body);
      setError(null);
    }).catch((cause: ApiError) => setError(cause.message));
  }, [took]);

  const feature = featureById(catalog, 'air_quality');
  if (feature && hiddenStandalone(catalog, feature)) return null;
  if (error) {
    return <Section id="air" title={t('admin.air.title')}><Status status={{ tone: 'error', message: error }} /></Section>;
  }
  if (!overview || !form) return null;

  const set = <K extends keyof AirSettings>(key: K, value: AirSettings[K]) => setForm({ ...form, [key]: value });
  const place = (entity: string, role: AirRole | '') => {
    const sensors = { ...form.sensors };
    if (role) sensors[entity] = role;
    else delete sensors[entity];
    set('sensors', sensors);
  };
  const submit = () => {
    void save.run(t('admin.air.saving'), async () => {
      took(await api.saveAir({ ...form, on }));
      await refreshFeatures();
      return on ? t('admin.air.saved') : t('admin.air.savedOff');
    });
  };
  const listed = new Set(overview.sensors.map((sensor) => sensor.entity_id));
  // Added by hand and not read yet (it shows once saved, if Homeframe can read it).
  const unread = Object.entries(form.sensors).filter(([entity, role]) => role !== 'off' && !listed.has(entity));
  const aqiSelect = (id: string, value: number, change: (next: number) => void) => (
    <Select id={id} value={String(value)} onChange={(event) => change(Number(event.target.value))}>
      {!AQI_FROM.includes(value as never) && <option value={value}>{t('admin.air.limit.custom', { aqi: number(value) })}</option>}
      {AQI_FROM.map((from) => (
        <option key={from} value={from}>{t('admin.air.limit.aqi', { band: t(`admin.air.band.${AQI_BAND[from]}`), aqi: number(from) })}</option>
      ))}
    </Select>
  );

  return (
    <Section id="air" title={t('admin.air.title')}
      hint={<>{t('admin.air.hint')} <HelpLink article="air-quality">{t('admin.air.help')}</HelpLink></>}>
      <Check label={t('admin.air.on')} checked={on} onChange={(event) => setOn(event.target.checked)} />
      <FieldGroup legend={t('admin.air.sensors.title')} hint={t('admin.air.sensors.hint')}>
        {overview.sensors.length === 0 && unread.length === 0 ? (
          <Note tone="accent">
            <p>{t('admin.air.sensors.none')} <HelpLink article="air-quality">{t('admin.air.help')}</HelpLink></p>
          </Note>
        ) : (
          <ul className="m-0 grid list-none gap-sm p-0" aria-label={t('admin.air.sensors.title')}>
            {overview.sensors.map((sensor) => {
              const air = sensor.measure === 'aqi' || sensor.measure === 'pm25';
              // A room's humidity (#371): placed in its room, or left out.
              const inRoom = air || sensor.measure === 'humidity';
              const where = sensor.outdoor ? t('admin.air.sensor.outside') : sensor.room ? isolate(sensor.room) : t('admin.air.sensor.inside');
              return (
                <li key={sensor.entity_id} className="flex flex-wrap items-end gap-sm">
                  <div className="hda-grow">
                    <div dir="auto">{sensor.name ? isolate(sensor.name) : sensor.entity_id}</div>
                    <p className="hda-hint" dir="auto">
                      {[t(`admin.air.measure.${sensor.peak ? 'uvPeak' : sensor.weather ? 'uvWeather' : sensor.measure}`), where, readingWords(sensor)].join(' · ')}
                    </p>
                  </div>
                  <Field label={t('admin.air.sensor.role')} htmlFor={`air-role-${sensor.entity_id}`}>
                    <Select id={`air-role-${sensor.entity_id}`} value={form.sensors[sensor.entity_id] ?? ''}
                      onChange={(event) => place(sensor.entity_id, event.target.value as AirRole | '')}>
                      <option value="">{t('admin.air.role.found')}</option>
                      {air && <option value="outdoor">{t('admin.air.role.outdoor')}</option>}
                      {inRoom && <option value="indoor">{t(air ? 'admin.air.role.indoor' : 'admin.air.role.inRoom')}</option>}
                      <option value="off">{t('admin.air.role.off')}</option>
                    </Select>
                  </Field>
                </li>
              );
            })}
            {unread.map(([entity]) => (
              <li key={entity} className="flex flex-wrap items-center gap-sm">
                <span className="hda-grow" dir="auto">{entity}</span>
                <span className="hda-hint">{t('admin.air.sensor.unread')}</span>
                <Button size="sm" variant="quiet" onClick={() => place(entity, '')}>{t('admin.air.sensor.remove')}</Button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-end gap-sm">
          <div className="hda-grow">
            <EntityPicker value={adding} onChange={setAdding} domains={['sensor']} label={t('admin.air.add.sensor')} allowClear />
          </div>
          <Field label={t('admin.air.add.role')} htmlFor="air-add-role">
            <Select id="air-add-role" value={addRole} onChange={(event) => setAddRole(event.target.value as AirRole)}>
              <option value="outdoor">{t('admin.air.role.outdoor')}</option>
              <option value="indoor">{t('admin.air.role.indoor')}</option>
            </Select>
          </Field>
          <Button disabled={!adding} onClick={() => { if (adding) { place(adding, addRole); setAdding(null); } }}>
            {t('admin.air.add.button')}
          </Button>
        </div>
      </FieldGroup>
      <FieldGroup legend={t('admin.air.limits.title')} hint={t('admin.air.limits.hint')}>
        <div className="hda-fields hda-fields--pair">
          <Field label={t('admin.air.limit.outdoor')} htmlFor="air-outdoor">
            {aqiSelect('air-outdoor', form.outdoor_from, (next) => set('outdoor_from', next))}
          </Field>
          <Field label={t('admin.air.limit.indoor')} htmlFor="air-indoor">
            {aqiSelect('air-indoor', form.indoor_from, (next) => set('indoor_from', next))}
          </Field>
          <Field label={t('admin.air.limit.pollen')} htmlFor="air-pollen">
            <Select id="air-pollen" value={form.pollen_from} onChange={(event) => set('pollen_from', event.target.value as AirSettings['pollen_from'])}>
              {(['moderate', 'high', 'very_high'] as const).map((level) => <option key={level} value={level}>{t(`admin.air.pollen.${level}`)}</option>)}
            </Select>
          </Field>
          <Field label={t('admin.air.limit.uv')} htmlFor="air-uv">
            <Select id="air-uv" value={String(form.uv_from)} onChange={(event) => set('uv_from', Number(event.target.value))}>
              {!UV_FROM.includes(form.uv_from as never) && <option value={form.uv_from}>{number(form.uv_from)}</option>}
              {UV_FROM.map((from) => (
                <option key={from} value={from}>{t('admin.air.limit.uvBand', { band: t(`admin.air.uv.${UV_BAND[from]}`), uv: number(from) })}</option>
              ))}
            </Select>
          </Field>
          <Field label={t('admin.air.limit.co2')} htmlFor="air-co2" hint={t('admin.air.limit.co2Hint')}>
            <Input id="air-co2" type="number" min={600} max={5000} step={50} value={form.co2_from}
              onChange={(event) => set('co2_from', Math.min(5000, Math.max(600, Number(event.target.value) || 1000)))} />
          </Field>
        </div>
        <Check label={t('admin.air.humidity.on')} checked={form.humidity} onChange={(event) => set('humidity', event.target.checked)} />
        {form.humidity && (
          <div className="hda-fields hda-fields--pair">
            <Field label={t('admin.air.limit.dry')} htmlFor="air-dry" hint={t('admin.air.limit.dryHint')}>
              <Input id="air-dry" type="number" min={15} max={45} step={1} value={form.dry_from}
                onChange={(event) => set('dry_from', Math.min(45, Math.max(15, Number(event.target.value) || 30)))} />
            </Field>
            <Field label={t('admin.air.limit.damp')} htmlFor="air-damp" hint={t('admin.air.limit.dampHint')}>
              <Input id="air-damp" type="number" min={50} max={85} step={1} value={form.damp_from}
                onChange={(event) => set('damp_from', Math.min(85, Math.max(50, Number(event.target.value) || 60)))} />
            </Field>
          </div>
        )}
        <Check label={t('admin.air.brief')} checked={form.brief} onChange={(event) => set('brief', event.target.checked)} />
      </FieldGroup>
      <FieldGroup legend={t('admin.air.alert.title')} hint={t('admin.air.alert.hint')}>
        <Check label={t('admin.air.alert.on')} checked={form.alert} onChange={(event) => set('alert', event.target.checked)} />
        {form.alert && (
          <Field label={t('admin.air.alert.from')} htmlFor="air-alert-from">
            {aqiSelect('air-alert-from', form.alert_from, (next) => set('alert_from', next))}
          </Field>
        )}
      </FieldGroup>
      {overview.on && (
        <div>
          <p className="hda-hint">{t('admin.air.now.title')}</p>
          {overview.notices.length ? (
            <ul className="m-0 grid list-none gap-2xs p-0" aria-label={t('admin.air.now.title')}>
              {overview.notices.map((notice) => <li key={notice.kind} dir="auto">{noticeWords(notice)}</li>)}
            </ul>
          ) : <p>{t('admin.air.now.nothing')}</p>}
        </div>
      )}
      <div className="hda-row">
        <Button variant="primary" onClick={submit} disabled={save.busy}>{t('admin.air.save')}</Button>
        {save.status ? <Status status={save.status} className="hda-grow" /> : null}
      </div>
    </Section>
  );
}
