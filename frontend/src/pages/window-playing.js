/**
 * What is playing at the window (pages/window.js): media mode, where the whole
 * face becomes now playing with the TV's remote beside it (the living-room
 * tablet), and the chip a new track in this room shows for a few seconds.
 */

import { createLayer, layerOf } from '../core/layer.js';
import { lazyPart } from '../core/lazy.js';
import { el, NAME, resolvePicture } from '../core/dom.js';
import { isolate } from '../core/format.js';
import { nowPlayingShown } from '../core/now-playing-pref.js';
import { groupOf, playerPhase } from '../core/playing.js';
import { isResting } from '../core/rest.js';
import { isTvTile } from './window-common.js';
import { mediaStage, roomName, shareable, sourceFor } from './window-media.js';
import { isPhoneFace } from './window-phone-lazy.js';
import { setBackground } from '../core/picture-bg.js';

/** The Now Playing card (#128), on demand: fetched ahead after the first paint (core/lazy.js). */
export const nowPlayingPart = lazyPart('now playing card', () => import('./window-nowplaying.js'));

/**
 * What a state batch means for the new-song chip: `{ last, show }`, `last`
 * being what to remember as the room's track. Nothing is news until the face
 * is `ready` (its states are the house's, its card is in): a board drawn
 * before its states came had no song, and the song in the states that
 * followed came up as a new one (issue 331). The first track known after is
 * the one playing as the board starts, not news either. `quiet()`, asked only
 * for a new track: the chip would say what is already said, or over something.
 */
export function trackNews(last, key, { ready = true, quiet = () => false } = {}) {
  if (!ready) return { last: undefined, show: false };
  if (key === last) return { last, show: false };
  return { last: key, show: Boolean(key) && last !== undefined && !quiet() };
}

/**
 * Whether `node` is drawn on the glass (`root`, the face), not hidden or cut
 * by a column that clips it. With no layout to ask (nothing has a box), as
 * drawn.
 */
export function onGlass(node, root) {
  if (!root?.getBoundingClientRect().height) return true;
  const box = node.getBoundingClientRect();
  if (box.width < 1 || box.height < 1) return false;
  for (let at = node.parentElement; at && at !== root.parentElement; at = at.parentElement) {
    const style = globalThis.getComputedStyle?.(at);
    if (style && (style.visibility === 'hidden' || (style.opacity !== '' && Number(style.opacity) === 0))) return false;
    if (at !== root && style && style.overflow === 'visible') continue;
    const clip = at.getBoundingClientRect();
    if (box.top < clip.top - 1 || box.bottom > clip.bottom + 1) return false;
  }
  return true;
}

