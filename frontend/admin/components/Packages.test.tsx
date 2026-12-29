/**
 * Household → Packages (#348): the package sensors Home Assistant has, found
 * on their own, each one able to be set aside; one picked by hand; and the
 * alerts, each off until switched on.
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../api/deliveries', () => ({
  deliveriesApi: { get: vi.fn(), save: vi.fn() },
}));

import { deliveriesApi } from '../api/deliveries';
import type { PackagesAdmin } from '../api/deliveries';
import { nowWords, Packages } from './Packages';

const mocked = deliveriesApi as unknown as Record<string, ReturnType<typeof vi.fn>>;

const STATE: PackagesAdmin = {
  on: true,
  sources: [
    { entity_id: 'sensor.mail_packages_in_transit', role: 'coming', name: '', kind: 'mail_and_packages', camera: '' },
    { entity_id: 'binary_sensor.front_door_package_occupancy', role: 'porch', name: 'Front door', kind: 'frigate', camera: 'front_door' },
  ],
  ignored: [],
  settings: { picked: [], ignored: [], alert_delivered: false, alert_porch: false, remind: false, remind_after_minutes: 120, phones: false },
  view: { on: true, today: 2, delivered: ['UPS'], delivered_count: 1, on_the_way: null, porch: null, sources: 2 },
};

beforeEach(() => {
  mocked.get?.mockResolvedValue(STATE);
  mocked.save?.mockImplementation(async (patch: Partial<PackagesAdmin['settings']>) => ({
    ...STATE, settings: { ...STATE.settings, ...patch },
  }));
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('Household → Packages', () => {
  it('lists what Home Assistant has and says what the screens show', async () => {
    render(<Packages />);
    const list = await screen.findByRole('list', { name: 'Package sensors' });
    expect(within(list).getByText('Front door')).toBeTruthy();
    expect(within(list).getByText('At the door · Frigate')).toBeTruthy();
    expect(within(list).getByText('Coming today · Mail and Packages')).toBeTruthy();
    expect(screen.getByText('Now: 2 packages today · delivered: UPS')).toBeTruthy();
  });

  it('sets a sensor aside', async () => {
    render(<Packages />);
    fireEvent.click(await screen.findByRole('button', { name: 'Don’t use Front door' }));
    await waitFor(() => expect(mocked.save).toHaveBeenCalledWith({ ignored: ['binary_sensor.front_door_package_occupancy'] }));
  });

  it('turns each alert on by itself', async () => {
    render(<Packages />);
    const porch = await screen.findByRole('checkbox', { name: 'When a camera sees a package at the door' });
    expect((porch as HTMLInputElement).checked).toBe(false);
    fireEvent.click(porch);
    await waitFor(() => expect(mocked.save).toHaveBeenCalledWith({ alert_porch: true }));
  });

  it('sends the alerts to the phones only when asked', async () => {
    render(<Packages />);
    const phones = await screen.findByRole('checkbox', { name: 'Send these to our phones too' });
    expect((phones as HTMLInputElement).checked).toBe(false);
    fireEvent.click(phones);
    await waitFor(() => expect(mocked.save).toHaveBeenCalledWith({ phones: true }));
  });

  it('says what to add when Home Assistant has nothing', async () => {
    mocked.get?.mockResolvedValue({ ...STATE, sources: [], view: { on: true, sources: 0 } });
    render(<Packages />);
    expect(await screen.findByText(/No package sensors in Home Assistant yet/)).toBeTruthy();
    expect(screen.getByText('The screens show nothing yet: there’s no package sensor to read.')).toBeTruthy();
  });
});

describe('what the admin says the screens show', () => {
  it('says off, the door, and today', () => {
    expect(nowWords({ on: false })).toBe('Off. Turn on Packages under Features.');
    expect(nowWords({ on: true, sources: 1, porch: { since: 1, place: '', camera: null } })).toBe('Now: a package is at the door.');
    expect(nowWords({ on: true, sources: 1, today: null })).toBe('Now: nothing to show.');
    expect(nowWords({ on: true, sources: 1, today: 0, on_the_way: 3 })).toBe('Now: none today · 3 on the way');
  });
});
