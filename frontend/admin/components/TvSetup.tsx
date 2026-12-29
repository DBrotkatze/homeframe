/**
 * Adding a TV, as a guide: the room, which kind of TV it is, the TV's own menus
 * (Developer options, then debugging), its address, a live connection check,
 * keeping that connection, installing Homeframe and waiting for its first
 * check-in. Written for someone who has never heard of ADB: every step is a
 * heading, a few short lines with the exact names the TV's menus use, and
 * Back/Next.
 *
 * Two families, two ways in. An NVIDIA Shield or an older Android TV has
 * "Network debugging" on port 5555 and asks on screen whether to allow this
 * computer. A Google TV (Chromecast with Google TV, Google TV Streamer) has
 * "Wireless debugging": it is paired once with a 6-digit code on a short-lived
 * port, then reached on the port its Wireless debugging screen shows.
 *
 * Installing is discovery (read-only; it saves the backup that "Restore Google
 * home" and the install itself need), then deploy, then make-default — the
 * same three routes the TV's page has buttons for. A TV half set up is resumed
 * from its page: the choices made so far are kept in this browser.
 */

import { useCallback, useEffect, useState } from 'react';

import { api, ApiError, type RoomInfo } from '../api';
import { tvHub, type AdbAction, type AdbCheck, type TvInfo } from '../tvhub';
import { AddressPort } from './ui/AddressPort';
import { Button, Field, Input, Note, Select, Status } from './ui/ad';
import { Section } from './Shell';
import { GuideStep, On } from './guide/GuideStep';
import { useAction } from './action';
import { t } from '../../src/core/i18n.js';
import { sentence } from '../lib/sentence';

export type Device = 'shield' | 'google';

type Step = 'room' | 'device' | 'developer' | 'debugging' | 'address' | 'connect' | 'keep' | 'install' | 'done';
const STEPS: Step[] = ['room', 'device', 'developer', 'debugging', 'address', 'connect', 'keep', 'install', 'done'];

/** Slow enough not to queue adb up, fast enough that pressing OK on the TV shows at once. */
export const CHECK_MS = 2000;
/** The first check-in follows a restart of the app, so a little slower. */
export const CHECKIN_MS = 3000;
/** How long the guide waits on the TV, at either end, before offering to try again. */
export const PATIENCE_MS = 3 * 60_000;

export interface Address {
  ip: string;
  port: number;
}

/** "192.0.2.120" or "192.0.2.120:37123"; null when it is not an address. */
export function parseAddress(text: string, defaultPort: number | null): Address | null {
  const match = /^\s*([A-Za-z0-9.-]+)(?::(\d{1,5}))?\s*$/.exec(text);
  const [, ip, given] = match ?? [];
  if (!ip) return null;
  const port = given ? Number(given) : defaultPort;
  if (!port || port > 65535) return null;
  return { ip, port };
}

/** What the TV is, as far as the server knows it: the model its app reported, else the port. */
export function guessDevice(tv: TvInfo): Device | null {
  if (!tv.last_ip) return null;
  const model = String(tv.state.model ?? '');
  if (tv.state.fire_os || /shield/i.test(model)) return 'shield';
  if (/chromecast|google tv|sabrina|boreal|kirkwood/i.test(model)) return 'google';
  return tv.adb_port === 5555 ? 'shield' : 'google';
}

/** The TV page's address box: "", an address, or an address and its port (1-65535); null when neither. */
export function parseTvAddress(text: string): { ip: string; port: number | null } | null {
  if (!text.trim()) return { ip: '', port: null };
  const match = /^\s*([A-Za-z0-9.-]+)(?::(\d{1,5}))?\s*$/.exec(text);
  if (!match) return null;
  const port = match[2] ? Number(match[2]) : null;
  return port !== null && (port < 1 || port > 65535) ? null : { ip: match[1] as string, port };
}

const message = (cause: unknown) =>
  cause instanceof ApiError ? cause.message : String(cause instanceof Error ? cause.message : cause);

