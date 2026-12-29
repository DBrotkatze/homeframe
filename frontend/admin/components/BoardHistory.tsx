/**
 * A board's history (#359, backend core/board_history.py): each published
 * version with who published it and what it changed from the one before, and
 * a look at one before rolling back to it.
 *
 * The look is the real runtime in the device frame, the board's draft drawn
 * with that version's window and arrangement posted to it, the same lever
 * Rooms' preview and Arrange mode use (`?draft=1&arrange=draft`,
 * runtime/preview-arrange.js): nothing is saved, published or sent to a
 * screen. Beside it, what rolling back would change on the screens now.
 */

import { useEffect, useState } from 'react';

import { api, type VersionChanges, type VersionPreview, type VersionSummary } from '../api';
import type { Arrange, DeviceProfile, NamedPages } from '../types';
import { isolate } from '../../src/core/format.js';
import { formatLocale, t } from '../../src/core/i18n.js';
import { Button, Chip, Status } from './ui/ad';
import { DevicePreview, StageStrip, type Stage } from './ui/DevicePreview';

/** At most this many tile names in a line; the rest are counted. */
const NAMED = 3;

function list(names: string[]): string {
  const shown = names.slice(0, NAMED).map((name) => isolate(name));
  const more = names.length - shown.length;
  const parts = more > 0 ? [...shown, t('admin.board.history.more', { count: more })] : shown;
  return new Intl.ListFormat(formatLocale(), { type: 'conjunction' }).format(parts);
}

const TILE_CHANGES = ['added', 'copied', 'removed', 'moved', 'resized', 'hidden', 'shown', 'pinned', 'unpinned'] as const;

/** "Added Front door and Garage; moved Lights", in the order the screens would notice. */
export function changesLine(changes: VersionChanges | undefined): string {
  if (!changes) return '';
  if (changes.first) return t('admin.board.history.first');
  const parts: string[] = [];
  if (changes.renamed) parts.push(t('admin.board.history.renamed', { from: isolate(changes.renamed.from), to: isolate(changes.renamed.to) }));
  for (const kind of TILE_CHANGES) {
    const names = changes[kind] ?? [];
    if (names.length) parts.push(t(`admin.board.history.${kind}`, { list: list(names), count: names.length }));
  }
  if (changes.settings) parts.push(t('admin.board.history.settings'));
  return parts.length ? parts.join('; ') : t('admin.board.history.same');
}

function when(at: string): string {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString(formatLocale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** The versions, newest first, each with who, what and its two verbs. */
export function VersionBar({
  boardId,
  boardName,
  versions,
  profile,
  onRollback,
  onDismiss,
}: {
  boardId: string;
  boardName: string;
  versions: VersionSummary[];
  /** The board's screen size, for the look's device frame. */
  profile: DeviceProfile | undefined;
  onRollback: (version: number) => void;
  onDismiss: () => void;
}) {
  const [looking, setLooking] = useState<number | null>(null);
  return (
    <section className="hda-surface hda-surface--inset grid gap-md" aria-labelledby="board-history-title" data-board-history="">
      <div className="flex flex-wrap items-baseline justify-between gap-sm">
        <h2 className="hda-h3 m-0" id="board-history-title">{t('admin.board.versions')}</h2>
        <Button variant="quiet" size="sm" onClick={onDismiss}>{t('admin.board.dismiss')}</Button>
      </div>
      {versions.length === 0 ? <p className="m-0 text-sm text-ink-2">{t('admin.board.versions.none')}</p> : (
        <ol className="m-0 grid list-none gap-sm p-0">
          {versions.map((version) => (
            <li key={version.version} className="grid gap-2xs border-b border-rule pb-sm last:border-b-0 last:pb-0" data-version={version.version}>
              <p className="m-0 flex flex-wrap items-baseline gap-x-sm gap-y-3xs">
                <strong className="tabular-nums">{t('admin.board.history.version', { version: version.version })}</strong>
                <span className="text-sm text-ink-2 tabular-nums">{when(version.updated_at)}</span>
                <span className="text-sm text-ink-2">
                  {version.by_name ? t('admin.board.history.by', { name: isolate(version.by_name) }) : t('admin.board.history.byUnknown')}
                </span>
                {version.live ? <Chip tone="ok">{t('admin.board.history.live')}</Chip> : null}
              </p>
              <p className="m-0 text-sm">
                {version.restored_from ? `${t('admin.board.history.restored', { version: version.restored_from })} ` : ''}
                {changesLine(version.changes)}
              </p>
              <div className="flex flex-wrap gap-xs">
                <Button size="sm" aria-expanded={looking === version.version} onClick={() => setLooking(looking === version.version ? null : version.version)}>
                  {looking === version.version ? t('admin.board.history.hide') : t('admin.board.history.look')}
                </Button>
                {version.live ? null : (
                  <Button size="sm" variant="quiet" onClick={() => onRollback(version.version)}>
                    {t('admin.board.rollback')}
                  </Button>
                )}
              </div>
              {looking === version.version ? (
                <VersionLook
                  boardId={boardId}
                  boardName={boardName}
                  version={version.version}
                  live={Boolean(version.live)}
                  profile={profile}
                  onRollback={() => onRollback(version.version)}
                />
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** One version drawn in the device frame, and what rolling back to it would change. */
function VersionLook({ boardId, boardName, version, live, profile, onRollback }: {
  boardId: string;
  boardName: string;
  version: number;
  live: boolean;
  profile: DeviceProfile | undefined;
  onRollback: () => void;
}) {
  const [seen, setSeen] = useState<VersionPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>('day');
  useEffect(() => {
    let live = true;
    Promise.resolve().then(() => api.getVersion(boardId, version))
      .then((found) => { if (live) setSeen(found); })
      .catch((cause: Error) => { if (live) setError(cause.message); });
    return () => { live = false; };
  }, [boardId, version]);
  if (error) return <Status status={{ tone: 'error', message: t('admin.board.history.lookFailed', { error }) }} />;
  if (!seen) return <Status status={{ tone: 'busy', message: t('admin.board.history.looking') }} />;
  return (
    <div className="grid gap-sm" data-version-look={version}>
      <div className="max-w-[36rem] min-w-0">
        <DevicePreview
          boardId={boardId}
          kind="wall"
          width={profile?.width}
          height={profile?.height}
          stage={stage}
          title={t('admin.board.history.lookTitle', { name: isolate(boardName), version })}
          query={{ draft: '1', arrange: 'draft' }}
          arrange={(seen.arrange ?? null) as Arrange | null}
          namedPages={(seen.named_pages ?? null) as NamedPages | null}
          window={seen.window}
          windowEntities={seen.entity_ids}
        />
        <StageStrip value={stage} onChange={setStage} label={t('admin.board.stage')} />
      </div>
      <p className="m-0 text-sm">
        {live ? t('admin.board.history.isLive') : (
          <>
            <strong>{t('admin.board.history.wouldChange')}</strong>{' '}
            {seen.rollback_changes.count === 0 ? t('admin.board.history.wouldSame') : changesLine(seen.rollback_changes)}
          </>
        )}
      </p>
      <p className="m-0 text-xs text-ink-2">{t('admin.board.history.lookHint')}</p>
      {live ? null : (
        <div>
          <Button variant="primary" size="sm" onClick={onRollback}>{t('admin.board.rollback.action', { version })}</Button>
        </div>
      )}
    </div>
  );
}
