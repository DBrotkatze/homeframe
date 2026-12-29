/**
 * Where a device is used (#359): opened from Jump to, the boards, rules,
 * alerts and screens that name one Home Assistant device, each a link to
 * where it is changed (backend core/device_uses.py). Asked of the server on
 * open, so a board saved a moment ago is in it.
 */

import { useEffect, useState } from 'react';
import { Dialog as DialogPrimitive } from 'radix-ui';

import { api, type DeviceUse } from '../api';
import { whereSaid, usesLine } from '../lib/deviceUses';
import { t } from '../../src/core/i18n.js';
import { Button } from './ui/ad';
import { ShownId } from './ui/ShownId';

let host: ((device: { id: string; name: string } | null) => void) | null = null;

/** Open the list for one device (its id and its name as the house says it). */
export function openDeviceUses(id: string, name: string): void {
  host?.({ id, name });
}

const GROUPS: DeviceUse['kind'][] = ['board', 'rule', 'alert', 'screen'];

export function DeviceUsesHost() {
  const [device, setDevice] = useState<{ id: string; name: string } | null>(null);
  const [uses, setUses] = useState<DeviceUse[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    host = setDevice;
    return () => { host = null; };
  }, []);
  useEffect(() => {
    if (!device) return undefined;
    let live = true;
    setUses(null);
    setError(null);
    Promise.resolve()
      .then(() => api.deviceUses(device.id))
      .then((body) => { if (live) setUses(body.uses[device.id] ?? []); })
      .catch((cause: Error) => { if (live) setError(cause.message); });
    return () => { live = false; };
  }, [device]);

  const close = () => setDevice(null);
  return (
    <DialogPrimitive.Root open={device !== null} onOpenChange={(open) => { if (!open) close(); }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="hda-dialog__scrim">
          <DialogPrimitive.Content className="hda-dialog hda-uses" aria-describedby="hda-uses-line" data-device-uses={device?.id ?? ''}>
            <DialogPrimitive.Title className="hda-dialog__title">
              <bdi>{device?.name}</bdi> <ShownId id={device?.id} />
            </DialogPrimitive.Title>
            <p className="hda-dialog__body" id="hda-uses-line" role="status">
              {error ? t('admin.jump.uses.error', { error }) : uses === null ? t('admin.jump.uses.loading') : usesLine(uses)}
            </p>
            {uses?.length ? GROUPS.filter((kind) => uses.some((use) => use.kind === kind)).map((kind) => (
              <section key={kind} className="grid gap-2xs" aria-labelledby={`hda-uses-${kind}`}>
                <h3 className="hda-cap m-0" id={`hda-uses-${kind}`}>{t(`admin.jump.uses.group.${kind}`)}</h3>
                <ul className="hda-uses__list">
                  {uses.filter((use) => use.kind === kind).map((use, index) => (
                    <li key={`${use.id}-${use.where}-${index}`}>
                      <a className="hda-link" href={use.href} onClick={close} dir="auto">{use.name}</a>
                      <span className="text-sm text-ink-2">{whereSaid(use)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )) : null}
            <div className="hda-dialog__actions">
              <Button variant="quiet" onClick={close}>{t('admin.jump.uses.close')}</Button>
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Overlay>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
