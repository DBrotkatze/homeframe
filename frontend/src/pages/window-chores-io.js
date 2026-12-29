/**
 * What a screen needs of the chores before their sheet is open: the server's
 * endpoints and a chore's one line (the phone face's chores card, the house
 * menu's "has chores" ask). The chart itself (./window-chores.js) is code on
 * demand (./window-menu.js `choresPart`, NFR-2): the start-up bundle carries
 * only this.
 */

import { formatTime, isolate } from '../core/format.js';
import { formatMoney } from '../core/money.js';
import { getJson, postJson, sendJson } from '../runtime/api.js';
import { t } from '../core/i18n.js';

/** The server's endpoints (api/chores.py), as the sheet uses them. */
export const choresIo = {
  today: () => getJson('/api/chores/today'),
  done: (choreId, done) => postJson(`/api/chores/${encodeURIComponent(choreId)}/done`, { done }),
  step: (routineId, index, done) =>
    postJson(`/api/chores/routines/${encodeURIComponent(routineId)}/steps/${index}`, { done }),
  claim: (choreId, person) => postJson(`/api/chores/${encodeURIComponent(choreId)}/claim`, { person }),
  fed: (petId, person, again = false) =>
    postJson(`/api/chores/pets/${encodeURIComponent(petId)}/fed`, { ...(person ? { person } : {}), again }),
  wallets: () => getJson('/api/chores/wallets'),
  goal: (person, reward) => sendJson('PUT', `/api/chores/goals/${encodeURIComponent(person)}`, { reward }),
  redeem: (rewardId, person, pin = null) =>
    postJson(`/api/chores/rewards/${encodeURIComponent(rewardId)}/redeem`, { person, ...(pin ? { pin } : {}) }),
  /** A grown-up marks money handed over (#346): `amount` in the smallest unit, or null for all. */
  paid: (person, amount, method, pin = null) =>
    postJson(`/api/chores/wallets/${encodeURIComponent(person)}/paid`, {
      method, ...(amount ? { amount } : {}), ...(pin ? { pin } : {}),
    }),
  trade: (person, points, pin = null) =>
    postJson(`/api/chores/wallets/${encodeURIComponent(person)}/trade`, { points, ...(pin ? { pin } : {}) }),
  check: (routineId, pin = null) =>
    postJson(`/api/chores/routines/${encodeURIComponent(routineId)}/check`, pin ? { pin } : {}),
  swap: (choreId, person, pin = null) =>
    postJson(`/api/chores/${encodeURIComponent(choreId)}/swap`, { person, ...(pin ? { pin } : {}) }),
  /** A grown-up's minutes more of a kid's screen time today (#364): their phone, or a wall with their PIN. */
  more: (person, kind, pin = null, minutes = 15) =>
    postJson(`/api/chores/screen-time/${encodeURIComponent(person)}/${encodeURIComponent(kind)}/more`, { minutes, ...(pin ? { pin } : {}) }),
  /** A grown-up pauses or resumes a kid's internet (#345): `action` "pause" or "resume". */
  internet: (person, action, pin = null) =>
    postJson(`/api/chores/internet/${encodeURIComponent(person)}/${action}`, pin ? { pin } : {}),
  player: (consoleId, person, pin = null) =>
    postJson(`/api/chores/consoles/${encodeURIComponent(consoleId)}/player`, { person, ...(pin ? { pin } : {}) }),
};

/** "by 6:00 PM", "after 3:00 PM", "3:00–6:00 PM", or nothing. */
export function windowWords(window = {}) {
  const at = (hhmm) => {
    const [h, m] = hhmm.split(':').map(Number);
    return formatTime(new Date(2000, 0, 1, h, m));
  };
  if (window.start && window.end) return t('chores.window.between', { start: at(window.start), end: at(window.end) });
  if (window.end) return t('chores.window.by', { time: at(window.end) });
  if (window.start) return t('chores.window.after', { time: at(window.start) });
  return '';
}

export const clock = (iso) => formatTime(new Date(iso));

