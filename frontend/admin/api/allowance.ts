/**
 * Screen time (#344, backend api/allowance.py): each kid's daily minutes of a
 * kind ("tv" now; "console" and "internet" later), "chores first", and the
 * TV's own rules (which TVs ask "Who's watching?", each kid's apps), and the
 * consoles counted against console time (#341, backend consoles/).
 */

import { request } from './http';

export interface Allowance {
  person: string;
  kind: string;
  daily_minutes: number;
  /** Saturday's and Sunday's, when they differ; null: the same as every day. */
  weekend_minutes: number | null;
  chores_first: boolean;
  /** Bedtime (#367): "HH:MM", after which the kind is over for the day; null: none. */
  bedtime?: string | null;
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
  /** The kids who need their PIN to be picked on a TV (#364); never the PINs. Read only. */
  pins?: string[];
}

/** A console (#341): what says it is on, its room, its default player, and the end-of-time action. */
export interface Console {
  id: string;
  name: string;
  /** A media player, a switch, or a power sensor. */
  entity_id: string;
  /** For a power sensor: on at or above this many watts; null is 20. */
  watts: number | null;
  /** The room whose walls and TVs get the heads-up; '' only the phone. */
  room: string;
  /** Who plays it unless someone picks another on the chore chart; '' nobody. */
  player: string;
  /** limit (#367): the console's own parental controls' "Max screentime today" set to 0. */
  action: 'none' | 'turn_off' | 'script' | 'limit';
  action_entity: string;
  active: boolean;
  /** Where the game's name is read (#342): '' the console's own entity. */
  game_entity?: string;
}

/** A console now: whether it is on and who is playing it. */
export interface ConsoleNow {
  id: string;
  name: string;
  on: boolean;
  player: string;
  player_name: string;
}

export interface ConsoleSetup {
  consoles: Console[];
  now: ConsoleNow[];
}

export interface AllowanceSetup {
  allowances: Allowance[];
  warn_minutes: number;
  kinds: string[];
  people: { id: string; name: string; kid: boolean }[];
  today: Record<string, Record<string, AllowanceDay>>;
  tv: TvTime;
  consoles: ConsoleSetup;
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
  saveTv: (tv: TvTime) => request<TvTime>('PUT', '/api/allowance/tv', { tvs: tv.tvs, apps: tv.apps }),
  /** A kid's PIN for the TV's "Who's watching?" (#364), or none. */
  setKidPin: (person: string, pin: string) =>
    request<{ person: string; pin: boolean }>('PUT', `/api/allowance/tv/pins/${encodeURIComponent(person)}`, { pin }),
  removeKidPin: (person: string) =>
    request<{ person: string; pin: boolean }>('DELETE', `/api/allowance/tv/pins/${encodeURIComponent(person)}`),
  saveConsoles: (consoles: Console[]) => request<ConsoleSetup>('PUT', '/api/allowance/consoles', { consoles }),
};
