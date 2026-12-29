/**
 * Household → Chores → Chores made by sensors (#352, backend api/chores.py `/sensors`).
 *
 * The switch (the `sensor_chores` feature, off until it is ticked here, a
 * rule is added, or it is turned on under Features), the presets found among
 * the house's own Home Assistant entities (a plant's moisture, a litter box,
 * a filter's life, the dishwasher), each one tap away from a filled-in rule,
 * the rules with what their sensor says now, and the rule editor for anything
 * else: an entity (or one of its attributes), below, above, equals or a
 * state, and the chore it makes: its name, who, points and by when.
 *
 * A rule's chore clears itself when the sensor is back to normal; the hold
 * and the margin keep a sensor that wobbles from making it again and again.
 * Hidden in a house without Home Assistant: every rule reads from it.
 */

import { useCallback, useEffect, useState } from 'react';

import {
  choresApi, type Chore, type ChoreMember, type RuleOp, type SensorChore, type SensorChores as SensorChoresView,
  type SensorPreset, type SensorRule,
} from '../../api/chores';
import type { ApiError } from '../../api';
import { useAction } from '../action';
import { EntityPicker } from '../EntityPicker';
import { HouseFields } from './HouseForms';
import { featureById, hiddenStandalone, refreshFeatures, useFeatures } from '../features/useFeatures';
import { HelpLink } from '../help/HelpSheet';
import { Section } from '../Shell';
import { Button, Check, Chip, Field, FIELD_FLOW, Input, Note, RowForm, Select, Status, Table } from '../ui/ad';
import { confirmDialog } from '../ui/confirm';
import { isolate } from '../../../src/core/format.js';
import { formatLocale, t } from '../../../src/core/i18n.js';

const ANYONE = 'anyone';
const OPS: RuleOp[] = ['below', 'above', 'equals', 'state'];
/** Where a rule can read (a sensor, a helper, an appliance's status). */
const RULE_DOMAINS = ['sensor', 'binary_sensor', 'input_number', 'number', 'input_select', 'select', 'input_boolean', 'counter'];
const HOLD_MINUTES = [0, 2, 5, 10, 30, 60, 240];
const DUE_MINUTES = [30, 60, 120, 240, 720, 1440];

function number(value: number | null | undefined): string {
  return new Intl.NumberFormat(formatLocale(), { maximumFractionDigits: 2 }).format(value ?? 0);
}

/** "clean, done" → ['clean', 'done']. */
function statesFrom(text: string): string[] {
  return [...new Set(text.split(',').map((state) => state.trim().toLowerCase()).filter(Boolean))].slice(0, 6);
}

/**
 * The chore a preset suggests, in the admin's language: said by a template
 * round the house's own names (the plant's device, else its room), never by
 * cutting English words out of a sensor's name, so it reads right in any language.
 */
export function presetChore(preset: SensorPreset): string {
  if (preset.kind === 'plant') {
    const plant = preset.device?.trim();
    if (plant) return t('admin.sensorChores.preset.plant.chore', { plant: isolate(plant) });
    const area = preset.area?.trim();
    if (area) return t('admin.sensorChores.preset.plant.choreIn', { area: isolate(area) });
    return t('admin.sensorChores.preset.plant.choreAny');
  }
  return t(`admin.sensorChores.preset.${preset.kind}.chore`);
}

/** "Fern moisture is below 20 %": a rule's "when", in its table cell. */
export function ruleWords(rule: SensorRule, entity: string, unit?: string | null): string {
  const what = rule.attribute
    ? t('admin.sensorChores.words.attribute', { entity: isolate(entity), attribute: rule.attribute })
    : isolate(entity);
  if (rule.op === 'state') return t('admin.sensorChores.words.state', { entity: what, states: (rule.states ?? []).join(', ') });
  const value = `${number(rule.value)}${unit ? ` ${unit}` : ''}`;
  return t(`admin.sensorChores.words.${rule.op}`, { entity: what, value });
}

/** What the sensor says now, and what that means. */
function NowChip({ row, on }: { row: SensorChore; on: boolean }) {
  if (!on) return <Chip>{t('admin.sensorChores.now.off')}</Chip>;
  if (row.open) return <Chip tone="warn">{t('admin.sensorChores.now.open')}</Chip>;
  if (row.needs === null || row.needs === undefined) return <Chip>{t('admin.sensorChores.now.noReading')}</Chip>;
  return row.needs ? <Chip tone="accent">{t('admin.sensorChores.now.needs')}</Chip> : <Chip tone="ok">{t('admin.sensorChores.now.normal')}</Chip>;
}

