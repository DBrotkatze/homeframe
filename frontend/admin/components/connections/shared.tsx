import { useEffect, useState } from 'react';

import { StatusLine, useAction } from '../action';
import { Section } from '../Shell';
import { Button, Chip, Field, Input } from '../ui/ad';
import { confirmDialog } from '../ui/confirm';
import { t } from '../../../src/core/i18n.js';

// --- shared bits -----------------------------------------------------------

/** What a section knows about its service, in the chip's three words. */
export type ConnectionState = 'connected' | 'configured' | 'unconfigured';

/**
 * The state chip. Live green for a connection that has answered, a square
 * alert for one that is stored but has not, dim for nothing stored. `detail`
 * is the evidence — "HA 2026.8", "3 cameras" — shown after the state.
 */
export function StateChip({ state, detail }: { state: ConnectionState; detail?: string | null }) {
  if (state === 'connected') {
    return <Chip tone="live">{detail ? t('admin.connections.state.connectedDetail', { detail }) : t('admin.connections.state.connected')}</Chip>;
  }
  if (state === 'configured') return <Chip tone="alert">{t('admin.connections.state.configured')}</Chip>;
  return <Chip>{t('admin.connections.state.unconfigured')}</Chip>;
}

/**
 * Which button is the one running. `useAction` keeps the status line; this
 * keeps the label — "Testing…" on Test, "Saving…" on Save — so the loading
 * state is the button's own word changing, not a spinner beside it.
 */
export function usePending<K extends string>() {
  const [pending, setPending] = useState<K | null>(null);
  const track = async (key: K, work: () => Promise<unknown>) => {
    setPending(key);
    try {
      await work();
    } finally {
      setPending(null);
    }
  };
  return { pending, track };
}

/** Forget a connection: confirm, then call, then the section resets itself. */
export async function forget(
  service: string,
  consequence: string,
  call: () => Promise<unknown>,
): Promise<boolean> {
  const agreed = await confirmDialog({
    title: t('admin.connections.form.forgetTitle', { service }),
    body: consequence,
    action: t('admin.connections.form.forget'),
  });
  if (!agreed) return false;
  await call();
  return true;
}

export const ActionRow = ({ children }: { children: React.ReactNode }) => (
  // Test · Save · Forget, the danger one pushed to the far end so it is never beside Save.
  <div className="hda-row gap-sm pt-2xs [&>.hda-btn--danger]:ms-auto">{children}</div>
);

/**
 * A service reached by an address and an API key — the shape most connections
 * share. The key is write-only: the form shows that one is stored, never the
 * key, and saving with an empty key keeps the stored one.
 */
export function KeyedConnection({ id, title, hint, keyHint, placeholder, consequence, load, save, forgetIt, connectedText }: {
  id: string;
  title: string;
  hint: string;
  keyHint: string;
  placeholder: string;
  consequence: string;
  load: () => Promise<{ configured: boolean; verified: boolean; base_url: string }>;
  save: (body: { base_url: string; api_key?: string }) => Promise<{ ok: boolean; error?: string }>;
  forgetIt: () => Promise<unknown>;
  connectedText: (result: { ok: boolean } & Record<string, unknown>) => string;
}) {
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [configured, setConfigured] = useState(false);
  const [verified, setVerified] = useState(false);
  const { status, run } = useAction();
  const { pending, track } = usePending<'save' | 'forget'>();

  useEffect(() => {
    load().then((current) => {
      setConfigured(current.configured);
      setVerified(current.verified);
      if (current.base_url) setBaseUrl(current.base_url);
    }).catch(() => undefined);
  }, [load]);

  const onSave = () =>
    track('save', () =>
      run(t('admin.connections.form.testing'), async () => {
        const result = await save({ base_url: baseUrl, api_key: apiKey || undefined });
        setConfigured(true);
        setVerified(result.ok);
        if (!result.ok) throw new Error(result.error ?? t('admin.connections.form.couldNotReach', { service: title }));
        setApiKey('');
        return connectedText(result as { ok: boolean } & Record<string, unknown>);
      }));

  const onForget = () =>
    track('forget', () =>
      run(t('admin.connections.form.forgetting'), async () => {
        const done = await forget(title, consequence, forgetIt);
        if (!done) return t('admin.connections.form.nothingChanged');
        setConfigured(false);
        setVerified(false);
        setApiKey('');
        return t('admin.connections.form.forgotten', { service: title });
      }));

  const state: ConnectionState = configured ? (verified ? 'connected' : 'configured') : 'unconfigured';
  return (
    <Section id={id} title={title} hint={hint} actions={<StateChip state={state} detail={null} />}>
      <div className="hda-fields hda-fields--pair">
        <Field label={t('admin.connections.form.address')}>
          <Input mono value={baseUrl} placeholder={placeholder} autoComplete="off" onChange={(event) => setBaseUrl(event.target.value)} />
        </Field>
        <Field label={t('admin.connections.form.apiKey')} hint={configured ? t('admin.connections.form.keyStored') : keyHint}>
          <Input type="password" value={apiKey} autoComplete="off" placeholder={configured ? '••••••••' : ''} onChange={(event) => setApiKey(event.target.value)} />
        </Field>
      </div>
      <ActionRow>
        <Button variant="primary" disabled={!baseUrl || (!configured && !apiKey) || pending !== null} onClick={onSave} state={pending === 'save' ? 'loading' : 'idle'}>
          {pending === 'save' ? t('admin.connections.form.testing') : t('admin.connections.form.save')}
        </Button>
        {configured ? (
          <Button variant="danger" onClick={onForget} disabled={pending !== null} state={pending === 'forget' ? 'loading' : 'idle'}>
            {pending === 'forget' ? t('admin.connections.form.forgetting') : t('admin.connections.form.forget')}
          </Button>
        ) : null}
      </ActionRow>
      <StatusLine status={status} />
    </Section>
  );
}
