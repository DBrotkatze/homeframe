/** Household → Energy (Energy.tsx; backend api/energy.py, #347). */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api', () => {
  class MockApiError extends Error {
    constructor(message: string, readonly status: number) { super(message); }
  }
  return {
    ApiError: MockApiError,
    ENERGY_ROLES: ['house_power', 'grid_power', 'grid_export', 'solar_power', 'battery_level', 'price', 'car_charging', 'car_battery'],
    api: { energy: vi.fn(), saveEnergy: vi.fn(), features: vi.fn() },
  };
});
// The picker's own search is its test's: here it picks one sensor.
vi.mock('./EntityPicker', () => ({
  EntityPicker: ({ onChange, label }: { onChange: (id: string) => void; label: string }) => (
    <button type="button" onClick={() => onChange('sensor.wallbox_status')}>{label}</button>
  ),
}));

import { api } from '../api';
import type { EnergyOverview } from '../api';
import { Energy, nowLines } from './Energy';
import { _setFeatures } from './features/useFeatures';

const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;

const overview = (over: Partial<EnergyOverview> = {}): EnergyOverview => ({
  on: true,
  settings: { entities: {}, cheap_below: null, solar_spare_w: 1000, car_name: '' },
  energy_dashboard: { configured: true, solar: true, battery: false, power_sensors: ['sensor.grid_power', 'sensor.solar_power'], error: null },
  found: {
    solar_power: { entity_id: 'sensor.solar_power', source: 'found', name: 'Inverter power', state: '3200', unit: 'W' },
  },
  now: { on: true, power: { house: 1800, solar: 3200, export: 1400 }, hint: { kind: 'solar', spare_w: 1400 } },
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocked.features!.mockResolvedValue({ features: [], mode: 'full' });
  _setFeatures(null);
});

describe('Energy on the screens', () => {
  it('says what was found and what the screens say now', async () => {
    mocked.energy!.mockResolvedValue(overview());
    render(<Energy />);
    expect(await screen.findByText(/Found: .*Inverter power.* · 3200 W/)).toBeTruthy();
    expect(screen.getByText("Read from Home Assistant's energy dashboard: the grid, solar.")).toBeTruthy();
    expect(screen.getByText('Using 1.8 kW now')).toBeTruthy();
    expect(screen.getByText('Sending 1.4 kW to the grid')).toBeTruthy();
    expect(screen.getByText('Good time to run the dishwasher or laundry: the sun is covering it')).toBeTruthy();
  });

  it('says when the energy dashboard has no grid', async () => {
    mocked.energy!.mockResolvedValue(overview({
      on: false, found: {}, now: { on: false },
      energy_dashboard: { configured: false, solar: false, battery: false, power_sensors: [], error: 'unknown command' },
    }));
    render(<Energy />);
    expect(await screen.findByText(/has no grid yet/)).toBeTruthy();
    expect(screen.queryByText('The screens say now')).toBeNull();
  });

  it('picks a sensor by hand, turns it on and saves', async () => {
    mocked.energy!.mockResolvedValue(overview({ on: false }));
    mocked.saveEnergy!.mockImplementation(async (body) => overview({ settings: { ...body, on: undefined } as never }));
    render(<Energy />);
    fireEvent.click(await screen.findByLabelText('Show energy on the screens'));
    fireEvent.click(screen.getByRole('button', { name: 'Use another sensor for: Car or charger charging state' }));
    fireEvent.change(screen.getByLabelText(/^Cheap at or under/), { target: { value: '0.12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(mocked.saveEnergy).toHaveBeenCalled());
    expect(mocked.saveEnergy!.mock.calls[0]![0]).toEqual({
      entities: { car_charging: 'sensor.wallbox_status' }, cheap_below: 0.12, solar_spare_w: 1000, car_name: '', on: true,
    });
    expect(await screen.findByText('Saved. The screens show energy.')).toBeTruthy();
  });

  it('says nothing for a feature that is off', () => {
    expect(nowLines({ on: false, power: { house: 100 } })).toEqual([]);
    expect(nowLines({ on: true, car: { done: true, name: 'Kona' } })[0]).toContain('is done charging');
  });
});
