/** Admin API: energy on the screens (backend api/energy.py, #347). */

import { request } from './http';

/** The sensors that can be picked by hand (backend energy/settings.py ROLES). */
export const ENERGY_ROLES = [
  'house_power', 'grid_power', 'grid_export', 'solar_power', 'battery_level', 'price', 'car_charging', 'car_battery',
] as const;
export type EnergyRole = (typeof ENERGY_ROLES)[number];

/** As the server keeps them (backend energy/settings.py). */
export interface EnergySettings {
  /** Picked by hand, by role; a role left out is found on its own. */
  entities: Partial<Record<EnergyRole, string>>;
  /** Power is cheap at or under this price; null: judged from the tariff's own list. */
  cheap_below: number | null;
  /** Solar to spare, in watts, before "good time to run the dishwasher". */
  solar_spare_w: number;
  car_name: string;
}

/** A sensor read for a role, and whether it was picked or found. */
export interface EnergyFound {
  entity_id: string;
  source: 'picked' | 'found';
  name: string;
  state: string | null;
  unit: string;
}

/** What the screens may say now (backend energy/service.py `snapshot`). */
export interface EnergyNow {
  on: boolean;
  power?: { house?: number; grid?: number; export?: number; solar?: number; battery?: number };
  battery?: { percent: number };
  today?: { used_kwh: number; normal_kwh: number; hours: number; band: 'about' | 'more' | 'less'; percent: number; days: number };
  hint?: { kind: 'solar'; spare_w: number } | { kind: 'cheap'; price?: number; unit?: string };
  car?: { done: boolean; name?: string; battery?: number };
}

export interface EnergyOverview {
  on: boolean;
  settings: EnergySettings;
  energy_dashboard: { configured: boolean; solar: boolean; battery: boolean; power_sensors: string[]; error: string | null };
  found: Partial<Record<EnergyRole, EnergyFound>>;
  now: EnergyNow;
}

export const energyApi = {
  energy: () => request<EnergyOverview>('GET', '/api/energy'),
  saveEnergy: (settings: EnergySettings & { on?: boolean }) => request<EnergyOverview>('PUT', '/api/energy', settings),
};
