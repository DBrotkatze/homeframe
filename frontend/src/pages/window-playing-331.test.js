/* The new-song chip (issue 331): not for the song a board was drawn into,
 * not where the board already says it, and drawn only where it can be seen. */
import { describe, expect, it } from 'vitest';
import { onGlass, trackNews } from './window-playing.js';

describe('when a track is news', () => {
  it('is never before the face is ready, nor for the first track known after', () => {
    // Drawn on hello with no states: no song. Then the snapshot, with one.
    let at = trackNews(undefined, null, { ready: false });
    expect(at).toEqual({ last: undefined, show: false });
    at = trackNews(at.last, 'speaker|First', { ready: true });
    expect(at).toEqual({ last: 'speaker|First', show: false });
    // A new song after that is news.
    expect(trackNews(at.last, 'speaker|Second')).toEqual({ last: 'speaker|Second', show: true });
    // The same song again, or none, is not.
    expect(trackNews('speaker|First', 'speaker|First').show).toBe(false);
    expect(trackNews('speaker|First', null)).toEqual({ last: null, show: false });
  });

  it('is quiet where the board already says it, and asks only for a new track', () => {
    let asked = 0;
    const quiet = () => { asked += 1; return true; };
    expect(trackNews('speaker|First', 'speaker|Second', { quiet })).toEqual({ last: 'speaker|Second', show: false });
    expect(trackNews('speaker|Second', 'speaker|Second', { quiet }).show).toBe(false);
    expect(asked).toBe(1);
  });
});

describe('a line on the glass', () => {
  const box = (top, height, width = 300) => () => ({ top, bottom: top + height, height, width, left: 0, right: width });

  it('is as drawn where there is no layout to ask', () => {
    const root = document.createElement('div');
    const line = document.createElement('div');
    root.append(line);
    expect(onGlass(line, root)).toBe(true);
  });

  it('is not where it has no box, or a column that clips it cuts it off', () => {
    const root = document.createElement('div');
    const lines = document.createElement('div');
    const first = document.createElement('div');
    const cut = document.createElement('div');
    lines.style.overflow = 'hidden';
    lines.append(first, cut);
    root.append(lines);
    document.body.append(root);
    root.getBoundingClientRect = box(0, 480, 800);
    lines.getBoundingClientRect = box(100, 60);
    first.getBoundingClientRect = box(100, 30);
    cut.getBoundingClientRect = box(130, 40);
    expect(onGlass(first, root)).toBe(true);
    expect(onGlass(cut, root)).toBe(false);
    first.getBoundingClientRect = box(0, 0, 0);
    expect(onGlass(first, root)).toBe(false);
    root.remove();
  });
});
