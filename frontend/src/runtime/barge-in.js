/**
 * Talking over an answer, decided on the screen (#241): the same for every
 * voice backend, so a person never has to know which one is answering to
 * know whether they may interrupt it.
 *
 * The screen owns the microphone (echo cancellation on, intercom-audio.js)
 * and the speaker, so it hears the person over its own answer itself, rather
 * than waiting for a provider's own detection. While an answer plays, a few
 * loud chunks in a row are speech: the answer stops at once and a new turn
 * starts. Used by realtime voice (realtime-voice.js) and by Home
 * Assistant's pipeline on a wall (ha-voice-turns.js).
 *
 * The start of an answer is the hard part (#325). The page marks it as
 * playing before any of it reaches the speaker (the speaker's and the
 * microphone's delays: on a tablet the first ~3 chunks are silent), and once
 * it does, echo cancellation takes a moment to catch up: bursts up to ~17k
 * in the first half second, then a few thousand at most. So the answer's
 * first chunks only learn its echo, and nobody can talk over it yet: counted
 * from the first chunk the microphone actually hears something (`AUDIBLE`),
 * or after `AUDIBLE_WAIT` chunks if it never does (echo cancellation took it
 * all out), for `ECHO_LEARN` chunks (~0.7 s). What it learned is the
 * median of those chunks, so a start-up burst does not count as the echo.
 *
 * "Louder than the echo" follows the answer itself: the level the
 * microphone hears while the answer plays is followed slowly (`echo`), and
 * speech over it has to be `ECHO_MARGIN` times that. That matters most for
 * Home Assistant's answer on a wall, which the satellite plays outside the
 * browser, so the browser's echo cancellation does not take it out.
 *
 * `FOLLOW_UP_MS` is the one follow-up window: how long a voice conversation
 * keeps listening after an answer with nothing said, whichever backend.
 */

/** Nothing said and nothing answered for this long: the conversation is over. */
export const FOLLOW_UP_MS = 8_000;
/** Peak level (of 32767) that is somebody talking while nothing plays. */
export const LOUD = 1200;
/**
 * While the answer plays, echo cancellation leaves some of it in the
 * microphone: speech over it must be louder, and last longer.
 */
export const LOUD_OVER_ANSWER = 4000;
/** 64 ms chunks in a row: about a fifth of a second of speech over the answer. */
export const CHUNKS_OVER_ANSWER = 3;
/** Speech over the answer is this many times the answer's own echo. */
export const ECHO_MARGIN = 2.5;
/** How fast the echo level follows (per chunk, of 1). */
const ECHO_FOLLOW = 0.08;
/**
 * The first chunks of an answer the microphone hears only learn its echo,
 * and nobody talks over it yet: about 0.7 s, while echo cancellation
 * catches up with the answer.
 */
export const ECHO_LEARN = 11;
/** Peak level of a chunk that hears the answer (the room alone is far below it). */
export const AUDIBLE = 300;
/** Chunks after the answer starts playing before it counts as heard anyway (~0.5 s). */
export const AUDIBLE_WAIT = 8;

function median(levels) {
  const sorted = [...levels].sort((a, b) => a - b);
  return sorted.length ? sorted[sorted.length >> 1] : 0;
}

export function peak(chunk) {
  let top = 0;
  for (let i = 0; i < chunk.length; i += 1) {
    const v = Math.abs(chunk[i]);
    if (v > top) top = v;
  }
  return top;
}

/**
 * `hear(chunk, answering)` for every microphone chunk; returns 'barge-in'
 * when the person talked over a playing answer (once per answer), 'speech'
 * for a loud chunk otherwise, and '' for quiet.
 */
export function createBargeIn({ loud = LOUD, overAnswer = LOUD_OVER_ANSWER, chunks = CHUNKS_OVER_ANSWER } = {}) {
  let run = 0;
  let fired = false;
  let echo = 0;
  let waited = 0;
  let learning = [];
  let learned = false;
  const clear = () => { run = 0; fired = false; echo = 0; waited = 0; learning = []; learned = false; };
  return {
    hear(chunk, answering) {
      const level = peak(chunk);
      if (!answering) {
        clear();
        return level >= loud ? 'speech' : '';
      }
      if (!learned) {
        // Not on the speaker yet: nothing to learn.
        if (!learning.length && level < AUDIBLE && waited < AUDIBLE_WAIT) {
          waited += 1;
          return level >= loud ? 'speech' : '';
        }
        learning.push(level);
        if (learning.length >= ECHO_LEARN) {
          echo = median(learning);
          learned = true;
        }
        return level >= loud ? 'speech' : '';
      }
      const over = Math.max(overAnswer, echo * ECHO_MARGIN);
      run = level >= over ? run + 1 : 0;
      // The echo is what is heard while nobody talks over it.
      if (run === 0) echo += (level - echo) * ECHO_FOLLOW;
      if (run >= chunks && !fired) {
        fired = true;
        return 'barge-in';
      }
      return level >= loud ? 'speech' : '';
    },
    reset: clear,
    get echo() { return echo; },
  };
}
