/* The connection forms under Settings → Connections say their words in the
 * admin's language (#332): a German page said "Not configured" on Immich's
 * chip, "Address" and "Save", and an Arabic one the MQTT broker's labels. */

import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getImmich: vi.fn(), saveImmich: vi.fn(), forgetImmich: vi.fn(),
  getMqtt: vi.fn(), saveMqtt: vi.fn(), forgetMqtt: vi.fn(),
  getHaHooks: vi.fn(), saveHaHooks: vi.fn(),
}));
vi.mock('../../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../api')>();
  return { ...real, api: { ...real.api, ...mocks } };
});
// A plain box per picker: the real one loads Home Assistant's entities.
vi.mock('../EntityPicker', () => ({
  EntityPicker: ({ label }: { label: string }) => <input aria-label={label} />,
}));

import { HaHooks } from './HaHooks';
import { Immich } from './Immich';
import { Mqtt } from './Mqtt';
import { registerCatalog, setLocale } from '../../../src/core/i18n.js';
import arAdmin from '../../../src/i18n/ar/admin.json';
import deAdmin from '../../../src/i18n/de/admin.json';
import adminWords from '../../../src/i18n/en/admin';

registerCatalog('en', adminWords);
registerCatalog('de', deAdmin);
registerCatalog('ar', arAdmin);

beforeEach(() => {
  mocks.getImmich.mockResolvedValue({ configured: false, verified: false, base_url: '' });
  mocks.getMqtt.mockResolvedValue({ configured: true, connected: false, connection: { host: 'broker.example.test', port: 1883 } });
});
afterEach(async () => {
  vi.clearAllMocks();
  await setLocale('en-US');
});

const section = (id: string) => document.getElementById(id)!;

describe('the connection forms in German', () => {
  beforeEach(async () => { await setLocale('de'); });

  it('says Immich\'s chip, labels and button in German', async () => {
    render(<Immich />);
    await waitFor(() => expect(mocks.getImmich).toHaveBeenCalled());
    const immich = section('connection-immich');
    expect(immich.textContent).toContain('Nicht eingerichtet');
    expect(immich.textContent).not.toContain('Not configured');
    expect(screen.getByLabelText(/^Adresse/)).toBeTruthy();
    expect(screen.getByLabelText(/^API-Schlüssel/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Speichern' })).toBeTruthy();
    expect(immich.textContent).toContain('Kontoeinstellungen');
  });

  it('names each of the house\'s own scripts by its id, and keeps a newer server\'s own words', async () => {
    mocks.getHaHooks.mockResolvedValue({
      scripts: {}, revision: 1,
      hooks: [
        { id: 'tv_sleep', label: 'TV sleep timer', was: '' },
        { id: 'from_a_newer_server', label: 'Something new', was: '' },
      ],
    });
    render(<HaHooks />);
    expect(await screen.findByLabelText('TV-Sleeptimer')).toBeTruthy();
    expect(screen.getByLabelText('Something new')).toBeTruthy();
    expect(section('connection-ha-hooks').textContent).toContain('Eigene Home-Assistant-Skripte');
  });
});

describe('the connection forms in Arabic', () => {
  beforeEach(async () => { await setLocale('ar'); });

  it('says the MQTT broker\'s state and fields in Arabic', async () => {
    render(<Mqtt />);
    await waitFor(() => expect(screen.getByLabelText(/^المضيف/)).toBeTruthy());
    const mqtt = section('connection-mqtt');
    expect(mqtt.textContent).toContain('وسيط MQTT');
    expect(mqtt.textContent).toContain('مُعدّ، غير متصل');
    expect(mqtt.textContent).not.toContain('Configured, not connected');
    expect(screen.getByLabelText(/^المنفذ/)).toBeTruthy();
    expect(screen.getByLabelText(/^بادئة الموضوع/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'حفظ' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'نسيان' })).toBeTruthy();
  });
});
