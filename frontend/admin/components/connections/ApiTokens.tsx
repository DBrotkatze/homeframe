import { useCallback, useEffect, useState } from 'react';

import { api, ApiError, type ApiToken } from '../../api';
import { copyText, goTo } from '../../lib/utils';
import { StatusLine, useAction } from '../action';
import { Section } from '../Shell';
import { Button, Empty, EmptyState, Field, Input, Note, Status, Table } from '../ui/ad';
import { confirmDialog } from '../ui/confirm';
import { ActionRow, StateChip } from './shared';
import { formatLocale, t } from '../../../src/core/i18n.js';

// --- Home Assistant integration (API tokens) ----------------------------------

/** "2026-08-19T14:02:11+00:00" → "19 Aug, 14:02" in the viewer's own clock. */
function when(iso: string | null): string {
  if (!iso) return t('admin.apiTokens.never');
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(formatLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/**
 * The tokens Home Assistant's Homeframe integration signs in with. Made here,
 * shown once, revoked here; each is good for the integration's API only (its
 * services and its list of screens), never the admin.
 */
export function ApiTokens() {
  const [tokens, setTokens] = useState<ApiToken[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState(() => t('admin.depName.home_assistant'));
  const [made, setMade] = useState<{ name: string; token: string } | null>(null);
  const [copied, setCopied] = useState<boolean | null>(null);
  const { status, run, busy } = useAction();

  const load = useCallback(() => {
    setLoadError(null);
    api
      .listApiTokens()
      .then((body) => setTokens(body.tokens))
      .catch((problem) => setLoadError((problem as ApiError).message));
  }, []);
  useEffect(load, [load]);

  const create = () =>
    run(t('admin.apiTokens.making'), async () => {
      const body = await api.createApiToken(name.trim());
      setMade({ name: body.name, token: body.token });
      setCopied(null);
      load();
      return t('admin.apiTokens.made', { name: body.name });
    });

  const revoke = (token: ApiToken) =>
    run(t('admin.apiTokens.revoking'), async () => {
      const agreed = await confirmDialog({
        title: t('admin.apiTokens.revokeTitle', { name: token.name }),
        body: t('admin.apiTokens.revokeBody'),
        action: t('admin.apiTokens.revoke'),
      });
      if (!agreed) return t('admin.connections.form.nothingChanged');
      await api.revokeApiToken(token.id);
      load();
      return t('admin.apiTokens.revoked', { name: token.name });
    });

  const state = tokens && tokens.length > 0 ? (tokens.some((token) => token.last_used_at) ? 'connected' : 'configured') : 'unconfigured';

  return (
    <Section
      id="connection-api-tokens"
      title={t('admin.apiTokens.title')}
      hint={t('admin.apiTokens.hint')}
      actions={<StateChip state={state} detail={null} />}
    >
      {loadError ? (
        <div className="hda-row">
          <Status status={{ tone: 'error', message: t('admin.apiTokens.couldNotRead', { error: loadError }) }} className="hda-grow" />
          <Button onClick={load}>{t('admin.connections.form.tryAgain')}</Button>
        </div>
      ) : tokens === null ? null : tokens.length === 0 ? (
        <EmptyState
          title={t('admin.apiTokens.emptyTitle')}
          action={<Button variant="primary" onClick={() => goTo('api-token-name')}>{t('admin.apiTokens.make')}</Button>}
        >
          {t('admin.apiTokens.emptyBody')}
        </EmptyState>
      ) : (
        <Table>
          <thead>
            <tr>
              <th scope="col">{t('admin.apiTokens.col.name')}</th>
              <th scope="col" className="hda-table__hug">{t('admin.apiTokens.col.made')}</th>
              <th scope="col" className="hda-table__hug">{t('admin.apiTokens.col.lastUsed')}</th>
              <th scope="col" className="hda-table__hug"><span className="sr-only">{t('admin.apiTokens.revoke')}</span></th>
            </tr>
          </thead>
          <tbody>
            {tokens.map((token) => (
              <tr key={token.id}>
                <td dir="auto">{token.name}</td>
                <td className="hda-table__hug text-ink-2"><time dateTime={token.created_at}>{when(token.created_at)}</time></td>
                <td className="hda-table__hug text-ink-2">{when(token.last_used_at)}</td>
                <td className="hda-table__hug">
                  <Button size="sm" variant="danger" disabled={busy} onClick={() => revoke(token)}>{t('admin.apiTokens.revoke')}</Button>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}

      {made ? (
        <div className="hda-surface grid gap-sm" role="region" aria-label={t('admin.apiTokens.region', { name: made.name })}>
          <p className="m-0 max-w-(--measure) text-sm text-ink-2">
            {t('admin.apiTokens.shownOnce', { name: made.name })}
          </p>
          <code
            className="block rounded-(--radius-chip) bg-paper-3 px-md py-sm font-mono text-sm leading-normal text-ink select-all [overflow-wrap:anywhere]"
            data-testid="api-token"
          >
            {made.token}
          </code>
          <div className="hda-row">
            <Button size="sm" onClick={async () => setCopied(await copyText(made.token))}>{t('admin.apiTokens.copy')}</Button>
            <Button size="sm" variant="quiet" onClick={() => setMade(null)}>{t('admin.apiTokens.done')}</Button>
            <Status
              className="hda-grow"
              status={
                copied === null ? null
                  : copied ? { tone: 'ok', message: t('admin.apiTokens.copied') }
                    : { tone: 'error', message: t('admin.apiTokens.copyFailed') }
              }
            />
          </div>
        </div>
      ) : null}

      <div className="hda-fields">
        <Field label={t('admin.apiTokens.newName')} hint={t('admin.apiTokens.newNameHint')}>
          <Input id="api-token-name" value={name} maxLength={64} autoComplete="off" onChange={(event) => setName(event.target.value)} />
        </Field>
      </div>
      <ActionRow>
        <Button variant="primary" disabled={!name.trim() || busy} onClick={create} state={busy ? 'loading' : 'idle'}>
          {t('admin.apiTokens.newToken')}
        </Button>
      </ActionRow>
      {tokens && tokens.length > 0 && !tokens.some((token) => token.last_used_at) ? (
        <Note>{t('admin.apiTokens.notUsed')}</Note>
      ) : null}
      <StatusLine status={status} />
    </Section>
  );
}
