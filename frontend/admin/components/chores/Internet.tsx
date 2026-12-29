/**
 * Internet time (#345), inside Screen time: each kid's internet minutes a
 * day (with a bedtime that lasts until the morning, and "chores first"),
 * and the network devices that are theirs. A device is what the house's
 * router integration in Home Assistant already has for it: a device tracker
 * that says it is online, and the switch that blocks it (UniFi Network's
 * client switch, FRITZ!Box Tools' "Internet access", a firewall rule's), or
 * a script of the house's own. The router's devices are offered to pick
 * from; the note under them says what each router integration can and
 * can't block. Opt-in: nothing is blocked until the switch here, or the
 * Features page, turns it on.
 */

import { useEffect, useState } from 'react';

import { api } from '../../api';
import { allowanceApi, type Allowance, type AllowanceSetup, type FoundDevice, type NetBlock, type NetDevice, type NetRouter } from '../../api/allowance';
import { BetaNote } from '../features/BetaBadge';
import { featureById, refreshFeatures, useFeatures } from '../features/useFeatures';
import { EntityPicker } from '../EntityPicker';
import { RowMenu } from '../RowMenu';
import { Button, Check, Field, FIELD_FLOW, Input, Note, RowForm, Select, Table } from '../ui/ad';
import { bedtimeWords, minutesWords, RuleForm } from './ScreenTime';
import { consoleId } from './Consoles';
import { isolate } from '../../../src/core/format.js';
import { t } from '../../../src/core/i18n.js';

export const INTERNET_FEATURE = 'internet_time';
const KIND = 'internet';
const ONLINE_DOMAINS = ['device_tracker', 'binary_sensor', 'switch', 'sensor', 'input_boolean'];
const BLOCKS: NetBlock[] = ['off', 'on', 'script', 'none'];
/** The routers the note speaks of, in the order it lists them. */
export const ROUTERS: NetRouter[] = ['unifi', 'fritz', 'opnsense', 'adguard', 'pihole', 'other'];
/** How each router's own switch blocks a device, where it has one. */
const ROUTER_BLOCK: Partial<Record<NetRouter, NetBlock>> = { unifi: 'off', fritz: 'off', opnsense: 'on', adguard: 'script', pihole: 'script' };
const NO_APPS = { blocked: [], free: [] };

type Run = (action: () => Promise<unknown>, message: string) => Promise<boolean>;
type Kid = { id: string; name: string };

function blank(person: string): NetDevice {
  return { id: '', name: '', person, online_entity: '', rate: null, block: 'off', block_entity: '', router: 'other', active: true };
}

/** A found router device as a new device for `person`. */
export function fromFound(found: FoundDevice, person: string): NetDevice {
  return { ...blank(person), name: found.name, online_entity: found.online_entity,
    block: found.block, block_entity: found.block_entity, router: found.router };
}

/** "Turns off switch.tablet" — how a device is blocked, as the table says it. */
export function blockWords(device: NetDevice): string {
  if (device.block === 'none') return t('admin.chores.internet.does.none');
  return t(`admin.chores.internet.does.${device.block}`, { entity: device.block_entity });
}

