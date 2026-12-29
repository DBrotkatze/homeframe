/**
 * Chores, routines and rewards (backend api/chores.py), for the admin's
 * Chores page. Its own table beside the shared client, like `tvhub.ts`.
 */

import { request } from './http';

export type ScheduleKind = 'daily' | 'weekdays' | 'weekly' | 'once';

export interface Schedule {
  kind: ScheduleKind;
  /** 0 Monday … 6 Sunday, for `weekly`. */
  days: number[];
  /** YYYY-MM-DD, for `once`. */
  date: string | null;
  /** `weekly` only: 2 is every other week. Missing means every week. */
  every?: number;
  /** YYYY-MM-DD, a day in the first week an every-few-weeks schedule runs. */
  starts?: string | null;
}

export type RotateKind = 'done' | 'daily' | 'weekly';

/** Whose turn a chore that goes round is (#136). */
export interface Turn {
  person: string;
  next: string;
  next_name: string;
  /** A parent gave this turn to somebody else. */
  swapped?: boolean;
  /** Whose turn it would be: they are away, and keep their place. */
  away_name?: string;
}

export interface DueWindow {
  start: string | null;
  end: string | null;
}

/** A sensor makes the chore (#145): `entity_id` changing to one of `to`. */
export interface Trigger {
  entity_id: string;
  to: string[];
  /** How long whoever's turn it is has, in minutes. */
  due_minutes: number;
}

export type RuleOp = 'below' | 'above' | 'equals' | 'state';
export type RulePreset = 'plant' | 'litter' | 'filter' | 'dishwasher' | 'custom';

/**
 * A sensor rule makes the chore while something needs doing, and the chore
 * clears itself once the sensor is back to normal (#352, backend chores/model.py).
 */
export interface SensorRule {
  entity_id: string;
  /** Read this attribute instead of the state. */
  attribute?: string | null;
  op: RuleOp;
  /** The line, for below, above and equals. */
  value?: number | null;
  /** For a state rule: the states that mean it needs doing. */
  states?: string[];
  /** Back to normal only this far past the line. */
  margin?: number;
  /** How long it must say so, either way, before anything happens. */
  hold_minutes: number;
  due_minutes: number;
  preset?: RulePreset;
}

export interface Chore {
  id: string;
  name: string;
  assignee: string;
  /** Two or more people: it goes round them, moving on each time it is done. */
  rotation?: string[];
  /** When the turn moves on (#136). Missing means each time it is done. */
  rotate?: RotateKind;
  /** Pass over a person who is away; they keep their place in the order. */
  skip_away?: boolean;
  schedule: Schedule;
  window: DueWindow;
  trigger?: Trigger | null;
  /** Made by a sensor rule (#352): edited under Chores made by sensors. */
  sensor_rule?: SensorRule | null;
  /** The pet it is for, and whether doing it is a feeding. */
  pet?: string | null;
  feeds?: boolean;
  points: number;
  /** Money it pays whoever does it, when they have a wallet (#346): the currency's smallest unit. */
  pays?: number;
  active: boolean;
}

/** "When all of today's chores are done, turn on …" for one person. */
export interface Unlock {
  id: string;
  person: string;
  /** A `switch.*` or an `input_boolean.*`; the server refuses anything sensitive. */
  entity_id: string;
  off_at: string | null;
  active: boolean;
}

export type PetSpecies = 'dog' | 'cat' | 'bird' | 'fish' | 'rabbit' | 'other';

/** A pet: a People record with no person behind it (#157). */
export interface Pet {
  id: string;
  name: string;
  species: PetSpecies;
  /** Meal times ("HH:MM"): the fed mark starts again at each. None: it lasts the day. */
  meals?: string[];
  photo_url?: string | null;
}

export type PetInput = Pick<Pet, 'name' | 'species'> & { meals: string[] };

export interface TriggerSuggestion {
  entity_id: string;
  name: string;
  kind: 'dishwasher' | 'washer' | 'dryer' | 'litter' | 'trash';
  /** The states that mean "finished", as far as the server can tell. */
  states: string[];
  /** Every state the entity says it has, when it says. */
  options: string[];
  state: string | null;
}

