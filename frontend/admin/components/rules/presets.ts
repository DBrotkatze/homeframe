import type { ContextRule } from '../../api';
import { emptyCameraWatch, emptyRule } from './model';
import { t } from '../../../src/core/i18n.js';

/**
 * The shapes a house actually wants, as full valid rules. Each lands in the
 * editor with only the trigger (and, for a camera, which camera) left to fill
 * in — the asymmetry between the doorbell and the motion sensor is baked in
 * here, because it is the whole reason the per-rule override exists: a
 * doorbell overrides quiet hours, motion does not.
 *
 * The later six reach the whole house rather than one panel: the camera rule
 * (rules/camera.py), and the alert, note and morning-brief actions
 * (rules/outputs.py), which land on the walls and the TVs alike.
 *
 * Each has a fixed `id` for a React key: a label says nothing ('') until its
 * words arrive, and eleven buttons keyed by '' kept their empty labels (#357).
 */
export function presets(firstBoard: string | null): { id: string; label: string; build: () => ContextRule }[] {
  return [
    {
      id: 'doorbell',
      label: t('admin.rulePresets.doorbell.label'),
      build: () => ({
        ...emptyRule(),
        name: t('admin.rulePresets.doorbell.name'),
        trigger: { type: 'entity_state', entity_id: null, to: 'on' },
        action: {
          type: 'popup_widget',
          widget: { type: 'camera', config: {} },
          duration: 45,
          dismiss_on: 'tap',
        },
        scope: { kind: 'global' },
        // A doorbell at 3am is worth waking for.
        quiet_hours: { start: '22:00', end: '07:00', override: true },
        cooldown: 15,
        priority: 10,
      }),
    },
    {
      id: 'motion',
      label: t('admin.rulePresets.motion.label'),
      build: () => ({
        ...emptyRule(),
        name: t('admin.rulePresets.motion.name'),
        trigger: { type: 'entity_state', entity_id: null, to: 'on' },
        action: { type: 'wake_screen' },
        // The screen in the room the motion is in, not every screen in the house.
        scope: { kind: 'occupied-room' },
        // Motion at 3am is not worth waking for.
        quiet_hours: { start: '22:00', end: '07:00', override: false },
        cooldown: 30,
        priority: 0,
      }),
    },
    {
      id: 'bedtime',
      label: t('admin.rulePresets.bedtime.label'),
      build: () => ({
        ...emptyRule(),
        name: t('admin.rulePresets.bedtime.name'),
        trigger: { type: 'entity_state', entity_id: null, to: 'on' },
        action: { type: 'set_screensaver', label: 'night' },
        scope: { kind: 'global' },
        cooldown: 60,
        priority: 5,
      }),
    },
    {
      id: 'home',
      label: t('admin.rulePresets.home.label'),
      build: () => ({
        ...emptyRule(),
        name: t('admin.rulePresets.home.name'),
        trigger: { type: 'presence', entity_id: null, to: 'home' },
        action: { type: 'switch_dashboard', dashboard_id: firstBoard },
        scope: { kind: 'global' },
        cooldown: 60,
        priority: 5,
      }),
    },
    {
      id: 'quiet',
      label: t('admin.rulePresets.quiet.label'),
      build: () => ({
        ...emptyRule(),
        name: t('admin.rulePresets.quiet.name'),
        trigger: { type: 'entity_state', entity_id: null, to: 'on' },
        action: { type: 'set_screensaver', label: 'black' },
        scope: { kind: 'global' },
        quiet_hours: { start: '22:00', end: '07:00', override: false },
        cooldown: 300,
        priority: 0,
      }),
    },
    {
      // The camera rule (rules/camera.py): it lands with every gate on its
      // default and every extra off; the cameras are the one thing to pick.
      id: 'camera',
      label: t('admin.rulePresets.camera.label'),
      build: () => ({
        ...emptyRule(),
        name: t('admin.rulePresets.camera.name'),
        trigger: { type: 'frigate', entity_id: null, to: null },
        action: { type: 'camera_alert' },
        scope: { kind: 'occupied-room' },
        camera: emptyCameraWatch(),
        cooldown: 60,
        priority: 10,
      }),
    },
    {
      id: 'package',
      label: t('admin.rulePresets.package.label'),
      build: () => ({
        ...emptyRule(),
        name: t('admin.rulePresets.package.name'),
        // Whatever says a parcel arrived: a camera's package sensor, a carrier's.
        trigger: { type: 'entity_state', entity_id: null, to: 'on' },
        action: { type: 'note', message: t('admin.rulePresets.package.message'), hours: 6 },
        scope: { kind: 'global' },
        cooldown: 600,
      }),
    },
    {
      id: 'openAfterDark',
      label: t('admin.rulePresets.openAfterDark.label'),
      build: () => ({
        ...emptyRule(),
        name: t('admin.rulePresets.openAfterDark.name'),
        trigger: { type: 'entity_state', entity_id: null, to: 'open', for_seconds: 120 },
        // Home Assistant's own sun: dark is "below the horizon".
        conditions: [{ type: 'entity_state', entity_id: 'sun.sun', state: 'below_horizon' }],
        action: { type: 'house_alert', title: t('admin.rulePresets.openAfterDark.title'), message: '', kind: 'info', seconds: 900 },
        scope: { kind: 'global' },
        cooldown: 900,
        priority: 5,
      }),
    },
    {
      id: 'appliance',
      label: t('admin.rulePresets.appliance.label'),
      build: () => ({
        ...emptyRule(),
        name: t('admin.rulePresets.appliance.name'),
        // A power sensor dropping to idle, and staying there: a wash pauses
        // between cycles, so two minutes under the line is "done".
        trigger: { type: 'entity_state', entity_id: null, to: null, below: 5, for_seconds: 120 },
        action: { type: 'note', message: t('admin.rulePresets.appliance.message'), hours: 4 },
        scope: { kind: 'global' },
        cooldown: 600,
      }),
    },
    {
      id: 'pet',
      label: t('admin.rulePresets.pet.label'),
      build: () => ({
        ...emptyRule(),
        name: t('admin.rulePresets.pet.name'),
        trigger: { type: 'entity_state', entity_id: null, to: 'on', for_seconds: 1200 },
        action: { type: 'house_alert', title: t('admin.rulePresets.pet.title'), message: '', kind: 'dogs', seconds: 900 },
        scope: { kind: 'global' },
        cooldown: 1800,
        priority: 5,
      }),
    },
    {
      id: 'brief',
      label: t('admin.rulePresets.brief.label'),
      build: () => ({
        ...emptyRule(),
        name: t('admin.rulePresets.brief.name'),
        trigger: { type: 'entity_state', entity_id: null, to: 'on' },
        // Mornings only, and once: the cooldown outlasts the morning.
        conditions: [{ type: 'time_window', after: '05:00', before: '10:00' }],
        action: { type: 'morning_brief' },
        scope: { kind: 'global' },
        cooldown: 12 * 3600,
      }),
    },
  ];
}
