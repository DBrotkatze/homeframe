/**
 * The air's lines on the window's glance (#350): bad air outside or in a room,
 * a stuffy room, high pollen, high UV, each only when it matters. The server
 * decides what is worth saying (backend air/levels.py `notices`, from the
 * house's Home Assistant sensors and the limits set in the admin); this says
 * it in the screen's language.
 */

import { isolate } from '../core/format.js';
import { t } from '../core/i18n.js';

/** The bands the screens' words have (a lower one is never said: the admin's lowest limits). */
const POLLEN = new Set(['moderate', 'high', 'very_high']);
const UV = new Set(['moderate', 'high', 'very_high', 'extreme']);
const ICON = { outdoor: 'window', indoor: 'window', stuffy: 'window', pollen: 'leaf', uv: 'sunRays' };

/** One notice's words, or '' for one this screen does not know. */
export function airText(notice) {
  const room = String(notice?.room ?? '').trim();
  switch (notice?.kind) {
    case 'outdoor':
      return t('air.outdoor', { band: notice.band, aqi: Number(notice.aqi) || 0 });
    case 'indoor':
      return room ? t('air.indoor.room', { room: isolate(room), aqi: Number(notice.aqi) || 0 })
        : t('air.indoor', { aqi: Number(notice.aqi) || 0 });
    case 'stuffy':
      return room ? t('air.stuffy.room', { room: isolate(room) }) : t('air.stuffy');
    case 'pollen':
      return POLLEN.has(notice.band) ? t(`air.pollen.${notice.band}`, { pollen: notice.pollen || 'any' }) : '';
    case 'uv':
      return UV.has(notice.band) ? t(`air.uv.${notice.band}`, { uv: Number(notice.uv) || 0 }) : '';
    default:
      return '';
  }
}

/**
 * The air's lines as [icon, text], most pressing first, at most `max`. In the
 * morning the brief's (the day's pollen and peak UV) join the ones now.
 */
export function airLines(now, brief = null, max = 1) {
  const notices = Array.isArray(now) ? [...now] : [];
  for (const day of Array.isArray(brief) ? brief : []) {
    if (!notices.some((one) => one?.kind === day?.kind)) notices.push(day);
  }
  const order = ['outdoor', 'indoor', 'stuffy', 'pollen', 'uv'];
  notices.sort((a, b) => order.indexOf(a?.kind) - order.indexOf(b?.kind));
  const out = [];
  for (const notice of notices) {
    const text = airText(notice);
    if (text) out.push([ICON[notice.kind], text]);
    if (out.length >= max) break;
  }
  return out;
}
