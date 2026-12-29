/**
 * "?" lists the keyboard shortcuts (#359): Jump to, Save, Undo and this list,
 * as this computer writes them (⌘ on a Mac, Ctrl elsewhere), and the one
 * remembered "Show ids" switch (lib/showIds.ts). Also reached from Jump to,
 * for somebody who does not know "?" yet.
 */

import { useEffect, useState } from 'react';
import { Dialog as DialogPrimitive } from 'radix-ui';

import { setShowIds, useShowIds } from '../lib/showIds';
import { t } from '../../src/core/i18n.js';
import { Button, Switch } from './ui/ad';
import { onApple } from './Shell';

let host: ((open: boolean) => void) | null = null;

export function openShortcuts(): void {
  host?.(true);
}

/** A key held with another, as this computer writes it: "⌘ S", "Ctrl S". */
export function withMod(key: string, apple = onApple()): string {
  // A German keyboard says Strg: the key's name is a word to translate.
  return `${apple ? '⌘' : t('admin.jump.keys.ctrl')} ${key}`;
}

/** The shortcuts, in the order they are listed. */
export function shortcutRows(apple = onApple()): Array<{ keys: string; what: string }> {
  return [
    { keys: withMod('K', apple), what: t('admin.jump.keys.jump') },
    { keys: withMod('S', apple), what: t('admin.jump.keys.save') },
    { keys: withMod('Z', apple), what: t('admin.jump.keys.undo') },
    { keys: apple ? '⌘ ⇧ Z' : withMod(`${t('admin.jump.keys.shift')} Z`, apple), what: t('admin.jump.keys.redo') },
    { keys: '?', what: t('admin.jump.keys.list') },
    { keys: 'Esc', what: t('admin.jump.keys.close') },
  ];
}

export function ShowIdsSwitch() {
  const on = useShowIds();
  return (
    <div className="flex items-center justify-between gap-sm" data-show-ids-switch="">
      <span className="grid gap-3xs">
        <span className="font-semibold">{t('admin.jump.ids.label')}</span>
        <span className="text-sm text-ink-2">{t('admin.jump.ids.hint')}</span>
      </span>
      <Switch checked={on} onChange={setShowIds} label={t('admin.jump.ids.label')} />
    </div>
  );
}

export function ShortcutsHost() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    host = setOpen;
    return () => { host = null; };
  }, []);
  const rows = shortcutRows();
  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="hda-dialog__scrim">
          <DialogPrimitive.Content className="hda-dialog" aria-describedby="hda-keys-hint" data-shortcuts="">
            <DialogPrimitive.Title className="hda-dialog__title">{t('admin.jump.keys.title')}</DialogPrimitive.Title>
            <p className="hda-dialog__body" id="hda-keys-hint">{t('admin.jump.keys.hint')}</p>
            <dl className="hda-keys">
              {rows.map((row) => (
                <div key={row.keys} className="hda-keys__row">
                  <dt><kbd className="hda-kbd">{row.keys}</kbd></dt>
                  <dd>{row.what}</dd>
                </div>
              ))}
            </dl>
            <ShowIdsSwitch />
            <div className="hda-dialog__actions">
              <Button variant="quiet" onClick={() => setOpen(false)}>{t('admin.jump.keys.done')}</Button>
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Overlay>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Typing in a field, where "?" is a question mark and Ctrl S belongs to the page. */
export function typingIn(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el?.tagName) return false;
  return /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable;
}
