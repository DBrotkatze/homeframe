/**
 * Energy on the screens (#347): the words for what the server says of the
 * house's power (backend energy/service.py `snapshot`, `GET /api/energy/now`).
 * The server decides what is known and worth saying, from Home Assistant's
 * energy settings and the sensors the admin picked; this says it in the
 * screen's language. Nothing known is nothing said: no zero, no dash.
 */

import { isolate } from '../core/format.js';
import { formatNumber, t } from '../core/i18n.js';

const finite = (value) => (value === null || value === undefined || value === '' ? null
  : Number.isFinite(Number(value)) ? Number(value) : null);

/** "850 W", "1.2 kW", "12 kW": a power in the screen's digits, or ''. */
export function powerText(watts) {
  const w = finite(watts);
  if (w === null) return '';
  const abs = Math.abs(w);
  if (abs < 1000) return t('energy.w', { value: formatNumber(Math.round(w)) });
  return t('energy.kw', { value: formatNumber(w / 1000, { maximumFractionDigits: abs < 10_000 ? 1 : 0 }) });
}

/** "9.2" from kWh, whole from 100 up; '' when not a number. */
export function kwhText(kwh) {
  const n = finite(kwh);
  if (n === null) return '';
  return formatNumber(n, { maximumFractionDigits: Math.abs(n) >= 100 ? 0 : 1 });
}

/** "76%" in the screen's own way of writing a share. */
export function percentText(value) {
  const n = finite(value);
  return n === null ? '' : formatNumber(n / 100, { style: 'percent', maximumFractionDigits: 0 });
}

/** "Today 9.2 kWh, about normal" / "… 20% more than usual"; '' when not known. */
export function todayText(today) {
  const used = kwhText(today?.used_kwh);
  if (!used || !['about', 'more', 'less'].includes(today?.band)) return '';
  return t(`energy.today.${today.band}`, { used, percent: Number(today.percent) || 0 });
}

/** The good-time line: solar to spare or cheap power; '' for anything else. */
export function hintText(hint) {
  return hint?.kind === 'solar' || hint?.kind === 'cheap' ? t(`energy.hint.${hint.kind}`) : '';
}

/** "The Model 3 is done charging"; '' unless it is. */
export function carText(car) {
  if (!car?.done) return '';
  const name = String(car.name ?? '').trim();
  return name ? t('energy.car.done', { car: isolate(name) }) : t('energy.car.donePlain');
}

/** The morning brief's line: yesterday against a normal day, and the solar made. */
export function briefText(energy) {
  const used = kwhText(energy?.used_kwh);
  if (!used) return '';
  const day = ['about', 'more', 'less'].includes(energy.band)
    ? t(`energy.brief.${energy.band}`, { used, percent: Number(energy.percent) || 0 })
    : t('energy.brief.used', { used });
  const solar = kwhText(energy.solar_kwh);
  return solar ? `${day} · ${t('energy.brief.solar', { solar })}` : day;
}

/**
 * The glance's lines as [icon, text]: the car done charging and a good time
 * to run the machines, whenever they hold; in the morning, yesterday's use.
 */
export function energyLines(now, brief = null) {
  const out = [];
  if (now?.on) {
    const car = carText(now.car);
    if (car) out.push(['car', car]);
    const hint = hintText(now.hint);
    if (hint) out.push(['flash', hint]);
  }
  const morning = briefText(brief);
  if (morning) out.push(['flash', morning]);
  return out;
}

/**
 * The Energy tile's value with the feature on: the house's power now, else
 * null (the tile says today's use, as it always has).
 */
export function energyTileValue(now) {
  if (!now?.on) return null;
  const house = finite(now.power?.house);
  if (house === null) return null;
  const text = powerText(house);
  return { value: text, on: Boolean(now.hint || now.car?.done) };
}
