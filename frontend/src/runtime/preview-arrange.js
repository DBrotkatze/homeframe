/**
 * Arrange mode's live preview (#121, admin/components/BoardArrange.tsx): the
 * board editor frames this board's draft in a device (`?draft=1&arrange=draft`)
 * and posts the arrangement being edited, unsaved, as it changes. The board is
 * drawn again with it at once, through the mount gate like any remount, so
 * the preview is the real face at the real shape, not a picture of one.
 *
 * Shut on a wall: the pin is honored only on a draft load (an admin's session,
 * runtime/preview-pins.js; a load with `?token=` never pins), and only the page
 * that framed this one (same origin, `window.parent`) is heard. A draft load
 * caches nothing (core/connection.js), so an arrangement posted here never
 * becomes what this browser paints first on an ordinary load.
 *
 * A rule added in the editor decides at once (#149): the entities the posted
 * arrangement's rules read are asked of the server over this draft's socket
 * (`connection.previewWatch`, answered for a draft preview only), and the
 * board is drawn again when their states arrive, so the rule is decided
 * before the paint like any saved one.
 *
 * A person's phone face (#149): with `?face=phone` on the frame's URL the board
 * is mounted as a phone draws it, the page a person scrolls (pages/window-phone.js),
 * not the wall board on a phone-sized glass. `?face=phone-away` is that face
 * while its person is out (#240): the board's window is mounted with its phone
 * context set to away, so the away sections (security, cameras first, lights
 * left on) can be checked without leaving the house. Preview only, like the
 * rest here: a wall never reads it.
 *
 * The message is `{ type: 'homeframe:preview', arrange }` (an arrangement, or
 * null for none), with `named_pages` (#305) when the editor has the board's
 * named pages open: they are drawn unsaved too. On start this page posts `{ type: 'homeframe:preview-ready' }`
 * so the editor can send the arrangement it has.
 *
 * Rooms' tiles and scenes not published yet (#332, admin RoomWindow.tsx): the
 * message may carry `window`, the board's window as Publish would make it
 * (`POST /api/window/rooms/{room}/preview`, which saves nothing), and
 * `entity_ids`, what that window reads. The window is drawn in place of the
 * draft's own and its entities are asked over this socket like a rule's.
 */

import { ruleEntities } from '../core/arrange.js';
import { PREVIEW_MESSAGE, READY_MESSAGE } from './preview-theme.js';

export function startArrangePreview({ pins, apply, win = typeof window !== 'undefined' ? window : null } = {}) {
  if (!pins?.arrange || !pins?.draft || !win) return null;
  const framed = win.parent && win.parent !== win;
  if (!framed) return null;
  const onMessage = (event) => {
    if (event.source !== win.parent || event.origin !== win.location.origin) return;
    const data = event.data;
    if (!data || typeof data !== 'object' || data.type !== PREVIEW_MESSAGE || !('arrange' in data)) return;
    const layer = data.arrange && typeof data.arrange === 'object' && !Array.isArray(data.arrange) ? data.arrange : null;
    // Rooms' unpublished picks (#332): the window as Publish would make it, and what it reads.
    const extra = 'window' in data ? {
      window: isObject(data.window) ? data.window : null,
      entities: Array.isArray(data.entity_ids) ? data.entity_ids.filter((id) => typeof id === 'string') : [],
    } : undefined;
    // The board's named pages being edited (#305), when the editor sends them: else the saved ones.
    const named = 'named_pages' in data ? (isObject(data.named_pages) ? data.named_pages : null) : undefined;
    if (extra !== undefined) apply(layer, named, extra);
    else if (named !== undefined) apply(layer, named);
    else apply(layer);
  };
  win.addEventListener('message', onMessage);
  win.parent.postMessage({ type: READY_MESSAGE }, win.location.origin);
  return () => win.removeEventListener('message', onMessage);
}

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * The board with its window widget's config replaced (#332): Rooms' preview of
 * tiles and scenes not published yet. Null leaves the board as it is.
 */
export function withWindow(dashboard, config) {
  if (!config || !dashboard?.pages) return dashboard;
  return {
    ...dashboard,
    pages: dashboard.pages.map((page) => ({
      ...page,
      widgets: (page.widgets ?? []).map((widget) => (widget?.type === 'window' ? { ...widget, config } : widget)),
    })),
  };
}

