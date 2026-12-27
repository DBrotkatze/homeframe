/**
 * Every `hda-*` class the admin puts in a `className` is defined somewhere.
 *
 * Plain JavaScript for the same reason as styles.collision.test.js: it reads
 * files off disk with Node's own modules.
 *
 * A class nobody defines does not error. On 2026-12-08 a stylesheet cleanup
 * dropped `.hda-sr-only`, `.hda-row`, `.hda-stack` and the `[hidden]` rule from
 * styles/base.css, and for weeks setup's buttons ran together and text meant
 * only for screen readers showed on the page (#331). This test reads every
 * admin stylesheet and every admin source file and fails when a page uses an
 * `hda-*` name that no stylesheet has a rule for.
 *
 * Names built at run time (`hda-btn--${tone}`) cannot be checked and are
 * skipped. Some older names are hooks with no rules of their own (a block whose
 * children are styled, or a wrapper that only groups); they are listed in
 * UNSTYLED_ON_PURPOSE. That list only shrinks: a listed name that gains a rule
 * or stops being used fails too, so the list stays honest.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));

/** Names used as plain hooks before this test existed. Don't add to it: define the class. */
const UNSTYLED_ON_PURPOSE = new Set([
  'hda-activity__sentence',
  'hda-brief',
  'hda-brief__commutes',
  'hda-brief__sensor-options',
  'hda-dpad',
  'hda-feature__limited',
  'hda-moments__bell',
  'hda-pair__name',
  'hda-personal-app',
  'hda-picker__area',
  'hda-rotation-preview',
  'hda-rules-testnote',
  'hda-solo-add',
  'hda-solo-cal',
  'hda-solo-cal__edit',
  'hda-solo-cal__lead',
  'hda-solo-code',
  'hda-solo-preview',
  'hda-solo-steps',
  'hda-solo-swatch',
  'hda-unlock',
  'hda-unlock__list',
]);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules') continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

/** The text of every `className=` / `className:` value: a string, a template, or a `{…}` expression. */
function classExpressions(source) {
  const out = [];
  const re = /\bclassName\s*[=:]\s*/g;
  let m;
  while ((m = re.exec(source))) {
    const start = re.lastIndex;
    const open = source[start];
    if (open === '"' || open === "'" || open === '`') {
      const end = source.indexOf(open, start + 1);
      if (end > start) out.push(source.slice(start, end + 1));
    } else if (open === '{') {
      let depth = 0;
      let end = start;
      for (; end < source.length; end++) {
        if (source[end] === '{') depth++;
        else if (source[end] === '}' && --depth === 0) break;
      }
      out.push(source.slice(start, end + 1));
    }
  }
  return out;
}

/** `hda-*` names in a class expression, leaving out ones finished at run time. */
function classNames(expression) {
  const names = [];
  for (const m of expression.matchAll(/(?<![\w$-])(hda-[A-Za-z0-9_-]*[A-Za-z0-9_])(?![\w-]|\$\{)/g)) names.push(m[1]);
  return names;
}

function definedClasses(css) {
  const names = new Set();
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\.(hda-[A-Za-z0-9_-]+)/g)) names.add(m[1]);
  return names;
}

const files = walk(here);
const defined = new Set();
for (const file of files.filter((f) => f.endsWith('.css'))) {
  for (const name of definedClasses(readFileSync(file, 'utf8'))) defined.add(name);
}
/** class name → files that use it */
const used = new Map();
for (const file of files.filter((f) => /\.(tsx?|jsx?)$/.test(f) && !/\.test\./.test(f))) {
  const source = readFileSync(file, 'utf8');
  for (const expression of classExpressions(source)) {
    for (const name of classNames(expression)) {
      if (!used.has(name)) used.set(name, new Set());
      used.get(name).add(relative(here, file));
    }
  }
}

describe('admin classes are defined', () => {
  it('finds the classes (the scan itself works)', () => {
    expect(defined.has('hda-sr-only')).toBe(true);
    expect(used.has('hda-row')).toBe(true);
    expect(classNames(`{cx('hda-btn', on && 'hda-btn--on', \`hda-tone--\${tone}\`)}`)).toEqual(['hda-btn', 'hda-btn--on']);
  });

  it('the shared utilities the markup leans on exist', () => {
    for (const name of ['hda-sr-only', 'hda-row', 'hda-grow', 'hda-stack', 'hda-stack--tight', 'hda-stack--loose', 'hda-flip-rtl']) {
      expect(defined.has(name), name).toBe(true);
    }
    const base = readFileSync(join(here, 'styles/base.css'), 'utf8');
    expect(base).toMatch(/\[hidden\]\s*\{\s*display:\s*none\s*!important;?\s*\}/);
  });

  it('every hda-* class used in a className has a rule', () => {
    const missing = [...used]
      .filter(([name]) => !defined.has(name) && !UNSTYLED_ON_PURPOSE.has(name))
      .map(([name, where]) => `${name} (${[...where].join(', ')})`);
    expect(missing, 'define these in admin/styles, or drop the class').toEqual([]);
  });

  it('the unstyled list only shrinks', () => {
    const stale = [...UNSTYLED_ON_PURPOSE].filter((name) => defined.has(name) || !used.has(name));
    expect(stale, 'remove these from UNSTYLED_ON_PURPOSE').toEqual([]);
  });
});