/** What went wrong, said as what to do about it. The server's words stay at the end for a helper. */
export function plainError(text: string): string {
  const said = text.toLowerCase();
  if (said.includes('no apk')) {
    return t('admin.tvSetup.error.noApk');
  }
  if (said.includes('ha-tv-token')) {
    return t('admin.tvSetup.error.token');
  }
  if (said.includes('wrong password') || said.includes('6 digits')) {
    return t('admin.tvSetup.error.code');
  }
  if (said.includes('allow') || said.includes('unauthorized') || said.includes('not authorized')) {
    return t('admin.tvSetup.error.refused');
  }
  if (said.includes('timed out') || said.includes('connect') || said.includes('did not answer')) {
    return t('admin.tvSetup.error.silent');
  }
  return t('admin.tvSetup.error.other', { error: text });
}

/**
 * A new TV's name from its room's ("Office TV"): a value in a box the
 * person edits and saves, so without the marks that isolate a name in a
 * sentence.
 */
const tvName = (room: string) => t('admin.tvSetup.defaultName', { room }).replace(/[\u2066-\u2069]/g, '');

/** The guide's progress for a TV, kept in this browser so a half-set-up TV can be resumed. */
interface Saved {
  step?: Step;
  device?: Device;
  address?: string;
}

const savedKey = (id: string) => `hda-tv-setup:${id}`;

function readSaved(id: string): Saved {
  try {
    return JSON.parse(window.localStorage.getItem(savedKey(id)) ?? '{}') as Saved;
  } catch {
    return {};
  }
}

function writeSaved(id: string, saved: Saved | null) {
  try {
    if (saved) window.localStorage.setItem(savedKey(id), JSON.stringify(saved));
    else window.localStorage.removeItem(savedKey(id));
  } catch {
    // Private windows refuse storage: resuming then starts from the device step.
  }
}

export type CheckState =
  | AdbCheck
  | { state: 'checking' }
  | { state: 'timeout' }
  | { state: 'error'; message: string };

/**
 * Asks the server where the TV stands every CHECK_MS, one request at a time,
 * until it is ready, the guide leaves the step, or PATIENCE_MS passes.
 */
