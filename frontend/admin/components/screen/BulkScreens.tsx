/**
 * Several screens changed at once (#359): tick them in the list, pick what to
 * change (night hours, theme, text size, profile) and apply it to all of them
 * (lib/bulkScreens.ts). The tick boxes show once there are more than `MANY`
 * walls and tablets (lib/listTools.ts): a house with three screens changes
 * each on its own page.
 */

import { useState } from 'react';

import type { PanelInfo, ProfileId, ScreenTextSize } from '../../api';
import { applyToScreens, type BulkChange, type BulkKind } from '../../lib/bulkScreens';
import { isolate } from '../../../src/core/format.js';
import { t } from '../../../src/core/i18n.js';
import { Button, Field, FIELD_FLOW, Input, Select, Status } from '../ui/ad';
import { useThemes } from '../themes/useThemes';

const NIGHT_MODES = ['off', 'night', 'dim', 'black'];
const TEXT_SIZES: ScreenTextSize[] = ['house', 'standard', 'large', 'larger'];
const PROFILES: ProfileId[] = ['adult', 'kid', 'guest', 'simple'];

type Said = { tone: 'busy' | 'ok' | 'error'; message: string } | null;

/** The tick box on a screen's row: its name says which screen it ticks. */
export function TickScreen({ panel, ticked, onTick }: { panel: Pick<PanelInfo, 'id' | 'name'>; ticked: boolean; onTick: (on: boolean) => void }) {
  return (
    <label className="hda-tick" data-tick-screen={panel.id}>
      <input
        type="checkbox"
        checked={ticked}
        aria-label={t('admin.bulk.tick', { name: isolate(panel.name) })}
        onChange={(event) => onTick(event.target.checked)}
      />
    </label>
  );
}

/**
 * The bar over the list: how many are ticked, Tick all and Clear, and the
 * change to apply once one is. `only` keeps it to one kind of change (the
 * house's Night page offers night hours alone).
 */
