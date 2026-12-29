/**
 * Settings → Backup: the nightly backup (#359, backend system/auto_backup.py).
 *
 * Homeframe writes one backup file a night beside its data and keeps the last
 * few; this says whether that is on, when the next one is, when the last one
 * was made and when somebody last downloaded one, and lets any kept copy be
 * downloaded. The copies live on the same disk as what they back up, so the
 * section says plainly that a copy somewhere else is still wanted.
 */

import { useCallback, useEffect, useState } from 'react';

import { api, type BackupCopy, type BackupSchedule as Schedule } from '../api';
import { Section } from './Shell';
import { StatusLine, useAction } from './action';
import { Button, Field, Input, Note, Status, Switch, Table } from './ui/ad';
import { isolate } from '../../src/core/format.js';
import { formatLocale, t } from '../../src/core/i18n.js';

function when(at: string | null | undefined): string {
  if (!at) return '';
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString(formatLocale(), { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function size(bytes: number): string {
  const kb = bytes / 1024;
  return kb < 1024
    ? t('admin.backup.schedule.kb', { size: new Intl.NumberFormat(formatLocale(), { maximumFractionDigits: 0 }).format(Math.max(1, kb)) })
    : t('admin.backup.schedule.mb', { size: new Intl.NumberFormat(formatLocale(), { maximumFractionDigits: 1 }).format(kb / 1024) });
}

/** Hand a kept copy to the browser as the file it is. */
async function download(copy: BackupCopy) {
  const data = await api.backupCopy(copy.name);
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = copy.name;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function BackupSchedule() {
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [at, setAt] = useState('03:00');
  const { status, run, busy } = useAction();

  const read = useCallback(() => {
    Promise.resolve().then(() => api.backupSchedule())
      .then((found) => { setSchedule(found); setAt(found.at); setError(null); })
      .catch((cause: Error) => setError(cause.message));
  }, []);
  useEffect(read, [read]);

  const save = (enabled: boolean, time: string) =>
    run(t('admin.backup.schedule.saving'), async () => {
      const saved = await api.saveBackupSchedule(enabled, time);
      setSchedule(saved);
      setAt(saved.at);
      return enabled ? t('admin.backup.schedule.savedOn', { at: saved.at }) : t('admin.backup.schedule.savedOff');
    });

  const fetchCopy = (copy: BackupCopy) =>
    run(t('admin.backup.schedule.downloading'), async () => {
      await download(copy);
      read();
      return t('admin.backup.schedule.downloaded', { name: isolate(copy.name) });
    });

  return (
    <Section id="backup-nightly" title={t('admin.backup.schedule.title')} hint={t('admin.backup.schedule.hint')}>
      {error ? <Status status={{ tone: 'error', message: t('admin.backup.schedule.readError', { error }) }} /> : null}
      {schedule ? (
        <>
          <div className="flex flex-wrap items-end gap-md" data-backup-schedule="">
            <div className="flex items-center gap-sm">
              <Switch
                checked={schedule.enabled}
                label={t('admin.backup.schedule.switch')}
                disabled={busy}
                onChange={(next) => void save(next, at)}
              />
              <span>{schedule.enabled ? t('admin.backup.schedule.on') : t('admin.backup.schedule.off')}</span>
            </div>
            {schedule.enabled ? (
              <form
                className="flex flex-wrap items-end gap-sm"
                onSubmit={(event) => { event.preventDefault(); void save(true, at); }}
              >
                <Field label={t('admin.backup.schedule.at')}>
                  <Input type="time" required value={at} onChange={(event) => setAt(event.target.value)} className="w-auto" />
                </Field>
                {at !== schedule.at ? (
                  <Button type="submit" size="sm" variant="primary" disabled={busy || !/^\d\d:\d\d$/.test(at)}>{t('admin.backup.schedule.save')}</Button>
                ) : null}
              </form>
            ) : null}
          </div>
          <dl className="m-0 grid gap-2xs text-sm sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-x-md">
            <dt className="text-ink-2">{t('admin.backup.schedule.next')}</dt>
            <dd className="m-0">{schedule.enabled && schedule.next_at ? when(schedule.next_at) : t('admin.backup.schedule.nextOff')}</dd>
            <dt className="text-ink-2">{t('admin.backup.schedule.last')}</dt>
            <dd className="m-0">{schedule.last_copy ? when(schedule.last_copy.at) : t('admin.backup.schedule.lastNone')}</dd>
            <dt className="text-ink-2">{t('admin.backup.schedule.lastDownload')}</dt>
            <dd className="m-0">
              {schedule.last_download
                ? t('admin.backup.schedule.lastDownloadBy', { at: when(schedule.last_download.at), name: isolate(schedule.last_download.by_name) })
                : t('admin.backup.schedule.lastDownloadNone')}
            </dd>
          </dl>
          {schedule.copies.length ? (
            <Table>
              <caption className="sr-only">{t('admin.backup.schedule.kept', { count: schedule.keep })}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('admin.backup.schedule.col.made')}</th>
                  <th scope="col" className="hda-table__hug">{t('admin.backup.schedule.col.size')}</th>
                  <th scope="col" className="hda-table__hug"><span className="sr-only">{t('admin.backup.schedule.col.actions')}</span></th>
                </tr>
              </thead>
              <tbody>
                {schedule.copies.map((copy) => (
                  <tr key={copy.name} data-backup-copy={copy.day}>
                    <td>{when(copy.at)}</td>
                    <td data-label={t('admin.backup.schedule.col.size')} className="tabular-nums">{size(copy.size)}</td>
                    <td>
                      <Button size="sm" disabled={busy} onClick={() => void fetchCopy(copy)} aria-label={t('admin.backup.schedule.downloadOne', { at: when(copy.at) })}>
                        {t('admin.backup.schedule.download')}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ) : null}
          <Note>{t('admin.backup.schedule.elsewhere', { count: schedule.keep })}</Note>
          <StatusLine status={status} />
        </>
      ) : error ? null : <Status status={{ tone: 'busy', message: t('admin.backup.schedule.loading') }} />}
    </Section>
  );
}
