import { useEffect, useState } from 'react';

import { api } from '../../api';
import { StatusLine, useAction } from '../action';
import { Section } from '../Shell';
import { Button, Check, Field, Id, Input, Table } from '../ui/ad';
import { ActionRow, StateChip, forget, usePending, type ConnectionState } from './shared';
import { t } from '../../../src/core/i18n.js';

// --- Frigate ---------------------------------------------------------------

/** Frigate and the camera names it brings: the names appear once it connects. */
export function FrigateAndCameras() {
  const [connected, setConnected] = useState(0);
  return (
    <>
      <Frigate onConnected={() => setConnected((n) => n + 1)} />
      <CameraNames key={connected} />
    </>
  );
}

export function Frigate({ onConnected }: { onConnected?: () => void } = {}) {
  const [baseUrl, setBaseUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [clearLogin, setClearLogin] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [verified, setVerified] = useState(false);
  // Whether a username/password is stored — separate from `configured`,
  // because an open Frigate has an address and no credential at all.
  const [credentialsSet, setCredentialsSet] = useState(false);
  const [cameraCount, setCameraCount] = useState<number | null>(null);
  // go2rtc's own RTSP login (port 8554), for the server's MJPEG reads. The
  // username comes back; the password is write-only, so the field is "set"
  // or "change", never a value.
  const [rtspUsername, setRtspUsername] = useState('');
  const [savedRtspUsername, setSavedRtspUsername] = useState('');
  const [rtspPassword, setRtspPassword] = useState('');
  const [rtspAuth, setRtspAuth] = useState(false);
  const { status, run } = useAction();
  const { pending, track } = usePending<'save' | 'forget'>();

  useEffect(() => {
    api
      .getFrigate()
      .then((current) => {
        setConfigured(current.configured);
        setVerified(current.verified);
        setCredentialsSet(current.credentials_set);
        if (current.base_url) setBaseUrl(current.base_url);
        setRtspAuth(Boolean(current.rtsp_auth));
        setRtspUsername(current.rtsp_username ?? '');
        setSavedRtspUsername(current.rtsp_username ?? '');
      })
      .catch(() => undefined);
  }, []);

  // Sent only when touched: nothing sent keeps the stored login.
  const rtspTouched = rtspUsername.trim() !== savedRtspUsername || Boolean(rtspPassword);
  const save = () =>
    track('save', () =>
      run(t('admin.connections.form.testing'), async () => {
        const result = await api.saveFrigate({
          base_url: baseUrl,
          username: username || undefined,
          password: password || undefined,
          clear_credentials: clearLogin || undefined,
          ...(rtspTouched ? { rtsp_username: rtspUsername.trim(), rtsp_password: rtspPassword } : {}),
        });
        if (result.connection) {
          setRtspAuth(Boolean(result.connection.rtsp_auth));
          setRtspUsername(result.connection.rtsp_username ?? '');
          setSavedRtspUsername(result.connection.rtsp_username ?? '');
        }
        setRtspPassword('');
        if (!result.ok) {
          setConfigured(true);
          setVerified(false);
          throw new Error(result.error ?? t('admin.connections.form.couldNotReach', { service: 'Frigate' }));
        }
        setCredentialsSet(Boolean(password) || (credentialsSet && !clearLogin));
        setPassword('');
        setUsername('');
        setClearLogin(false);
        setConfigured(true);
        setVerified(true);
        // The camera count is the answer to "did that work", and it is the
        // number you need next anyway when placing a camera widget.
        const { cameras } = await api.listCameras();
        setCameraCount(cameras.length);
        onConnected?.();
        return t('admin.frigate.connected', { count: cameras.length });
      }));

  const forgetFrigate = () =>
    track('forget', () =>
      run(t('admin.connections.form.forgetting'), async () => {
        const done = await forget(
          'Frigate',
          t('admin.frigate.consequence'),
          () => api.forgetFrigate(),
        );
        if (!done) return t('admin.connections.form.nothingChanged');
        setConfigured(false);
        setVerified(false);
        setCredentialsSet(false);
        setCameraCount(null);
        setPassword('');
        setRtspAuth(false);
        setRtspUsername('');
        setSavedRtspUsername('');
        setRtspPassword('');
        return t('admin.connections.form.forgotten', { service: 'Frigate' });
      }));

  const halfLogin = Boolean(username) !== Boolean(password);
  // A password alone, or a new username with no password stored to keep.
  const halfRtsp = rtspUsername.trim() ? !rtspPassword && !rtspAuth : Boolean(rtspPassword);
  const state: ConnectionState = configured ? (verified ? 'connected' : 'configured') : 'unconfigured';
  const detail = cameraCount === null ? null : t('admin.frigate.cameras', { count: cameraCount });

  return (
    <Section
      id="connection-frigate"
      title="Frigate"
      hint={t('admin.frigate.hint')}
      actions={<StateChip state={state} detail={detail} />}
    >
      <div className="hda-fields">
        <Field label={t('admin.connections.form.address')}>
          <Input
            mono
            value={baseUrl}
            placeholder="http://frigate.local:5000"
            autoComplete="off"
            onChange={(event) => setBaseUrl(event.target.value)}
          />
        </Field>
        {/* The credential is the pair here, not the address: an open Frigate
            needs neither, and a locked one needs both. */}
        <div className="hda-fields hda-fields--pair">
          <Field label={t('admin.connections.form.username')} hint={t('admin.frigate.usernameHint')}>
            <Input value={username} autoComplete="off" onChange={(event) => setUsername(event.target.value)} />
          </Field>
          <Field
            label={t('admin.connections.form.password')}
            hint={credentialsSet ? t('admin.frigate.loginStored') : undefined}
            error={halfLogin ? t('admin.frigate.halfLogin') : undefined}
          >
            <Input
              type="password"
              value={password}
              autoComplete="off"
              placeholder={credentialsSet ? '••••••••' : ''}
              onChange={(event) => setPassword(event.target.value)}
            />
          </Field>
        </div>
        {credentialsSet ? (
          <Check
            label={t('admin.frigate.clearLogin')}
            checked={clearLogin}
            onChange={(event) => setClearLogin(event.target.checked)}
          />
        ) : null}
        <div className="hda-fields hda-fields--pair">
          <Field
            label={t('admin.frigate.rtspUsername')}
            hint={t('admin.frigate.rtspUsernameHint')}
          >
            <Input value={rtspUsername} autoComplete="off" onChange={(event) => setRtspUsername(event.target.value)} />
          </Field>
          <Field
            label={rtspAuth ? t('admin.frigate.rtspPasswordChange') : t('admin.frigate.rtspPassword')}
            hint={rtspAuth ? t('admin.frigate.rtspStored') : undefined}
            error={halfRtsp ? t('admin.frigate.halfRtsp') : undefined}
          >
            <Input
              type="password"
              value={rtspPassword}
              autoComplete="new-password"
              placeholder={rtspAuth ? '••••••••' : ''}
              onChange={(event) => setRtspPassword(event.target.value)}
            />
          </Field>
        </div>
      </div>

      <ActionRow>
        <Button variant="primary" disabled={!baseUrl || halfLogin || halfRtsp || pending !== null} onClick={save} state={pending === 'save' ? 'loading' : 'idle'}>
          {pending === 'save' ? t('admin.connections.form.testing') : t('admin.connections.form.save')}
        </Button>
        {configured ? (
          <Button variant="danger" onClick={forgetFrigate} disabled={pending !== null} state={pending === 'forget' ? 'loading' : 'idle'}>
            {pending === 'forget' ? t('admin.connections.form.forgetting') : t('admin.connections.form.forget')}
          </Button>
        ) : null}
      </ActionRow>
      <StatusLine status={status} />
    </Section>
  );
}

// --- Camera names ----------------------------------------------------------

/**
 * What the household calls each camera. Frigate's names are not where they
 * point ('frontdoor' watches the patio), and the panels, the TVs and the voice
 * each kept a list of their own that disagreed. One list here; every board's
 * camera tiles and the voice read it.
 */
export function CameraNames() {
  const [names, setNames] = useState<Record<string, string> | null>(null);
  const [cameras, setCameras] = useState<string[]>([]);
  const { status, busy, run } = useAction();
  useEffect(() => {
    api.listCameras()
      .then((r) => {
        setCameras(r.cameras.map((c) => c.name));
        setNames(Object.fromEntries(r.cameras.map((c) => [c.name, c.label ?? ''])));
      })
      .catch(() => setNames({}));
  }, []);
  if (!names || !cameras.length) return null;
  const save = () => run(t('admin.connections.form.saving'), async () => {
    const out = await api.saveCameraNames(names);
    return t('admin.frigate.names.saved', { count: Object.keys(out.names).length });
  });
  return (
    <Section id="connection-camera-names" title={t('admin.frigate.names.title')} hint={t('admin.frigate.names.hint')}>
      <Table>
        <tbody>
          {cameras.map((cam) => (
            <tr key={cam}>
              <td><Id>{cam}</Id></td>
              <td>
                <Input
                  size="sm"
                  aria-label={t('admin.frigate.names.nameFor', { camera: cam })}
                  value={names[cam] ?? ''}
                  onChange={(event) => setNames((current) => ({ ...(current ?? {}), [cam]: event.target.value }))}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
      <ActionRow>
        <Button variant="primary" onClick={save} disabled={busy} state={busy ? 'loading' : 'idle'}>
          {t('admin.frigate.names.save')}
        </Button>
      </ActionRow>
      <StatusLine status={status} />
    </Section>
  );
}
