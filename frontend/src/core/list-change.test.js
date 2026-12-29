/**
 * List motion at start (#327): until the FLIP's own code is in
 * (core/list-motion.js, an on-demand part), a change to a list is simply made;
 * once it is, the same calls play it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const row = (key) => {
  const node = document.createElement('li');
  node.dataset.key = key;
  node.textContent = key;
  return node;
};

let list;
beforeEach(() => {
  vi.resetModules();
  list = document.createElement('ul');
  list.append(row('a'), row('b'));
  document.body.replaceChildren(list);
});

describe('before the motion is in', () => {
  it('makes the change plainly and plays nothing', async () => {
    const { flipChange, listMotionPart, replaceKeyed } = await import('./list-change.js');
    expect(listMotionPart.loaded).toBeNull();
    expect(flipChange(list, () => list.firstChild.remove())).toEqual([]);
    expect([...list.children].map((node) => node.dataset.key)).toEqual(['b']);
    expect(replaceKeyed(list, [row('c'), null, row('b')])).toEqual([]);
    expect([...list.children].map((node) => node.dataset.key)).toEqual(['c', 'b']);
  });
});

describe('once it is in', () => {
  let played;
  beforeEach(() => {
    played = [];
    // Web Animations and a layout where every row moved, as list-motion.test.js does.
    let top = 0;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => {
      top += 40;
      return { left: 0, top, width: 300, height: 40, right: 300, bottom: top + 40, x: 0, y: top };
    });
    Element.prototype.animate = function animate(frames, options) {
      const animation = { id: '', frames, options, cancel: vi.fn(), onfinish: null, oncancel: null, element: this };
      played.push(animation);
      return animation;
    };
    Element.prototype.getAnimations = function getAnimations() { return played.filter((a) => a.element === this); };
    window.matchMedia = () => ({ matches: false });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    delete Element.prototype.animate;
    delete Element.prototype.getAnimations;
  });

  it('plays the change through core/list-motion.js, and the list ends the same', async () => {
    const { flipChange, listMotionPart, replaceKeyed } = await import('./list-change.js');
    await listMotionPart.load();
    const added = flipChange(list, () => list.append(row('c')));
    expect(added.length).toBeGreaterThan(0);
    expect([...list.children].map((node) => node.dataset.key)).toEqual(['a', 'b', 'c']);
    const moved = replaceKeyed(list, [row('c'), row('b'), row('a')]);
    expect(moved.length).toBeGreaterThan(0);
    expect([...list.children].map((node) => node.dataset.key)).toEqual(['c', 'b', 'a']);
  });

  it('is the same check and timings either way', async () => {
    const change = await import('./list-change.js');
    const motion = await change.listMotionPart.load();
    for (const name of ['motionOn', 'glidesOn', 'motionMs', 'motionEase', 'keyOf']) expect(motion[name]).toBe(change[name]);
  });
});
