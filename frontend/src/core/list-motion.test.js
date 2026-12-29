/**
 * Lists that show what happened (#373, core/list-motion.js).
 *
 * Two things are worth pinning, and neither is "it animates": the end state
 * is the list as it would be with no motion at all (every glide ends at the
 * row's resting transform and keeps nothing, so the layout a fit test
 * measures is the layout from the first frame), and the motion is off where
 * the panel says so — reduced motion, the low tier, the saver, a slow
 * (e-paper) screen, a browser with no Web Animations.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { flipChange, glidesOn, measure, motionOn, play, replaceKeyed } from './list-motion.js';

/** Boxes by key, as the next layout will report them. */
let boxes = new Map();
let calls = [];

function box(element) {
  const key = element.dataset?.key ?? element.dataset?.role;
  return boxes.get(key) ?? { left: 0, top: 0, width: 0, height: 0 };
}

function row(key) {
  const node = document.createElement('li');
  node.dataset.key = key;
  return node;
}

function list(...keys) {
  const container = document.createElement('ul');
  container.dataset.role = 'list';
  container.append(...keys.map(row));
  document.body.append(container);
  return container;
}

const at = (key, top, height = 40) => boxes.set(key, { left: 0, top, width: 300, height });

beforeEach(() => {
  boxes = new Map([['list', { left: 0, top: 0, width: 300, height: 400 }]]);
  calls = [];
  document.body.replaceChildren();
  delete document.documentElement.dataset.tier;
  delete document.documentElement.dataset.thMotion;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function rect() {
    const b = box(this);
    return { ...b, right: b.left + b.width, bottom: b.top + b.height, x: b.left, y: b.top };
  });
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get() { return box(this).width; } });
  Element.prototype.animate = function animate(frames, options) {
    const animation = { id: '', frames, options, cancel: vi.fn(), onfinish: null, oncancel: null, element: this };
    calls.push(animation);
    return animation;
  };
  Element.prototype.getAnimations = function getAnimations() { return calls.filter((a) => a.element === this); };
  window.matchMedia = () => ({ matches: false });
});

afterEach(() => {
  vi.restoreAllMocks();
  delete Element.prototype.animate;
  delete Element.prototype.getAnimations;
  delete HTMLElement.prototype.offsetWidth;
});

describe('when there is motion to spend', () => {
  it('is on by default and off on the low tier, under the saver, with reduced motion and on a slow screen', () => {
    expect(motionOn(document)).toBe(true);
    document.documentElement.dataset.tier = 'low';
    expect(motionOn(document)).toBe(false);
    delete document.documentElement.dataset.tier;

    const root = document.createElement('main');
    root.className = 'hd-root';
    root.dataset.saver = 'clock';
    document.body.append(root);
    expect(motionOn(document)).toBe(false);
    root.remove();

    window.matchMedia = (query) => ({ matches: query === '(prefers-reduced-motion: reduce)' });
    expect(motionOn(document)).toBe(false);
    window.matchMedia = (query) => ({ matches: query === '(update: slow)' });
    expect(motionOn(document)).toBe(false);
  });

  it('is off in a browser with no Web Animations', () => {
    delete Element.prototype.animate;
    expect(motionOn(document)).toBe(false);
  });

  it('only fades under the minimal theme personality', () => {
    document.documentElement.dataset.thMotion = 'minimal';
    expect(motionOn(document)).toBe(true);
    expect(glidesOn(document)).toBe(false);
  });
});

describe('a change to a list', () => {
  it('glides the rows that stay from where they were, ending where they are and keeping nothing', () => {
    const ul = list('a', 'b', 'c');
    at('a', 0); at('b', 40); at('c', 80);
    flipChange(ul, () => {
      ul.querySelector('[data-key="b"]').remove();
      at('c', 40);
    });
    const glide = calls.find((a) => a.element.dataset.key === 'c');
    expect(glide.frames[0].transform).toBe('translate(0px, 40px)');
    // The end state is the list with no motion: the row at rest, nothing filled.
    expect(glide.frames.at(-1).transform).toBe('none');
    expect(glide.options.fill).toBeUndefined();
    expect(ul.querySelector('[data-key="c"]').style.transform).toBe('');
    // A row that did not move is not touched.
    expect(calls.some((a) => a.element.dataset.key === 'a')).toBe(false);
  });

  it('fades a row that went where it stood, then takes it away', () => {
    const ul = list('a', 'b', 'c');
    at('a', 0); at('b', 40); at('c', 80);
    const gone = ul.querySelector('[data-key="b"]');
    flipChange(ul, () => { gone.remove(); at('c', 40); });
    expect(gone.isConnected).toBe(true);
    expect(gone.getAttribute('aria-hidden')).toBe('true');
    expect(gone.style.top).toBe('40px');
    const fade = calls.find((a) => a.element === gone);
    expect(fade.frames.at(-1).opacity).toBe(0);
    fade.onfinish();
    expect(gone.isConnected).toBe(false);
    // The container it borrowed a position from has it back.
    expect(ul.style.position).toBe('');
    expect([...ul.children].map((n) => n.dataset.key)).toEqual(['a', 'c']);
  });

  it('fades in a row that came, but draws a first list without an entrance', () => {
    const ul = document.createElement('ul');
    ul.dataset.role = 'list';
    document.body.append(ul);
    at('a', 0);
    replaceKeyed(ul, [row('a')]);
    expect(calls).toEqual([]);
    at('b', 40);
    replaceKeyed(ul, [row('a'), row('b')]);
    const enter = calls.find((a) => a.element.dataset.key === 'b');
    expect(enter.frames[0].opacity).toBe(0);
    expect(enter.frames.at(-1).opacity).toBe(1);
  });

  it('measures nothing for a repaint of the same rows in the same order', () => {
    const ul = list('a', 'b');
    at('a', 0); at('b', 40);
    const spy = Element.prototype.getBoundingClientRect;
    spy.mockClear();
    replaceKeyed(ul, [row('a'), row('b')]);
    expect(spy).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it('makes the change and moves nothing where motion is off', () => {
    window.matchMedia = () => ({ matches: true });
    const ul = list('a', 'b', 'c');
    at('a', 0); at('b', 40); at('c', 80);
    const gone = ul.querySelector('[data-key="b"]');
    flipChange(ul, () => { gone.remove(); at('c', 40); });
    expect(calls).toEqual([]);
    expect(gone.isConnected).toBe(false);
    expect([...ul.children].map((n) => n.dataset.key)).toEqual(['a', 'c']);
  });

  it('fans a newcomer out from beside the face before it', () => {
    const ul = list('a');
    boxes.set('a', { left: 0, top: 0, width: 48, height: 48 });
    boxes.set('b', { left: 60, top: 0, width: 48, height: 48 });
    replaceKeyed(ul, [row('a'), row('b')], { enter: 'fan' });
    const fan = calls.find((a) => a.element.dataset.key === 'b');
    expect(fan.frames[0].transform).toBe('translate(-60px, 0px) scale(0.6)');
    expect(fan.frames.at(-1).transform).toBe('none');
  });

  it('reads rows in the container’s own pixels when it is zoomed', () => {
    const ul = list('a');
    boxes.set('list', { left: 0, top: 0, width: 480, height: 400 });
    Object.defineProperty(ul, 'offsetWidth', { configurable: true, value: 300 });
    at('a', 80);
    expect(measure(ul).get('a').y).toBe(50);
  });

  it('plays nothing back for a list it never measured', () => {
    const ul = list('a');
    expect(play(ul, new Map())).toEqual([]);
  });
});
