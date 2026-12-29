/**
 * The Sleep sounds sheet (window-bedside.js opens it): rain, a fan, the sea,
 * played by this screen through the night (backend alarms/sleep_sounds.py;
 * the tablet app plays it, so a page reload does not cut it off).
 *
 * Pick a sound, how loud, and for how long ("All night" runs until the next
 * alarm here, and fades out ahead of it), then Play. While one plays the sheet
 * says which and until when, and Stop fades it out.
 */

import { el, setText } from '../core/dom.js';
import { formatTime, isolate } from '../core/format.js';
import { hasMessage, t } from '../core/i18n.js';
import './window-bedside-words.js';
import { createSlider } from '../core/slider.js';
import { getSleepSound, onSleepSound, setSleepSound } from '../core/sleep-sound.js';
import { chip, chips, label, levelReadout, sheetNote } from './window-parts.js';

export const TIMERS = [
  { minutes: 15, text: () => t('window.sleep.minutes', { count: 15 }) },
  { minutes: 30, text: () => t('window.sleep.minutes', { count: 30 }) },
  { minutes: 60, text: () => t('window.sleep.hours', { count: 1 }) },
  { minutes: 120, text: () => t('window.sleep.hours', { count: 2 }) },
  { minutes: null, text: () => t('window.sleep.allNight') },
];
const VOLUME_STEP = 10;

/**
 * A sound's name in the screen's language: a shipped sound by its id
 * (`window.sleep.sounds.<id>`), an uploaded one (or a shipped one the catalog
 * does not know yet) as the server names it. Pure.
 */
export function soundName(sound) {
  const id = `window.sleep.sounds.${sound?.id}`;
  return sound?.source !== 'upload' && hasMessage(id) ? t(id) : (sound?.name ?? sound?.id ?? '');
}

/** "Rain until 11:40 PM", "Fan all night": what the button and the sheet say. Pure. */
export function playingLine(state, names = {}) {
  if (!state?.playing) return '';
  const name = isolate(names[state.sound] ?? state.sound);
  return state.until
    ? t('window.sleep.until', { name, time: formatTime(new Date(state.until)) })
    : t('window.sleep.allNightOf', { name });
}

export function sleepSheet(w) {
  const live = w.live;
  const panelId = live.panelId ?? null;
  const body = el('div', { class: 'hd-sleep' });
  const status = sheetNote();
  let sounds = [];
  const choice = { sound: null, volume: 40, minutes: 60 };

  const said = (error) => w.showNote?.(error?.message || t('window.note.failed'), 'warning');
  const names = () => Object.fromEntries(sounds.map((s) => [s.id, soundName(s)]));

  // How loud: a slider (built once, so a repaint never drops a drag) and the
  // steps. While a sound plays it changes that sound at once; otherwise it is
  // the level Play starts at.
  const level = levelReadout();
  const slider = createSlider({
    value: choice.volume, min: VOLUME_STEP, max: 100, label: t('window.sleep.volumeLabel'),
    onInput: (value) => { choice.volume = Math.round(value); setText(level, `${choice.volume}%`); },
    onCommit: (value) => setLevel(value, { fromSlider: true }),
    // Sent on release only: each answer repaints the sheet, which would drop the drag.
    stream: false,
  });
  slider.root.classList.add('hd-win__master');
  function setLevel(next, { fromSlider = false } = {}) {
    choice.volume = Math.max(VOLUME_STEP, Math.min(100, Math.round(next)));
    if (getSleepSound().playing && panelId && live.api.sleepVolume) {
      send(() => live.api.sleepVolume(panelId, choice.volume));
    }
    if (fromSlider) setText(level, `${choice.volume}%`);
    else paint();
  }

  async function send(request) {
    try {
      setSleepSound(await request());
    } catch (error) {
      said(error);
    }
  }

  function paint() {
    const now = getSleepSound();
    if (now.playing) {
      choice.sound = choice.sound ?? now.sound;
      choice.volume = now.volume ?? choice.volume;
    }
    choice.sound = choice.sound ?? sounds[0]?.id ?? null;
    setText(status, now.playing ? t('window.sleep.playing', { what: playingLine(now, names()) }) : t('window.media.nothing'));

    const soundChips = chips(sounds.map((s) => {
      const c = chip(soundName(s), () => { choice.sound = s.id; paint(); });
      c.classList.toggle('is-solid', s.id === choice.sound);
      return c;
    }), 'hd-sleep__sounds');
    setText(level, `${choice.volume}%`);
    slider.setValue(choice.volume);
    const volume = chips([
      chip('−', () => setLevel(choice.volume - VOLUME_STEP), { label: t('window.remote.quieter') }),
      level,
      chip('+', () => setLevel(choice.volume + VOLUME_STEP), { label: t('window.remote.louder') }),
    ], 'hd-sleep__volume');
    const timers = chips(TIMERS.map((timer) => {
      const c = chip(timer.text(), () => { choice.minutes = timer.minutes; paint(); });
      c.classList.toggle('is-solid', timer.minutes === choice.minutes);
      return c;
    }));
    const play = chip(now.playing ? t('window.sleep.playInstead') : t('window.sleep.play'), () => {
      if (!choice.sound || !panelId) return;
      send(() => live.api.sleepPlay(panelId, { sound: choice.sound, volume: choice.volume, minutes: choice.minutes }));
    }, { solid: true });
    const stopChip = now.playing ? chip(t('window.sleep.stop'), () => panelId && send(() => live.api.sleepStop(panelId))) : null;

    // Two columns where the sheet is wide (alarms.css): the sounds, and beside
    // them how loud and how long. Play and Stop stand beside what is playing,
    // at the top: at the foot of the second column the bedside's 601 px glass
    // cut Play in half under the sheet's fade (2026-11-27).
    body.replaceChildren(
      el('div', { class: 'hd-sleep__head', children: [status, chips([play, stopChip], 'hd-sleep__end')] }),
      el('div', { class: 'hd-sleep__cols', children: [
        el('div', { class: 'hd-sleep__col', children: [label(t('window.sleep.sound')), soundChips] }),
        el('div', { class: 'hd-sleep__col', children: [
          label(t('window.remote.volume')), slider.root, volume,
          label(t('window.sleep.for')), timers,
        ] }),
      ] }),
    );
  }

  const unlisten = onSleepSound(paint);
  return {
    title: t('window.sleep.title'),
    icon: 'sleep',
    // The full width: eleven sounds beside the controls, nothing to scroll.
    wide: true,
    sections: [body],
    paint: () => {},
    start: () => {
      paint();
      live.api.sounds?.().then((reply) => {
        sounds = (reply?.sounds ?? []).filter((s) => s.kind === 'sleep');
        paint();
      }, said);
      if (panelId) live.api.sleepSound?.(panelId).then(setSleepSound, () => {});
    },
    destroy: () => unlisten(),
  };
}
