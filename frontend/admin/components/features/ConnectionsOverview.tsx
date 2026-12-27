/**
 * Settings → Connections, by dependency (ADMIN-UX-PLAN §16.2): what the
 * features that are on rely on, or what is set up, each with its state, the
 * features it serves and where it is set up: a form on this page, another
 * admin page (a screen is added from Screens, a calendar link from Calendars
 * & weather), Home Assistant, or the device or network itself. A connection
 * nothing uses and nobody set up is left out (#332): the forms for those are
 * folded away under "More connections".
 */

import type { DependencyState as DepState } from '../../api/features';
import { goTo } from '../../lib/utils';
import { HelpLink } from '../help/HelpSheet';
import { Section } from '../Shell';
import { Button, Empty } from '../ui/ad';
import { CONNECTION_FOR } from './connectionFor';
import { DependencyState } from './DependencyBadge';
import { useFeatures } from './useFeatures';
import { t } from '../../../src/core/i18n.js';

/** Set up or used: a connection somebody relies on, or that is waiting on them. */
export function depInUse(dep: Pick<DepState, 'state' | 'used_by'>): boolean {
  return (dep.used_by?.length ?? 0) > 0 || dep.state === 'working' || dep.state === 'configured' || dep.state === 'not_working';
}

/** Another admin page where it is set up: Homeframe's own sources, a screen, the network. */
const ADMIN_PAGE: Record<string, string> = {
  calendar_links: '#/settings/sources', calendar_accounts: '#/settings/sources',
  open_meteo: '#/settings/sources', weather_services: '#/settings/sources', homeframe_lists: '#/settings/sources',
  raspberry_pi: '#/screens/add/pi', android_tablet: '#/screens/add', android_tv: '#/screens/add',
  eink_device: '#/screens/add', esp_touch_panel: '#/screens/add',
  trusted_network: '#/settings/network', reverse_proxy: '#/settings/network', forward_auth: '#/settings/network',
};

/** Kinds Home Assistant holds, and the devices it is where they are set up. */
const IN_HA_KINDS = new Set(['homeassistant', 'ha_integration', 'sensor_role']);
const IN_HA_IDS = new Set(['smart_plug', 'ble_proxies', 'voice_pipeline']);

export type DepWhere = { href: string } | { words: string } | null;

/** Where a dependency with no form on this page is set up. Never "In Home
 * Assistant" for a Raspberry Pi or a tablet (#332): a screen is added from
 * Screens, a device's own setting is on the device. */
export function whereSetUp(dep: Pick<DepState, 'id' | 'kind'>): DepWhere {
  const page = ADMIN_PAGE[dep.id];
  if (page) return { href: page };
  if (IN_HA_KINDS.has(dep.kind) || IN_HA_IDS.has(dep.id)) return { words: t('admin.connections.where.ha') };
  if (dep.kind === 'hardware' || dep.kind === 'device_app') return { words: t('admin.connections.where.device') };
  if (dep.kind === 'network') return { words: t('admin.connections.where.network') };
  // A service with no form here (go2rtc, Frigate+): its article says where.
  return null;
}

export function ConnectionsOverview() {
  const catalog = useFeatures();
  if (!catalog) return null;
  const names = new Map(catalog.features.map((feature) => [feature.id, feature.name]));
  // What is in use (a feature that is on relies on it, or it is set up); worst first.
  const rank = { not_working: 0, found: 1, missing: 2, configured: 3, working: 4 } as const;
  const shown = catalog.dependencies
    .filter((dep) => !dep.core && depInUse(dep))
    .sort((a, b) => rank[a.state] - rank[b.state] || a.name.localeCompare(b.name));
  const item = (dep: DepState) => {
    const form = CONNECTION_FOR[dep.id];
    const usedBy = (dep.used_by ?? []).map((id) => names.get(id) ?? id);
    const where = form ? null : whereSetUp(dep);
    const label = dep.state === 'working' ? t('admin.connections.open') : t('admin.connections.setUp');
    return (
      <li key={dep.id} className="hda-dep">
        <div className="hda-dep__lead">
          <strong>{dep.name}</strong>
          <DependencyState dep={dep} />
        </div>
        <p className="hda-dep__used">
          {usedBy.length
            ? (usedBy.length > 4
              ? t('admin.connections.usedByMore', { names: usedBy.slice(0, 4).join(', '), count: usedBy.length - 4 })
              : t('admin.connections.usedBy', { names: usedBy.join(', ') }))
            : t('admin.connections.usedByNone')}
          {dep.message ? ` ${dep.message}` : ''}
        </p>
        <div className="hda-dep__act">
          {form ? (
            <Button size="sm" onClick={() => goTo(form.section)}>{label}</Button>
          ) : where && 'href' in where ? (
            <a className="hda-btn hda-btn--sm" href={where.href}>{label}</a>
          ) : where ? (
            <span className="hda-dep__where">{where.words}</span>
          ) : null}
          {dep.help ? <HelpLink article={dep.help}>{t('admin.connections.how')}</HelpLink> : null}
        </div>
      </li>
    );
  };
  const working = shown.filter((dep) => dep.state === 'working');
  const todo = shown.filter((dep) => dep.state !== 'working');
  return (
    <Section
      id="connections-overview"
      title={t('admin.connections.overview.title')}
      hint={t('admin.connections.overview.hint')}
    >
      {shown.length === 0 ? <Empty nothingToDo>{t('admin.connections.overview.none')}</Empty> : (
        <>
          {todo.length ? <ul className="hda-deps">{todo.map(item)}</ul> : null}
          {/* What works is folded (#332): on a house with most features on the
              list was mostly "Working", and what needs a hand was lost in it. */}
          {working.length ? (
            <details className="hda-disclosure" data-working-connections="">
              <summary>{t('admin.connections.working', { count: working.length })}</summary>
              <ul className="hda-deps mt-sm">{working.map(item)}</ul>
            </details>
          ) : null}
        </>
      )}
    </Section>
  );
}
