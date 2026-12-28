import { useCallback, useEffect, useState } from 'react';

import { api, ApiError, type HaHooks as Hooks } from '../../api';
import { EntityPicker } from '../EntityPicker';
import { StatusLine, useAction } from '../action';
import { Section } from '../Shell';
import { Button, Note, Status } from '../ui/ad';
import { ActionRow } from './shared';
import { hasMessage, t } from '../../../src/core/i18n.js';

/** What a hook is for, in the admin's language: the server sends its English,
 * the catalogs hold it by id (`admin.haHooks.hook.<id>`); a hook from a newer server
 * that no catalog holds says the server's own words. */
function hookLabel(hook: { id: string; label: string }): string {
  const id = `admin.haHooks.hook.${hook.id}`;
  return hasMessage(id) ? t(id) : hook.label;
}

/**
 * The house's own Home Assistant scripts, for the few things that are each
 * household's business (backend ha/hooks.py). Every one is optional and empty on
 * a new install: Homeframe does the rest itself, through its own connection.
 */
export function HaHooks() {
  const [hooks, setHooks] = useState<Hooks | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const { status, run, busy } = useAction();

  const load = useCallback(() => {
    setLoadError(null);
    api
      .getHaHooks()
      .then((body) => {
        setHooks(body);
        setDraft(body.scripts);
      })
      .catch((problem) => setLoadError((problem as ApiError).message));
  }, []);
  useEffect(load, [load]);

  const changed = hooks !== null && JSON.stringify(draft) !== JSON.stringify(hooks.scripts);
  const save = () =>
    run(t('admin.connections.form.saving'), async () => {
      const saved = await api.saveHaHooks(draft, hooks?.revision);
      setHooks(saved);
      setDraft(saved.scripts);
      return t('admin.haHooks.saved');
    });

  return (
    <Section
      id="connection-ha-hooks"
      title={t('admin.depName.ha_hook_scripts')}
      hint={t('admin.haHooks.hint')}
    >
      {loadError ? (
        <div className="hda-row">
          <Status status={{ tone: 'error', message: t('admin.haHooks.couldNotRead', { error: loadError }) }} className="hda-grow" />
          <Button onClick={load}>{t('admin.connections.form.tryAgain')}</Button>
        </div>
      ) : hooks === null ? null : (
        <>
          <div className="hda-fields hda-fields--pair">
            {hooks.hooks.map((hook) => (
              <EntityPicker
                key={hook.id}
                label={hookLabel(hook)}
                domains={['script']}
                value={draft[hook.id] || null}
                onChange={(id) =>
                  setDraft((current) => {
                    const next = { ...current };
                    if (id) next[hook.id] = id;
                    else delete next[hook.id];
                    return next;
                  })
                }
              />
            ))}
          </div>
          <Note>{t('admin.haHooks.note')}</Note>
          <ActionRow>
            <Button variant="primary" disabled={!changed || busy} onClick={save} state={busy ? 'loading' : 'idle'}>
              {t('admin.connections.form.save')}
            </Button>
          </ActionRow>
        </>
      )}
      <StatusLine status={status} />
    </Section>
  );
}
