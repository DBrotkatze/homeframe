/**
 * The on-screen keyboard's keys load on demand (#327): a focus that beats
 * them still gets the keyboard, the moment they land, and nothing is lost;
 * a close or a blur that comes first calls it off.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const keyboard = () => document.querySelector('.hd-kbd');

/** A fresh copy of the keyboard, its keys not yet fetched. */
async function fresh() {
  vi.resetModules();
  return import('./keyboard.js');
}

function field() {
  const input = document.createElement('input');
  input.type = 'text';
  document.body.append(input);
  return input;
}

/** Press a key the way a finger does (jsdom has no PointerEvent). */
function tap(element) {
  element.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true }));
}

let detach = null;

beforeEach(() => {
  document.body.replaceChildren();
  vi.stubGlobal('requestAnimationFrame', (fn) => fn());
});

afterEach(() => {
  detach?.();
  detach = null;
  vi.unstubAllGlobals();
});

describe('the keys on demand', () => {
  it('opens on the first focus once the keys land, and types into the field', async () => {
    const kb = await fresh();
    detach = kb.attachAutoKeyboard(document);
    const input = field();
    input.focus();
    expect(kb.keyboardPart.loaded).toBeNull();
    await kb.keyboardPart.load();
    expect(keyboard()).not.toBeNull();
    expect(kb.isKeyboardOpen()).toBe(true);
    expect(kb.keyboardField()).toBe(input);
    tap([...document.querySelectorAll('.hd-kbd__key')].find((key) => key.textContent.trim() === 'a'));
    expect(input.value).toBe('a');
    kb.closeKeyboard();
  });

  it('keeps what was typed into the field while the keys were on their way', async () => {
    const kb = await fresh();
    detach = kb.attachAutoKeyboard(document);
    const input = field();
    input.focus();
    // A plugged-in keyboard types into the field itself, keys or no keys.
    input.value = 'ab';
    input.setSelectionRange(2, 2);
    await kb.keyboardPart.load();
    tap([...document.querySelectorAll('.hd-kbd__key')].find((key) => key.textContent.trim() === 'c'));
    expect(input.value).toBe('abc');
    kb.closeKeyboard();
  });

  it('asks once for one field focused twice while waiting', async () => {
    const kb = await fresh();
    const input = field();
    input.focus();
    const first = kb.openKeyboardFor(input);
    const second = kb.openKeyboardFor(input);
    expect(second).toBe(first);
    await kb.keyboardPart.load();
    expect(document.querySelectorAll('.hd-kbd')).toHaveLength(1);
    kb.closeKeyboard();
  });

  it('stays down when the field lost focus before the keys landed', async () => {
    const kb = await fresh();
    detach = kb.attachAutoKeyboard(document);
    const input = field();
    input.focus();
    input.blur();
    await new Promise((done) => setTimeout(done, 0));
    await kb.keyboardPart.load();
    await Promise.resolve();
    expect(keyboard()).toBeNull();
    expect(kb.isKeyboardOpen()).toBe(false);
  });

  it('stays down when it was put away before the keys landed', async () => {
    const kb = await fresh();
    const input = field();
    input.focus();
    kb.openKeyboardFor(input);
    kb.closeKeyboard();
    await kb.keyboardPart.load();
    await Promise.resolve();
    expect(keyboard()).toBeNull();
  });

  it('a bare open waits too, and its close calls it off', async () => {
    const kb = await fresh();
    const onText = vi.fn();
    const session = kb.openKeyboard({ onText });
    session.close();
    await kb.keyboardPart.load();
    await Promise.resolve();
    expect(keyboard()).toBeNull();
    kb.openKeyboard({ onText });
    expect(keyboard()).not.toBeNull();
    kb.closeKeyboard();
  });

  it('fetches nothing for a device with its own keyboard', async () => {
    const kb = await fresh();
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 16; Tablet) Chrome/155' });
    const input = field();
    input.focus();
    kb.openKeyboardFor(input);
    await Promise.resolve();
    expect(kb.keyboardPart.loaded).toBeNull();
    expect(keyboard()).toBeNull();
  });

  it('is not in the start-up bundle: only a dynamic import reaches the keys', () => {
    const src = resolve(import.meta.dirname, '..');
    const facade = readFileSync(resolve(src, 'core/keyboard.js'), 'utf8');
    expect(facade).toContain("import('./keyboard-keys.js')");
    expect(facade).not.toMatch(/^import[^;]*keyboard-keys/m);
  });
});
