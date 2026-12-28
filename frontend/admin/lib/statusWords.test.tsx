/**
 * The status board in the admin's language (#332, lib/statusWords.ts): a
 * status's word id and params say it in German and Arabic, its English is the
 * fallback for an id no catalog holds, and the pages that show statuses use it.
 */
import { render } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { FeatureCatalog, FeatureInfo } from '../api/features';
import type { ServiceConnection } from '../api/byo';
import { registerCatalog, setLocale } from '../../src/core/i18n.js';
import adminWords from '../../src/i18n/en/admin';
import { translatedAdmin } from '../../src/i18n/translated-admin';
import { DependencyBadge } from '../components/features/DependencyBadge';
import { attentionLine } from '../components/features/names';
import { _setFeatures } from '../components/features/useFeatures';
import { statusFix, statusMessage, statusText } from './statusWords';

registerCatalog('en', adminWords);

const brief = {
  message: "Left out of the brief: Alex's leave-by line (sensor.alex is unavailable).",
  message_id: 'admin.status.brief.leftOut',
  fix: 'Pick a sensor Home Assistant has, under People → brief.',
  fix_id: 'admin.status.brief.fix',
  params: {
    lines: [
      { id: 'admin.status.brief.leaveBy', params: { person: 'Alex', entity: 'sensor.alex', reason: { id: 'admin.status.sensor.unavailable' } } },
      { id: 'admin.status.brief.commute', params: { person: 'Sam', commute: 'Work', entity: 'sensor.work', reason: { id: 'admin.status.sensor.missing' } } },
    ],
  },
};

beforeAll(() => {
  registerCatalog('de', translatedAdmin('de'));
  registerCatalog('ar', translatedAdmin('ar'));
});
afterEach(async () => { await setLocale('en-US'); });

describe('a status in the admin\'s language', () => {
  it('says the English from the catalog, with words and lists inside it', () => {
    expect(statusMessage(brief)).toBe(
      "Left out of the brief: Alex's leave-by line (sensor.alex is unavailable) and Sam's Work commute line (sensor.work is not in Home Assistant).",
    );
    expect(statusFix(brief)).toBe(brief.fix);
  });

  it('says it in German and Arabic', async () => {
    await setLocale('de');
    expect(statusMessage(brief)).toBe(
      'Im Briefing ausgelassen: Abfahrtszeile von Alex (sensor.alex ist nicht verfügbar) und Pendelzeile „Work“ von Sam (sensor.work ist nicht in Home Assistant).',
    );
    expect(statusFix(brief)).toBe('Wähle unter Personen → Briefing einen Sensor, den Home Assistant hat.');
    expect(statusText('admin.status.service.down', { name: 'Frigate', error: 'timeout' }, 'x')).toBe('Frigate antwortet nicht: timeout');
    await setLocale('ar');
    const arabic = statusMessage(brief);
    expect(arabic).toContain('حُذف من الموجز');
    expect(arabic).toContain('غير متاح');
    expect(arabic).not.toMatch(/line|unavailable|Left out/);
  });

  it('chooses a plural by the count it is given', async () => {
    const one = { message_id: 'admin.status.presence.unplaced', params: { names: ['Sam'], count: 1 }, message: 'English' };
    const two = { ...one, params: { names: ['Sam', 'Robin'], count: 2 } };
    expect(statusMessage(one)).toBe('Sam has no presence source, so Where is everyone never places them in a room.');
    expect(statusMessage(two)).toBe('Sam and Robin have no presence source, so Where is everyone never places them in a room.');
    await setLocale('de');
    expect(statusMessage(two)).toBe('Sam und Robin haben keine Anwesenheitsquelle, also ordnet „Wer ist wo“ sie nie einem Raum zu.');
  });

  it('says the server\'s English for an id no catalog holds, for no id, and for a word inside it no catalog holds', async () => {
    await setLocale('de');
    expect(statusText('admin.status.fromTheFuture', {}, 'A new thing broke.')).toBe('A new thing broke.');
    expect(statusMessage({ message: '401 Unauthorized' })).toBe('401 Unauthorized');
    expect(statusText('admin.status.needsMqtt', { what: { id: 'admin.status.what.fromTheFuture' } }, 'Needs MQTT: new.'))
      .toBe('Needs MQTT: new.');
    expect(statusMessage({})).toBe('');
  });
});

describe('the pages that show a status say it by its id', () => {
  const problem = {
    state: 'needs', help: 'todo-lists',
    message: "The meal plan's shopping list todo.shop is not in Home Assistant any more.",
    message_id: 'admin.status.mealPlan.listGone',
    fix: 'Choose another list in the admin, under Meal plan.',
    fix_id: 'admin.status.mealPlan.listGoneFix',
    params: { entity: 'todo.shop' },
  };

  it('the badge at the top of a feature\'s settings', async () => {
    await setLocale('de');
    const feature = {
      id: 'meal_plan', name: 'Meal plan', tier: 'optional', maturity: 'stable', maturity_note: '', summary: '',
      devices: [], where: '', help: 'todo-lists', enabled: true, state: 'unavailable', builds_on: [], needs: [], problem,
    } as unknown as FeatureInfo;
    _setFeatures({ migrated: 'fresh', features: [feature], attention: [], dependencies: [] } as unknown as FeatureCatalog);
    render(<DependencyBadge feature="meal_plan" />);
    expect(document.body.textContent).toContain('Die Einkaufsliste des Essensplans, todo.shop, ist nicht mehr in Home Assistant.');
    expect(document.body.textContent).not.toContain('shopping list');
  });

  it('a Home row for a stopped feature', async () => {
    await setLocale('ar');
    const line = attentionLine({
      feature: 'meal_plan', dependency: null, text: "Meal plan can't work right now",
      detail: `${problem.message} ${problem.fix}`, fix: problem.fix, said: problem,
    });
    expect(line.detail).toContain('لم تعد موجودة في Home Assistant');
    expect(line.detail).toContain('اختر قائمة أخرى');
    expect(line.detail).not.toMatch(/shopping|Choose/);
  });

  it('a connected service\'s row', async () => {
    const { ServiceHealth } = await import('../components/standalone/ServiceHealth');
    const { api } = await import('../api');
    const item: ServiceConnection = {
      id: 'todoist', kind: 'todoist', name: 'Todoist', label: '', state: 'needs', help: 'todoist', checked_at: null,
      message: 'Connected, with no list linked yet.', fix: 'Link a list under Settings, Calendars & weather.',
      message_id: 'admin.status.connection.noList', fix_id: 'admin.status.connection.linkList',
    };
    const before = api.serviceHealth;
    api.serviceHealth = async () => ({ connections: [item] });
    try {
      await setLocale('de');
      const view = render(<ServiceHealth state={{} as never} />);
      await view.findByText(/noch keine Liste verknüpft/);
      expect(document.body.textContent).toContain('Verknüpfe unter Einstellungen, Kalender & Wetter eine Liste.');
    } finally {
      api.serviceHealth = before;
    }
  });
});
