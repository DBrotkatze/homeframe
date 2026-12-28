import { Button, Input, Select } from '../ui/ad';
import type { RuleCondition } from '../../api';
import { EntityPicker } from '../EntityPicker';
import { t } from '../../../src/core/i18n.js';

/** One line while there is room: the fields, then the remove. */
const ROW =
  'grid items-end gap-xs grid-cols-[minmax(12rem,1fr)_auto_minmax(6rem,10rem)_auto] max-[720px]:grid-cols-1 [&_.hda-select]:w-auto';

/**
 * The optional "only when" gates — kept plain: an entity is, or is not, a
 * value; or the time is inside a window (a morning preset's "05:00 to 10:00").
 * Rows are keyed by their place in the whole list, so editing one never
 * edits a condition of the other kind.
 */
export function ConditionRows({
  conditions,
  onChange,
}: {
  conditions: RuleCondition[];
  onChange: (conditions: RuleCondition[]) => void;
}) {
  const update = (index: number, next: RuleCondition) =>
    onChange(conditions.map((c, i) => (i === index ? next : c)));
  const remove = (index: number) => onChange(conditions.filter((_, i) => i !== index));

  return (
    <div className="grid gap-xs">
      <span className="hda-field__label">{t('admin.ruleEditor.onlyWhen')}</span>
      {conditions.map((condition, index) => {
        if (condition.type === 'time_window') {
          return (
            <div className={ROW} key={index}>
              <Input
                type="time"
                aria-label={t('admin.ruleEditor.condition.from', { n: index + 1 })}
                value={condition.after ?? ''}
                onChange={(event) => update(index, { ...condition, after: event.target.value || null })}
              />
              <span className="hda-dim self-center">{t('admin.ruleEditor.condition.until.word')}</span>
              <Input
                type="time"
                aria-label={t('admin.ruleEditor.condition.until', { n: index + 1 })}
                value={condition.before ?? ''}
                onChange={(event) => update(index, { ...condition, before: event.target.value || null })}
              />
              <Button size="tiny" variant="quiet" aria-label={t('admin.ruleEditor.condition.removeLabel', { n: index + 1 })} onClick={() => remove(index)}>
                {t('admin.ruleEditor.condition.remove')}
              </Button>
            </div>
          );
        }
        if (condition.type !== 'entity_state') return null;
        const isNot = condition.state_not !== undefined && condition.state_not !== null;
        return (
          // A picker, a comparison, a value and a remove.
          <div className={ROW} key={index}>
            <EntityPicker
              label=""
              value={condition.entity_id ?? null}
              onChange={(entityId) => update(index, { ...condition, entity_id: entityId })}
            />
            <Select
              aria-label={t('admin.ruleEditor.condition.comparison', { n: index + 1 })}
              value={isNot ? 'is_not' : 'is'}
              onChange={(event) => {
                const value = condition.state ?? condition.state_not ?? '';
                update(
                  index,
                  event.target.value === 'is_not'
                    ? { ...condition, state: null, state_not: value }
                    : { ...condition, state: value, state_not: null },
                );
              }}
            >
              <option value="is">{t('admin.ruleEditor.condition.is')}</option>
              <option value="is_not">{t('admin.ruleEditor.condition.isNot')}</option>
            </Select>
            <Input
              type="text"
              mono
              aria-label={t('admin.ruleEditor.condition.value', { n: index + 1 })}
              placeholder="home"
              value={condition.state ?? condition.state_not ?? ''}
              onChange={(event) => {
                const value = event.target.value;
                update(
                  index,
                  isNot
                    ? { ...condition, state_not: value, state: null }
                    : { ...condition, state: value, state_not: null },
                );
              }}
            />
            <Button size="tiny" variant="quiet" aria-label={t('admin.ruleEditor.condition.removeLabel', { n: index + 1 })} onClick={() => remove(index)}>
              {t('admin.ruleEditor.condition.remove')}
            </Button>
          </div>
        );
      })}
      <div className="hda-row gap-xs">
        <Button
          size="sm"
          onClick={() =>
            onChange([...conditions, { type: 'entity_state', entity_id: null, state: '' }])
          }
        >
          {t('admin.ruleEditor.condition.add')}
        </Button>
        <Button
          size="sm"
          onClick={() =>
            onChange([...conditions, { type: 'time_window', after: '05:00', before: '10:00' }])
          }
        >
          {t('admin.ruleEditor.condition.addWindow')}
        </Button>
      </div>
    </div>
  );
}
