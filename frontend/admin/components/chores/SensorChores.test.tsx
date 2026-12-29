/**
 * Chores made by sensors (#352): the switch, the presets found in the house,
 * the rules with what their sensor says now, and the rule editor. A made-up
 * family: Robin (a kid profile) and Alex.
 */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  sensorChores: vi.fn(),
  switchSensorChores: vi.fn(),
  saveSensorChore: vi.fn(async (chore: unknown) => chore),
  deleteSensorChore: vi.fn(async () => ({ deleted: 'water-fern' })),
  newChoreId: vi.fn(async () => ({ id: 'water-the-fern' })),
  confirmDialog: vi.fn(async () => true),
}));

vi.mock('../../api/chores', () => ({ choresApi: mocks }));
vi.mock('../ui/confirm', () => ({ confirmDialog: mocks.confirmDialog }));
vi.mock('../../api', () => ({ ApiError: class extends Error {} }));
vi.mock('../EntityPicker', () => ({
  EntityPicker: ({ label, value, onChange }: { label: string; value: string | null; onChange: (id: string | null) => void }) => (
    <label>{label}<input value={value ?? ''} onChange={(event) => onChange(event.target.value || null)} /></label>
  ),
}));

import { plantOf, ruleWords, SensorChores } from './SensorChores';
import { registerCatalog, setLocale } from '../../../src/core/i18n.js';
import { translatedAdmin } from '../../../src/i18n/translated-admin';

const people = [
  { id: 'person_alex', name: 'Alex', kid: false, local: false, photo_url: null, points: 0, sensor: '' },
  { id: 'local_robin', name: 'Robin', kid: true, local: true, photo_url: null, points: 0, sensor: '' },
];
const daily = { kind: 'daily', days: [], date: null };
const fernRule = { entity_id: 'sensor.fern_moisture', op: 'below', value: 20, margin: 5, states: [], hold_minutes: 30, due_minutes: 720, preset: 'plant' };

function view(over: Record<string, unknown> = {}) {
  return {
    on: true,
    presets: [
      { kind: 'plant', entity_id: 'sensor.fern_moisture', name: 'Fern moisture', area: '', unit: '%', rule: fernRule, points: 1, state: '14' },
      { kind: 'dishwasher', entity_id: 'sensor.dishwasher_status', name: 'Dishwasher', area: '', unit: '', rule: { entity_id: 'sensor.dishwasher_status', op: 'state', states: ['clean'], hold_minutes: 2, due_minutes: 120, preset: 'dishwasher' }, points: 1 },
    ],
    rules: [
      {
        chore: { id: 'filter', name: 'Change the filter', assignee: 'anyone', schedule: daily, window: { start: null, end: null }, points: 2, active: true, sensor_rule: { entity_id: 'sensor.purifier', attribute: 'filter_life', op: 'below', value: 10, margin: 5, states: [], hold_minutes: 60, due_minutes: 1440, preset: 'filter' } },
        entity_name: 'Purifier', value: 4, unit: '%', needs: true, since: null, open: true, due: null,
      },
    ],
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.sensorChores.mockResolvedValue(view());
  mocks.switchSensorChores.mockImplementation(async (on: boolean) => view({ on }));
});

