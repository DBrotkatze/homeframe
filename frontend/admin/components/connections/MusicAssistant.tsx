import { useEffect, useState } from 'react';

import { api } from '../../api';
import { t } from '../../../src/core/i18n.js';
import { StatusLine, useAction } from '../action';
import { Section } from '../Shell';
import { Button, Field, Input } from '../ui/ad';
import { ActionRow, StateChip, forget, usePending, type ConnectionState } from './shared';

// --- Music Assistant -------------------------------------------------------

export function MusicAssistant() {
  const [baseUrl, setBaseUrl] = useState('');
  const [token, setToken] = useState('');
  const [current, setCurrent] = useState<{ configured: boolean; verified: boolean } | null>(null);
  const [server, setServer] = useState<string | null>(null);
  const { status, run } = useAction();
  const { pending, track } = usePending<'save' | 'forget'>();

  useEffect(() => {
    api
      .getMusic()
      .then((existing) => {
        setCurrent({ configured: existing.configured, verified: existing.verified });
        if (existing.base_url) setBaseUrl(existing.base_url);
      })
      .catch(() => undefined);
  }, []);

  const save = () =>
    track('save', () =>
      run(t('admin.connections.form.testing'), async () => {
        // The save verifies by actually connecting: a reachable server that
        // rejects the token looks identical from the outside, so "saved"
        // against a broken credential is the least useful thing this can say.
        const result = await api.saveMusic({ base_url: baseUrl, token: token || undefined });
        if (result.error) {
          setCurrent({ configured: true, verified: false });
          throw new Error(t('admin.musicAssistant.notAnswering', { error: result.error }));
        }
        setToken('');
        setCurrent({ configured: true, verified: result.verified });
        const health = await api.musicStatus().catch(() => ({ server: '' }));
        setServer(health.server || null);
        return health.server ? t('admin.connections.form.connectedVersion', { name: t('admin.depName.music_assistant'), version: health.server }) : t('admin.connections.form.connected');
      }));

  const forgetMusic = () =>
    track('forget', () =>
      run(t('admin.connections.form.forgetting'), async () => {
        const done = await forget(
          t('admin.depName.music_assistant'),
          t('admin.musicAssistant.consequence'),
          () => api.forgetMusic(),
        );
        if (!done) return t('admin.connections.form.nothingChanged');
        setCurrent({ configured: false, verified: false });
        setServer(null);
        setToken('');
        return t('admin.connections.form.forgotten', { service: t('admin.depName.music_assistant') });
      }));

  const state: ConnectionState = current?.configured ? (current.verified ? 'connected' : 'configured') : 'unconfigured';

  return (
    <Section
      id="connection-music"
      title={t('admin.depName.music_assistant')}
      hint={t('admin.musicAssistant.hint')}
      actions={<StateChip state={state} detail={server ? `${t('admin.depName.music_assistant')} ${server}` : null} />}
    >
      <div className="hda-fields hda-fields--pair">
        <Field label={t('admin.connections.form.address')}>
          <Input
            mono
            value={baseUrl}
            placeholder="http://music.local:8095"
            autoComplete="off"
            onChange={(event) => setBaseUrl(event.target.value)}
          />
        </Field>
        <Field
          label={t('admin.connections.form.token')}
          hint={current?.configured ? t('admin.connections.form.tokenStored') : t('admin.musicAssistant.tokenHint')}
        >
          <Input
            type="password"
            value={token}
            autoComplete="off"
            placeholder={current?.configured ? '••••••••' : ''}
            onChange={(event) => setToken(event.target.value)}
          />
        </Field>
      </div>

      <ActionRow>
        <Button variant="primary" disabled={!baseUrl || pending !== null} onClick={save} state={pending === 'save' ? 'loading' : 'idle'}>
          {pending === 'save' ? t('admin.connections.form.testing') : current?.configured ? t('admin.connections.form.testAndSave') : t('admin.connections.form.save')}
        </Button>
        {current?.configured ? (
          <Button variant="danger" onClick={forgetMusic} disabled={pending !== null} state={pending === 'forget' ? 'loading' : 'idle'}>
            {pending === 'forget' ? t('admin.connections.form.forgetting') : t('admin.connections.form.forget')}
          </Button>
        ) : null}
      </ActionRow>
      <StatusLine status={status} />
    </Section>
  );
}
