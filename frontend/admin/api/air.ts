/** Admin API: air quality, pollen and UV on the screens (backend api/air.py, #350). */

import { request } from './http';

export type AirRole = 'outdoor' | 'indoor' | 'off';
export type AirMeasure = 'aqi' | 'pm25' | 'co2' | 'pollen' | 'uv' | 'humidity';

/** As the server keeps them (backend air/settings.py). */
export interface AirSettings {
  outdoor_from: number;
  indoor_from: number;
  pollen_from: 'moderate' | 'high' | 'very_high';
  uv_from: number;
  co2_from: number;
  /** A room's humidity as a nudge (#371): dry under `dry_from` %, damp from `damp_from` %. */
  humidity: boolean;
  dry_from: number;
  damp_from: number;
  brief: boolean;
  alert: boolean;
  alert_from: number;
  /** Sensors placed by hand, by entity id; the rest are as found. */
  sensors: Record<string, AirRole>;
}

/** One sensor Homeframe reads, with its reading now when it has one. */
export interface AirSensor {
  entity_id: string;
  measure: AirMeasure;
  outdoor: boolean;
  name: string;
  room: string;
  /** Today's peak (OpenUV's max UV index): said in the morning brief only. */
  peak: boolean;
  /** The weather entity's UV index. */
  weather: boolean;
  value?: number;
  aqi?: number;
  band?: string;
  pollen?: string;
}

/** A line the screens say now (backend air/levels.py `notices`). */
export interface AirNotice {
  kind: 'outdoor' | 'indoor' | 'stuffy' | 'damp' | 'dry' | 'pollen' | 'uv';
  band?: string;
  aqi?: number;
  uv?: number;
  ppm?: number;
  humidity?: number;
  pollen?: string;
  room?: string;
}

export interface AirOverview {
  on: boolean;
  settings: AirSettings;
  sensors: AirSensor[];
  notices: AirNotice[];
}

export const airApi = {
  air: () => request<AirOverview>('GET', '/api/air'),
  saveAir: (settings: AirSettings & { on?: boolean }) => request<AirOverview>('PUT', '/api/air', settings),
};