function readingWords(row: SensorChore): string | null {
  if (row.value === null || row.value === undefined) return null;
  const value = typeof row.value === 'number' ? `${number(row.value)}${row.unit ? ` ${row.unit}` : ''}` : row.value;
  return t('admin.sensorChores.now.reading', { value });
}

function ruleOk(rule: SensorRule): boolean {
  if (!rule.entity_id) return false;
  if (rule.op === 'state') return (rule.states ?? []).length > 0;
  return rule.value !== null && rule.value !== undefined && Number.isFinite(rule.value);
}

const blankRule: SensorRule = { entity_id: '', op: 'below', value: null, states: [], margin: 0, hold_minutes: 10, due_minutes: 240, preset: 'custom' };

function blankChore(people: ChoreMember[]): Chore {
  return {
    id: 'new', name: '', assignee: people.find((p) => p.kid)?.id ?? people[0]?.id ?? ANYONE,
    schedule: { kind: 'daily', days: [], date: null }, window: { start: null, end: null },
    points: 1, active: true, sensor_rule: blankRule,
  };
}

export function SensorRuleForm({ initial, isNew, people, saving, onSave, onCancel }: {
  initial: Chore; isNew: boolean; people: ChoreMember[]; saving: boolean;
  onSave: (chore: Chore) => void; onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const rule = draft.sensor_rule ?? blankRule;
  // What is typed, kept as typed: the list is made from it on every keystroke.
  const [statesText, setStatesText] = useState((rule.states ?? []).join(', '));
  const [valueText, setValueText] = useState(rule.value === null || rule.value === undefined ? '' : String(rule.value));
  const setRule = (next: Partial<SensorRule>) => setDraft({ ...draft, sensor_rule: { ...rule, ...next } });
  const ok = Boolean(draft.name.trim() && draft.assignee) && ruleOk(rule);
  const numeric = rule.op !== 'state';
  return (
    <RowForm reveal title={isNew ? t('admin.sensorChores.form.new') : t('admin.sensorChores.form.edit', { name: isolate(initial.name) })}
      hint={t('admin.sensorChores.form.hint')}>
      <div className={FIELD_FLOW}>
        <EntityPicker label={t('admin.sensorChores.form.entity')} value={rule.entity_id || null} domains={RULE_DOMAINS}
          onChange={(entityId) => setRule({ entity_id: entityId ?? '' })} />
        <Field label={t('admin.sensorChores.form.attribute')} hint={t('admin.sensorChores.form.attribute.hint')}>
          <Input value={rule.attribute ?? ''} maxLength={64} mono
            onChange={(event) => setRule({ attribute: event.target.value.trim().toLowerCase() || null })} />
        </Field>
      </div>
      <div className={FIELD_FLOW}>
        <Field label={t('admin.sensorChores.form.op')}>
          <Select value={rule.op} onChange={(event) => setRule({ op: event.target.value as RuleOp })}>
            {OPS.map((op) => <option key={op} value={op}>{t(`admin.sensorChores.op.${op}`)}</option>)}
          </Select>
        </Field>
        {numeric ? (
          <Field label={t('admin.sensorChores.form.value')}
            error={rule.entity_id && valueText.trim() === '' ? t('admin.sensorChores.form.value.missing') : undefined}>
            <Input type="number" inputMode="decimal" value={valueText} onChange={(event) => {
              setValueText(event.target.value);
              const next = event.target.value.trim() === '' ? null : Number(event.target.value);
              setRule({ value: next !== null && Number.isFinite(next) ? next : null });
            }} />
          </Field>
        ) : (
          <Field label={t('admin.sensorChores.form.states')} hint={t('admin.sensorChores.form.states.hint')}
            error={rule.entity_id && !(rule.states ?? []).length ? t('admin.sensorChores.form.states.missing') : undefined}>
            <Input value={statesText} placeholder="clean" maxLength={120} onChange={(event) => {
              setStatesText(event.target.value);
              setRule({ states: statesFrom(event.target.value) });
            }} />
          </Field>
        )}
        {(rule.op === 'below' || rule.op === 'above') && (
          <Field label={t('admin.sensorChores.form.margin')} hint={t('admin.sensorChores.form.margin.hint')}>
            <Input type="number" inputMode="decimal" min={0} value={rule.margin ?? 0}
              onChange={(event) => setRule({ margin: Math.max(0, Number(event.target.value) || 0) })} />
          </Field>
        )}
        <Field label={t('admin.sensorChores.form.hold')} hint={t('admin.sensorChores.form.hold.hint')}>
          <Select value={String(rule.hold_minutes)} onChange={(event) => setRule({ hold_minutes: Number(event.target.value) })}>
            {[...new Set([...HOLD_MINUTES, rule.hold_minutes])].sort((a, b) => a - b).map((minutes) => (
              <option key={minutes} value={minutes}>{t('admin.sensorChores.minutes', { minutes })}</option>
            ))}
          </Select>
        </Field>
      </div>
      <div className={FIELD_FLOW}>
        <Field label={t('admin.sensorChores.form.chore')}>
          <Input value={draft.name} maxLength={60} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
        </Field>
        <Field label={t('admin.sensorChores.form.who')} hint={draft.assignee === ANYONE ? t('admin.sensorChores.form.anyone.hint') : undefined}>
          <Select value={draft.assignee} onChange={(event) => setDraft({ ...draft, assignee: event.target.value, rotation: [] })}>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            <option value={ANYONE}>{t('admin.sensorChores.form.anyone')}</option>
          </Select>
        </Field>
        <Field label={t('admin.sensorChores.form.points')}>
          <Input type="number" inputMode="numeric" min={0} max={1000} value={draft.points}
            onChange={(event) => setDraft({ ...draft, points: Math.min(1000, Math.max(0, Math.round(Number(event.target.value) || 0))) })} />
        </Field>
        <Field label={t('admin.sensorChores.form.due')} hint={t('admin.sensorChores.form.due.hint')}>
          <Select value={String(rule.due_minutes)} onChange={(event) => setRule({ due_minutes: Number(event.target.value) })}>
            {[...new Set([...DUE_MINUTES, rule.due_minutes])].sort((a, b) => a - b).map((minutes) => (
              <option key={minutes} value={minutes}>{t('admin.sensorChores.minutes', { minutes })}</option>
            ))}
          </Select>
        </Field>
      </div>
      <div className={FIELD_FLOW}>
        {/* Takes turns, as any other chore can: the chore it makes is whoever's turn it is. */}
        <HouseFields value={draft} people={people} pets={[]} onChange={setDraft} />
      </div>
      <div className="flex flex-wrap gap-xs">
        <Button variant="primary" disabled={!ok || saving} state={saving ? 'loading' : 'idle'}
          onClick={() => onSave({ ...draft, name: draft.name.trim() })}>
          {saving ? t('admin.sensorChores.saving') : isNew ? t('admin.sensorChores.add') : t('admin.sensorChores.save')}
        </Button>
        <Button variant="quiet" onClick={onCancel}>{t('admin.sensorChores.cancel')}</Button>
      </div>
    </RowForm>
  );
}

export function SensorChores({ people, onChanged }: { people: ChoreMember[]; onChanged?: () => void }) {
  const catalog = useFeatures();
  const [view, setView] = useState<SensorChoresView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ chore: Chore; isNew: boolean } | null>(null);
  const action = useAction();

  const load = useCallback(async () => {
    try {
      setView(await choresApi.sensorChores());
      setError(null);
    } catch (cause) {
      setError((cause as ApiError).message);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const feature = featureById(catalog, 'sensor_chores');
  if (feature && hiddenStandalone(catalog, feature)) return null;
  const title = t('admin.sensorChores.title');
  if (error) return <Section id="chores-sensors" title={title}><Status status={{ tone: 'error', message: error }} /></Section>;
  if (!view) return null;

  const nameOf = (id: string) => (id === ANYONE ? t('admin.sensorChores.form.anyone') : people.find((p) => p.id === id)?.name ?? id);
  const whoWords = (chore: Chore) => ((chore.rotation?.length ?? 0) > 1
    ? t('admin.chores.house.rotation.words', { names: chore.rotation!.map((id) => isolate(nameOf(id))).join(', ') })
    : nameOf(chore.rotation?.[0] ?? chore.assignee));
  const switchTo = (on: boolean) => {
    void action.run(t('admin.sensorChores.saving'), async () => {
      setView(await choresApi.switchSensorChores(on));
      await refreshFeatures();
      onChanged?.();
      return on ? t('admin.sensorChores.switchedOn') : t('admin.sensorChores.switchedOff');
    });
  };
  const fromPreset = (preset: SensorPreset) => {
    setEditing({
      isNew: true,
      chore: { ...blankChore(people), name: presetChore(preset), points: preset.points, sensor_rule: { ...blankRule, ...preset.rule } },
    });
  };
  const save = (chore: Chore, isNew: boolean) => {
    void action.run(t('admin.sensorChores.saving'), async () => {
      const id = isNew ? (await choresApi.newChoreId(chore.name)).id : chore.id;
      await choresApi.saveSensorChore({ ...chore, id });
      setEditing(null);
      await load();
      await refreshFeatures();
      onChanged?.();
      return t('admin.sensorChores.saved', { name: isolate(chore.name) });
    });
  };
  const remove = async (chore: Chore) => {
    if (!(await confirmDialog({
      title: t('admin.sensorChores.delete.title', { name: isolate(chore.name) }),
      body: t('admin.sensorChores.delete.body'), action: t('admin.sensorChores.delete'),
    }))) return;
    void action.run(t('admin.sensorChores.saving'), async () => {
      await choresApi.deleteSensorChore(chore.id);
      await load();
      onChanged?.();
      return t('admin.sensorChores.deleted', { name: isolate(chore.name) });
    });
  };

  return (
    <Section id="chores-sensors" title={title}
      hint={<>{t('admin.sensorChores.hint')} <HelpLink article="sensor-chores">{t('admin.sensorChores.help')}</HelpLink></>}
      actions={<Button onClick={() => setEditing({ isNew: true, chore: blankChore(people) })}>{t('admin.sensorChores.addRule')}</Button>}>
      <Check label={t('admin.sensorChores.on')} checked={view.on} disabled={action.busy}
        onChange={(event) => switchTo(event.target.checked)} />
      {view.presets.length > 0 && (
        <Field label={t('admin.sensorChores.presets.title')} as="div" hint={t('admin.sensorChores.presets.hint')}>
          <ul className="m-0 grid list-none gap-sm p-0" aria-label={t('admin.sensorChores.presets.title')}>
            {view.presets.map((preset) => (
              <li key={preset.entity_id} className="flex flex-wrap items-center gap-sm">
                <div className="hda-grow">
                  <div dir="auto">{presetChore(preset)}</div>
                  <p className="hda-hint" dir="auto">
                    {[t(`admin.sensorChores.preset.${preset.kind}.label`), ruleWords({ ...blankRule, ...preset.rule }, preset.name, preset.unit)].join(' · ')}
                  </p>
                </div>
                <Button size="tiny" onClick={() => fromPreset(preset)}>{t('admin.sensorChores.presets.use')}</Button>
              </li>
            ))}
          </ul>
        </Field>
      )}
      {view.rules.length === 0 ? (
        <Note tone="accent"><p>{view.presets.length ? t('admin.sensorChores.empty') : t('admin.sensorChores.emptyNoPresets')}</p></Note>
      ) : (
        <Table>
          <thead>
            <tr>
              <th scope="col">{t('admin.sensorChores.col.chore')}</th>
              <th scope="col">{t('admin.sensorChores.col.when')}</th>
              <th scope="col">{t('admin.sensorChores.col.who')}</th>
              <th scope="col" className="hda-num">{t('admin.sensorChores.col.points')}</th>
              <th scope="col">{t('admin.sensorChores.col.now')}</th>
              <th scope="col"><span className="hda-sr-only">{t('admin.sensorChores.col.actions')}</span></th>
            </tr>
          </thead>
          <tbody>
            {view.rules.map((row) => {
              const rule = row.chore.sensor_rule!;
              const reading = readingWords(row);
              return (
                <tr key={row.chore.id}>
                  <td><span className="hda-table__name" dir="auto">{row.chore.name}</span>{!row.chore.active && <> <Chip>{t('admin.sensorChores.paused')}</Chip></>}</td>
                  <td dir="auto">{ruleWords(rule, row.entity_name, row.unit)}</td>
                  <td dir="auto">{whoWords(row.chore)}</td>
                  <td className="hda-num">{row.chore.points}</td>
                  <td><NowChip row={row} on={view.on} />{reading && <p className="hda-hint" dir="auto">{reading}</p>}</td>
                  <td>
                    <div className="hda-table__actions">
                      <Button size="tiny" onClick={() => setEditing({ isNew: false, chore: row.chore })}>{t('admin.sensorChores.edit')}</Button>
                      <Button size="tiny" variant="quiet" onClick={() => void remove(row.chore)}>{t('admin.sensorChores.delete')}</Button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
      {editing && (
        <SensorRuleForm key={`${editing.chore.id}:${editing.chore.sensor_rule?.entity_id ?? ''}`} initial={editing.chore} isNew={editing.isNew}
          people={people} saving={action.busy} onCancel={() => setEditing(null)}
          onSave={(chore) => save(chore, editing.isNew)} />
      )}
      <Status status={action.status} />
    </Section>
  );
}