describe('chores made by sensors', () => {
  it('lists the rules with their sensor now and the presets found in the house', async () => {
    render(<SensorChores people={people} />);
    await screen.findByText('Change the filter');
    const row = screen.getByText('Change the filter').closest('tr')!;
    expect(within(row).getByText('When filter_life of Purifier is below 10 %')).toBeTruthy();
    expect(within(row).getByText('Up for grabs')).toBeTruthy();
    expect(within(row).getByText('Chore made')).toBeTruthy();
    expect(within(row).getByText('Now 4 %')).toBeTruthy();
    expect(screen.getByText('Water the Fern')).toBeTruthy();
    expect(screen.getByText('Empty the dishwasher')).toBeTruthy();
    expect(screen.getByText('Dishwasher · When Dishwasher is clean')).toBeTruthy();
  });

  it('turns it off from its own page', async () => {
    render(<SensorChores people={people} />);
    const box = await screen.findByRole('checkbox', { name: 'Let sensors make chores' });
    expect((box as HTMLInputElement).checked).toBe(true);
    fireEvent.click(box);
    await waitFor(() => expect(mocks.switchSensorChores).toHaveBeenCalledWith(false));
    await screen.findByText('Off. Sensors don\'t make chores, and the chores they made are hidden.');
    expect(screen.getAllByText('Off').length).toBeGreaterThan(0);
  });

  it('fills a rule from a preset, and saves it for the person picked', async () => {
    render(<SensorChores people={people} />);
    await screen.findByText('Water the Fern');
    fireEvent.click(screen.getAllByRole('button', { name: 'Use this' })[0]!);
    expect((screen.getByLabelText('Chore') as HTMLInputElement).value).toBe('Water the Fern');
    expect((screen.getByLabelText('Number') as HTMLInputElement).value).toBe('20');
    fireEvent.change(screen.getByLabelText('For'), { target: { value: 'person_alex' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(mocks.saveSensorChore).toHaveBeenCalled());
    const saved = mocks.saveSensorChore.mock.calls[0]![0] as { id: string; assignee: string; sensor_rule: typeof fernRule };
    expect(saved.id).toBe('water-the-fern');
    expect(saved.assignee).toBe('person_alex');
    expect(saved.sensor_rule).toMatchObject({ entity_id: 'sensor.fern_moisture', op: 'below', value: 20, margin: 5, hold_minutes: 30 });
  });

  it('writes a rule on a state by hand, and refuses one with nothing to wait for', async () => {
    render(<SensorChores people={people} />);
    await screen.findByText('Change the filter');
    fireEvent.click(screen.getByRole('button', { name: 'Add a rule' }));
    fireEvent.change(screen.getByLabelText('Sensor'), { target: { value: 'sensor.litter_status' } });
    fireEvent.change(screen.getByLabelText('When it is'), { target: { value: 'state' } });
    fireEvent.change(screen.getByLabelText('Chore'), { target: { value: 'Clean the litter box' } });
    const add = screen.getByRole('button', { name: 'Add' });
    expect((add as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Type at least one state.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^States/), { target: { value: 'Full, drawer full' } });
    expect((add as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(add);
    await waitFor(() => expect(mocks.saveSensorChore).toHaveBeenCalled());
    const saved = mocks.saveSensorChore.mock.calls[0]![0] as { sensor_rule: { op: string; states: string[] } };
    expect(saved.sensor_rule.op).toBe('state');
    expect(saved.sensor_rule.states).toEqual(['full', 'drawer full']);
  });

  it('deletes a rule after asking', async () => {
    render(<SensorChores people={people} />);
    await screen.findByText('Change the filter');
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(mocks.deleteSensorChore).toHaveBeenCalledWith('filter'));
    expect(mocks.confirmDialog).toHaveBeenCalled();
  });

  it('finds the plant in a moisture sensor\'s name', () => {
    expect(plantOf('Fern Soil moisture')).toBe('Fern');
    expect(plantOf('Moisture')).toBe('');
    expect(ruleWords({ entity_id: 'sensor.x', op: 'above', value: 8, hold_minutes: 5, due_minutes: 60 }, 'Litter count')).toBe('When Litter count is above 8');
  });
});

describe('in the admin\'s language', () => {
  afterEach(async () => { await setLocale('en-US'); });
  for (const tag of ['de', 'ar'] as const) {
    it(`says the section and its rules in ${tag}`, async () => {
      const words = translatedAdmin(tag);
      registerCatalog(tag, words);
      await setLocale(tag);
      render(<SensorChores people={people} />);
      await screen.findByText('Change the filter');
      expect(screen.getByText(words['admin.sensorChores.title']!)).toBeTruthy();
      expect(screen.getByRole('button', { name: words['admin.sensorChores.addRule']! })).toBeTruthy();
      expect(screen.getByText(words['admin.sensorChores.now.open']!)).toBeTruthy();
      expect(screen.queryByText('Found in your house')).toBeNull();
      expect(screen.queryByText('Chore made')).toBeNull();
    });
  }
});