export function BulkScreens({ panels, ticked, onTicked, onApplied, only }: {
  /** Every wall and tablet the list shows, in its order. */
  panels: PanelInfo[];
  ticked: Set<string>;
  onTicked: (next: Set<string>) => void;
  /** After a change: the list reads its screens again. */
  onApplied: () => void;
  only?: BulkKind;
}) {
  const chosen = panels.filter((panel) => ticked.has(panel.id));
  const [kind, setKind] = useState<BulkKind>(only ?? 'night');
  const [night, setNight] = useState({ start: '22:00', end: '06:30', mode: 'night' });
  const [theme, setTheme] = useState('');
  const [size, setSize] = useState<ScreenTextSize>('house');
  const [profile, setProfile] = useState<ProfileId>('adult');
  const [said, setSaid] = useState<Said>(null);
  const { library } = useThemes();
  const halfNight = Boolean(night.start) !== Boolean(night.end);
  const busy = said?.tone === 'busy';

  const change = (): BulkChange => (
    kind === 'night' ? { kind, ...night }
      : kind === 'theme' ? { kind, theme: theme || null }
        : kind === 'text' ? { kind, size }
          : { kind, profile });

  const apply = async () => {
    setSaid({ tone: 'busy', message: t('admin.bulk.applying', { count: chosen.length }) });
    const result = await applyToScreens(chosen, change());
    onApplied();
    if (!result.failed.length) {
      setSaid({ tone: 'ok', message: t('admin.bulk.applied', { count: result.changed.length }) });
      return;
    }
    setSaid({
      tone: 'error',
      message: t('admin.bulk.someFailed', {
        count: result.changed.length,
        names: result.failed.map((failed) => `${isolate(failed.name)} (${failed.error})`).join(', '),
      }),
    });
  };

  const all = chosen.length === panels.length;
  return (
    <div className="hda-bulk grid gap-sm" data-bulk-screens="" aria-label={t('admin.bulk.region')} role="region">
      <div className="flex flex-wrap items-center gap-x-sm gap-y-xs">
        <span className="text-sm text-ink-2" role="status">
          {chosen.length ? t('admin.bulk.ticked', { count: chosen.length }) : t('admin.bulk.hint')}
        </span>
        <Button size="sm" variant="quiet" onClick={() => onTicked(all ? new Set() : new Set(panels.map((panel) => panel.id)))}>
          {all ? t('admin.bulk.clear') : t('admin.bulk.tickAll', { count: panels.length })}
        </Button>
        {chosen.length && !all ? (
          <Button size="sm" variant="quiet" onClick={() => onTicked(new Set())}>{t('admin.bulk.clear')}</Button>
        ) : null}
      </div>
      {chosen.length ? (
        <div className="hda-surface hda-surface--inset grid gap-md" data-bulk-form="">
          <h3 className="hda-h3 m-0">{t('admin.bulk.title', { count: chosen.length })}</h3>
          <div className={FIELD_FLOW}>
            {only ? null : (
              <Field label={t('admin.bulk.what')}>
                <Select value={kind} onChange={(event) => { setKind(event.target.value as BulkKind); setSaid(null); }}>
                  <option value="night">{t('admin.bulk.kind.night')}</option>
                  <option value="theme">{t('admin.bulk.kind.theme')}</option>
                  <option value="text">{t('admin.bulk.kind.text')}</option>
                  <option value="profile">{t('admin.bulk.kind.profile')}</option>
                </Select>
              </Field>
            )}
            {kind === 'night' ? (
              <>
                <div className="hda-fields hda-fields--pair flex-[0_1_20rem]">
                  <Field label={t('admin.screen.night.from')}>
                    <Input type="time" value={night.start} onChange={(event) => setNight({ ...night, start: event.target.value })} />
                  </Field>
                  <Field label={t('admin.screen.night.until')} error={halfNight ? t('admin.screen.night.bothTimes') : undefined}>
                    <Input type="time" value={night.end} onChange={(event) => setNight({ ...night, end: event.target.value })} />
                  </Field>
                </div>
                <Field label={t('admin.screen.night.atNight')}>
                  <Select value={night.mode} onChange={(event) => setNight({ ...night, mode: event.target.value })}>
                    {NIGHT_MODES.map((mode) => <option key={mode} value={mode}>{t(`admin.screen.nightMode.${mode}`)}</option>)}
                  </Select>
                </Field>
              </>
            ) : kind === 'theme' ? (
              <Field label={t('admin.bulk.kind.theme')}>
                <Select value={theme} onChange={(event) => setTheme(event.target.value)}>
                  <option value="">{t('admin.bulk.theme.follow')}</option>
                  {(library?.themes ?? []).map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
                </Select>
              </Field>
            ) : kind === 'text' ? (
              <Field label={t('admin.bulk.kind.text')}>
                <Select value={size} onChange={(event) => setSize(event.target.value as ScreenTextSize)}>
                  {TEXT_SIZES.map((one) => (
                    <option key={one} value={one}>{one === 'house' ? t('admin.screen.textSize.houseOwn') : t(`admin.screen.textSize.${one}`)}</option>
                  ))}
                </Select>
              </Field>
            ) : (
              <Field label={t('admin.bulk.kind.profile')} hint={t('admin.bulk.profile.hint')}>
                <Select value={profile} onChange={(event) => setProfile(event.target.value as ProfileId)}>
                  {PROFILES.map((one) => <option key={one} value={one}>{t(`admin.permissions.profile.${one}`)}</option>)}
                </Select>
              </Field>
            )}
          </div>
          <div className="hda-row flex-wrap">
            <Button variant="primary" state={busy ? 'loading' : 'idle'} disabled={busy || (kind === 'night' && halfNight)} onClick={() => void apply()}>
              {t('admin.bulk.apply', { count: chosen.length })}
            </Button>
            <Status status={said} className="hda-grow" />
          </div>
        </div>
      ) : null}
    </div>
  );
}
