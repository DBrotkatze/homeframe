/** Night, said the one way everywhere (#332): the board editor, the house's Night section. */

import type { NightMode, Phase } from '../types';
import { t } from '../../src/core/i18n.js';

/** Where every night setting is listed, with a link to each (Design → Look → Night). */
export const NIGHT_HOME = '#/design/look/night';

/** The look a board takes after dark: evening if it has one, else night, else day (core/theme.js `resolvePhase`). */
function darkLook(phases: Phase[]): Phase {
  if (phases.includes('evening')) return 'evening';
  if (phases.includes('night')) return 'night';
  return 'day';
}

/**
 * What a board does after dark, in two sentences: how its look follows the
 * sun (or does not), and whether it ever shows the night screen. Said from the
 * same rule the screens use (core/theme.js `resolvePhase`), so "Follow the sun"
 * and the Night box can never be read as saying two different things (#332).
 */
export function nightSummary(nightMode: NightMode | undefined, phases: Phase[] | undefined): string {
  const set = phases?.length ? phases : (['day', 'evening'] as Phase[]);
  if (set.length === 1) return t('admin.appearance.summary.pinned', { look: set[0] });
  const look = darkLook(set);
  const mode = nightMode ?? 'auto';
  const first = mode === 'day' && set.includes('day')
    ? t('admin.appearance.summary.alwaysDay')
    : mode === 'night'
      ? t('admin.appearance.summary.alwaysDark', { look })
      : t('admin.appearance.summary.sun', { look });
  // Evening is the dark look and Night is on: the night screen comes in each screen's night hours.
  const second = !set.includes('night')
    ? t('admin.appearance.summary.noNight')
    : look === 'night' ? '' : t('admin.appearance.summary.nightHours');
  return second ? `${first} ${second}` : first;
}

