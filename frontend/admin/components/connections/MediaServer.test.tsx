/** Jellyfin and Emby (#354): saved only once the server answers; the key is never shown again. */

import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getMediaServers: vi.fn(), saveMediaServer: vi.fn(), forgetMediaServer: vi.fn(), refreshMediaServer: vi.fn(),
  confirmDialog: vi.fn(),
}));
vi.mock('../../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../api')>();
  return { ...real, api: { ...real.api, getMediaServers: mocks.getMediaServers, saveMediaServer: mocks.saveMediaServer,
    forgetMediaServer: mocks.forgetMediaServer, refreshMediaServer: mocks.refreshMediaServer } };
});
vi.mock('../ui/confirm', () => ({ confirmDialog: mocks.confirmDialog }));

import { Emby, Jellyfin } from './MediaServer';

const OFF = { kind: 'jellyfin', name: 'Jellyfin', configured: false, base_url: '', user: '', has_key: false,
  server: null, read_at: null, error: '' };
const ON = { ...OFF, configured: true, base_url: 'http://jellyfin.example:8096', has_key: true,
  server: { name: 'Den', version: '10.11.0', id: 'srv-1' }, read_at: Date.now() / 1000 - 30 };

beforeEach(() => {
  for (const fn of Object.values(mocks)) fn.mockReset();
  mocks.getMediaServers.mockResolvedValue({ servers: [OFF, { ...OFF, kind: 'emby', name: 'Emby' }] });
  mocks.confirmDialog.mockResolvedValue(true);
});

describe('Jellyfin', () => {
  it('connects with an address and a key, and names the server', async () => {
    mocks.saveMediaServer.mockResolvedValue({ servers: [ON], connected: ON });
    render(<Jellyfin />);
    const connect = await screen.findByRole('button', { name: 'Connect' });
    expect((connect as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Address/), { target: { value: 'jellyfin.example:8096' } });
    fireEvent.change(screen.getByLabelText(/API key/), { target: { value: 'made-up-key' } });
    fireEvent.click(connect);
    expect(await screen.findByText('Connected to Den. The TVs have its rows within a minute.')).toBeTruthy();
    expect(mocks.saveMediaServer).toHaveBeenCalledWith('jellyfin', { base_url: 'jellyfin.example:8096', api_key: 'made-up-key', user: '' });
    // the key field empties and says one is stored
    expect((screen.getByLabelText(/API key/) as HTMLInputElement).value).toBe('');
    expect(screen.getByText('A key is stored. Type a new one to replace it.')).toBeTruthy();
    expect(screen.getByText(/Jellyfin 10\.11\.0/)).toBeTruthy();
  });

  it('says why when the server refuses the key', async () => {
    mocks.saveMediaServer.mockRejectedValue(new Error('Jellyfin refused the API key'));
    render(<Jellyfin />);
    fireEvent.change(await screen.findByLabelText(/Address/), { target: { value: 'jellyfin.example:8096' } });
    fireEvent.change(screen.getByLabelText(/API key/), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(await screen.findByText(/refused the API key/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Forget' })).toBeNull();
  });

  it('keeps the stored key when only the user changes', async () => {
    mocks.getMediaServers.mockResolvedValue({ servers: [ON] });
    mocks.saveMediaServer.mockResolvedValue({ servers: [{ ...ON, user: 'kid' }], connected: { ...ON, user: 'kid' } });
    render(<Jellyfin />);
    fireEvent.change(await screen.findByLabelText(/User/), { target: { value: 'kid ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await screen.findByText(/Connected to Den/);
    expect(mocks.saveMediaServer).toHaveBeenCalledWith('jellyfin', { base_url: 'http://jellyfin.example:8096', api_key: undefined, user: 'kid' });
  });

  it('reads now, and says the last try failed', async () => {
    mocks.getMediaServers.mockResolvedValue({ servers: [ON] });
    mocks.refreshMediaServer.mockResolvedValue({ servers: [{ ...ON, error: "Jellyfin didn't answer" }], ok: false });
    render(<Jellyfin />);
    fireEvent.click(await screen.findByRole('button', { name: 'Read now' }));
    expect((await screen.findAllByText(/Jellyfin didn't answer/)).length).toBeGreaterThan(0);
  });

  it('forgets the server once asked', async () => {
    mocks.getMediaServers.mockResolvedValue({ servers: [ON] });
    mocks.forgetMediaServer.mockResolvedValue({ servers: [OFF] });
    render(<Jellyfin />);
    fireEvent.click(await screen.findByRole('button', { name: 'Forget' }));
    expect(await screen.findByText('Forgotten. Nothing is stored for Jellyfin.')).toBeTruthy();
    expect(mocks.forgetMediaServer).toHaveBeenCalledWith('jellyfin');
  });
});

describe('Emby', () => {
  it('says where Emby keeps its API keys', async () => {
    render(<Emby />);
    expect(await screen.findByText(/Settings → Advanced → API Keys/)).toBeTruthy();
  });
});