/** What a chore's row says beside its name; with the house's `currency`, what it pays (#346). */
export function choreLine(chore, currency = null) {
  let when = chore.state === 'late' ? t(chore.once ? 'chores.late.once' : 'chores.grabs.late') : windowWords(chore.window);
  // A sensor's chore that fell due overnight: "by 8:00 AM tomorrow".
  if (!when && chore.sensor && chore.due_at) when = t('chores.due.tomorrow', { time: clock(chore.due_at) });
  const points = chore.points ? `+${chore.points}` : '';
  const pays = chore.pays && currency ? t('chores.money.plus', { amount: formatMoney(chore.pays, currency) }) : '';
  return [when, chore.offered ? t('chores.offered') : '', ...turnWords(chore.turn), points, pays].filter(Boolean).join(' · ');
}

/** One of a wallet's recent earnings (#346): "Dishes · +$0.50", "Points traded · +$3.00". */
export function earnedWords(item, currency) {
  const amount = formatMoney(item.amount, currency);
  if (item.kind === 'chore') return t('chores.money.chore', { name: isolate(item.name ?? ''), amount });
  return t('chores.money.earned', { kind: item.kind, amount });
}

/** A savings goal's line (#346): "Bike: $3.25 of $20.00", or that it is reached. */
export function savingWords(goal, currency) {
  const name = goal.name ? isolate(goal.name) : '';
  if (goal.reached) return t('chores.money.goalReached', { name, has: name ? 'yes' : 'no' });
  return t('chores.money.goalLine', {
    name, has: name ? 'yes' : 'no', have: formatMoney(goal.have, currency), amount: formatMoney(goal.amount, currency),
  });
}

/** What a person's own phone says of their wallet (#346): the balance, and the goal. */
export function walletWords(wallet, currency) {
  if (!wallet || !currency) return [];
  return [
    t('chores.wallet.balance', { amount: formatMoney(wallet.balance, currency) }),
    wallet.goal ? savingWords(wallet.goal, currency) : '',
  ].filter(Boolean);
}

/** A chore that goes round: who is away, whether it was swapped, who is next. */
export function turnWords(turn) {
  if (!turn) return [];
  return [
    turn.away_name ? t('chores.turn.away', { name: isolate(turn.away_name) }) : '',
    turn.swapped ? t('chores.turn.swapped') : '',
    turn.next_name ? t('chores.turn.next', { name: isolate(turn.next_name) }) : '',
  ].filter(Boolean);
}

/** The kinds of screen time the chart has words for (backend allowance/model.py KINDS). */
export const SCREEN_KINDS = new Set(['tv', 'console', 'internet']);

/** A kid's screen time under their face (#344): "TV · 25 min left", "TV · after
 *  chores", "TV · done for today". One line a kind they have. */
export function screenWords(allowances = {}) {
  return Object.entries(allowances).map(([kind, a]) => {
    const what = t(`chores.screen.kind.${SCREEN_KINDS.has(kind) ? kind : 'other'}`);
    // A grown-up paused it (#345): that, whatever the minutes say.
    if (a.paused) return t('chores.screen.paused', { what });
    if (!a.gate_open) return t('chores.screen.after', { what });
    if (a.bedtime_up) return t('chores.screen.bedtime', { what });
    if (!a.open) return t('chores.screen.up', { what });
    return t('chores.screen.left', { what, count: a.left });
  });
}

/** What is counting against `personId`'s screen time right now (#367): each console on with
 *  them playing it, "Counting now: PS5", and each device of theirs online (#345), "Counting
 *  now: Tablet". */
export function countingLines(view, personId) {
  const consoles = (view?.consoles ?? [])
    .filter((box) => box.on && box.player === personId)
    .map((box) => t('chores.console.counting', { console: isolate(box.name) }));
  const mine = (view?.people ?? []).find((p) => p.id === personId);
  const devices = (mine?.internet?.counting ?? [])
    .map((name) => t('chores.internet.counting', { device: isolate(name) }));
  return [...consoles, ...devices];
}
