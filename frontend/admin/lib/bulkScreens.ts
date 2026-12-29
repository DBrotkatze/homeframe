/**
 * One change to several screens at once (#359): night hours, a theme, a text
 * size or a who-can-do-what profile, for a house with 25 screens.
 *
 * Each screen is changed through the same call its own page makes (its
 * screen settings, the theme assignments, the permissions), one after
 * another, so each keeps its own rules: a save from an older copy is
 * refused (its revision), a screen's other settings are left as they are,
 * and a screen that cannot be changed is named with why, while the rest are
 * still changed. A profile is one save for all of them: the permissions are
 * one record.
 */

import { api, type PanelInfo, type ProfileId, type ScreenTextSize } from '../api';

export type BulkChange =
  /** Night hours: both times or neither (none clears them), and what the screen does then. */
  | { kind: 'night'; start: string; end: string; mode: string }
  /** A theme id, or null to follow its room or the house. */
  | { kind: 'theme'; theme: string | null }
  | { kind: 'text'; size: ScreenTextSize }
  | { kind: 'profile'; profile: ProfileId };

export type BulkKind = BulkChange['kind'];

export interface BulkResult {
  changed: string[];
  failed: Array<{ name: string; error: string }>;
}

type Calls = Pick<typeof api, 'updatePanel' | 'assignTheme' | 'getPermissions' | 'savePermissions'>;

const why = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/** The permissions' key for a wall or tablet (backend permissions/http.py). */
export const permissionKey = (panel: Pick<PanelInfo, 'id'>) => `panel:${panel.id}`;

export async function applyToScreens(panels: PanelInfo[], change: BulkChange, calls: Calls = api): Promise<BulkResult> {
  const result: BulkResult = { changed: [], failed: [] };
  if (change.kind === 'profile') {
    try {
      const { config } = await calls.getPermissions();
      const screens = { ...config.screens };
      for (const panel of panels) {
        const key = permissionKey(panel);
        const own = { ...(screens[key] ?? {}), profile: change.profile };
        // A Guest's last day is a Guest's: another profile has none.
        if (change.profile !== 'guest') delete own.expires;
        screens[key] = own;
      }
      await calls.savePermissions({ ...config, screens });
      result.changed = panels.map((panel) => panel.name);
    } catch (cause) {
      result.failed = panels.map((panel) => ({ name: panel.name, error: why(cause) }));
    }
    return result;
  }
  for (const panel of panels) {
    try {
      if (change.kind === 'night') {
        const both = Boolean(change.start && change.end);
        await calls.updatePanel(panel.id, {
          screen: {
            ...(panel.screen ?? {}),
            night_start: both ? change.start : null,
            night_end: both ? change.end : null,
            night_mode: change.mode,
          } as PanelInfo['screen'],
        }, panel.revision);
      } else if (change.kind === 'text') {
        await calls.updatePanel(panel.id, { text_size: change.size }, panel.revision);
      } else {
        await calls.assignTheme('screen', panel.id, change.theme);
      }
      result.changed.push(panel.name);
    } catch (cause) {
      result.failed.push({ name: panel.name, error: why(cause) });
    }
  }
  return result;
}