/** The screen's profile as a phone's: the device class that makes the window a phone face, at this frame's size. */
function phoneProfile(profile) {
  const { innerWidth: width, innerHeight: height } = globalThis;
  return { ...profile, device_class: 'phone', orientation: 'portrait', scale: 1, ...(width && height ? { width, height } : {}) };
}

/**
 * The board drawn again with an arrangement: the connection's board takes it
 * (so a later remount, a hello after a reconnect, keeps it) and the renderer
 * mounts it through the gate. Nothing to draw yet: it waits for the hello.
 */
/**
 * The board with its window's phone face set to away: the sections a phone
 * shows while its person is out. A board that keeps the wall face on phones
 * (`phone: false`) is left as it is, and a board's own `sections` stay its own.
 */
export function awayBoard(dashboard) {
  if (!dashboard?.pages) return dashboard;
  return {
    ...dashboard,
    pages: dashboard.pages.map((page) => ({
      ...page,
      widgets: (page.widgets ?? []).map((widget) => {
        if (widget?.type !== 'window' || widget.config?.phone === false) return widget;
        const phone = widget.config?.phone && typeof widget.config.phone === 'object' ? widget.config.phone : {};
        return { ...widget, config: { ...widget.config, phone: { ...phone, context: 'away' } } };
      }),
    })),
  };
}

export function arrangeRemount(rt, pageId = null, search = globalThis.location?.search ?? '') {
  const face = new URLSearchParams(search).get('face');
  const away = face === 'phone-away';
  const phoneFace = face === 'phone' || away;
  let wanted;
  /** The named pages posted (#305); undefined: the board's own. */
  let namedWanted;
  /** Rooms' unpublished window (#332) and the entities it reads; null: the draft's own. */
  let windowWanted = null;
  let windowEntities = [];
  /** The board the posted window was last put on, so a new hello's board gets it again. */
  let windowedBoard = null;
  /** Rule entities asked of the server on this socket, and those still unheard of. */
  let asked = new Set();
  const awaited = new Set();
  const draw = () => {
    const { connection, renderer, mountGate } = rt;
    if (!connection.dashboard || wanted === undefined) return;
    connection.dashboard = withWindow(
      { ...connection.dashboard, arrange: wanted, ...(namedWanted !== undefined ? { named_pages: namedWanted } : {}) },
      windowWanted,
    );
    windowedBoard = windowWanted ? connection.dashboard : null;
    mountGate.run('preview-arrange', () => {
      // The away face is drawn from the board, never written back to it: a
      // later remount starts from the board as the server sent it.
      renderer.mount(away ? awayBoard(connection.dashboard) : connection.dashboard,
        phoneFace ? phoneProfile(connection.profile) : connection.profile,
        connection.states, renderer.pageId ?? pageId);
    });
  };
  /* What the unsaved rules read, asked once a socket (the server skips what the draft already names). */
  const watch = () => {
    const { connection } = rt;
    if ((!wanted && !windowEntities.length) || typeof connection.previewWatch !== 'function') return;
    const fresh = [...new Set([...(wanted ? ruleEntities(wanted) : []), ...windowEntities])].filter((id) => !asked.has(id));
    if (!fresh.length || !connection.previewWatch(fresh)) return;
    for (const id of fresh) {
      asked.add(id);
      if (!connection.states?.[id]) awaited.add(id);
    }
  };
  rt.connection.on('hello', () => {
    // A new socket knows only the saved draft's entities again.
    asked = new Set();
    awaited.clear();
    watch();
    if (wanted !== undefined && (rt.connection.dashboard?.arrange !== wanted
      || (namedWanted !== undefined && rt.connection.dashboard?.named_pages !== namedWanted)
      || (windowWanted && rt.connection.dashboard !== windowedBoard))) draw();
  });
  rt.connection.on('states', (changed) => {
    // A state the new rule was waiting on: decided before the paint, on a fresh mount.
    let heard = false;
    for (const id of Object.keys(changed ?? {})) heard = awaited.delete(id) || heard;
    if (heard) draw();
  });
  return (layer, named, extra) => {
    wanted = layer;
    if (named !== undefined) namedWanted = named;
    if (extra !== undefined) {
      windowWanted = extra.window;
      windowEntities = extra.window ? extra.entities : [];
    }
    watch();
    draw();
  };
}
