/**
 * The air's lines on the window's glance (#350): bad air outside or in a room,
 * a stuffy, damp or dry room (#371), high pollen, high UV, each only when it
 * matters. A kid's screen gets one "outside today" hint in place of the
 * outside, pollen and UV lines (#371: play inside, a hat and sunscreen, lots
 * of pollen), which the server sends as the `outside` notice. The server
 * decides what is worth saying (backend air/levels.py `notices`, from the
 * house's Home Assistant sensors and the limits set in the admin); this says
 * it in the screen's language.
 */

import { isolate } from '../core/format.js';
import { t } from '../core/i18n.js';

/** The bands the screens' words have (a lower one is never said: the admin's lowest limits). */
const POLLEN = new Set(['moderate', 'high', 'very_high']);
const UV = new Set(['moderate', 'high', 'very_high', 'extreme']);
const ICON = {
  outside: 'home', outdoor: 'window', indoor: 'window', stuffy: 'window', damp: 'humidity', dry: 'humidity',
  pollen: 'leaf', uv: 'sunRays',
};
/** A kid's hints (backend air/levels.py OUTSIDE_HINTS), each with its own picture. */
const OUTSIDE = { inside: 'home', sun: 'sunRays', pollen: 'leaf' };
/** What a kid's hint says instead: the brief's lines of these kinds are not added beside it. */
const OUTSIDE_KINDS = new Set(['outdoor', 'pollen', 'uv']);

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
    case 'damp':
    case 'dry': {
      const humidity = Number(notice.humidity) || 0;
      return room ? t(`air.${notice.kind}.room`, { room: isolate(room), humidity }) : t(`air.${notice.kind}`, { humidity });
    }
    case 'outside':
      return Object.hasOwn(OUTSIDE, notice.hint ?? '') ? t(`air.outside.${notice.hint}`) : '';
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
  // A kid's screen: its hint already says the day outside.
  const kid = notices.some((one) => one?.kind === 'outside');
  for (const day of Array.isArray(brief) ? brief : []) {
    if (kid && OUTSIDE_KINDS.has(day?.kind)) continue;
    if (!notices.some((one) => one?.kind === day?.kind)) notices.push(day);
  }
  const order = ['outside', 'outdoor', 'indoor', 'stuffy', 'damp', 'dry', 'pollen', 'uv'];
  notices.sort((a, b) => order.indexOf(a?.kind) - order.indexOf(b?.kind));
  const out = [];
  for (const notice of notices) {
    const text = airText(notice);
    if (text) out.push([notice.kind === 'outside' ? OUTSIDE[notice.hint] : ICON[notice.kind], text]);
    if (out.length >= max) break;
  }
  return out;
}
