/**
 * A long list's search, filter and order (#359, lib/listTools.ts): one row
 * above the list, wrapping on a phone, with how many of the rows it shows.
 * Shown once the list is longer than `MANY` (the page decides); the words are
 * the admin's (list.json), the choices the page's own.
 */

import { Field, Input, Select } from './ad';
import { t } from '../../../src/core/i18n.js';

export interface ListChoice<T extends string> {
  value: T;
  label: string;
}

export function ListTools<F extends string, S extends string>({
  id,
  query,
  onQuery,
  placeholder,
  filters,
  filter,
  onFilter,
  sorts,
  sort,
  onSort,
  shown,
  total,
}: {
  /** The list's own id, for the fields' names ("screens", "rooms", "boards"). */
  id: string;
  query: string;
  onQuery: (query: string) => void;
  /** What can be typed: "Name, room or board". Words, never data. */
  placeholder: string;
  filters?: ListChoice<F>[];
  filter?: F;
  onFilter?: (filter: F) => void;
  sorts: ListChoice<S>[];
  sort: S;
  onSort: (sort: S) => void;
  /** How many rows the list shows now, and has in all. */
  shown: number;
  total: number;
}) {
  return (
    <div className="flex flex-wrap items-end gap-x-md gap-y-xs" data-list-tools={id} role="search" aria-label={t('admin.list.tools')}>
      <Field label={t('admin.list.find')} className="min-w-0 flex-[1_1_14rem]">
        <Input
          type="search"
          id={`${id}-find`}
          value={query}
          placeholder={placeholder}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Escape' && query) { event.stopPropagation(); onQuery(''); } }}
        />
      </Field>
      {filters && filter !== undefined && onFilter ? (
        <Field label={t('admin.list.show')} className="flex-[0_1_12rem]">
          <Select id={`${id}-show`} value={filter} onChange={(event) => onFilter(event.target.value as F)}>
            {filters.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
          </Select>
        </Field>
      ) : null}
      <Field label={t('admin.list.order')} className="flex-[0_1_12rem]">
        <Select id={`${id}-order`} value={sort} onChange={(event) => onSort(event.target.value as S)}>
          {sorts.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
        </Select>
      </Field>
      <p className="m-0 pb-xs text-sm text-ink-2 tabular-nums" role="status" data-list-count="">
        {shown === total ? t('admin.list.all', { count: total }) : t('admin.list.some', { shown, total })}
      </p>
    </div>
  );
}
