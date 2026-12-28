import { useEffect, useState } from 'react';

import { api } from '../../api';
import { t } from '../../../src/core/i18n.js';
import type { MealSettings } from '../../api/connections';
import { StatusLine, useAction } from '../action';
import { Button, Field, Input, Segmented, Select } from '../ui/ad';
import { ActionRow } from './shared';

// --- Mealie: where the meal plan's shopping goes ---------------------------

/**
 * The meal plan's "Add to shopping list" button (the window's Meals sheet)
 * sends the week's ingredients to one list. Home Assistant's to-do list by
 * default — the board's Shopping list, so the wall and the phone show what the
 * meal plan added — or one of Mealie's own lists, for a house that shops from
 * Mealie's app.
 */
export function MealPlanShopping() {
  const [settings, setSettings] = useState<MealSettings>({
    target: 'home_assistant',
    entity: '',
    list_id: '',
    cook_stale_hours: 12,
  });
  const [lists, setLists] = useState<Array<{ id: string; name: string }> | null>(null);
  const { status, run, busy } = useAction();

  useEffect(() => {
    api.getMealSettings().then(setSettings).catch(() => undefined);
  }, []);

  // Mealie's lists are only asked for once somebody picks Mealie: a house on
  // Home Assistant's list never needs the call.
  useEffect(() => {
    if (settings.target !== 'mealie' || lists !== null) return;
    api
      .mealieShoppingLists()
      .then((body) => setLists(body.lists))
      .catch(() => setLists([]));
  }, [settings.target, lists]);

  // Left empty, the hours keep what is stored (the server's default is 12).
  const hours = settings.cook_stale_hours;
  const save = () =>
    run(t('admin.connections.form.saving'), async () => {
      setSettings(
        await api.saveMealSettings({
          ...settings,
          cook_stale_hours: hours === undefined || !Number.isFinite(hours) ? undefined : Math.min(168, Math.max(1, Math.round(hours))),
        }),
      );
      return t('admin.connections.form.saved');
    });

  return (
    <div className="hda-fields" aria-label={t('admin.mealPlan.label')}>
      <Field label={t('admin.mealPlan.label')} hint={t('admin.mealPlan.hint')}>
        <Segmented
          label={t('admin.mealPlan.kind')}
          value={settings.target}
          options={[
            { value: 'home_assistant', label: t('admin.mealPlan.kind.ha') },
            { value: 'mealie', label: t('admin.mealPlan.kind.mealie') },
          ]}
          onChange={(target) => setSettings({ ...settings, target })}
        />
      </Field>
      {settings.target === 'home_assistant' ? (
        <Field label={t('admin.mealPlan.todo')} hint={t('admin.mealPlan.todoHint')}>
          <Input
            mono
            value={settings.entity}
            placeholder="todo.shopping_list"
            autoComplete="off"
            onChange={(event) => setSettings({ ...settings, entity: event.target.value })}
          />
        </Field>
      ) : (
        <Field label={t('admin.mealPlan.list')} hint={lists && !lists.length ? t('admin.mealPlan.noLists') : t('admin.mealPlan.firstHint')}>
          <Select value={settings.list_id} onChange={(event) => setSettings({ ...settings, list_id: event.target.value })}>
            <option value="">{t('admin.mealPlan.first')}</option>
            {(lists ?? []).map((list) => (
              <option key={list.id} value={list.id}>{list.name}</option>
            ))}
          </Select>
        </Field>
      )}
      <Field
        label={t('admin.mealPlan.fresh')}
        hint={t('admin.mealPlan.freshHint')}
      >
        <Input
          type="number"
          min={1}
          max={168}
          value={settings.cook_stale_hours ?? ''}
          onChange={(event) =>
            setSettings({
              ...settings,
              cook_stale_hours: event.target.value === '' ? undefined : Number(event.target.value),
            })
          }
        />
      </Field>
      <ActionRow>
        <Button disabled={busy} onClick={save}>{t('admin.mealPlan.save')}</Button>
      </ActionRow>
      <StatusLine status={status} />
    </div>
  );
}
