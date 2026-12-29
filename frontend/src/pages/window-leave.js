/**
 * Leave-by for calendar events on the window (backend leave/, #349): "Leave in
 * 10 min for Dentist". The server works out who is going and the drive with
 * traffic now (GET /api/leave/here, only the people this screen may show);
 * the wall counts it down itself between reads, from `at_ms`.
 *
 * Louder as it gets close, by the time left until leaving (the server's
 * leave/model.py stages, worked out here again from the clock):
 *
 *   an hour to 15 min   "ahead": a quiet line after the weather, "Leave at 8:10 for Dentist"
 *   15 to 5 min         "soon":  the first line, marked, and a badge on the person's face
 *   5 min to 5 past     "now":   "Time to leave for Dentist", the face marked "Go"
 *   later               nothing: a late start is not nagged
 */

import { formatTime, isolate } from '../core/format.js';
import { t } from '../core/i18n.js';

const MINUTE = 60_000;
const listOf = (items) => (Array.isArray(items) ? items : []);
export const SHOW_BEFORE = 60 * MINUTE;
export const SOON = 15 * MINUTE;
export const NOW = 5 * MINUTE;
export const GRACE = 5 * MINUTE;

/** "ahead", "soon", "now", or '' (not yet, gone, or not a leave-by). */
export function leaveStage(leave, now = new Date()) {
  const at = Number(leave?.at_ms);
  const start = Number(leave?.start_ms);
  if (!Number.isFinite(at) || at <= 0) return '';
  const time = now.getTime();
  if (Number.isFinite(start) && start <= time) return '';
  const left = at - time;
  if (left > SHOW_BEFORE) return '';
  if (left > SOON) return 'ahead';
  if (left > NOW) return 'soon';
  if (left >= -GRACE) return 'now';
  return '';
}

/** Whole minutes until it is time to leave, never under one while there are some left. */
export function minutesLeft(leave, now = new Date()) {
  return Math.max(1, Math.ceil((Number(leave.at_ms) - now.getTime()) / MINUTE));
}

/**
 * The line for one leave-by: "Leave in 10 min for Dentist", "Alex: time to
 * leave for Dentist", "Leave at 8:10 AM for Dentist · 25 min drive"; '' when
 * it is not time to say it. `named`: the screen shows more than one person's.
 */
export function leaveLine(leave, now = new Date(), { named = true } = {}) {
  const stage = leaveStage(leave, now);
  if (!stage || !leave.event) return '';
  const values = {
    name: isolate(String(leave.name ?? '')),
    event: isolate(String(leave.event)),
    time: formatTime(new Date(Number(leave.at_ms))),
    minutes: minutesLeft(leave, now),
  };
  const key = `leave.${stage}${named && leave.name ? 'Named' : ''}`;
  const text = t(key, values);
  const drive = Number(leave.minutes);
  return stage === 'ahead' && Number.isFinite(drive) && drive > 0
    ? `${text} · ${t('leave.drive', { minutes: Math.round(drive) })}`
    : text;
}

/**
 * The window's leave-by lines, soonest first, as [icon, text, class]: "soon"
 * and "now" ones `lead` (the glance puts them first and marks them), at most
 * `count` of them. `only`: the one person this screen's brief is for (their
 * lines need no name).
 */
export function leaveLines(items = [], now = new Date(), { count = 2, only = '' } = {}) {
  const list = listOf(items);
  const people = new Set(list.map((leave) => leave?.person).filter(Boolean));
  const named = !(only && people.size <= 1 && people.has(only));
  return list
    .map((leave) => ({ leave, stage: leaveStage(leave, now) }))
    .filter(({ stage }) => stage)
    .sort((a, b) => Number(a.leave.at_ms) - Number(b.leave.at_ms))
    .map(({ leave, stage }) => ({ stage, entry: ['car', leaveLine(leave, now, { named }), `is-leave-${stage}`] }))
    .filter(({ entry }) => entry[1])
    .slice(0, count)
    .map(({ stage, entry }) => ({ lead: stage !== 'ahead', entry }));
}

/**
 * The badge on a person's face in the top row: their soonest "soon" or "now"
 * leave-by, `{ stage, text, label }` ("12 min" / "Go", and the whole line for
 * a screen reader); null with none.
 */
export function faceLeave(items = [], entityId = '', now = new Date()) {
  const theirs = listOf(items)
    .filter((leave) => leave?.person === entityId)
    .map((leave) => ({ leave, stage: leaveStage(leave, now) }))
    .filter(({ stage }) => stage === 'soon' || stage === 'now')
    .sort((a, b) => Number(a.leave.at_ms) - Number(b.leave.at_ms));
  if (!theirs.length) return null;
  const { leave, stage } = theirs[0];
  return {
    stage,
    text: stage === 'now' ? t('leave.face.now') : t('leave.face.soon', { minutes: minutesLeft(leave, now) }),
    label: leaveLine(leave, now, { named: true }),
  };
}

/** Is the brief's own leave-by line ("Alex leaves by 8:10 for Dentist") one these lines already say? */
export function saidByLeave(briefLeave, items = []) {
  const event = String(briefLeave?.event ?? '').trim().toLowerCase();
  if (!event) return false;
  const name = String(briefLeave?.name ?? '').trim().toLowerCase();
  return listOf(items).some((leave) => String(leave?.event ?? '').trim().toLowerCase() === event
    && (!name || String(leave?.name ?? '').trim().toLowerCase() === name));
}
