/**
 * Jellyfin and Emby (#354): one form for either, an address, an API key and
 * whose rows the TVs show. Saving asks the server for its name and finds the
 * user, and saves only then, so a typo or a wrong key never replaces one
 * that works. The key is write-only (the form shows that one is stored).
 */

import { useEffect, useState } from 'react';

import { formatRelativeSeconds } from '../../../src/core/format.js';
import { t } from '../../../src/core/i18n.js';
import { api } from '../../api';
import type { MediaServerKind, MediaServerStatus } from '../../api/connections';
import { StatusLine, useAction } from '../action';
import { Section } from '../Shell';
import { Button, Field, Input } from '../ui/ad';
import { ActionRow, StateChip, forget, usePending, type ConnectionState } from './shared';

const NAMES: Record<MediaServerKind, string> = { jellyfin: 'Jellyfin', emby: 'Emby' };

export function Jellyfin() {
  return <MediaServerForm kind="jellyfin" />;
}

export function Emby() {
  return <MediaServerForm kind="emby" />;
}

/** Both, as the guide's "Jellyfin or Emby" step shows them. */
export function MediaServers() {
  return <><Jellyfin /><Emby /></>;
}

function MediaServerForm({ kind }: { kind: MediaServerKind }) {
  const name = NAMES[kind];
  const [current, setCurrent] = useState<MediaServerStatus | null>(null);
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [user, setUser] = useState('');
  const { status, run } = useAction();
  const { pending, track } = usePending<'save' | 'forget' | 'read'>();

  const show = (servers: MediaServerStatus[]) => {
    const found = servers.find((server) => server.kind === kind) ?? null;
    setCurrent(found);
    return found;
  };

  useEffect(() => {
    api.getMediaServers().then(({ servers }) => {
      const found = show(servers);
      if (found?.base_url) setBaseUrl(found.base_url);
      if (found?.user) setUser(found.user);
    }).catch(() => undefined);
  }, [kind]);

  const configured = Boolean(current?.configured);

  const save = () => track('save', () => run(t('admin.mediaServer.saving', { name }), async () => {
    const saved = await api.saveMediaServer(kind, { base_url: baseUrl, api_key: apiKey || undefined, user: user.trim() });
    show(saved.servers);
    setBaseUrl(saved.connected.base_url);
    setApiKey('');
    return t('admin.mediaServer.saved', { server: saved.connected.server.name || name });
  }));

  const readNow = () => track('read', () => run(t('admin.mediaServer.reading'), async () => {
    const read = await api.refreshMediaServer(kind);
    const found = show(read.servers);
    if (!read.ok) throw new Error(found?.error || t('admin.mediaServer.couldNotRead', { name }));
    return t('admin.mediaServer.read');
  }));

  const onForget = () => track('forget', () => run(t('admin.connections.form.forgetting'), async () => {
    const done = await forget(name, t('admin.mediaServer.forgetConsequence'), async () => {
      show((await api.forgetMediaServer(kind)).servers);
    });
    if (!done) return t('admin.connections.form.nothingChanged');
    setApiKey('');
    return t('admin.connections.form.forgotten', { service: name });
  }));

  const state: ConnectionState = configured ? (current?.error ? 'configured' : 'connected') : 'unconfigured';
  const version = current?.server?.version;
  return (
    <Section
      id={`connection-${kind}`}
      title={name}
      hint={t('admin.mediaServer.hint', { name })}
      actions={<StateChip state={state} detail={configured && version ? t('admin.mediaServer.version', { name, version }) : null} />}
    >
      <div className="hda-fields hda-fields--pair">
        <Field label={t('admin.connections.form.address')} hint={t('admin.mediaServer.addressHint', { name })}>
          <Input mono value={baseUrl} placeholder={`http://${kind}.local:8096`} autoComplete="off"
            onChange={(event) => setBaseUrl(event.target.value)} />
        </Field>
        <Field label={t('admin.connections.form.apiKey')}
          hint={current?.has_key ? t('admin.connections.form.keyStored') : t(`admin.mediaServer.keyHint.${kind}`)}>
          <Input type="password" value={apiKey} autoComplete="off" placeholder={current?.has_key ? '••••••••' : ''}
            onChange={(event) => setApiKey(event.target.value)} />
        </Field>
      </div>
      <Field label={t('admin.mediaServer.user')} hint={t('admin.mediaServer.userHint')}>
        <Input value={user} autoComplete="off" maxLength={128} onChange={(event) => setUser(event.target.value)} />
      </Field>
      <ActionRow>
        <Button variant="primary" disabled={!baseUrl.trim() || (!current?.has_key && !apiKey) || pending !== null}
          onClick={save} state={pending === 'save' ? 'loading' : 'idle'}>
          {pending === 'save' ? t('admin.mediaServer.saving', { name }) : t('admin.mediaServer.save')}
        </Button>
        {configured ? (
          <Button disabled={pending !== null} onClick={readNow} state={pending === 'read' ? 'loading' : 'idle'}>
            {t('admin.mediaServer.readNow')}
          </Button>
        ) : null}
        {configured ? (
          <Button variant="danger" disabled={pending !== null} onClick={onForget} state={pending === 'forget' ? 'loading' : 'idle'}>
            {pending === 'forget' ? t('admin.connections.form.forgetting') : t('admin.connections.form.forget')}
          </Button>
        ) : null}
      </ActionRow>
      <StatusLine status={status} />
      {configured ? (
        <p className="hda-section__hint">
          {current?.read_at ? t('admin.mediaServer.lastRead', { ago: formatRelativeSeconds(current.read_at) }) : t('admin.mediaServer.notRead')}
          {current?.error ? ` ${t('admin.mediaServer.lastTry', { error: current.error })}` : ''}
          {' '}{t('admin.mediaServer.turnOn')}
        </p>
      ) : null}
    </Section>
  );
}
