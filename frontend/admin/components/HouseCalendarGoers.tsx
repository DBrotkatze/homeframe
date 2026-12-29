/**
 * Shared calendars and who their events are for (#365), part of the house's
 * appearance (`calendar_goers`).
 *
 * Home Assistant's calendar events carry no attendees, so the leave-by
 * (backend leave/) goes by the names in an event's title and whose calendar it
 * is (People → a person → their calendars). A calendar the whole house shares
 * is nobody's own, so it gave nobody a leave-by. Here each shared calendar
 * says who it is for: everyone in People, the people chosen, or only the
 * people its titles name. A name in the title always says who.
 */

import { useEffect, useState } from 'react';

import { api } from '../api';
import type { PersonInfo } from '../api/household';
import type { Appearance, CalendarGoers } from '../types';
import { EntityPicker } from './EntityPicker';
import { Check, Field, FieldGroup, Note, Select } from './ui/ad';
import { Section } from './Shell';
import { formatList, t } from '../../src/core/i18n.js';

const WHO = ['everyone', 'people', 'title'] as const;

/** The people a calendar already belongs to under People, by name. */
export function ownersOf(calendar: string, people: PersonInfo[]): string[] {
  return people.filter((p) => (p.calendars ?? []).includes(calendar)).map((p) => p.name || p.entity_id);
}

export function HouseCalendarGoers({
  settings,
  patch,
}: {
  settings: Appearance;
  patch: (change: Partial<Appearance>) => void;
}) {
  const goers = settings.calendar_goers ?? {};
  const [people, setPeople] = useState<PersonInfo[]>([]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve()
      .then(() => api.listPeople())
      .then((body) => { if (!cancelled) setPeople((body?.people ?? []).filter((p) => p.entity_id?.startsWith('person.'))); })
      .catch(() => { if (!cancelled) setPeople([]); });
    return () => { cancelled = true; };
  }, []);

  const set = (calendar: string, next: CalendarGoers | null) => {
    const all = { ...goers };
    if (next) all[calendar] = next;
    else delete all[calendar];
    patch({ calendar_goers: all });
  };

  return (
    <Section id="shared-calendars" title={t('admin.calendarGoers.title')} hint={t('admin.calendarGoers.hint')}>
      {Object.entries(goers).map(([calendar, choice]) => {
        const owners = ownersOf(calendar, people);
        const chosen = choice.people ?? [];
        return (
          <div key={calendar} className="grid gap-xs border-t border-rule pt-md" data-calendar={calendar}>
            <div className="hda-row gap-sm">
              <span className="font-mono text-sm [overflow-wrap:anywhere]">{calendar}</span>
              <button
                type="button"
                className="hda-chip hda-chip--plain"
                aria-label={t('admin.calendarGoers.remove', { calendar })}
                onClick={() => set(calendar, null)}
              >
                {t('admin.calendarGoers.removeShort')}
              </button>
            </div>
            <Field label={t('admin.calendarGoers.who')}>
              <Select
                value={choice.who}
                onChange={(event) => set(calendar, { who: event.target.value as CalendarGoers['who'], people: chosen })}
              >
                {WHO.map((who) => (
                  <option key={who} value={who}>{t(`admin.calendarGoers.who.${who}`)}</option>
                ))}
              </Select>
            </Field>
            {choice.who === 'people' ? (
              <FieldGroup legend={t('admin.calendarGoers.people')}>
                {people.length ? people.map((person) => (
                  <Check
                    key={person.entity_id}
                    label={person.name || person.entity_id}
                    checked={chosen.includes(person.entity_id)}
                    onChange={(event) => set(calendar, {
                      who: 'people',
                      people: event.target.checked
                        ? [...chosen, person.entity_id]
                        : chosen.filter((id) => id !== person.entity_id),
                    })}
                  />
                )) : <p className="hda-empty">{t('admin.calendarGoers.noPeople')}</p>}
                {people.length > 0 && !chosen.length ? <Note tone="alert">{t('admin.calendarGoers.nobody')}</Note> : null}
              </FieldGroup>
            ) : null}
            {owners.length ? <Note>{t('admin.calendarGoers.owned', { names: formatList(owners) })}</Note> : null}
          </div>
        );
      })}
      <EntityPicker
        label={t('admin.calendarGoers.add')}
        domains={['calendar']}
        value={null}
        allowClear={false}
        onChange={(id) => {
          if (id && !goers[id]) set(id, { who: 'everyone', people: [] });
        }}
      />
    </Section>
  );
}
