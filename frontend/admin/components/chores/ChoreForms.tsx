/**
 * The Chores page's forms (Chores.tsx): a chore, a routine, a reward. Each
 * opens under its table as a RowForm and saves on purpose — a half-typed
 * schedule never reaches the walls.
 */

import { useState } from 'react';

import type {
  Chore, ChoreMember, ChoreSuggestions, DueWindow, Pet, Reward, Routine, Schedule, ScheduleKind,
} from '../../api/chores';
import { blankTrigger, HouseFields, TriggerFields, triggerOk } from './HouseForms';
import { StepPictures } from './StepPictures';
import { Button, Check, Field, FIELD_FLOW, Input, RowForm, Segmented, Select, Textarea } from '../ui/ad';
import { formatLocale, t } from '../../../src/core/i18n.js';
import { formatTime, isolate } from '../../../src/core/format.js';
import { fromMinor, toMinor } from '../../../src/core/money.js';

/** Monday (0) to Sunday (6), short, in the admin's language: "Mon", "Mo", "الاثنين". */
export function dayName(day: number): string {
  // 1 January 2024 was a Monday.
  return new Date(2024, 0, 1 + day).toLocaleDateString(formatLocale(), { weekday: 'short' });
}

const DAYS = [0, 1, 2, 3, 4, 5, 6];

/** "Sat, Sun", as the language lists things. */
function dayList(days: number[]): string {
  const names = days.map(dayName);
  try {
    return new Intl.ListFormat(formatLocale(), { type: 'unit', style: 'short' }).format(names);
  } catch {
    return names.join(', ');
  }
}

/** "Every day", "Weekdays", "Sat, Sun", "Tue, every other week", "On 7 Nov". */
export function scheduleWords(schedule: Schedule): string {
  if (schedule.kind === 'daily') return t('admin.chores.schedule.daily');
  if (schedule.kind === 'weekdays') return t('admin.chores.schedule.weekdays');
  if (schedule.kind === 'weekly') return dayList(schedule.days) + everyWords(schedule.every ?? 1);
  if (!schedule.date) return t('admin.chores.schedule.once');
  const [y, m, d] = schedule.date.split('-').map(Number);
  return t('admin.chores.schedule.onDate', {
    date: new Date(y!, m! - 1, d!).toLocaleDateString(formatLocale(), { day: 'numeric', month: 'short' }),
  });
}

/**
 * A saved "18:00" as this house writes a time: "6:00 PM" on a 12-hour clock,
 * "18:00" on a 24-hour one (Design → Look's clock setting, else the
 * language's), so the chores read like every other time in the admin.
 */
export function clockWords(hhmm: string): string {
  const [hours, minutes] = hhmm.split(':').map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return hhmm;
  return formatTime(new Date(2000, 0, 1, hours!, minutes!)) || hhmm;
}

/** "by 6:00 PM", "3:00 PM–6:00 PM", "" — the due window in a table cell. */
export function windowWords(window: DueWindow): string {
  if (window.start && window.end) return t('admin.chores.window.between', { start: clockWords(window.start), end: clockWords(window.end) });
  if (window.end) return t('admin.chores.window.by', { time: clockWords(window.end) });
  if (window.start) return t('admin.chores.window.from', { time: clockWords(window.start) });
  return '';
}

/** ", every other week", ", every 3 weeks", or nothing for every week. */
function everyWords(every: number): string {
  if (every <= 1) return '';
  return t('admin.chores.repeats.suffix', { count: every });
}

const EVERY = [1, 2, 3, 4];

