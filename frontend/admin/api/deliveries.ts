/**
 * Packages (#348, backend api/deliveries.py): the sensors found in Home
 * Assistant, the ones picked by hand or set aside, the alerts, and what the
 * screens show now.
 */

import { request } from './http';

export type PackageRole = 'coming' | 'delivered' | 'on_the_way' | 'porch';

export interface PackageSource {
  entity_id: string;
  role: PackageRole;
  name: string;
  /** mail_and_packages, seventeentrack, frigate, a camera's platform, or picked. */
  kind: string;
  camera: string;
}

export interface PickedSource {
  entity_id: string;
  role: 'coming' | 'delivered' | 'porch';
  name: string;
}

export interface PackageSettings {
  picked: PickedSource[];
  ignored: string[];
  alert_delivered: boolean;
  alert_porch: boolean;
  remind: boolean;
  remind_after_minutes: number;
  /** The alerts on each adult's phone too (#372); off until switched on. */
  phones: boolean;
}

export interface PackagesView {
  on: boolean;
  today?: number | null;
  delivered?: string[];
  delivered_count?: number;
  on_the_way?: number | null;
  porch?: { since: number | null; place: string; camera: string | null } | null;
  sources?: number;
}

export interface PackagesAdmin {
  on: boolean;
  sources: PackageSource[];
  ignored: PackageSource[];
  settings: PackageSettings;
  view: PackagesView;
}

export const deliveriesApi = {
  get: () => request<PackagesAdmin>('GET', '/api/deliveries/admin'),
  save: (patch: Partial<PackageSettings>) => request<PackagesAdmin>('PUT', '/api/deliveries/settings', patch),
};