/** The now-playing part of a window face: `w` is the face's shared state (pages/window.js). */
export function installPlaying(w) {
  const { config, root } = w;

  /* --- media mode and handheld (the tablet) ----------------------------- */

  let stage = null;
  // What was showing when somebody closed media mode: it stays closed until
  // that changes (a new track, the TV in another app), not for a timer.
  let dismissedMedia = null;
  // Not on a phone: the stage is a room's tablet's evening face (the TV's
  // remote over a landscape glass). On a phone it covered the whole board, its
  // parts drawn over the pill, the faces and the menu (crawl FIT, 390x844), and
  // a phone has its own player for what is playing.
  if (config.media?.entity && !isPhoneFace(config)) {
    stage = mediaStage(w.live, config.media, w.speakers().includes(config.media.entity)
      ? w.speakers() : [config.media.entity, ...w.speakers()], {
      onClose: () => {
        dismissedMedia = mediaKey(w.live.states);
        paintStage(w.live.states);
      },
      onFind: (room) => w.openFindMusic(room, null),
      onWatch: () => w.openWatch(null),
    });
    if (stage.remote) {
      const poll = async () => {
        if (!isResting()) await stage.refresh();
        paintStage(w.live.states);
      };
      poll();
      w.tvTimer = setInterval(poll, 10_000);
    }
  }

  function mediaKey(states) {
    const st = states?.[config.media?.entity];
    return `${st?.attributes?.media_title ?? ''}|${stage?.remote?.active ? 'tv' : ''}`;
  }

  function paintStage(states) {
    if (!stage) return;
    const on = stage.active(states) && dismissedMedia !== mediaKey(states);
    if (!stage.active(states)) dismissedMedia = null;
    root.classList.toggle('is-media', on);
    if (on) {
      if (!stage.root.isConnected) root.appendChild(stage.root);
      stage.paint(states);
    } else if (stage.root.isConnected) {
      stage.root.remove();
    }
  }

  /* --- what is playing here ---------------------------------------------- */

  /** This room's speaker: its speaker tile, else the tablet's media entity. */
  const roomSpeaker = () => (config.tiles ?? [])
    .find((t) => t.kind === 'media' && t.entity && !isTvTile(t) && w.speakers().includes(t.entity))?.entity
    ?? config.media?.entity ?? null;

  /** Music playing in this room (its own, or a group it is in); not a TV's sound. */
  function nowPlaying(states) {
    const here = roomSpeaker();
    if (!here) return null;
    const list = w.speakers().includes(here) ? w.speakers() : [here, ...w.speakers()];
    const source = sourceFor(here, list, states);
    const st = source ? states?.[source] : null;
    if (!st || playerPhase(st) !== 'playing' || !shareable(st)) return null;
    if (source !== here && !groupOf(st, source).includes(here)) return null;
    const a = st.attributes ?? {};
    if (!a.media_title) return null;
    return { here, source, title: a.media_title, artist: a.media_artist ?? '', picture: a.entity_picture ? resolvePicture(source, a.entity_picture) : null };
  }

  // Now Playing, for as long as music plays in this room or on the tablet
  // itself (#128, window-nowplaying.js): above the tiles, never moving them.
  // Not on a phone, which has its mini player (window-phone-player.js).
  // On demand, with its stylesheet: until both are in, the chip below says it.
  let card = null;
  let released = false;
  // Settled once the card is on the face, or will not be: the face is not
  // shown before (pages/window.js, issue 331), as the card moves what is
  // under it, and a song playing as the board starts is not news either.
  let cardSettled = isPhoneFace(config);
  w.playingReady = isPhoneFace(config) ? Promise.resolve() : nowPlayingPart.load().then((part) => part.cardStyles().then(() => {
    if (!released) card = part.mountCard(w);
  })).catch(() => {}).finally(() => {
    cardSettled = true;
  });

  /* Whether the board already says what plays here (issue 331): the card
   * above the tiles, the room's speaker tile (its value is the song), or the
   * day's list, whose first line it is (window-glance.js). A chip over the
   * header saying it again covered the clock for six seconds a song. The
   * list's line counts only where it is on the glass: a short glass at rest
   * shows one line, and a column cuts what does not fit. */
  function boardSays(np) {
    if (card?.followed && card.state?.show !== 'nothing') return true;
    const tiles = w.pageTiles?.() ?? [];
    if (tiles.some((t) => t.tile?.kind === 'media' && [np.here, np.source].includes(t.tile.entity) && !t.node?.hidden)) return true;
    const line = [...(w.linesNode?.children ?? [])].find((node) => node.textContent.includes(np.title));
    return Boolean(line) && onGlass(line, root);
  }

  /* Where the chip goes: clear of the clock and the header (issue 331; at 800
   * wide the old place, top and center, covered the clock). Above the tiles,
   * where the card would stand (the chip shows only while the card does not),
   * at the row's end, clear of the day's lines; a theme's own layout fills the
   * glass, so there at its foot (window.css). */
  function placeTrack(chip) {
    if (root.classList.contains('is-pocket') || document.documentElement.dataset.thWindow === 'theme') return;
    const glass = root.getBoundingClientRect();
    const tiles = w.tilesNode?.getBoundingClientRect();
    if (!glass.height || !tiles?.height || tiles.top <= glass.top) return;
    const gap = (parseFloat(globalThis.getComputedStyle?.(root)?.fontSize) || 16) * 0.8;
    chip.style.setProperty('--hd-win-track-bottom', `${Math.round(glass.bottom - tiles.top + gap)}px`);
    chip.classList.add('is-placed');
  }

  // The TVs' "now playing" chip: a new track in this room shows itself for a
  // few seconds, and a tap opens the music. Not on the first paint with the
  // house's states (a panel booting into a song is not news, and a board
  // drawn before the states came had no song yet), not at rest, not over an
  // open sheet, not while the board already says it, and not on a screen
  // whose Now Playing is switched off (#202).
  let lastTrack;
  let trackChip = null;
  function paintNowPlaying(states) {
    card?.paint(states);
    const np = nowPlaying(states);
    const key = np ? `${np.source}|${np.title}` : null;
    const news = trackNews(lastTrack, key, {
      ready: cardSettled && w.live?.statesReady?.() !== false,
      quiet: () => isResting() || Boolean(w.sheet || w.card) || boardSays(np) || !nowPlayingShown(),
    });
    lastTrack = news.last;
    if (!news.show) return;
    clearTimeout(w.trackTimer);
    if (trackChip) (layerOf(trackChip) ?? createLayer(trackChip, { kind: 'track' })).detach({ converge: true });
    const art = el('span', { class: 'hd-win__track-art' });
    // Decoded before it is drawn: the chip slides in with its cover (core/picture-bg.js).
    if (np.picture) setBackground(art, np.picture);
    trackChip = el('button', {
      class: 'hd-win__track',
      attrs: { type: 'button', 'data-control': '' },
      children: [art, el('span', { class: 'hd-win__track-text', children: [
        el('b', { text: np.title, attrs: { ...NAME } }),
        el('span', { text: [roomName(states?.[np.here], np.here), np.artist].filter(Boolean).map(isolate).join(' · ') }),
      ] })],
      on: { click: () => { dropTrack(); w.openMedia(np.here); } },
    });
    createLayer(trackChip, { kind: 'track', host: root, maxMs: 350 }).show();
    placeTrack(trackChip);
    w.trackTimer = setTimeout(dropTrack, 6000);
  }
  function dropTrack() {
    clearTimeout(w.trackTimer);
    const leaving = trackChip;
    trackChip = null;
    if (!leaving) return;
    // Off through its layer (core/layer.js): lifted away, removed, the glass drawn again.
    (layerOf(leaving) ?? createLayer(leaving, { kind: 'track' })).hide({ remove: true, leaveClass: 'is-leaving', maxMs: 300 });
  }

  Object.assign(w, { paintStage, roomSpeaker, nowPlaying, paintNowPlaying, releasePlaying: () => { released = true; card?.destroy(); } });
}