export interface ChoreSuggestions {
  triggers: TriggerSuggestion[];
  unlockable: Array<{ entity_id: string; name: string }>;
}

/** A rule's chore as the admin's page shows it, with its sensor now. */
export interface SensorChore {
  chore: Chore;
  entity_name: string;
  /** What the rule reads now; null when the sensor says nothing. */
  value?: number | string | null;
  unit?: string | null;
  /** Whether that needs doing; null when there is nothing to read. */
  needs?: boolean | null;
  /** Since when it has said so. */
  since?: string | null;
  open?: boolean;
  due?: string | null;
}

/** A preset worth offering, found among the house's own entities. */
export interface SensorPreset {
  kind: Exclude<RulePreset, 'custom'>;
  entity_id: string;
  name: string;
  area: string;
  /** The device it is on, by the house's own name ("Fern"); '' when none. */
  device?: string;
  unit: string;
  rule: SensorRule;
  points: number;
  options?: string[];
  state?: string | null;
}

export interface SensorChores {
  on: boolean;
  rules: SensorChore[];
  presets: SensorPreset[];
}

export interface Routine {
  id: string;
  name: string;
  person: string;
  steps: string[];
  schedule: Schedule;
  window: DueWindow;
  points: number;
  active: boolean;
  /** A picture per step, by its place: '', 'icon:<name>' or 'photo:<library ref>' (#136). */
  pictures?: string[];
  /** The chart walks it one step at a time, with one big Done. */
  one_at_a_time?: boolean;
  /** Homework (#136): its steps are subjects. */
  kind?: 'routine' | 'homework';
  /** A grown-up checks it before it counts. */
  check?: boolean;
}

/** What a reward unlocks (#344): minutes more of an allowance kind today. */
export interface RewardGrant {
  kind: string;
  minutes: number;
}

export interface Reward {
  id: string;
  name: string;
  cost: number;
  /** Empty: anybody may spend on it. */
  people: string[];
  active: boolean;
  /** Spending on it adds time (#344); absent or null: a plain reward. */
  grants?: RewardGrant | null;
}

/** Days in a row with everything done (#136). */
export interface Streak {
  days: number;
  best: number;
  /** A parent gave today off. */
  day_off?: boolean;
  next?: { days: number; points: number };
  /** The streak that ended yesterday: a day off for yesterday puts it back. */
  restorable?: number;
}

/** Bonus points when a streak reaches `days` in a row. */
export interface StreakBonus {
  days: number;
  points: number;
}

export type SkipWhen = 'yesterday' | 'today' | 'tomorrow';

/** An allowance wallet for one person (#136). Amounts are in the currency's smallest unit. */
export interface Wallet {
  person: string;
  active: boolean;
  /** What one point is worth when traded for money; 0 is never. */
  point_value: number;
  /** The allowance that lands by itself; 0 is none. */
  allowance: number;
  every: 'weekly' | 'monthly';
  /** Weekly: 0 Monday … 6 Sunday. Monthly: the day of the month, 1 to 28. */
  day: number;
  /** It lands only if this share of what was due was done, in percent; 0 is always. */
  needs_share: number;
  /** A savings goal (#346): what for, and how much, in the smallest unit; 0 is none. */
  goal_name?: string;
  goal_amount?: number;
}

/** How a payout was handed over (#346). A record only. */
export type PayoutMethod = 'cash' | 'transfer';

export interface WalletEntry {
  id: string;
  at: string;
  day: string;
  person: string;
  amount: number;
  kind: 'earned' | 'allowance' | 'payout' | 'adjust' | 'chore';
  note: string;
  points: number | null;
  by: string;
  /** A payout's (#346); null before it. */
  method?: PayoutMethod | null;
  approved_by?: string | null;
}

export interface WalletLedger {
  /** ISO 4217: the house's choice, or what its language implies. */
  currency: string;
  /** What following the house's language would give (the picker's first choice). */
  house_currency?: string;
  owed: Record<string, number>;
  entries: WalletEntry[];
}

