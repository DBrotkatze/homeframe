/**
 * The guide's first two steps, both away from this page: what to buy (or find
 * in a drawer), and flashing the card with Raspberry Pi Imager — every setting
 * Imager asks for, by the name Imager gives it, with one plain line on why.
 *
 * The room is asked here rather than later because it names the Pi: the
 * hostname typed into Imager is what the next step looks for on the network.
 */

import { useEffect } from 'react';

import { suggestHostname, validHostname } from '../../lib/piSetup';
import { On } from '../guide/GuideStep';
import { Field, Input, Note, Select } from '../ui/ad';
import { Step, type StepProps, useRooms } from './common';
import { sentence } from '../../lib/sentence';
import { t } from '../../../src/core/i18n.js';

/** A thing to have, or a name Imager shows, in bold: admin.pi.prepare.on.<name>. */
const on = (name: string) => <On>{t(`admin.pi.prepare.on.${name}`)}</On>;
/** One line of the steps, with its names in bold where the language puts them. */
const line = (id: string, names: Record<string, string>) =>
  sentence(`admin.pi.prepare.${id}`, Object.fromEntries(Object.entries(names).map(([key, name]) => [key, on(name)])));

export function NeedStep({ number, go }: StepProps) {
  return (
    <Step
      number={number}
      title={t('admin.pi.prepare.need.title')}
      lines={[
        line('need.pi', { pi: 'pi' }),
        line('need.screen', { screen: 'screen' }),
        line('need.power', { power: 'power' }),
        line('need.card', { card: 'card' }),
        line('need.computer', { computer: 'computer' }),
        line('need.wifi', { wifi: 'wifi' }),
      ]}
      next={() => go('flash')}
    >
      <Note>{t('admin.pi.prepare.need.time')}</Note>
    </Step>
  );
}

export function FlashStep({ number, saved, update, go }: StepProps) {
  const { rooms, error } = useRooms();
  const hostname = saved.hostname ?? '';

  // The first room until one is picked, and its name for the Pi until one is typed.
  useEffect(() => {
    if (!rooms?.length || saved.room) return;
    const first = rooms[0]!;
    update({ room: first.id, hostname: saved.hostname || suggestHostname(first.name) });
  }, [rooms, saved.room, saved.hostname, update]);

  const pickRoom = (id: string) => {
    const name = rooms?.find((room) => room.id === id)?.name ?? id;
    update({ room: id, hostname: suggestHostname(name) });
  };

  return (
    <Step
      number={number}
      title={t('admin.pi.prepare.flash.title')}
      lines={[
        line('flash.open', { imager: 'imager' }),
        line('flash.os', { device: 'device', system: 'system', lite: 'lite' }),
        line('flash.storage', { storage: 'storage', next: 'next', edit: 'edit' }),
        sentence('admin.pi.prepare.flash.hostname', {
          setting: on('hostname'),
          name: <On>{validHostname(hostname) ? hostname : t('admin.pi.prepare.flash.nameBelow')}</On>,
        }),
        line('flash.user', { setting: 'user' }),
        line('flash.wifi', { setting: 'wireless' }),
        line('flash.locale', { setting: 'locale' }),
        line('flash.ssh', { services: 'services', ssh: 'ssh', password: 'password' }),
        line('flash.write', { save: 'save', yes: 'yes' }),
      ]}
      back={() => go('need')}
      next={() => go('power')}
      nextDisabled={!validHostname(hostname)}
    >
      <div className="hda-fields hda-fields--pair">
        <Field label={t('admin.pi.prepare.room')} hint={error ? t('admin.pi.prepare.room.unread', { error }) : t('admin.pi.prepare.room.hint')}>
          <Select value={saved.room ?? ''} disabled={!rooms?.length} onChange={(event) => pickRoom(event.target.value)}>
            {(rooms ?? []).map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}
          </Select>
        </Field>
        <Field
          label={t('admin.pi.prepare.hostname')}
          error={hostname && !validHostname(hostname) ? t('admin.pi.prepare.hostname.bad') : undefined}
        >
          <Input
            mono
            autoComplete="off"
            value={hostname}
            placeholder="kitchen-screen"
            onChange={(event) => update({ hostname: event.target.value.trim().toLowerCase() })}
          />
        </Field>
      </div>
    </Step>
  );
}