function DeviceForm({ initial, isNew, kids, onSave, onCancel }: {
  initial: NetDevice; isNew: boolean; kids: Kid[];
  onSave: (device: NetDevice) => void; onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [rate, setRate] = useState(initial.rate === null ? '' : String(initial.rate));
  const sensor = draft.online_entity.startsWith('sensor.');
  const rateValue = rate.trim() === '' ? null : Number(rate);
  const rateOk = !sensor || rateValue === null || (Number.isFinite(rateValue) && rateValue > 0);
  const blockOk = draft.block === 'none' || Boolean(draft.block_entity);
  const ok = Boolean(draft.name.trim()) && Boolean(draft.person) && rateOk && blockOk;
  const setBlock = (block: NetBlock) => setDraft({
    ...draft, block,
    // A switch picked for one way of blocking is still that switch; a script is not a switch.
    block_entity: (block === 'script') === draft.block_entity.startsWith('script.') ? draft.block_entity : '',
  });
  const setRouter = (router: NetRouter) => {
    const way = ROUTER_BLOCK[router];
    setDraft({ ...draft, router, ...(isNew && way && way !== draft.block ? { block: way, block_entity: '' } : {}) });
  };
  return (
    <RowForm reveal title={isNew ? t('admin.chores.internet.form.new') : t('admin.chores.internet.form', { name: isolate(initial.name) })}
      hint={t('admin.chores.internet.form.hint')}>
      <div className={FIELD_FLOW}>
        <Field label={t('admin.chores.internet.name')}>
          <Input value={draft.name} maxLength={40} placeholder={t('admin.chores.internet.name.placeholder')}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
        </Field>
        <Field label={t('admin.chores.internet.person')}>
          <Select value={draft.person} onChange={(event) => setDraft({ ...draft, person: event.target.value })}>
            {kids.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
          </Select>
        </Field>
        <Field label={t('admin.chores.internet.router')} hint={t('admin.chores.internet.router.hint')}>
          <Select value={draft.router} onChange={(event) => setRouter(event.target.value as NetRouter)}>
            {ROUTERS.map((r) => <option key={r} value={r}>{t(`admin.chores.internet.router.${r}`)}</option>)}
          </Select>
        </Field>
      </div>
      <Note>{t(`admin.chores.internet.can.${draft.router}`)}</Note>
      <Field as="div" label={t('admin.chores.internet.online')} hint={t('admin.chores.internet.online.hint')}>
        <EntityPicker label={t('admin.chores.internet.online.pick')} value={draft.online_entity || null} domains={ONLINE_DOMAINS}
          onChange={(id) => setDraft({ ...draft, online_entity: id ?? '' })} />
      </Field>
      {sensor && (
        <Field label={t('admin.chores.internet.rate')} hint={t('admin.chores.internet.rate.hint')}
          error={rateOk ? undefined : t('admin.chores.internet.rate.bad')}>
          <Input type="number" inputMode="decimal" min={0} step="any" placeholder="0.1" value={rate}
            onChange={(event) => setRate(event.target.value)} />
        </Field>
      )}
      <Field label={t('admin.chores.internet.block')} hint={t('admin.chores.internet.block.hint')}>
        <Select value={draft.block} onChange={(event) => setBlock(event.target.value as NetBlock)}>
          {BLOCKS.map((b) => <option key={b} value={b}>{t(`admin.chores.internet.block.${b}`)}</option>)}
        </Select>
      </Field>
      {(draft.block === 'off' || draft.block === 'on') && (
        <Field as="div" label={t('admin.chores.internet.block.switch')}>
          <EntityPicker label={t('admin.chores.internet.block.switchPick')} value={draft.block_entity || null} domains={['switch']}
            onChange={(id) => setDraft({ ...draft, block_entity: id ?? '' })} />
        </Field>
      )}
      {draft.block === 'script' && (
        <Field as="div" label={t('admin.chores.internet.block.scriptWhich')} hint={t('admin.chores.internet.block.scriptHint')}>
          <EntityPicker label={t('admin.chores.internet.block.scriptPick')} value={draft.block_entity || null} domains={['script']}
            onChange={(id) => setDraft({ ...draft, block_entity: id ?? '' })} />
        </Field>
      )}
      {draft.block === 'none' && <Note tone="alert">{t('admin.chores.internet.block.noneWarning')}</Note>}
      <div className="flex flex-wrap gap-xs">
        <Button variant="primary" disabled={!ok}
          onClick={() => onSave({ ...draft, name: draft.name.trim(), rate: sensor ? rateValue : null,
            block_entity: draft.block === 'none' ? '' : draft.block_entity })}>
          {t('admin.chores.house.action.save')}
        </Button>
        <Button variant="quiet" onClick={onCancel}>{t('admin.chores.house.action.cancel')}</Button>
      </div>
    </RowForm>
  );
}

/** What each router integration can and can't block: the admin's note (#345). */
export function RouterNote() {
  return (
    <div className="flex flex-col gap-xs" data-part="router-note">
      <h4 className="hda-h3 m-0">{t('admin.chores.internet.note.title')}</h4>
      <Table>
        <thead><tr>
          <th scope="col">{t('admin.chores.internet.note.col.router')}</th>
          <th scope="col">{t('admin.chores.internet.note.col.can')}</th>
        </tr></thead>
        <tbody>
          {ROUTERS.map((r) => (
            <tr key={r}>
              <td>{t(`admin.chores.internet.router.${r}`)}</td>
              <td>{t(`admin.chores.internet.can.${r}`)}</td>
            </tr>
          ))}
        </tbody>
      </Table>
      <p className="hda-hint m-0">{t('admin.chores.internet.note.everywhere')}</p>
    </div>
  );
}

export function Internet({ setup, kids, nameOf, run }: {
  setup: AllowanceSetup; kids: Kid[]; nameOf: (id: string) => string; run: Run;
}) {
  const [found, setFound] = useState([] as FoundDevice[]);
  const [editingRule, setEditingRule] = useState(null as { person: string | null } | null);
  const [editing, setEditing] = useState(null as { id: string | null; from?: NetDevice } | null);
  const info = featureById(useFeatures(), INTERNET_FEATURE);
  const on = Boolean(setup.internet?.on);
  useEffect(() => {
    if (!on) return;
    allowanceApi.foundInternet().then((got) => setFound(got.devices), () => setFound([]));
  }, [on]);

  const devices = setup.internet?.devices ?? [];
  const now = setup.internet?.now ?? {};
  const rules = setup.allowances.filter((a) => a.kind === KIND);
  const without = kids.filter((k) => !rules.some((r) => r.person === k.id));
  const taken = new Set(devices.map((d) => d.online_entity).filter(Boolean));
  const offered = found.filter((f) => !taken.has(f.online_entity));

  const editedRule: Allowance | null = editingRule
    ? rules.find((r) => r.person === editingRule.person)
      ?? { person: without[0]?.id ?? '', kind: KIND, daily_minutes: 120, weekend_minutes: null, chores_first: false, active: true }
    : null;
  const edited = editing ? editing.from ?? devices.find((d) => d.id === editing.id) ?? blank(kids[0]?.id ?? '') : null;

  const switchOn = (wanted: boolean) => void run(async () => {
    await api.switchFeature(INTERNET_FEATURE, wanted);
    void refreshFeatures();
  }, t('admin.chores.internet.switched', { on: wanted ? 'yes' : 'no' }));
  const saveRule = (rule: Allowance) => void run(() => allowanceApi.saveRule(rule),
    t('admin.chores.internet.minutes.saved', { name: isolate(nameOf(rule.person)) })).then((ok) => ok && setEditingRule(null));
  const saveDevice = (item: NetDevice) => {
    const isNew = !editing?.id;
    const saved = isNew ? { ...item, id: consoleId(item.name, devices.map((d) => d.id)) } : item;
    const list = isNew ? [...devices, saved] : devices.map((d) => (d.id === saved.id ? saved : d));
    void run(() => allowanceApi.saveInternet(list), t('admin.chores.internet.saved', { name: isolate(saved.name) }))
      .then((ok) => ok && setEditing(null));
  };
  const removeDevice = (item: NetDevice) => void run(() => allowanceApi.saveInternet(devices.filter((d) => d.id !== item.id)),
    t('admin.chores.internet.removed', { name: isolate(item.name) }));

  return (
    <div className="flex flex-col gap-sm" data-part="internet">
      <h3 className="hda-h3 m-0">{t('admin.chores.internet.title')}</h3>
      <p className="hda-hint m-0">{t('admin.chores.internet.hint')}</p>
      <Field as="div" label={t('admin.chores.internet.switch')}>
        <Check label={t('admin.chores.internet.switch.label')} checked={on} onChange={(event) => switchOn(event.target.checked)} />
        {info && <BetaNote feature={info} />}
      </Field>
      {on && rules.length > 0 && (
        <Table>
          <thead><tr>
            <th scope="col">{t('admin.chores.wallet.col.person')}</th>
            <th scope="col">{t('admin.chores.screen.col.daily')}</th>
            <th scope="col">{t('admin.chores.screen.col.today')}</th>
            <th scope="col"><span className="hda-sr-only">{t('admin.chores.house.col.actions')}</span></th>
          </tr></thead>
          <tbody>
            {rules.map((rule) => {
              const day = setup.today[rule.person]?.[KIND];
              const name = nameOf(rule.person);
              const live = now[rule.person];
              return (
                <tr key={rule.person}>
                  <td><span className="hda-table__name" dir="auto">{name}</span>{rule.chores_first ? ` · ${t('admin.chores.screen.choresFirst.short')}` : ''}
                    {live?.paused ? ` · ${t('admin.chores.internet.paused')}` : live?.blocked ? ` · ${t('admin.chores.internet.blocked')}` : ''}</td>
                  <td>{rule.weekend_minutes === null ? minutesWords(rule.daily_minutes)
                    : t('admin.chores.screen.withWeekend', { daily: minutesWords(rule.daily_minutes), weekend: minutesWords(rule.weekend_minutes) })}{bedtimeWords(rule.bedtime, rule.morning)}</td>
                  <td>{day?.limited ? t('admin.chores.screen.today', { used: minutesWords(day.used), left: minutesWords(day.left) }) : '—'}</td>
                  <td><div className="hda-table__actions">
                    <Button size="tiny" onClick={() => setEditingRule({ person: rule.person })}>{t('admin.chores.house.action.edit')}</Button>
                    <RowMenu name={name} actions={[
                      { label: t('admin.chores.screen.more15'), onSelect: () => void run(() => allowanceApi.adjust(rule.person, KIND, 15, ''), t('admin.chores.screen.added', { name: isolate(name) })) },
                      { label: t('admin.chores.house.action.delete'), danger: true, onSelect: () => void run(() => allowanceApi.deleteRule(rule.person, KIND), t('admin.chores.internet.minutes.removed', { name: isolate(name) })) },
                    ]} />
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
      {on && editedRule && <RuleForm key={`internet-${editingRule?.person ?? 'new'}`} kind={KIND} initial={editedRule} isNew={!editingRule?.person}
        kids={kids.filter((k) => k.id === editedRule.person || without.some((w) => w.id === k.id))} apps={[]} kidApps={NO_APPS}
        onCancel={() => setEditingRule(null)} onSave={(rule) => saveRule(rule)} />}
      {on && devices.length > 0 && (
        <Table>
          <thead><tr>
            <th scope="col">{t('admin.chores.internet.col.device')}</th>
            <th scope="col">{t('admin.chores.internet.col.person')}</th>
            <th scope="col">{t('admin.chores.internet.col.block')}</th>
            <th scope="col"><span className="hda-sr-only">{t('admin.chores.house.col.actions')}</span></th>
          </tr></thead>
          <tbody>
            {devices.map((item) => (
              <tr key={item.id}>
                <td><span className="hda-table__name" dir="auto">{item.name}</span>
                  {now[item.person]?.counting.includes(item.name) ? ` · ${t('admin.chores.internet.online.now')}` : ''}
                  <div className="hda-hint">{t(`admin.chores.internet.router.${item.router}`)}</div></td>
                <td dir="auto">{nameOf(item.person)}</td>
                <td dir="auto">{blockWords(item)}</td>
                <td><div className="hda-table__actions">
                  <Button size="tiny" onClick={() => setEditing({ id: item.id })}>{t('admin.chores.house.action.edit')}</Button>
                  <RowMenu name={item.name} actions={[
                    { label: t('admin.chores.house.action.delete'), danger: true, onSelect: () => removeDevice(item) },
                  ]} />
                </div></td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {on && edited && <DeviceForm key={editing?.id ?? editing?.from?.online_entity ?? 'new'} initial={edited} isNew={!editing?.id} kids={kids}
        onCancel={() => setEditing(null)} onSave={saveDevice} />}
      {on && (
        <div className="flex flex-wrap gap-xs">
          {without.length > 0 && <Button onClick={() => setEditingRule({ person: null })}>{t('admin.chores.internet.minutes.add')}</Button>}
          {devices.length < 64 && <Button onClick={() => setEditing({ id: null })}>{t('admin.chores.internet.add')}</Button>}
        </div>
      )}
      {on && offered.length > 0 && (
        <Field as="div" label={t('admin.chores.internet.found')} hint={t('admin.chores.internet.found.hint')}>
          <Table>
            <thead><tr>
              <th scope="col">{t('admin.chores.internet.col.device')}</th>
              <th scope="col">{t('admin.chores.internet.col.block')}</th>
              <th scope="col"><span className="hda-sr-only">{t('admin.chores.house.col.actions')}</span></th>
            </tr></thead>
            <tbody>
              {offered.map((item) => (
                <tr key={item.online_entity}>
                  <td><span className="hda-table__name" dir="auto">{item.name}</span>
                    <div className="hda-hint">{t(`admin.chores.internet.router.${item.router}`)}</div></td>
                  <td dir="auto">{item.block === 'none' ? t('admin.chores.internet.found.noSwitch') : t(`admin.chores.internet.does.${item.block}`, { entity: item.block_entity })}</td>
                  <td><Button size="tiny" onClick={() => setEditing({ id: null, from: fromFound(item, kids[0]?.id ?? '') })}>
                    {t('admin.chores.internet.found.give', { name: isolate(item.name) })}</Button></td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Field>
      )}
      {on && <RouterNote />}
    </div>
  );
}
