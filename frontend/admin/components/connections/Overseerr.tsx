import { useEffect, useState } from 'react';

import { api } from '../../api';
import { t } from '../../../src/core/i18n.js';
import { StatusLine, useAction } from '../action';
import { Section } from '../Shell';
import { Button, Field, Input } from '../ui/ad';
import { ActionRow, StateChip, forget, usePending, type ConnectionState } from './shared';

// --- Overseerr (#111) ------------------------------------------------------
//
// Seerr and Jellyseerr answer the same API, so this is their card too. Set up
// here only (P0-7): Screens → Seasons, which feeds the TVs' request tiles and
// Coming soon, says how it is and links back.

export function Overseerr() {
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [configured, setConfigured] = useState(false);
  const [verified, setVerified] = useState(false);
  const [version, setVersion] = useState<string | null>(null);
  const { status, run } = useAction();
  const { pending, track } = usePending<'save' | 'forget'>();

  useEffect(() => {
    api
      .getOverseerr()
      .then((current) => {
        setConfigured(current.configured);
        setVerified(current.verified);
        if (current.base_url) setBaseUrl(current.base_url);
      })
      .catch(() => undefined);
  }, []);

  const save = () =>
    track('save', () =>
      run(t('admin.connections.form.testing'), async () => {
        const result = await api.saveOverseerr({
          base_url: baseUrl,
          api_key: apiKey || undefined,
        });
        if (!result.ok) {
          setConfigured(true);
          setVerified(false);
          throw new Error(result.error ?? t('admin.connections.form.couldNotReach', { service: 'Overseerr' }));
        }
        setApiKey('');
        setConfigured(true);
        setVerified(true);
        setVersion(result.version ?? null);
        // The version is the evidence that it worked — "saved" with no
        // proof is the state that has you debugging the panel when the
        // problem is a typo in a hostname.
        return result.version ? t('admin.connections.form.connectedVersion', { name: 'Overseerr', version: result.version }) : t('admin.connections.form.connected');
      }));

  const forgetOverseerr = () =>
    track('forget', () =>
      run(t('admin.connections.form.forgetting'), async () => {
        const done = await forget(
          'Overseerr',
          t('admin.overseerr.consequence'),
          () => api.forgetOverseerr(),
        );
        if (!done) return t('admin.connections.form.nothingChanged');
        setConfigured(false);
        setVerified(false);
        setVersion(null);
        setApiKey('');
        return t('admin.connections.form.forgotten', { service: 'Overseerr' });
      }));

  const state: ConnectionState = configured ? (verified ? 'connected' : 'configured') : 'unconfigured';

  return (
    <Section
      id="connection-overseerr"
      title="Overseerr"
      hint={t('admin.overseerr.hint')}
      actions={<StateChip state={state} detail={version ? `Overseerr ${version}` : null} />}
    >
      <div className="hda-fields hda-fields--pair">
        <Field label={t('admin.connections.form.address')}>
          <Input
            mono
            value={baseUrl}
            placeholder="https://requests.example.com"
            autoComplete="off"
            onChange={(event) => setBaseUrl(event.target.value)}
          />
        </Field>
        <Field
          label={t('admin.connections.form.apiKey')}
          hint={configured ? t('admin.connections.form.keyStored') : t('admin.overseerr.keyHint')}
        >
          <Input
            type="password"
            value={apiKey}
            autoComplete="off"
            placeholder={configured ? '••••••••' : ''}
            onChange={(event) => setApiKey(event.target.value)}
          />
        </Field>
      </div>

      <ActionRow>
        <Button
          variant="primary"
          disabled={!baseUrl || (!configured && !apiKey) || pending !== null}
          onClick={save}
          state={pending === 'save' ? 'loading' : 'idle'}
        >
          {pending === 'save' ? t('admin.connections.form.testing') : t('admin.connections.form.save')}
        </Button>
        {configured ? (
          <Button variant="danger" onClick={forgetOverseerr} disabled={pending !== null} state={pending === 'forget' ? 'loading' : 'idle'}>
            {pending === 'forget' ? t('admin.connections.form.forgetting') : t('admin.connections.form.forget')}
          </Button>
        ) : null}
      </ActionRow>
      <StatusLine status={status} />
    </Section>
  );
}
