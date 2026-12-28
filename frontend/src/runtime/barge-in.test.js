import { describe, expect, it } from 'vitest';

import {
  AUDIBLE_WAIT, CHUNKS_OVER_ANSWER, createBargeIn, ECHO_LEARN, ECHO_MARGIN, FOLLOW_UP_MS, LOUD_OVER_ANSWER,
} from './barge-in.js';
import { createMicGate, SUSTAIN_CHUNKS } from './mic-gate.js';

const chunk = (level) => new Int16Array(1024).fill(level);

describe('barge-in, the same for every voice backend', () => {
  it('needs speech louder than the echo, for a few chunks, while an answer plays', () => {
    const barge = createBargeIn();
    expect(barge.hear(chunk(2000), false)).toBe('speech');
    expect(barge.hear(chunk(0), false)).toBe('');
    // The answer's first chunks only learn its echo (here: none, so it waits, then learns).
    for (let i = 0; i < AUDIBLE_WAIT + ECHO_LEARN; i += 1) expect(barge.hear(chunk(0), true)).toBe('');
    for (let i = 1; i < CHUNKS_OVER_ANSWER; i += 1) expect(barge.hear(chunk(LOUD_OVER_ANSWER), true)).toBe('speech');
    expect(barge.hear(chunk(LOUD_OVER_ANSWER), true)).toBe('barge-in');
    // Once per answer.
    expect(barge.hear(chunk(LOUD_OVER_ANSWER), true)).toBe('speech');
    barge.reset();
    expect(barge.hear(chunk(2000), true)).toBe('speech');
  });

  it('follows a loud answer\'s own echo, so the answer does not stop itself', () => {
    const barge = createBargeIn();
    // The satellite's answer, heard at 6000 in the microphone (no echo cancellation).
    for (let i = 0; i < 80; i += 1) expect(barge.hear(chunk(6000), true)).not.toBe('barge-in');
    expect(barge.echo).toBeGreaterThan(5000);
    // Somebody talking over it, well louder than that.
    const over = Math.ceil(barge.echo * ECHO_MARGIN) + 100;
    let heard = '';
    for (let i = 0; i < CHUNKS_OVER_ANSWER; i += 1) heard = barge.hear(chunk(Math.min(32767, over)), true);
    expect(heard).toBe('barge-in');
  });

  // Measured on the bedside tablet (#325): the answer is marked as playing
  // before it reaches the speaker (3 silent chunks), then echo cancellation
  // lags its start (bursts of 3.3k, 7.4k, 4.8k, 17k), then steady echo of
  // ~10 to ~2300.
  const steady = (i) => [10, 40, 300, 1200, 2300, 900, 60, 15][i % 8];
  const answerStart = [5, 8, 6, 900, 3300, 7400, 4800, 17000, 5200, 4400, 2300, 1500, 800, 40];

  it('the start of an answer, before echo cancellation catches up, is not talking over it', () => {
    const barge = createBargeIn();
    let t = 0;
    const gate = createMicGate({ echoCancelled: true, clock: () => t });
    const hear = (level) => {
      const out = gate.hear(chunk(level), true);
      t += 64;
      expect(out.barge).toBe(false);
      expect(barge.hear(chunk(level), true)).not.toBe('barge-in');
    };
    answerStart.forEach(hear);
    for (let i = 0; i < 200; i += 1) hear(steady(i));
    expect(barge.echo).toBeLessThan(LOUD_OVER_ANSWER / ECHO_MARGIN);
  });

  it('somebody really talking over it, once the start is past, still stops it', () => {
    const barge = createBargeIn();
    let t = 0;
    const gate = createMicGate({ echoCancelled: true, clock: () => t });
    const hear = (level) => { const out = gate.hear(chunk(level), true); t += 64; return out; };
    answerStart.forEach((level) => { hear(level); barge.hear(chunk(level), true); });
    for (let i = 0; i < 4; i += 1) { hear(steady(i)); barge.hear(chunk(steady(i)), true); }
    const heard = [];
    for (let i = 0; i < 6; i += 1) heard.push(hear(8000).barge);
    expect(heard.indexOf(true)).toBe(SUSTAIN_CHUNKS - 1);
    let fired = -1;
    for (let i = 0; i < 6; i += 1) if (barge.hear(chunk(8000), true) === 'barge-in') fired = i;
    expect(fired).toBe(CHUNKS_OVER_ANSWER - 1);
  });

  it('no barge-in at all in the first chunks the answer is heard, however loud', () => {
    const barge = createBargeIn();
    for (let i = 0; i < 3; i += 1) barge.hear(chunk(0), true);
    for (let i = 0; i < ECHO_LEARN; i += 1) expect(barge.hear(chunk(20000), true)).not.toBe('barge-in');
  });

  it('has one follow-up window', () => {
    expect(FOLLOW_UP_MS).toBe(8000);
  });
});