/** Today as YYYY-MM-DD in the browser's own time zone. */
function today(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const KINDS: ScheduleKind[] = ['daily', 'weekdays', 'weekly', 'once'];

function ScheduleFields({ value, onChange }: { value: Schedule; onChange: (next: Schedule) => void }) {
  const toggle = (day: number) => onChange({
    ...value, days: value.days.includes(day) ? value.days.filter((d) => d !== day) : [...value.days, day].sort(),
  });
  const kinds = KINDS.map((kind) => ({ value: kind, label: t(`admin.chores.kind.${kind}`) }));
  return (
    <>
      <Field label={t('admin.chores.schedule.label')} as="div">
        <Segmented label={t('admin.chores.schedule.label')} value={value.kind} options={kinds}
          onChange={(kind) => onChange(kind === 'weekly' ? { ...value, kind } : { ...value, kind, every: 1, starts: null })} />
      </Field>
      {value.kind === 'weekly' && (
        <Field label={t('admin.chores.schedule.days')} as="div" error={value.days.length ? undefined : t('admin.chores.schedule.days.missing')}>
          <div className="flex flex-wrap gap-sm">
            {DAYS.map((day) => (
              <Check key={day} label={dayName(day)} checked={value.days.includes(day)} onChange={() => toggle(day)} />
            ))}
          </div>
        </Field>
      )}
      {value.kind === 'weekly' && (
        <Field label={t('admin.chores.repeats.label')}>
          <Select value={String(value.every ?? 1)} onChange={(event) => {
            const every = Number(event.target.value);
            onChange({ ...value, every, starts: every > 1 ? (value.starts || today()) : null });
          }}>
            {EVERY.map((n) => (
              <option key={n} value={n}>{t('admin.chores.repeats.option', { count: n })}</option>
            ))}
          </Select>
        </Field>
      )}
      {value.kind === 'weekly' && (value.every ?? 1) > 1 && (
        <Field label={t('admin.chores.repeats.starts')} hint={t('admin.chores.repeats.starts.hint')}
          error={value.starts ? undefined : t('admin.chores.repeats.starts.missing')}>
          <Input type="date" value={value.starts ?? ''} onChange={(event) => onChange({ ...value, starts: event.target.value || null })} />
        </Field>
      )}
      {value.kind === 'once' && (
        <Field label={t('admin.chores.schedule.date')}>
          <Input type="date" value={value.date ?? ''} onChange={(event) => onChange({ ...value, date: event.target.value || null })} />
        </Field>
      )}
    </>
  );
}

function WindowFields({ value, onChange }: { value: DueWindow; onChange: (next: DueWindow) => void }) {
  const invalid = Boolean(value.start && value.end && value.start >= value.end);
  return (
    <>
      <Field label={t('admin.chores.window.start')} hint={t('admin.chores.window.start.hint')}>
        <Input type="time" value={value.start ?? ''} onChange={(event) => onChange({ ...value, start: event.target.value || null })} />
      </Field>
      <Field label={t('admin.chores.window.end')} hint={t('admin.chores.window.end.hint')} error={invalid ? t('admin.chores.window.invalid') : undefined}>
        <Input type="time" value={value.end ?? ''} onChange={(event) => onChange({ ...value, end: event.target.value || null })} />
      </Field>
    </>
  );
}

/** Where a person's id would be on a chore that is up for grabs (backend chores/model.py ANYONE). */
export const ANYONE = 'anyone';

function PersonSelect({ label, value, people, onChange, anyone = false, hint }: {
  label: string; value: string; people: ChoreMember[]; onChange: (id: string) => void; anyone?: boolean; hint?: string;
}) {
  return (
    <Field label={label} hint={hint}>
      <Select value={value} onChange={(event) => onChange(event.target.value)}>
        {!value && <option value="">{t('admin.chores.form.choose')}</option>}
        {people.map((p) => <option key={p.id} value={p.id}>{p.kid ? t('admin.chores.form.kid', { name: p.name }) : p.name}</option>)}
        {anyone && <option value={ANYONE}>{t('admin.chores.anyone.option')}</option>}
      </Select>
    </Field>
  );
}

function PointsField({ label, value, onChange, min = 0 }: { label: string; value: number; onChange: (n: number) => void; min?: number }) {
  return (
    <Field label={label}>
      <Input type="number" inputMode="numeric" min={min} max={100000} value={value}
        onChange={(event) => onChange(Math.max(min, Math.round(Number(event.target.value) || 0)))} />
    </Field>
  );
}

function scheduleOk(s: Schedule): boolean {
  return (s.kind !== 'weekly' || s.days.length > 0) && (s.kind !== 'once' || Boolean(s.date))
    && ((s.every ?? 1) <= 1 || Boolean(s.starts));
}
function windowOk(w: DueWindow): boolean {
  return !(w.start && w.end && w.start >= w.end);
}

interface FormProps<T> {
  initial: T;
  people: ChoreMember[];
  isNew: boolean;
  saving: boolean;
  onSave: (item: T) => void;
  onCancel: () => void;
}

function Actions({ ok, saving, isNew, onSave, onCancel }: { ok: boolean; saving: boolean; isNew: boolean; onSave: () => void; onCancel: () => void }) {
  return (
    <div className="flex flex-wrap gap-xs">
      <Button variant="primary" disabled={!ok || saving} state={saving ? 'loading' : 'idle'} onClick={onSave}>
        {saving ? t('admin.chores.form.saving') : isNew ? t('admin.chores.form.add') : t('admin.chores.form.save')}
      </Button>
      <Button variant="quiet" onClick={onCancel}>{t('admin.chores.form.cancel')}</Button>
    </div>
  );
}

type MadeBy = 'calendar' | 'sensor';

export function ChoreForm({ initial, people, isNew, saving, onSave, onCancel, pets = [], suggestions = null, money = null }:
  FormProps<Chore> & { pets?: Pet[]; suggestions?: ChoreSuggestions | null;
    /** Allowance money (#346) is on: the currency "Pays" is in; null hides it. */
    money?: string | null }) {
  const [draft, setDraft] = useState(initial);
  const [paysText, setPaysText] = useState(money ? fromMinor(initial.pays ?? 0, money) : '');
  const pays = money ? toMinor(paysText || '0', money) : (initial.pays ?? 0);
  const paysOk = pays !== null && pays >= 0 && pays <= 1_000_000;
  // A sensor makes it (#145): then there is no schedule to get right, only the trigger.
  const trigger = draft.trigger ?? null;
  const ok = Boolean(draft.name.trim() && draft.assignee) && paysOk
    && (trigger ? triggerOk(trigger) : scheduleOk(draft.schedule) && windowOk(draft.window));
  const made: Array<{ value: MadeBy; label: string }> = [
    { value: 'calendar', label: t('admin.chores.house.made.calendar') },
    { value: 'sensor', label: t('admin.chores.house.made.sensor') },
  ];
  return (
    <RowForm reveal title={isNew ? t('admin.chores.form.chore.new') : t('admin.chores.form.chore.edit', { name: isolate(initial.name) })}
      hint={t('admin.chores.form.chore.hint')}>
      <div className={FIELD_FLOW}>
        <Field label={t('admin.chores.form.chore.name')}><Input value={draft.name} placeholder={t('admin.chores.form.chore.placeholder')} maxLength={60} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
        <PersonSelect label={t('admin.chores.form.for')} value={draft.assignee} people={people} anyone
          hint={draft.assignee === ANYONE ? t('admin.chores.anyone.hint') : undefined}
          onChange={(assignee) => setDraft(assignee === ANYONE
            ? { ...draft, assignee, rotation: [], skip_away: false } : { ...draft, assignee })} />
        <PointsField label={t('admin.chores.form.points')} value={draft.points} onChange={(points) => setDraft({ ...draft, points })} />
        {money && (
          <Field label={t('admin.chores.pays', { currency: money })} hint={t('admin.chores.pays.hint')}
            error={paysOk ? undefined : t('admin.chores.wallet.money.bad')}>
            <Input inputMode="decimal" value={paysText} onChange={(event) => setPaysText(event.target.value)} />
          </Field>
        )}
      </div>
      <div className={FIELD_FLOW}>
        <Field label={t('admin.chores.house.made.label')} as="div" hint={t('admin.chores.house.made.hint')}>
          <Segmented label={t('admin.chores.house.made.label')} value={trigger ? 'sensor' : 'calendar'} options={made}
            onChange={(next) => setDraft({ ...draft, trigger: next === 'sensor' ? (trigger ?? blankTrigger) : null })} />
        </Field>
      </div>
      <div className={FIELD_FLOW}>
        {trigger ? (
          <TriggerFields value={trigger} suggestions={suggestions} onChange={(next) => setDraft({ ...draft, trigger: next })} />
        ) : (
          <>
            <ScheduleFields value={draft.schedule} onChange={(schedule) => setDraft({ ...draft, schedule })} />
            <WindowFields value={draft.window} onChange={(window) => setDraft({ ...draft, window })} />
          </>
        )}
      </div>
      <div className={FIELD_FLOW}>
        <HouseFields value={draft} people={people} pets={pets} onChange={setDraft} />
      </div>
      <Actions ok={ok} saving={saving} isNew={isNew} onSave={() => onSave({ ...draft, name: draft.name.trim(), ...(money ? { pays: pays ?? 0 } : {}) })} onCancel={onCancel} />
    </RowForm>
  );
}

export function RoutineForm({ initial, people, isNew, saving, onSave, onCancel }: FormProps<Routine>) {
  const [draft, setDraft] = useState(initial);
  const [stepsText, setStepsText] = useState(initial.steps.join('\n'));
  const steps = stepsText.split('\n').map((s) => s.trim()).filter(Boolean);
  // A step's picture, by its words: a step moved in the list keeps its own.
  const [pictures, setPictures] = useState<Record<string, string>>(
    () => Object.fromEntries(initial.steps.map((step, index) => [step, initial.pictures?.[index] ?? ''])),
  );
  const ok = Boolean(draft.name.trim() && draft.person) && steps.length > 0 && steps.length <= 20
    && steps.every((s) => s.length <= 60) && scheduleOk(draft.schedule) && windowOk(draft.window);
  const homework = draft.kind === 'homework';
  return (
    <RowForm reveal
      title={homework ? (isNew ? t('admin.chores.homework.new') : t('admin.chores.homework.edit', { name: initial.name })) : isNew ? t('admin.chores.form.routine.new') : t('admin.chores.form.routine.edit', { name: isolate(initial.name) })}
      hint={homework ? t('admin.chores.homework.hint') : t('admin.chores.form.routine.hint')}
    >
      <div className={FIELD_FLOW}>
        <Field label={homework ? t('admin.chores.homework.name') : t('admin.chores.form.routine.name')}><Input value={draft.name} placeholder={homework ? undefined : t('admin.chores.form.routine.placeholder')} maxLength={60} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
        <PersonSelect label={t('admin.chores.form.for')} value={draft.person} people={people} onChange={(person) => setDraft({ ...draft, person })} />
        <PointsField label={t('admin.chores.form.routine.points')} value={draft.points} onChange={(points) => setDraft({ ...draft, points })} />
      </div>
      <Field label={homework ? t('admin.chores.homework.subjects') : t('admin.chores.form.routine.steps')} hint={homework ? t('admin.chores.homework.subjectsHint') : t('admin.chores.form.routine.steps.hint')}>
        <Textarea rows={5} value={stepsText} placeholder={homework ? undefined : t('admin.chores.form.routine.steps.placeholder')} onChange={(e) => setStepsText(e.target.value)} />
      </Field>
      {homework ? (
        <Field as="div" label={t('admin.chores.homework.checkLabel')} hint={t('admin.chores.homework.checkHint')}>
          <Check label={t('admin.chores.homework.checkOn')} checked={Boolean(draft.check)} onChange={(e) => setDraft({ ...draft, check: e.target.checked })} />
        </Field>
      ) : null}
      {steps.length ? <StepPictures steps={steps} pictures={pictures} onChange={setPictures} /> : null}
      <Field as="div" label={t('admin.chores.routine.oneAtATime')} hint={t('admin.chores.routine.oneAtATimeHint')}>
        <Check label={t('admin.chores.routine.oneAtATimeOn')} checked={Boolean(draft.one_at_a_time)} onChange={(e) => setDraft({ ...draft, one_at_a_time: e.target.checked })} />
      </Field>
      <div className={FIELD_FLOW}>
        <ScheduleFields value={draft.schedule} onChange={(schedule) => setDraft({ ...draft, schedule })} />
        <WindowFields value={draft.window} onChange={(window) => setDraft({ ...draft, window })} />
      </div>
      <Actions ok={ok} saving={saving} isNew={isNew} onSave={() => onSave({ ...draft, name: draft.name.trim(), steps, pictures: steps.map((step) => pictures[step] ?? '') })} onCancel={onCancel} />
    </RowForm>
  );
}

/** The kinds of time a reward can add (backend allowance/model.py KINDS that are counted). */
const GRANT_KINDS = ['tv', 'console', 'internet'] as const;

export function RewardForm({ initial, people, isNew, saving, onSave, onCancel }: FormProps<Reward>) {
  const [draft, setDraft] = useState(initial);
  const [grantKind, setGrantKind] = useState<string>(initial.grants?.kind ?? 'tv');
  const ok = Boolean(draft.name.trim()) && draft.cost >= 1;
  const toggle = (id: string) => setDraft({
    ...draft, people: draft.people.includes(id) ? draft.people.filter((p) => p !== id) : [...draft.people, id],
  });
  return (
    <RowForm reveal title={isNew ? t('admin.chores.form.reward.new') : t('admin.chores.form.reward.edit', { name: isolate(initial.name) })}
      hint={t('admin.chores.form.reward.hint')}>
      <div className={FIELD_FLOW}>
        <Field label={t('admin.chores.form.reward.name')}><Input value={draft.name} placeholder={t('admin.chores.form.reward.placeholder')} maxLength={60} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
        <PointsField label={t('admin.chores.form.reward.cost')} min={1} value={draft.cost} onChange={(cost) => setDraft({ ...draft, cost })} />
      </div>
      <div className={FIELD_FLOW}>
        <Field label={t('admin.chores.reward.grants')} hint={t('admin.chores.reward.grants.hint')}>
          <Input type="number" inputMode="numeric" min={0} max={600} value={draft.grants?.minutes ?? 0}
            onChange={(e) => {
              const minutes = Math.max(0, Math.min(600, Math.round(Number(e.target.value) || 0)));
              setDraft({ ...draft, grants: minutes ? { kind: grantKind, minutes } : null });
            }} />
        </Field>
        <Field label={t('admin.chores.reward.grants.kind')}>
          <Select value={grantKind} onChange={(e) => {
            const kind = e.target.value;
            setGrantKind(kind);
            if (draft.grants) setDraft({ ...draft, grants: { ...draft.grants, kind } });
          }}>
            {GRANT_KINDS.map((kind) => <option key={kind} value={kind}>{t(`admin.chores.reward.kind.${kind}`)}</option>)}
          </Select>
        </Field>
      </div>
      <Field label={t('admin.chores.form.reward.people')} as="div" hint={t('admin.chores.form.reward.people.hint')}>
        <div className="flex flex-wrap gap-sm">
          {people.map((p) => <Check key={p.id} label={p.name} checked={draft.people.includes(p.id)} onChange={() => toggle(p.id)} />)}
        </div>
      </Field>
      <Actions ok={ok} saving={saving} isNew={isNew} onSave={() => onSave({ ...draft, name: draft.name.trim() })} onCancel={onCancel} />
    </RowForm>
  );
}
