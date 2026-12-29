/**
 * Motion that shows what happened (#373): the stylesheet's half.
 *
 * Pinned here: one set of motion tokens, aliased by the admin rather than
 * copied; the tick's drawing is a transform only, and it is off under reduced
 * motion, on the low tier, at night and on a slow (e-paper) screen; nothing on
 * a slow screen animates at all; the drawn to-do box keeps the size the fit
 * tests measure; the admin's new motion is stilled with reduced motion.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { readRuntimeCss } from '../../tools/runtime-css.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '');
const runtime = strip(readRuntimeCss());
const adminTokens = strip(readFileSync(join(here, '../../admin/tokens.css'), 'utf8'));
const primitives = strip(readFileSync(join(here, '../../admin/styles/primitives.css'), 'utf8'));
const shell = strip(readFileSync(join(here, '../../admin/styles/shell.css'), 'utf8'));
// chores.css is an on-demand part: readRuntimeCss reads it where it is named.
const chores = runtime;

/** The body of the first rule whose selector list is exactly `selector`. */
function rule(text, selector) {
  const at = text.indexOf(`${selector} {`);
  if (at < 0) return null;
  const open = text.indexOf('{', at);
  return text.slice(open + 1, text.indexOf('}', open));
}

/** The text of every `@media` block whose query mentions `query`. */
function mediaBlocks(text, query) {
  const out = [];
  let from = 0;
  for (;;) {
    const at = text.indexOf('@media', from);
    if (at < 0) return out;
    const open = text.indexOf('{', at);
    let depth = 1;
    let i = open + 1;
    while (depth && i < text.length) {
      if (text[i] === '{') depth += 1;
      if (text[i] === '}') depth -= 1;
      i += 1;
    }
    if (text.slice(at, open).includes(query)) out.push(text.slice(open + 1, i - 1));
    from = i;
  }
}

describe('one set of motion tokens', () => {
  it('is declared once by the panel, including the exit curve, the draw and the flash', () => {
    for (const token of ['--hd-motion-fast', '--hd-motion-base', '--hd-motion-slow', '--hd-motion-exit', '--hd-motion-draw', '--hd-motion-flash', '--hd-ease', '--hd-ease-exit']) {
      expect(runtime, token).toMatch(new RegExp(`${token}:\\s*[^;]+;`));
    }
  });

  it('is aliased by the admin, not copied', () => {
    const pairs = {
      '--dur-micro': '--hd-motion-fast',
      '--dur-short': '--hd-motion-base',
      '--dur-long': '--hd-motion-slow',
      '--dur-exit': '--hd-motion-exit',
      '--dur-draw': '--hd-motion-draw',
      '--dur-flash': '--hd-motion-flash',
      '--ease-out': '--hd-ease',
      '--ease-in': '--hd-ease-exit',
    };
    for (const [admin, panel] of Object.entries(pairs)) {
      expect(adminTokens, admin).toContain(`${admin}: var(${panel});`);
    }
    // No duration of its own left in the admin's motion block.
    expect(adminTokens).not.toMatch(/--dur-[a-z]+:\s*\d/);
  });

  it('leaves no hand-picked duration on the admin toast', () => {
    expect(rule(primitives, '.hda-toast__body')).not.toMatch(/\d+ms/);
  });
});

describe('the tick that draws itself', () => {
  it('is a transform on a cover, clipped by the ring: nothing lays out', () => {
    const frames = runtime.match(/@keyframes hd-tick-uncover\s*\{([\s\S]*?)\}\s*\}/)?.[1] ?? '';
    expect(frames).toContain('transform');
    expect(frames).not.toMatch(/width|height|top|left|margin|clip-path|stroke/);
    expect(chores).toContain('animation: hd-tick-uncover var(--hd-motion-draw) var(--hd-ease) both');
  });

  it('only plays for a tick a finger just made (data-just), never for a repaint', () => {
    for (const match of runtime.matchAll(/([^{}]+)\{[^}]*animation:\s*hd-tick-uncover/g)) {
      expect(match[1]).toContain('[data-just]');
    }
  });

  it('is not drawn with reduced motion, on a slow screen, on the low tier or at night', () => {
    const reduced = mediaBlocks(runtime, 'prefers-reduced-motion').join('\n');
    const slow = mediaBlocks(runtime, 'update: slow').join('\n');
    for (const block of [reduced, slow]) {
      expect(block).toMatch(/\.hd-chores__tick\[data-just\]::before\s*\{\s*content:\s*none/);
      expect(block).toMatch(/\.hd-todo__check\[data-just\]::after\s*\{\s*content:\s*none/);
    }
    expect(chores).toMatch(/\.hd-win\.is-night \.hd-chores__tick\[data-just\]::before,\s*\[data-tier='low'\] \.hd-chores__tick\[data-just\]::before\s*\{\s*content:\s*none/);
    expect(runtime).toMatch(/\[data-tier='low'\] \.hd-todo__check\[data-just\]::after\s*\{\s*content:\s*none/);
  });

  it('keeps the to-do box the size it was (24px at the scale), so no row changes height', () => {
    const box = rule(runtime, '.hd-todo__check');
    expect(box).toContain('width: calc(24px * var(--hd-scale))');
    expect(box).toContain('height: calc(24px * var(--hd-scale))');
    expect(box).toContain('margin: 0');
  });
});

describe('a slow screen (e-paper)', () => {
  it('animates and transitions nothing at all', () => {
    const blanket = mediaBlocks(runtime, 'update: slow').find((block) => block.includes('*::after'));
    expect(blanket).toMatch(/animation:\s*none !important/);
    expect(blanket).toMatch(/transition:\s*none !important/);
  });
});

describe('the admin', () => {
  it('stills every new effect with reduced motion', () => {
    const reduced = mediaBlocks(primitives, 'prefers-reduced-motion').join('\n');
    for (const piece of ['.hda-flash', '.hda-skeleton', '.hda-btn__saved path', '.hda-lifted', '.hda-status-word', '::details-content', '.hda-table__drawer']) {
      expect(reduced, piece).toContain(piece);
    }
    expect(mediaBlocks(shell, 'prefers-reduced-motion').join('\n')).toContain('.hda-more > li { animation: none !important; }');
  });

  it('lifts a carried row with a shadow, not by moving its neighbors', () => {
    const lift = rule(primitives, '.hda-lifted, [data-lifted]');
    expect(lift).toContain('box-shadow');
    expect(lift).not.toMatch(/margin|top:|height/);
  });
});