export function useTvCheck(id: string, address: Address | null, active: boolean) {
  const [check, setCheck] = useState<CheckState>({ state: 'checking' });
  const [round, setRound] = useState(0);
  const ip = address?.ip;
  const port = address?.port;
  useEffect(() => {
    if (!active || !ip) return undefined;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = Date.now();
    setCheck({ state: 'checking' });
    const poll = async () => {
      let next: CheckState;
      try {
        next = await tvHub.adbCheck(id, { ip, port });
      } catch (cause) {
        next = { state: 'error', message: message(cause) };
      }
      if (!live) return;
      setCheck(next);
      if (next.state === 'ready') return;
      if (Date.now() - started >= PATIENCE_MS) {
        setCheck({ state: 'timeout' });
        return;
      }
      timer = setTimeout(() => void poll(), CHECK_MS);
    };
    void poll();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [id, ip, port, active, round]);
  const retry = useCallback(() => setRound((value) => value + 1), []);
  return { check, retry };
}

/** The live line on the Connect step: what is happening and what to do about it. */
export function CheckMessage({ check, device }: { check: CheckState; device: Device }) {
  const setting = device === 'shield' ? t('admin.tvSetup.menu.networkDebugging') : t('admin.tvSetup.menu.wirelessDebugging');
  switch (check.state) {
    case 'checking':
      return <Note>{t('admin.tvSetup.check.looking')}</Note>;
    case 'unreachable':
      return (
        <Note tone="alert">
          <strong>{t('admin.tvSetup.check.unreachable')}</strong> {t('admin.tvSetup.check.unreachable.do', { setting })}
        </Note>
      );
    case 'unauthorized':
      return (
        <Note tone="accent">
          <strong>{t('admin.tvSetup.check.accept')}</strong> {t('admin.tvSetup.check.accept.do')}
        </Note>
      );
    case 'offline':
      return <Note>{t('admin.tvSetup.check.offline')}</Note>;
    case 'ready':
      return (
        <Note tone="ok">
          {sentence('admin.tvSetup.check.ready', {
            connected: <strong>{t('admin.tvSetup.check.connected')}</strong>,
            model: check.model || t('admin.tvSetup.theTv'),
          })}
        </Note>
      );
    case 'timeout':
      return <Note tone="alert">{t('admin.tvSetup.check.timeout')}</Note>;
    case 'error':
      return <Note tone="alert">{t('admin.tvSetup.errorTrying', { message: plainError(check.message) })}</Note>;
  }
}

/** One step of this guide: the shared step, counted against this guide's steps. */
function Step(props: Omit<Parameters<typeof GuideStep>[0], 'total' | 'labelId'>) {
  return <GuideStep total={STEPS.length} labelId="tv-setup-step" {...props} />;
}

const DEVICES: Device[] = ['shield', 'google'];

const INSTALL: [AdbAction, string][] = [
  ['discover', 'admin.tvSetup.install.discover'],
  ['deploy', 'admin.tvSetup.install.deploy'],
  ['make-default', 'admin.tvSetup.install.default'],
];

/** A TV's own menu name, as the TV spells it in the admin's language. */
const menu = (name: string) => <On>{t(`admin.tvSetup.menu.${name}`)}</On>;

/**
 * The guide. Without `tv` it starts at the room and creates the TV; with one it
 * picks up where this browser left it (or at the device step).
 */
export function TvSetup({ tv, foundAt, start, onAdded, onClose }: {
  tv?: TvInfo;
  /** Where the guide opens for a TV already added, in place of where it was left. */
  start?: Step;
  /** Where a TV found on the network is ("ip", or "ip:port" when Wireless debugging is on). */
  foundAt?: string;
  onAdded?: () => void;
  onClose?: () => void;
}) {
  const [created, setCreated] = useState<{ id: string; name: string } | null>(tv ? { id: tv.id, name: tv.name } : null);
  // Read once: afterwards the guide's own state is the truth and is written back.
  const [saved] = useState<Saved>(() => (tv ? readSaved(tv.id) : {}));
  /** The Connect step's answer: Keep the connection says so when the TV already keeps it. */
  const [readyCheck, setReadyCheck] = useState<AdbCheck | null>(null);
  const [step, setStep] = useState<Step>(
    start ?? (tv ? saved.step && saved.step !== 'room' ? saved.step : tv.last_ip ? 'connect' : 'device' : 'room'),
  );
  const [device, setDevice] = useState<Device | null>(
    saved.device ?? (tv ? guessDevice(tv) : null)
      // Wireless debugging's own port is a Google TV's way in.
      ?? (foundAt?.includes(':') ? 'google' : null),
  );
  const [addressText, setAddressText] = useState(
    saved.address ?? (tv?.last_ip ? (tv.adb_port === 5555 ? tv.last_ip : `${tv.last_ip}:${tv.adb_port}`) : foundAt ?? ''),
  );

  const id = created?.id ?? '';
  const address = parseAddress(addressText, device === 'shield' ? 5555 : null);

  useEffect(() => {
    if (id && step !== 'room' && step !== 'done') writeSaved(id, { step, device: device ?? undefined, address: addressText });
  }, [id, step, device, addressText]);

  const go = (to: Step) => setStep(to);
  const at = STEPS.indexOf(step) + 1;
  const prev = (to: Step) => () => go(to);

  return (
    <div className="hda-stack min-w-0 max-w-(--measure)" data-step={step}>
      {step === 'room' && <RoomStep number={at} onCreated={(made) => { setCreated(made); onAdded?.(); go('device'); }} />}

      {step === 'device' && (
        <Step
          number={at}
          title={t('admin.tvSetup.device.title')}
          lines={[t('admin.tvSetup.device.line')]}
          next={() => go('developer')}
          nextDisabled={!device}
          // A TV this guide just created stays created: going back would add it twice.
          back={tv ? onClose : undefined}
        >
          <div className="grid gap-sm [grid-template-columns:repeat(auto-fit,minmax(min(14rem,100%),1fr))]" role="radiogroup" aria-label={t('admin.tvSetup.device.group')}>
            {DEVICES.map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={device === option}
                className={`hda-surface grid gap-2xs text-start ${device === option ? 'ring-2 ring-accent' : ''}`}
                onClick={() => setDevice(option)}
              >
                <span className="font-semibold text-ink">{t(`admin.tvSetup.device.${option}`)}</span>
                <span className="hda-dim hda-small">
                  {t(`admin.tvSetup.device.${option}.detail`, {
                    setting: t(option === 'shield' ? 'admin.tvSetup.menu.networkDebugging' : 'admin.tvSetup.menu.wirelessDebugging'),
                  })}
                </span>
              </button>
            ))}
          </div>
        </Step>
      )}

      {step === 'developer' && device && (
        <Step
          number={at}
          title={t('admin.tvSetup.developer.title')}
          lines={device === 'shield'
            ? [sentence('admin.tvSetup.developer.open', { menu: menu('shieldAbout') }),
              sentence('admin.tvSetup.developer.select', { menu: menu('build') })]
            : [sentence('admin.tvSetup.developer.open', { menu: menu('googleAbout') }),
              sentence('admin.tvSetup.developer.select', { menu: menu('osBuild') })]}
          back={prev('device')}
          next={() => go('debugging')}
        />
      )}

      {step === 'debugging' && device === 'shield' && (
        <Step
          number={at}
          title={t('admin.tvSetup.debugging.title', { setting: t('admin.tvSetup.menu.networkDebugging') })}
          lines={[sentence('admin.tvSetup.debugging.open', { menu: menu('shieldDeveloper') }),
            sentence('admin.tvSetup.debugging.turnOn', { usb: menu('usbDebugging'), network: menu('networkDebugging') })]}
          back={prev('developer')}
          next={() => go('address')}
        />
      )}
      {step === 'debugging' && device === 'google' && (
        <PairStep
          number={at}
          id={id}
          onAddress={(ip) => { if (!addressText) setAddressText(ip); }}
          back={prev('developer')}
          next={() => go('address')}
        />
      )}

      {step === 'address' && device && (
        <Step
          number={at}
          title={device === 'shield' ? t('admin.tvSetup.address.title') : t('admin.tvSetup.address.titlePort')}
          lines={device === 'shield'
            ? [sentence('admin.tvSetup.address.network', { menu: menu('network') }),
              sentence('admin.tvSetup.address.type', { menu: menu('ipAddress') })]
            : [sentence('admin.tvSetup.address.wireless', { menu: menu('wirelessDebugging') }),
              sentence('admin.tvSetup.address.typePort', { menu: menu('ipAndPort') })]}
          back={prev('debugging')}
          next={() => go('connect')}
          nextDisabled={!address}
        >
          <Field
            as={device === 'shield' ? undefined : 'div'}
            label={device === 'shield' ? t('admin.tvSetup.menu.ipAddress') : t('admin.tvSetup.menu.ipAndPort')}
            // Just the IP so far (carried over from pairing) is a step short, not a mistake.
            hint={!address && parseAddress(addressText, 1) ? t('admin.tvSetup.address.addPort') : undefined}
            error={addressText.trim() && !parseAddress(addressText, 1)
              ? device === 'shield' ? t('admin.tvSetup.address.badIp') : t('admin.tvSetup.address.badIpPort')
              : undefined}
          >
            {device === 'shield' ? (
              <Input
                mono
                inputMode="decimal"
                autoCapitalize="off"
                spellCheck={false}
                autoComplete="off"
                value={addressText}
                placeholder="192.0.2.120"
                onChange={(event) => setAddressText(event.target.value)}
              />
            ) : (
              // The address and its port, each with a keyboard that fits it (#357, #366).
              <AddressPort label={t('admin.tvSetup.menu.ipAndPort')} value={addressText} hostPlaceholder="192.0.2.120" portPlaceholder="37123" onChange={setAddressText} />
            )}
          </Field>
        </Step>
      )}

      {step === 'connect' && device && address && (
        <ConnectStep
          number={at}
          id={id}
          device={device}
          address={address}
          back={prev('address')}
          next={(check) => { setReadyCheck(check); go('keep'); }}
        />
      )}
      {step === 'connect' && !(device && address) && (
        <Step
          number={at}
          title={t('admin.tvSetup.connect')}
          lines={[t('admin.tvSetup.connect.first')]}
          next={() => go('device')}
          nextLabel={t('admin.tvSetup.startAgain')}
        />
      )}

      {step === 'keep' && address && (
        <KeepStep number={at} id={id} address={address} known={readyCheck?.keeps_authorization} back={prev('connect')} next={() => go('install')} />
      )}

      {step === 'install' && address && (
        <InstallStep number={at} id={id} address={address} back={prev('keep')} next={() => { writeSaved(id, null); go('done'); }} />
      )}
      {(step === 'keep' || step === 'install') && !address && (
        <Step
          number={at}
          title={t('admin.tvSetup.connectFirst')}
          lines={[t('admin.tvSetup.noAddress')]}
          next={() => go('address')}
          nextLabel={t('admin.tvSetup.backToAddress')}
        />
      )}

      {step === 'done' && <DoneStep number={at} id={id} name={created?.name ?? ''} onClose={onClose} />}
    </div>
  );

}

