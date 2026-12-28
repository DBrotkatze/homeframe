/**
 * Plex, set up once here (ADMIN-UX-PLAN P0-7). It used to live on the Seasons
 * page while the guided setup said Plex needed nothing: now Connections owns
 * it and Seasons only says how it is.
 */

import { useEffect, useState } from 'react';

import { formatRelativeSeconds } from '../../../src/core/format.js';
import { tvHub, type PlexRowsChoice, type PlexRowsView, type SeasonsView } from '../../tvhub';
import { useAction } from '../action';
import { Section } from '../Shell';
import { Button, Chip, Field, Input, Select, Status } from '../ui/ad';
import { t } from '../../../src/core/i18n.js';

export function Plex() {
  const [view, onView] = useState<SeasonsView | null>(null);
  useEffect(() => { tvHub.getSeasons().then(onView).catch(() => undefined); }, []);
  if (!view) return null;
  return <PlexForm view={view} onView={onView} />;
}

function PlexForm({ view, onView }: { view: SeasonsView; onView: (v: SeasonsView) => void }) {
  const [baseUrl, setBaseUrl] = useState(view.plex.base_url);
  const [token, setToken] = useState('');
  const { status, run, busy } = useAction();
  const lib = view.library;

  const save = () => run(t('admin.plex.connecting'), async () => {
    const out = await tvHub.savePlex({ base_url: baseUrl, token: token || undefined });
    onView(out);
    if (!out.ok) throw new Error(out.error || t('admin.connections.form.couldNotReach', { service: 'Plex' }));
    setToken('');
    return out.server?.name
      ? t('admin.plex.connectedTo', { server: out.server.name, count: out.library.items })
      : t('admin.plex.connected', { count: out.library.items });
  });
  const rescan = () => run(t('admin.plex.reading'), async () => {
    const out = await tvHub.rescanPlex();
    onView(out);
    if (!out.ok) throw new Error(out.error || t('admin.plex.couldNotRead'));
    return t('admin.plex.titles', { count: out.library.items });
  });

  return (
    <Section
      id="plex"
      title="Plex"
      hint={t('admin.plex.hint')}
      actions={<Chip tone={view.plex.configured ? (lib.error ? 'warn' : 'ok') : 'idle'}>
        {view.plex.configured ? (lib.error ? t('admin.plex.problem') : t('admin.connections.state.connected')) : t('admin.depState.notSetUp')}
      </Chip>}
    >
      <div className="hda-fields hda-fields--pair">
        <Field label={t('admin.connections.form.address')}>
          <Input mono value={baseUrl} placeholder="http://host:32400" autoComplete="off"
            onChange={(event) => setBaseUrl(event.target.value)} />
        </Field>
        <Field label={t('admin.connections.form.token')} hint={view.plex.has_token ? t('admin.connections.form.tokenStored') : t('admin.plex.tokenHint')}>
          <Input type="password" value={token} autoComplete="off" placeholder={view.plex.has_token ? '••••••••' : ''}
            onChange={(event) => setToken(event.target.value)} />
        </Field>
      </div>
      <div className="hda-row">
        <Button variant="primary" disabled={!baseUrl || (!view.plex.has_token && !token) || busy} onClick={save}>{t('admin.plex.connect')}</Button>
        <Button disabled={!view.plex.configured || busy} onClick={rescan}>{t('admin.plex.readNow')}</Button>
        <Status status={status} className="hda-grow" />
      </div>
      {view.plex.configured ? (
        <p className="hda-section__hint">
          {lib.scanned_at ? t('admin.plex.library', { items: lib.items, movies: lib.movies, ago: formatRelativeSeconds(lib.scanned_at) }) : t('admin.plex.notRead')}
          {lib.error ? ` ${t('admin.plex.lastTry', { error: lib.error })}` : ''}
        </p>
      ) : null}
      {view.plex_rows ? <PlexRowsSource rows={view.plex_rows} onView={onView} /> : null}
    </Section>
  );
}

/** Who fills the rows now, as `admin.plex.rows.active.<who>`. */
const ACTIVE: Record<PlexRowsView['active'], string> = {
  homeframe: 'homeframe',
  publisher: 'publisher',
  none: 'none',
};

/** Who fills the TVs' Plex rows: Homeframe (the default), or a publisher the house already runs. */
function PlexRowsSource({ rows, onView }: { rows: PlexRowsView; onView: (v: SeasonsView) => void }) {
  const { status, run, busy } = useAction();
  const choose = (source: PlexRowsChoice) => run(t('admin.connections.form.saving'), async () => {
    onView(await tvHub.savePlexRows(source));
    return t('admin.plex.rows.saved');
  });
  const when = rows.active === 'publisher' ? rows.publisher_at : rows.built_at;
  const who = t(`admin.plex.rows.active.${ACTIVE[rows.active]}`);
  const now = when ? t('admin.plex.rows.nowWhen', { who, when: formatRelativeSeconds(when) }) : t('admin.plex.rows.now', { who });
  return (
    <div className="hda-row">
      <Field label={t('admin.plex.rows.from')} hint={now + (rows.error && rows.active === 'homeframe' ? ` ${t('admin.plex.lastTry', { error: rows.error })}` : '')}>
        <Select value={rows.source} disabled={busy} onChange={(event) => choose(event.target.value as PlexRowsChoice)}>
          <option value="auto">{t('admin.plex.rows.auto')}</option>
          <option value="homeframe">Homeframe</option>
          <option value="publisher">{t('admin.plex.rows.publisher')}</option>
        </Select>
      </Field>
      <Status status={status} className="hda-grow" />
    </div>
  );
}
