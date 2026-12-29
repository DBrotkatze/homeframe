/**
 * The Kids' quiz's two views (backend games/quiz.py): how far each child has
 * got, on the shared screen; their own question, on their phone.
 *
 * A view module is the screens' half of a game: `shared(view, ctx)` and
 * `phone(view, ctx)`, each answering a node, from the plain data the server's
 * rules sent. `ctx` has `session`, `player(id)`, `send(move)` (phones only) and
 * `speak(text, lang)`. The words are the screens' own (games.json).
 */

import { el } from '../../core/dom.js';
import { formatNumber, t } from '../../core/i18n.js';
import { face } from './parts.js';

/** "7 + 5" in the screen's numbers. */
export function sumText(q) {
  return `${formatNumber(q.a)} ${q.op} ${formatNumber(q.b)}`;
}

/** An option as it is shown: a number in the screen's digits, a word as it is. */
export function optionText(q, option) {
  return q.kind === 'math' ? formatNumber(option) : String(option);
}

export function shared(view, ctx) {
  const rows = (ctx.session.players ?? []).map((p) => {
    const mine = view?.players?.[p.id];
    if (!mine) return null;
    const count = view.count || 1;
    const bar = el('div', { class: 'hd-games__bar', children: [
      el('span', { class: 'hd-games__fill', style: { width: `${Math.round((100 * mine.asked) / count)}%` } }),
    ] });
    return el('li', {
      class: ['hd-games__row', mine.done ? 'is-done' : null],
      children: [
        face(p),
        el('span', { class: 'hd-games__who', children: [
          el('span', { class: 'hd-games__name', text: p.name, attrs: { dir: 'auto' } }),
          el('span', { class: 'hd-games__sub', text: mine.done ? t('games.quiz.done') : t('games.quiz.progress', { asked: mine.asked, count: view.count }) }),
          bar,
        ] }),
        el('span', { class: 'hd-games__score', text: t('games.quiz.right', { count: mine.right }) }),
      ],
    });
  }).filter(Boolean);
  return el('div', { class: 'hd-games__quiz', children: [
    view?.subject === 'math' && ctx.session.options?.subject === 'spelling'
      ? el('p', { class: 'hd-games__note', text: t('games.quiz.mathOnly') }) : null,
    el('ul', { class: 'hd-games__rows', children: rows }),
  ] });
}

export function phone(view, ctx) {
  const parts = [];
  const last = view?.last;
  if (last) {
    parts.push(el('p', {
      class: ['hd-games__said', last.right ? 'is-right' : 'is-wrong'],
      attrs: { role: 'status' },
      text: last.right ? t('games.quiz.yes') : t('games.quiz.no', { answer: String(last.answer) }),
    }));
  }
  const q = view?.q;
  if (!q) {
    parts.push(el('p', { class: 'hd-games__big', text: t('games.quiz.finished', { right: view?.right ?? 0, count: view?.count ?? 0 }) }));
    return el('div', { class: 'hd-games__mine', children: parts });
  }
  parts.push(el('p', { class: 'hd-games__sub', text: t('games.quiz.question', { n: q.n, count: view.count }) }));
  if (q.kind === 'math') {
    parts.push(el('p', { class: 'hd-games__ask', attrs: { dir: 'ltr' }, text: t('games.quiz.mathAsk', { sum: sumText(q) }) }));
  } else {
    parts.push(el('p', { class: 'hd-games__ask', text: t('games.quiz.spellAsk') }));
    const canSpeak = ctx.speak?.(q.say, q.lang, `${ctx.session.id}:${q.n}`);
    if (canSpeak) {
      parts.push(el('button', {
        class: 'hd-games__btn', attrs: { type: 'button' }, text: t('games.quiz.sayAgain'),
        on: { click: () => ctx.speak(q.say, q.lang) },
      }));
    } else {
      // No speech on this phone: a hint that does not give the word away.
      parts.push(el('p', { class: 'hd-games__sub', text: t('games.quiz.spellNoSound', { letter: q.say.slice(0, 1), count: [...q.say].length }) }));
    }
  }
  parts.push(el('div', { class: 'hd-games__options', attrs: { role: 'group' }, children: q.options.map((option, i) => el('button', {
    class: 'hd-games__option', attrs: { type: 'button', dir: 'auto' }, text: optionText(q, option),
    dataset: { choice: i },
    on: { click: () => ctx.send({ choice: i, n: q.n }) },
  })) }));
  return el('div', { class: 'hd-games__mine', children: parts });
}
