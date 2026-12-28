/**
 * Screen time (#344, backend api/allowance.py): each kid's daily minutes of a
 * kind ("tv" now; "console" and "internet" later), "chores first", and the
 * TV's own rules (which TVs ask "Who's watching?", each kid's apps).
 */

import { request } from './http';

export interface Allowance {
  person: string;
  kind: string;
  daily_minutes: number;
  /** Saturday's and Sunday's, when they differ; null: the same as every day. */
  weekend_minutes: number | null;
  chores_first: boolean;
  active: boolean;
}

/** A person's day of one kind, as it stands. */
export interface AllowanceDay {
  limited: boolean;
  allowed: number;
  used: number;
  left: number;
  open: boolean;
  gate_open: boolean;
  chores_left: number;
}

export interface KidApps {
  blocked: string[];
  free: string[];
}

export interface TvTime {
  tvs: string[];
  apps: Record<string, KidApps>;
}

export interface AllowanceSetup {
  allowances: Allowance[];
  warn_minutes: number;
  kinds: string[];
  people: { id: string; name: string; kid: boolean }[];
  today: Record<string, Record<string, AllowanceDay>>;
  tv: TvTime;
}

const rule = (person: string, kind: string) =>
  `/api/allowance/rules/${encodeURIComponent(person)}/${encodeURIComponent(kind)}`;

export const allowanceApi = {
  setup: () => request<AllowanceSetup>('GET', '/api/allowance'),
  saveRule: (item: Allowance) => request<Allowance>('PUT', rule(item.person, item.kind), item),
  deleteRule: (person: string, kind: string) => request<{ deleted: string }>('DELETE', rule(person, kind)),
  /** More minutes today (fewer, below zero), with a note. */
  adjust: (person: string, kind: string, minutes: number, note: string) =>
    request<AllowanceDay>('POST', `${rule(person, kind)}/adjust`, { minutes, note }),
  saveOptions: (warn_minutes: number) => request<{ warn_minutes: number }>('PUT', '/api/allowance/options', { warn_minutes }),
  saveTv: (tv: TvTime) => request<TvTime>('PUT', '/api/allowance/tv', tv),
};