export interface ChoreMember {
  id: string;
  name: string;
  kid: boolean;
  /** A kid profile: a person with no Home Assistant entity. */
  local: boolean;
  photo_url: string | null;
  points: number;
  /** Its balance in Home Assistant: `sensor.homeframe_<person>_points`. */
  sensor: string;
  streak?: Streak;
  /** The days a parent marked them away, from today on (YYYY-MM-DD): their turns pass to the next person. */
  away?: string[];
}

export interface ChoreSetup {
  chores: Chore[];
  routines: Routine[];
  rewards: Reward[];
  unlocks?: Unlock[];
  pets?: Pet[];
  /** An away person's pressing chores are offered to people at home. */
  offer_away?: boolean;
  /** What each person is saving for (#136): their id to a reward's. */
  goals?: Record<string, string>;
  /** The chart offers "Choose a goal" to someone with none. */
  pick_goals?: boolean;
  /** Streaks show on the chart. Missing means they do. */
  streaks?: boolean;
  streak_bonuses?: StreakBonus[];
  /** Whose turn each chore that goes round is, by the chore's id. */
  turns?: Record<string, Turn>;
  wallets?: Wallet[];
  /** The wallets' currency when the house chose one; null follows its language. */
  currency?: string | null;
  /** A wall shows what the wallets hold. Off by default. */
  wallets_on_walls?: boolean;
  /** Allowance money (#346): whether it is on, and the currency amounts are in. */
  money?: { on: boolean; currency: string };
  people: ChoreMember[];
}

export interface LedgerEntry {
  id: string;
  at: string;
  day: string;
  person: string;
  points: number;
  kind: 'chore' | 'routine' | 'reward' | 'undo' | 'adjust';
  ref: string | null;
  label: string;
  by: string;
  approved_by: string | null;
}

/** One tick in a chore's history (#136): who did it, when, and whose turn it was if not theirs. */
export interface HistoryLine {
  id: string;
  chore: string;
  /** The chore's name when it was done. */
  name: string;
  day: string;
  at: string;
  person: string;
  /** Empty for somebody no longer in the household. */
  person_name: string;
  by: string;
  /** They stood in for this person, or had their turn by a swap or because they were away. */
  for?: string;
  for_name?: string;
  /** Why it was their turn and not `for`'s: they swapped, or `for` was away. Absent for a stand-in. */
  why?: 'swap' | 'away';
  /** #352: a sensor rule's chore that cleared itself: nobody's, and no points. */
  cleared?: 'sensor';
}

/** The chart's options; each is changed only when sent. */
export interface ChoreOptions {
  offer_away?: boolean;
  pick_goals?: boolean;
  streaks?: boolean;
  streak_bonuses?: StreakBonus[];
  wallets_on_walls?: boolean;
  /** "" goes back to the house's language. */
  currency?: string | null;
}

export type ChoreKind = 'chores' | 'routines' | 'rewards' | 'unlocks' | 'pets';