function RoomStep({ number, onCreated }: { number: number; onCreated: (made: { id: string; name: string }) => void }) {
  // A TV's room is one of the house's rooms (Home Assistant's areas), the same
  // list the walls use; its id is the room's, which the TV app and HA's
  // scripts key off.
  const [rooms, setRooms] = useState<RoomInfo[] | null>(null);
  const [roomsError, setRoomsError] = useState<string | null>(null);
  const [room, setRoom] = useState('');
  const [name, setName] = useState('');
  // Another TV to start from: its layout, apps, cameras and calendars, with
  // this room's own lights and speaker read from the house.
  const [others, setOthers] = useState<TvInfo[]>([]);
  const [copyFrom, setCopyFrom] = useState('');
  const { status, run, busy } = useAction();
  useEffect(() => {
    tvHub.listTvs().then(setOthers).catch(() => undefined);
    api.listRooms().then(({ rooms: list }) => {
      setRooms(list);
      if (list[0]) { setRoom(list[0].id); setName(tvName(list[0].name)); }
    }).catch((cause: Error) => {
      setRooms([]);
      setRoomsError(cause.message);
    });
  }, []);

  const add = () =>
    run(t('admin.tvSetup.adding'), async () => {
      try {
        await tvHub.createTv({ id: room, room, name: name.trim(), copy_from: copyFrom || undefined });
      } catch (cause) {
        if (cause instanceof ApiError && cause.status === 409) {
          throw new Error(t('admin.tvSetup.room.taken', { room: rooms?.find((entry) => entry.id === room)?.name ?? room }));
        }
        throw cause;
      }
      onCreated({ id: room, name: name.trim() });
      return t('admin.tvSetup.added', { name: name.trim() });
    });

  return (
    <Step
      number={number}
      title={t('admin.tvSetup.room.title')}
      lines={[t('admin.tvSetup.room.line')]}
    >
      <div className="hda-fields hda-fields--pair">
        <Field label={t('admin.tvSetup.room')}>
          <Select
            value={room}
            onChange={(event) => {
              setRoom(event.target.value);
              setName(tvName(rooms?.find((entry) => entry.id === event.target.value)?.name ?? event.target.value));
            }}
            disabled={!rooms?.length}
          >
            {(rooms ?? []).map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </Select>
        </Field>
        <Field label={t('admin.tvSetup.name')}>
          <Input value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        {others.length > 0 && (
          <Field label={t('admin.tvSetup.startFrom')} hint={t('admin.tvSetup.startFrom.hint')}>
            <Select value={copyFrom} onChange={(event) => setCopyFrom(event.target.value)}>
              <option value="">{t('admin.tvSetup.startFrom.house')}</option>
              {others.map((other) => <option key={other.id} value={other.id}>{t('admin.tvSetup.copyOf', { name: other.name })}</option>)}
            </Select>
          </Field>
        )}
      </div>
      <div className="hda-row">
        <Button variant="primary" findable disabled={busy || !name.trim() || !room} state={busy ? 'loading' : 'idle'} onClick={add}>
          {busy ? t('admin.tvSetup.adding') : t('admin.tvSetup.next')}
        </Button>
        <Status
          status={status ?? (roomsError
            ? { tone: 'error', message: t('admin.tvSetup.room.unread', { error: roomsError }) }
            : rooms?.length === 0 ? { tone: 'error', message: t('admin.tvSetup.room.none') } : null)}
          className="hda-grow"
        />
      </div>
    </Step>
  );
}

function PairStep({ number, id, onAddress, back, next }: {
  number: number;
  id: string;
  onAddress: (ip: string) => void;
  back: () => void;
  next: () => void;
}) {
  const [where, setWhere] = useState('');
  const [code, setCode] = useState('');
  const [paired, setPaired] = useState(false);
  const { status, run, busy } = useAction();
  const target = parseAddress(where, null);
  const pair = () =>
    target && run(t('admin.tvSetup.pairing'), async () => {
      try {
        await tvHub.adbPair(id, { ip: target.ip, pair_port: target.port, code: code.trim() });
      } catch (cause) {
        throw new Error(plainError(message(cause)));
      }
      setPaired(true);
      onAddress(target.ip);
      return t('admin.tvSetup.paired');
    });
  return (
    <Step
      number={number}
      title={t('admin.tvSetup.pair.title', { setting: t('admin.tvSetup.menu.wirelessDebugging') })}
      lines={[sentence('admin.tvSetup.pair.open', { menu: menu('googleWireless') }),
        sentence('admin.tvSetup.pair.select', { menu: menu('pairWithCode') }),
        sentence('admin.tvSetup.pair.type', { address: menu('ipAndPort'), code: menu('pairingCode') })]}
      back={back}
      next={next}
      nextDisabled={!paired}
    >
      <div className="hda-fields hda-fields--pair">
        <Field as="div" label={t('admin.tvSetup.menu.ipAndPort')} error={where.trim() && !target ? t('admin.tvSetup.pair.badAddress') : undefined}>
          {/* The address and its port, each with a keyboard that fits it (#357, #366). */}
          <AddressPort label={t('admin.tvSetup.menu.ipAndPort')} value={where} hostPlaceholder="192.0.2.120" portPlaceholder="41234" onChange={setWhere} />
        </Field>
        <Field label={t('admin.tvSetup.menu.pairingCode')}>
          <Input
            mono
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            placeholder="123456"
            onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
          />
        </Field>
      </div>
      <div className="hda-row">
        <Button findable disabled={busy || !target || code.length !== 6} state={busy ? 'loading' : 'idle'} onClick={() => void pair()}>
          {busy ? t('admin.tvSetup.pairing') : t('admin.tvSetup.pair')}
        </Button>
        {!paired && <Button variant="quiet" onClick={() => setPaired(true)}>{t('admin.tvSetup.pair.already')}</Button>}
        <Status status={status} className="hda-grow" />
      </div>
    </Step>
  );
}

function ConnectStep({ number, id, device, address, back, next }: {
  number: number;
  id: string;
  device: Device;
  address: Address;
  back: () => void;
  next: (check: AdbCheck) => void;
}) {
  const { check, retry } = useTvCheck(id, address, true);
  return (
    <Step
      number={number}
      title={t('admin.tvSetup.connect.title')}
      lines={[
        sentence('admin.tvSetup.connect.to', { address: <On>{address.ip}{device === 'google' ? `:${address.port}` : ''}</On> }),
        ...(device === 'shield' ? [t('admin.tvSetup.connect.allow')] : []),
      ]}
      back={back}
      next={check.state === 'ready' ? () => next(check) : undefined}
    >
      <CheckMessage check={check} device={device} />
      {check.state === 'timeout' && <div><Button onClick={retry}>{t('admin.tvSetup.tryAgain')}</Button></div>}
    </Step>
  );
}

function KeepStep({ number, id, address, known, back, next }: {
  number: number;
  id: string;
  address: Address;
  known: boolean | undefined;
  back: () => void;
  next: () => void;
}) {
  const [kept, setKept] = useState<boolean | null>(known ? true : null);
  const { status, run, busy } = useAction();
  const keep = () =>
    run(t('admin.tvSetup.keep.changing'), async () => {
      let result = false;
      try {
        result = (await tvHub.adbKeepAuthorized(id, address)).keeps_authorization;
      } catch {
        result = false;
      }
      setKept(result);
      return result ? t('admin.tvSetup.keep.done') : t('admin.tvSetup.keep.refused');
    });
  return (
    <Step
      number={number}
      title={t('admin.tvSetup.keep.title')}
      lines={[t('admin.tvSetup.keep.why'), t('admin.tvSetup.keep.what')]}
      back={back}
      next={next}
      nextLabel={kept ? t('admin.tvSetup.next') : t('admin.tvSetup.skip')}
    >
      {kept === true && <Note tone="ok">{t('admin.tvSetup.keep.remembered')}</Note>}
      {kept === null && (
        <div className="hda-row">
          <Button variant="primary" disabled={busy} state={busy ? 'loading' : 'idle'} onClick={() => void keep()}>
            {busy ? t('admin.tvSetup.keep.busy') : t('admin.tvSetup.keep.button')}
          </Button>
          <Status status={status} className="hda-grow" />
        </div>
      )}
      {kept === false && (
        <Note tone="accent">
          {sentence('admin.tvSetup.keep.onTv', { developer: menu('developerOptions'), timeout: menu('adbTimeout') })}
        </Note>
      )}
    </Step>
  );
}

type Progress = 'waiting' | 'running' | 'done' | 'failed';

/**
 * The first TV install tells the server where it is, when the admin was opened
 * on a plain LAN address: that address at the TVs' port is what a TV needs.
 * A name (a proxy's, say) may not reach the TVs' port, so it is left for
 * Setup → Network, and the install says so.
 */
async function rememberServerAddress(): Promise<void> {
  try {
    const link = await api.getTvConnection();
    const suggested = link.suggested_lan_url;
    if (!link.lan_url && /^http:\/\/\d{1,3}(\.\d{1,3}){3}:\d+$/.test(suggested)) {
      await api.saveTvConnection({ lan_url: suggested });
    }
  } catch {
    // The install's own answer names what is missing.
  }
}

function InstallStep({ number, id, address, back, next }: {
  number: number;
  id: string;
  address: Address;
  back: () => void;
  next: () => void;
}) {
  const [progress, setProgress] = useState<Progress[]>(INSTALL.map(() => 'waiting'));
  const [error, setError] = useState<string | null>(null);
  const running = progress.includes('running');
  const install = async () => {
    setError(null);
    await rememberServerAddress();
    const marks: Progress[] = INSTALL.map(() => 'waiting');
    for (const [index, [what]] of INSTALL.entries()) {
      marks[index] = 'running';
      setProgress([...marks]);
      try {
        await tvHub.adb(id, what, { ip: address.ip, port: address.port });
      } catch (cause) {
        marks[index] = 'failed';
        setProgress([...marks]);
        setError(plainError(message(cause)));
        return;
      }
      marks[index] = 'done';
      setProgress([...marks]);
    }
    next();
  };
  const mark = { waiting: '', running: '…', done: ' ✓', failed: ' ✕' };
  return (
    <Step
      number={number}
      title={t('admin.tvSetup.install.title')}
      lines={[t('admin.tvSetup.install.line')]}
      back={running ? undefined : back}
    >
      <ol className="m-0 grid gap-2xs ps-[1.4em] text-sm text-ink-2" aria-live="polite" aria-label={t('admin.tvSetup.install.progress')}>
        {INSTALL.map(([what, label], index) => {
          const at = progress[index] ?? 'waiting';
          return (
            <li key={what} className={at === 'running' ? 'text-ink' : undefined} data-progress={at}>
              {t(label)}{mark[at]}
            </li>
          );
        })}
      </ol>
      {error && <Note tone="alert">{error}</Note>}
      <div className="hda-row">
        <Button variant="primary" disabled={running} state={running ? 'loading' : 'idle'} onClick={() => void install()}>
          {running ? t('admin.tvSetup.installing') : error ? t('admin.tvSetup.tryAgain') : t('admin.tvSetup.install')}
        </Button>
      </div>
    </Step>
  );
}

function DoneStep({ number, id, name, onClose }: { number: number; id: string; name: string; onClose?: () => void }) {
  const [tv, setTv] = useState<TvInfo | null>(null);
  const [late, setLate] = useState(false);
  const [round, setRound] = useState(0);
  const arrived = Boolean(tv?.online && tv.app_version);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = Date.now();
    setLate(false);
    const poll = async () => {
      let latest: TvInfo | null = null;
      try {
        latest = await tvHub.getTv(id);
      } catch {
        // A blip while the server restarts is not the TV's answer; ask again.
      }
      if (!live) return;
      if (latest) setTv(latest);
      if (latest?.online && latest.app_version) return;
      if (Date.now() - started >= PATIENCE_MS) {
        setLate(true);
        return;
      }
      timer = setTimeout(() => void poll(), CHECKIN_MS);
    };
    void poll();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [id, round]);

  if (arrived && tv) {
    return (
      <Step
        number={number}
        title={t('admin.tvSetup.done.title', { name: tv.name || name })}
        lines={[t('admin.tvSetup.done.line', { version: tv.app_version })]}
      >
        <div className="hda-row">
          <Button variant="primary" onClick={() => { window.location.hash = `#/screens/tv/${id}`; }}>{t('admin.tvSetup.done.open')}</Button>
          {onClose && <Button variant="quiet" onClick={onClose}>{t('admin.tvSetup.close')}</Button>}
        </div>
      </Step>
    );
  }
  return (
    <Step
      number={number}
      title={t('admin.tvSetup.wait.title')}
      lines={[t('admin.tvSetup.wait.line')]}
    >
      {late ? (
        <>
          <Note tone="alert">{t('admin.tvSetup.wait.late')}</Note>
          <div><Button onClick={() => setRound((value) => value + 1)}>{t('admin.tvSetup.wait.again')}</Button></div>
        </>
      ) : <Note>{t('admin.tvSetup.waitingFor', { name: name || t('admin.tvSetup.theTv') })}</Note>}
    </Step>
  );
}

/** The Screens page's "Add a TV": the guide, from the room on. */
export function AddTv({ onAdded, prefill }: { onAdded: () => void; prefill?: { address: string; round: number } }) {
  const [key, setKey] = useState(0);
  return (
    <Section id="tv-add" title={t('admin.tvSetup.add')} hint={t('admin.tvSetup.add.hint')}>
      <TvSetup key={`${key}:${prefill?.round ?? 0}`} foundAt={prefill?.address} onAdded={onAdded} onClose={() => setKey((value) => value + 1)} />
    </Section>
  );
}
