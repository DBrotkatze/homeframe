/** Settings → Calendars & weather → Air, pollen and UV (AirQuality.tsx; backend api/air.py, #350). */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api', () => {
  class MockApiError extends Error {
    constructor(message: string, readonly status: number) { super(message); }
  }
  return {
    ApiError: MockApiError,
    api: { air: vi.fn(), saveAir: vi.fn(), features: vi.fn() },
  };
});
// The picker's own search is its test's: here it picks one sensor.
vi.mock('./EntityPicker', () => ({
  EntityPicker: ({ onChange, label }: { onChange: (id: string) => void; label: string }) => (
    <button type="button" onClick={() => onChange('sensor.garage_pm25')}>{label}</button>
  ),
}));

import { api } from '../api';
import type { AirOverview } from '../api';
import { AirQuality } from './AirQuality';
import { _setFeatures } from './features/useFeatures';

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;

const overview = (over: Partial<AirOverview> = {}): AirOverview => ({
  on: true,
  settings: {
    outdoor_from: 101, indoor_from: 101, pollen_from: 'high', uv_from: 6, co2_from: 1000,
    humidity: true, dry_from: 30, damp_from: 60, brief: true, alert: false, alert_from: 151, sensors: {},
  },
  sensors: [
    { entity_id: 'sensor.airnow_aqi', measure: 'aqi', outdoor: true, name: 'AirNow AQI', room: '', peak: false, weather: false, value: 162, aqi: 162, band: 'unhealthy' },
    { entity_id: 'sensor.kitchen_pm25', measure: 'pm25', outdoor: false, name: 'Kitchen PM2.5', room: 'Kitchen', peak: false, weather: false },
    { entity_id: 'sensor.grass_pollen', measure: 'pollen', outdoor: true, name: 'Grass pollen', room: '', peak: false, weather: false, value: 4, band: 'high', pollen: 'grass' },
  ],
  notices: [{ kind: 'outdoor', band: 'unhealthy', aqi: 162 }, { kind: 'pollen', band: 'high', pollen: 'grass' }],
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocked.features!.mockResolvedValue({ features: [], mode: 'full' });
  _setFeatures(null);
});

describe('Air, pollen and UV', () => {
  it('lists the sensors with their readings and what the screens say now', async () => {
    mocked.air!.mockResolvedValue(overview());
    render(<AirQuality />);
    expect(await screen.findByText('Air quality · Outside · AQI 162, Unhealthy')).toBeTruthy();
    expect(screen.getByText(/PM2\.5 · .*Kitchen.* · No reading yet/)).toBeTruthy();
    expect(screen.getByText('Air outside: Unhealthy, AQI 162')).toBeTruthy();
    expect(screen.getByText('Grass pollen: High')).toBeTruthy();
  });

  it('places a sensor, adds one, moves a level, turns the alert on and saves', async () => {
    mocked.air!.mockResolvedValue(overview());
    mocked.saveAir!.mockResolvedValue(overview());
    render(<AirQuality />);
    await screen.findByText(/AirNow AQI/);
    fireEvent.change(screen.getByLabelText('Read it as', { selector: '#air-role-sensor\\.kitchen_pm25' }), { target: { value: 'outdoor' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add a sensor' }));
    fireEvent.change(screen.getByLabelText('As'), { target: { value: 'indoor' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    fireEvent.change(screen.getByLabelText('Air outside, from'), { target: { value: '51' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Alert when the air turns bad' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocked.saveAir).toHaveBeenCalledWith(expect.objectContaining({
      on: true, outdoor_from: 51, alert: true,
      sensors: { 'sensor.kitchen_pm25': 'outdoor', 'sensor.garage_pm25': 'indoor' },
    })));
  });

  it('says where to start when nothing is found, and turns it on from here', async () => {
    mocked.air!.mockResolvedValue(overview({ on: false, sensors: [], notices: [] }));
    mocked.saveAir!.mockResolvedValue(overview());
    render(<AirQuality />);
    expect(await screen.findByText(/No air quality, pollen or UV sensors found/)).toBeTruthy();
    expect(screen.queryByText('What the screens say now')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show air, pollen and UV on the screens' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocked.saveAir).toHaveBeenCalledWith(expect.objectContaining({ on: true })));
  });

  it('lists a room\'s humidity, says a damp or dry room, and moves its levels (#371)', async () => {
    const humid = overview({
      sensors: [{ entity_id: 'sensor.bath_humidity', measure: 'humidity', outdoor: false, name: 'Bathroom humidity', room: 'Bathroom', peak: false, weather: false, value: 68 }],
      notices: [{ kind: 'damp', humidity: 68, room: 'Bathroom' }, { kind: 'dry', humidity: 24 }],
    });
    mocked.air!.mockResolvedValue(humid);
    mocked.saveAir!.mockResolvedValue(humid);
    render(<AirQuality />);
    expect(await screen.findByText(/^Humidity · .*Bathroom.* · 68%$/)).toBeTruthy();
    expect(screen.getByText(/^Damp in .*Bathroom.*, 68%: open a window$/)).toBeTruthy();
    expect(screen.getByText('Dry air inside, 24%: run a humidifier')).toBeTruthy();
    // A humidity sensor is in its room or left out: never the air outside.
    const role = screen.getByLabelText('Read it as', { selector: '#air-role-sensor\\.bath_humidity' }) as HTMLSelectElement;
    expect([...role.options].map((o) => o.textContent)).toEqual(['As found', 'In its room', 'Leave it out']);
    // Each level's label holds its hint as well: found by its box, and its label read.
    const damp = document.getElementById('air-damp') as HTMLInputElement;
    expect(damp.closest('label')?.querySelector('.hda-field__label')?.textContent).toBe('Damp, from (%)');
    fireEvent.change(damp, { target: { value: '65' } });
    fireEvent.change(document.getElementById('air-dry')!, { target: { value: '99' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocked.saveAir).toHaveBeenCalledWith(expect.objectContaining({ damp_from: 65, dry_from: 45, humidity: true })));
    fireEvent.click(screen.getByRole('checkbox', { name: "Say when a room's air is too dry or too damp" }));
    expect(document.getElementById('air-damp')).toBeNull();
  });

  it('is not shown in a house without Home Assistant', async () => {
    mocked.air!.mockResolvedValue(overview());
    _setFeatures({ mode: 'standalone', features: [{ id: 'air_quality', standalone: 'no', enabled: false }] } as never);
    const { container } = render(<AirQuality />);
    await waitFor(() => expect(mocked.air).toHaveBeenCalled());
    expect(container.textContent).toBe('');
  });
});