export const choresApi = {
  choreSetup: () => request<ChoreSetup>('GET', '/api/chores/setup'),
  saveChore: (item: Chore) => request<Chore>('PUT', `/api/chores/setup/chores/${item.id}`, item),
  saveRoutine: (item: Routine) => request<Routine>('PUT', `/api/chores/setup/routines/${item.id}`, item),
  saveReward: (item: Reward) => request<Reward>('PUT', `/api/chores/setup/rewards/${item.id}`, item),
  saveUnlock: (item: Unlock) => request<Unlock>('PUT', `/api/chores/setup/unlocks/${item.id}`, item),
  /** From the Chores page, which shows no meal times: sent without them, they are kept. */
  savePet: ({ id, name, species }: Pet) => request<Pet>('PUT', `/api/chores/setup/pets/${id}`, { id, name, species }),
  /** People → Pets (#157). */
  pets: () => request<{ pets: Pet[] }>('GET', '/api/people/pets'),
  addPet: (body: PetInput) => request<Pet>('POST', '/api/people/pets', body),
  changePet: (id: string, body: PetInput) => request<Pet>('PATCH', `/api/people/pets/${encodeURIComponent(id)}`, body),
  saveChoreOptions: (options: ChoreOptions) =>
    request<ChoreOptions>('PUT', '/api/chores/setup/options', options),
  /** The reward a person is saving for; null is no goal. */
  setGoal: (person: string, reward: string | null) =>
    request<unknown>('PUT', `/api/chores/goals/${encodeURIComponent(person)}`, { reward }),
  /** Chores made by sensors (#352): the switch, the rules with their sensors now, the presets. */
  sensorChores: () => request<SensorChores>('GET', '/api/chores/sensors'),
  switchSensorChores: (on: boolean) => request<SensorChores>('PUT', '/api/chores/sensors', { on }),
  saveSensorChore: (chore: Chore) => request<Chore>('PUT', `/api/chores/sensors/${encodeURIComponent(chore.id)}`, chore),
  deleteSensorChore: (id: string) => request<{ deleted: string }>('DELETE', `/api/chores/sensors/${encodeURIComponent(id)}`),
  /** Likely appliances for a chore's trigger, and what finishing chores may switch. */
  choreSuggestions: () => request<ChoreSuggestions>('GET', '/api/chores/suggestions'),
  deleteChoreItem: (kind: ChoreKind, id: string) =>
    request<{ deleted: string }>('DELETE', `/api/chores/setup/${kind}/${id}`),
  /** An unused id for a new item called `name`. */
  newChoreId: (name: string) => request<{ id: string }>('POST', '/api/chores/setup/new-id', { name }),
  /** A day off, so illness or travel does not break a streak; `on` false takes it back. */
  streakSkip: (person: string, when: SkipWhen, on = true) =>
    request<Streak>('POST', `/api/chores/streaks/${encodeURIComponent(person)}/skip`, { when, on }),
  setStreak: (person: string, days: number) =>
    request<Streak>('PUT', `/api/chores/streaks/${encodeURIComponent(person)}`, { days }),
  /** Give this turn to somebody else in the rotation; null puts the usual order back. */
  setTurn: (chore: string, person: string | null, trade = true) =>
    request<Turn>('PUT', `/api/chores/${encodeURIComponent(chore)}/turn`, { person, trade }),
  /** The days a person will be away, from today on: these and no others. */
  setAway: (person: string, days: string[]) =>
    request<{ person: string; days: string[] }>('PUT', `/api/chores/away/${encodeURIComponent(person)}`, { days }),
  saveWallet: (wallet: Wallet) =>
    request<Wallet>('PUT', `/api/chores/setup/wallets/${encodeURIComponent(wallet.person)}`, wallet),
  deleteWallet: (person: string) =>
    request<{ deleted: string }>('DELETE', `/api/chores/setup/wallets/${encodeURIComponent(person)}`),
  walletLedger: () => request<WalletLedger>('GET', '/api/chores/wallets/ledger', undefined, { limit: 50 }),
  /** The money was handed over: what was owed goes to nothing, with a record. */
  /** Money handed over: all that is owed, or `amount` of it (#346), in cash or by a transfer. */
  walletPayout: (person: string, note: string, amount: number | null = null, method: PayoutMethod = 'cash') =>
    request<WalletEntry>('POST', `/api/chores/wallets/${encodeURIComponent(person)}/payout`,
      { note, method, ...(amount ? { amount } : {}) }),
  walletAdjust: (person: string, amount: number, note: string) =>
    request<WalletEntry>('POST', `/api/chores/wallets/${encodeURIComponent(person)}/adjust`, { amount, note }),
  /** Trade points for money at the wallet's rate. */
  walletConvert: (person: string, points: number) =>
    request<WalletEntry>('POST', `/api/chores/wallets/${encodeURIComponent(person)}/convert`, { points }),
  ledger: (person?: string) =>
    request<{ entries: LedgerEntry[] }>('GET', '/api/chores/ledger', undefined, { person, limit: 50 }),
  /** Who did what when, newest first: one chore's, or one person's. */
  history: ({ chore, person }: { chore?: string; person?: string }) =>
    request<{ entries: HistoryLine[] }>('GET', '/api/chores/history', undefined, { chore, person, limit: 50 }),
  adjustPoints: (person: string, points: number, note: string) =>
    request<LedgerEntry>('POST', '/api/chores/adjust', { person, points, note }),
  addKidProfile: (name: string) =>
    request<{ id: string; name: string; kid: boolean }>('POST', '/api/chores/profiles', { name }),
};
