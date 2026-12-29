// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  choreLine, choresSheet, countingLines, earnedWords, fedWords, firstPerson, goalsReached, goalWords, grabWords, nextStep, personColour, screenLines, screenWords, savingWords, stepPicture, streakNote, streakWords, tradeWorth, turnWords, unlockWords, walletWords, windowWords,
} from './window-chores.js';

/** A made-up family: Robin (a kid profile) and Alex (a grown-up with one chore). */
function today({ adult = false, robinPoints = 2 } = {}) {
  return {
    date: '2026-11-04',
    adult_here: adult,
    people: [
      { id: 'person_alex', name: 'Alex', kid: false, photo_url: null, crop: {}, points: 0, due: 1, missed_yesterday: 0,
        chores: [{ id: 'bins', name: 'Bins', points: 1, window: {}, state: 'open', once: false }], routines: [] },
      { id: 'local_robin', name: 'Robin', kid: true, photo_url: null, crop: {}, points: robinPoints, due: 2, missed_yesterday: 0,
        chores: [
          { id: 'dishes', name: 'Dishes', points: 3, window: { start: null, end: '18:00' }, state: 'open', once: false },
          { id: 'homework', name: 'Homework', points: 2, window: { start: null, end: '15:00' }, state: 'late', once: false },
        ],
        routines: [{ id: 'bedtime', name: 'Bedtime', points: 1, window: {}, done: false,
          steps: [{ text: 'Teeth', done: true }, { text: 'Story', done: false }] }] },
    ],
    rewards: [
      { id: 'film', name: 'Pick the film', cost: 3, people: [] },
      { id: 'park', name: 'Park trip', cost: 50, people: [] },
      { id: 'alexs', name: 'Lie-in', cost: 1, people: ['person_alex'] },
    ],
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

async function mount(io, opts = {}) {
  const say = vi.fn();
  const built = choresSheet(io, { say, ...opts });
  document.body.replaceChildren(...built.sections);
  built.start();
  await flush();
  return { built, say, root: document.body };
}

const items = (root) => [...root.querySelectorAll('.hd-chores__body .hd-chores__item')];
const chipNamed = (root, text) => [...root.querySelectorAll('.hd-win__chip')].find((c) => c.textContent.includes(text));

afterEach(() => {
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe('the words', () => {
  it('says the window and the points', () => {
    expect(windowWords({ end: '18:00' })).toMatch(/^by 6:00/);
    expect(windowWords({ start: '15:00' })).toMatch(/^after 3:00/);
    expect(windowWords({})).toBe('');
    expect(choreLine({ state: 'late', once: false, window: { end: '15:00' }, points: 2 })).toBe('Late · +2');
    expect(choreLine({ state: 'late', once: true, window: {}, points: 0 })).toBe('Still to do');
    expect(choreLine({ state: 'open', window: {}, points: 1 })).toBe('+1');
  });

  it('opens on the kid with the most still to do', () => {
    expect(firstPerson(today().people)).toBe('local_robin');
    expect(firstPerson([])).toBeNull();
  });
});

describe('the chore chart', () => {
  it('shows a face per person and the chosen one’s day', async () => {
    const io = { today: vi.fn(async () => today()) };
    const { root, built } = await mount(io);
    const faces = [...root.querySelectorAll('.hd-chores__person')];
    expect(faces.map((f) => f.querySelector('b').textContent)).toEqual(['Alex', 'Robin']);
    expect(faces[1].classList.contains('is-chosen')).toBe(true);
    expect(root.querySelector('.hd-chores__points').textContent).toBe('2');
    const rows = items(root);
    expect(rows.map((r) => r.querySelector('.hd-win__row-name').textContent)).toEqual(['Dishes', 'Homework', 'Teeth', 'Story']);
    expect(rows[1].classList.contains('is-late')).toBe(true);
    expect(rows[2].classList.contains('is-done')).toBe(true);
    // Tapping a face is choosing whose chart: no server call.
    faces[0].click();
    expect(items(root).map((r) => r.textContent)).toEqual([expect.stringContaining('Bins')]);
    expect(io.today).toHaveBeenCalledTimes(1);
    built.destroy();
  });

  it('rings a face in the person’s colour from People, and only a real colour', async () => {
    const data = today();
    data.people[0].colour = '#e4572e';
    data.people[1].colour = 'red; background: url(x)';
    const { root, built } = await mount({ today: vi.fn(async () => data) });
    const circles = [...root.querySelectorAll('.hd-chores__person .hd-win__facecircle')];
    expect(circles[0].style.getPropertyValue('--hd-person-colour')).toBe('#e4572e');
    expect(circles[1].style.getPropertyValue('--hd-person-colour')).toBe('');
    expect(personColour({})).toBeNull();
    built.destroy();
  });

  it('a double tap ticks once; it does not take the tick back off (RESP-6)', async () => {
    const io = { today: vi.fn(async () => today()), done: vi.fn(async () => {
      const next = today();
      next.people[1].chores[0].state = 'done';
      return next;
    }) };
    const { root } = await mount(io);
    items(root)[0].click();
    await flush();
    // The second tap lands on the redrawn row, which now says done.
    items(root)[0].click();
    await flush();
    expect(io.done.mock.calls).toEqual([['dishes', true]]);
    expect(items(root)[0].classList.contains('is-done')).toBe(true);
  });

  it('ticks a chore at once, then shows what the server says', async () => {
    let answer;
    const io = { today: vi.fn(async () => today()), done: vi.fn(() => new Promise((resolve) => { answer = resolve; })) };
    const { root } = await mount(io);
    const dishes = items(root)[0];
    dishes.click();
    expect(io.done).toHaveBeenCalledWith('dishes', true);
    expect(dishes.classList.contains('is-done')).toBe(true);
    expect(dishes.classList.contains('is-pending')).toBe(true);
    const next = today({ robinPoints: 5 });
    next.people[1].chores[0].state = 'done';
    next.people[1].due = 1;
    answer(next);
    await flush();
    expect(root.querySelector('.hd-chores__points').textContent).toBe('5');
    expect(items(root)[0].classList.contains('is-done')).toBe(true);
    expect(items(root)[0].getAttribute('aria-pressed')).toBe('true');
  });

  it('puts a refused tick back and says why', async () => {
    const io = {
      today: vi.fn(async () => today()),
      done: vi.fn(async () => { throw Object.assign(new Error("That chore is not on today's list"), { status: 404 }); }),
    };
    const { root, say } = await mount(io);
    items(root)[0].click();
    await flush();
    expect(items(root)[0].classList.contains('is-done')).toBe(false);
    expect(say).toHaveBeenCalledWith("That chore is not on today's list");
  });

  it('ticks a routine step by its place in the list', async () => {
    const io = { today: vi.fn(async () => today()), step: vi.fn(async () => today()) };
    const { root } = await mount(io);
    items(root)[3].click();
    expect(io.step).toHaveBeenCalledWith('bedtime', 1, true);
    items(root)[2].click();
    expect(io.step).toHaveBeenCalledWith('bedtime', 0, false);
  });

  it('cheers, calmly, when everything is done', async () => {
    const view = today();
    view.people[1].chores.forEach((c) => { c.state = 'done'; });
    view.people[1].due = 0;
    const { root } = await mount({ today: async () => view });
    expect(root.querySelector('.hd-chores__cheer').textContent).toBe('Everything done today');
  });

  it('says when nothing is set up', async () => {
    const { root } = await mount({ today: async () => ({ date: '2026-11-04', people: [], rewards: [] }) });
    expect(root.querySelector('.hd-chores__empty').textContent).toMatch(/No chores yet/);
  });
});

describe('spending points', () => {
  it('offers only their rewards, and says how far off the dear ones are', async () => {
    const io = { today: vi.fn(async () => today()), redeem: vi.fn() };
    const { root, say } = await mount(io);
    expect(chipNamed(root, 'Lie-in')).toBeUndefined();
    const park = chipNamed(root, 'Park trip');
    expect(park.classList.contains('is-short')).toBe(true);
    park.click();
    expect(say).toHaveBeenCalledWith('48 points to go');
    expect(io.redeem).not.toHaveBeenCalled();
  });

  it('asks a wall for a grown-up’s PIN, keeps the pad on a wrong one, and spends on the right one', async () => {
    const wrong = Object.assign(new Error("That PIN is not a grown-up's"), { status: 403, code: 'pin_wrong' });
    const spent = today({ robinPoints: 0 });
    const io = {
      today: vi.fn(async () => today({ robinPoints: 3 })),
      redeem: vi.fn().mockRejectedValueOnce(wrong).mockResolvedValueOnce(spent),
    };
    const { root, say } = await mount(io);
    chipNamed(root, 'Pick the film').click();
    expect(root.querySelector('.hd-chores__pin')).not.toBeNull();
    // Too short is refused here, before the server is asked.
    chipNamed(root, '1').click();
    chipNamed(root, 'Spend').click();
    expect(say).toHaveBeenCalledWith('A PIN is at least four digits');
    for (const d of ['2', '3', '9']) chipNamed(root, d).click();
    root.querySelector('[aria-label="Delete"]').click();
    chipNamed(root, '4').click();
    expect(root.querySelector('.hd-chores__pin-dots').textContent).toBe('••••');
    chipNamed(root, 'Spend').click();
    expect(io.redeem).toHaveBeenLastCalledWith('film', 'local_robin', '1234');
    await flush();
    expect(say).toHaveBeenCalledWith("That PIN is not a grown-up's");
    expect(root.querySelector('.hd-chores__pin-dots').textContent.trim()).toBe('');
    for (const d of ['1', '2', '3', '4']) chipNamed(root, d).click();
    chipNamed(root, 'Spend').click();
    await flush();
    expect(root.querySelector('.hd-chores__pin')).toBeNull();
    expect(root.querySelector('.hd-chores__points').textContent).toBe('0');
    expect(say).toHaveBeenLastCalledWith('Pick the film for Robin');
  });

  it('on a grown-up’s phone, a second tap is the approval', async () => {
    const io = { today: vi.fn(async () => today({ adult: true, robinPoints: 3 })), redeem: vi.fn(async () => today({ adult: true, robinPoints: 0 })) };
    const { root, say } = await mount(io);
    const film = chipNamed(root, 'Pick the film');
    film.click();
    expect(film.textContent).toBe('Tap again to spend 3');
    expect(root.querySelector('.hd-chores__pin')).toBeNull();
    film.click();
    expect(io.redeem).toHaveBeenCalledWith('film', 'local_robin');
    await flush();
    expect(say).toHaveBeenCalledWith('Pick the film for Robin');
  });
});

describe('right-to-left names', () => {
  it('isolates a person’s, a chore’s and a reward’s name from the words around them', async () => {
    const view = today();
    view.people[1].name = 'سارة';
    view.people[1].chores[0].name = 'غسل الصحون';
    view.rewards[0].name = 'اختيار الفيلم';
    const { root } = await mount({ today: vi.fn(async () => view) });
    const who = root.querySelectorAll('.hd-chores__person b')[1];
    expect(who.textContent).toBe('سارة');
    expect(who.getAttribute('dir')).toBe('auto');
    expect(items(root)[0].querySelector('.hd-win__row-name').getAttribute('dir')).toBe('auto');
    // "{reward} · 3": the name isolated inside the chip's line, which keeps the window's direction.
    const film = chipNamed(root, 'اختيار الفيلم').querySelector('span');
    expect(film.textContent).toBe('\u2068اختيار الفيلم\u2069 · 3');
    expect(film.hasAttribute('dir')).toBe(false);
  });
});

/** #145: Sam is away, Robin is at home; a dishwasher chore, an unlock and a dog. */
function house() {
  const data = today();
  const robin = data.people[1];
  robin.chores.push({ id: 'dishwasher', name: 'Empty the dishwasher', points: 2, window: { start: null, end: '18:00' }, state: 'open', once: false, sensor: true, due_at: '2026-11-04T18:00:00' });
  robin.grabs = [{ id: 'plants', name: 'Water the plants', points: 4, state: 'open', window: {}, from: 'person_sam', from_name: 'Sam' }];
  robin.unlocks = [{ id: 'screen-time', name: 'Screen time', state: 'locked', off_at: '20:00' }];
  data.pets = [{ id: 'biscuit', name: 'Biscuit', species: 'dog', fed: [] }];
  return data;
}

describe('screen time on the chart (#344)', () => {
  it("says a kid's TV time under their face and on their chart", () => {
    const tv = { allowed: 60, used: 25, left: 35, open: true, gate_open: true, chores_first: false };
    expect(screenWords({ tv })).toEqual(['TV · 35 min left']);
    expect(screenWords({ tv: { ...tv, left: 1 } })).toEqual(['TV · 1 min left']);
    expect(screenWords({ tv: { ...tv, open: false, left: 0 } })).toEqual(['TV · done for today']);
    expect(screenWords({ tv: { ...tv, open: false, gate_open: false, chores_first: true } })).toEqual(['TV · after chores']);
    expect(screenLines({ tv })).toEqual(['TV time today: 25 of 60 min used']);
    // Over (a TV that was off the network) still reads as all of it.
    expect(screenLines({ tv: { ...tv, used: 75 } })).toEqual(['TV time today: 60 of 60 min used']);
    expect(screenWords(undefined)).toEqual([]);
  });

  it('draws them for a kid who has screen time, and nothing for one who has none', async () => {
    const data = today();
    data.people[1].allowances = { tv: { allowed: 60, used: 25, left: 35, open: true, gate_open: true, chores_first: false } };
    const { root, built } = await mount({ today: vi.fn(async () => data) });
    const faces = [...root.querySelectorAll('.hd-chores__person')];
    expect(faces[1].querySelector('.hd-chores__screen').textContent).toBe('TV · 35 min left');
    expect(faces[0].querySelector('.hd-chores__screen')).toBeNull();
    expect(root.querySelector('.hd-chores__screen-line').textContent).toBe('TV time today: 25 of 60 min used');
    built.destroy();
  });
});

describe('bedtime and what is counting (#367)', () => {
  const console_ = { allowed: 60, used: 10, left: 20, open: true, gate_open: true, chores_first: false, bedtime: '20:00' };

  it('says when bedtime ends the time, and that it has', () => {
    const [used, until] = screenLines({ console: console_ });
    expect(used).toBe('Console time today: 10 of 60 min used');
    expect(until).toMatch(/^Console time stops at 8:00\s?PM \(bedtime\)$/);
    expect(screenWords({ console: { ...console_, open: false, left: 0, bedtime_up: true } })).toEqual(['Console · over for tonight']);
    expect(screenLines({ console: { ...console_, bedtime_up: true } })).toEqual(['Console time today: 10 of 60 min used']);
  });

  it("names each console on with the kid playing it, and no one else's", () => {
    const view = { consoles: [
      { id: 'ps5', name: 'PS5', on: true, player: 'local_robin' },
      { id: 'xbox', name: 'Xbox', on: false, player: 'local_robin' },
      { id: 'switch', name: 'Switch', on: true, player: 'local_sam' },
    ] };
    expect(countingLines(view, 'local_robin')).toEqual(['Counting now: PS5']);
    expect(countingLines(view, 'local_kim')).toEqual([]);
    expect(countingLines(null, 'local_robin')).toEqual([]);
  });
});

describe('consoles on the chart (#341)', () => {
  const withConsole = (player = 'person_alex', name = 'Alex') => ({
    ...today(), consoles: [{ id: 'ps5', name: 'PS5', on: true, player, player_name: name }],
  });

  it("says a kid's console time like TV's", () => {
    const console_ = { allowed: 60, used: 40, left: 20, open: true, gate_open: true, chores_first: false };
    expect(screenWords({ console: console_ })).toEqual(['Console · 20 min left']);
    expect(screenLines({ console: console_ })).toEqual(['Console time today: 40 of 60 min used']);
  });

  it('a kid takes the console with a tap', async () => {
    const io = { today: vi.fn(async () => withConsole()), player: vi.fn(async () => withConsole('local_robin', 'Robin')) };
    const { root, say, built } = await mount(io);
    expect([...root.querySelectorAll('.hd-chores__screen-line')].map((p) => p.textContent)).toContain('PS5: Alex is playing');
    chipNamed(root, 'Robin on the PS5').click();
    expect(io.player).toHaveBeenCalledWith('ps5', 'local_robin');
    await flush();
    expect(say).toHaveBeenCalledWith('Robin is on the PS5');
    expect(chipNamed(root, 'on the PS5')).toBeUndefined();
    built.destroy();
  });

  it("a grown-up on a wall takes it with their PIN, and then it isn't counted", async () => {
    const io = { today: vi.fn(async () => withConsole('local_robin', 'Robin')), player: vi.fn(async () => withConsole()) };
    const { root, built } = await mount(io);
    root.querySelectorAll('.hd-chores__person')[0].click();
    chipNamed(root, 'Alex on the PS5').click();
    expect(io.player).not.toHaveBeenCalled();
    expect(root.querySelector('.hd-chores__pin').textContent).toContain("Alex on the PS5: a grown-up's PIN");
    for (const d of ['1', '2', '3', '4']) chipNamed(root, d).click();
    chipNamed(root, 'Switch').click();
    expect(io.player).toHaveBeenCalledWith('ps5', 'person_alex', '1234');
    await flush();
    expect(root.querySelector('.hd-chores__pin')).toBeNull();
    built.destroy();
  });
});

describe('a grown-up adds screen time from the chart (#364)', () => {
  const withTv = (extra = {}) => {
    const data = { ...today(), ...extra };
    data.people[1].allowances = { tv: { allowed: 60, used: 60, left: 0, open: false, gate_open: true, chores_first: false } };
    return data;
  };

  it('on a wall, takes their PIN', async () => {
    const io = { today: vi.fn(async () => withTv()), more: vi.fn(async () => withTv()) };
    const { root, say, built } = await mount(io);
    chipNamed(root, 'TV · +15 min').click();
    expect(io.more).not.toHaveBeenCalled();
    expect(root.querySelector('.hd-chores__pin').textContent).toContain("15 more minutes of TV time for Robin: a grown-up's PIN");
    for (const d of ['1', '2', '3', '4']) chipNamed(root, d).click();
    chipNamed(root, 'Add').click();
    expect(io.more).toHaveBeenCalledWith('local_robin', 'tv', '1234', 15);
    await flush();
    expect(say).toHaveBeenCalledWith('15 more minutes of TV time for Robin today');
    expect(root.querySelector('.hd-chores__pin')).toBeNull();
    built.destroy();
  });

  it("on a grown-up's phone, is a tap; on a kid's own phone, isn't there", async () => {
    const io = { today: vi.fn(async () => withTv({ adult_here: true })), more: vi.fn(async () => withTv()) };
    const { root, built } = await mount(io);
    chipNamed(root, 'TV · +15 min').click();
    expect(io.more).toHaveBeenCalledWith('local_robin', 'tv', null, 15);
    built.destroy();
    const kids = await mount({ today: vi.fn(async () => withTv({ kid_here: true })) });
    expect(chipNamed(kids.root, '+15 min')).toBeUndefined();
    kids.built.destroy();
  });
});

describe("a kid's internet on the chart (#345)", () => {
  const withNet = (internet, extra = {}) => {
    const data = { ...today(), ...extra };
    data.people[1].internet = { devices: 1, paused: false, blocked: false, counting: [], blocks: true, ...internet };
    data.people[1].allowances = { internet: { allowed: 120, used: 30, left: 90, open: true, gate_open: true, chores_first: false,
      ...(internet.paused ? { paused: true } : {}) } };
    return data;
  };

  it('says it is paused under their face, and what is counting', () => {
    expect(screenWords({ internet: { allowed: 60, used: 0, left: 60, open: true, gate_open: true, paused: true } }))
      .toEqual(['Internet · paused']);
    const view = { people: [{ id: 'local_robin', internet: { counting: ['Tablet'] } }],
      consoles: [{ id: 'ps5', name: 'PS5', on: true, player: 'local_robin' }] };
    expect(countingLines(view, 'local_robin')).toEqual(['Counting now: PS5', 'Counting now: Tablet']);
    expect(countingLines(view, 'local_sam')).toEqual([]);
  });

  it('on a wall, pauses with a grown-up\'s PIN', async () => {
    const io = { today: vi.fn(async () => withNet({})), internet: vi.fn(async () => withNet({ paused: true, blocked: true })) };
    const { root, say, built } = await mount(io);
    chipNamed(root, 'Pause internet').click();
    expect(io.internet).not.toHaveBeenCalled();
    expect(root.querySelector('.hd-chores__pin').textContent).toContain("Pause Robin's internet: a grown-up's PIN");
    for (const d of ['1', '2', '3', '4']) chipNamed(root, d).click();
    chipNamed(root, 'Pause').click();
    expect(io.internet).toHaveBeenCalledWith('local_robin', 'pause', '1234');
    await flush();
    expect(say).toHaveBeenCalledWith("Robin's internet is paused");
    const lines = [...root.querySelectorAll('.hd-chores__screen-line')].map((p) => p.textContent);
    expect(lines).toContain('Internet paused');
    expect(chipNamed(root, 'Resume internet')).toBeDefined();
    built.destroy();
  });

  it("on a grown-up's phone, resumes with a tap and says when the day is over", async () => {
    const io = { today: vi.fn(async () => withNet({ paused: true, until: '2026-11-04T19:30:00' }, { adult_here: true })),
      internet: vi.fn(async () => withNet({ blocked: true })) };
    const { root, say, built } = await mount(io);
    const lines = [...root.querySelectorAll('.hd-chores__screen-line')].map((p) => p.textContent);
    expect(lines.some((line) => /^Internet paused until 7:30/.test(line))).toBe(true);
    chipNamed(root, 'Resume internet').click();
    expect(io.internet).toHaveBeenCalledWith('local_robin', 'resume');
    await flush();
    expect(say).toHaveBeenCalledWith("Robin's internet isn't paused, but their internet time is over for today");
    built.destroy();
  });

  it("isn't offered on a kid's own phone, nor for devices that are only counted", async () => {
    const kids = await mount({ today: vi.fn(async () => withNet({}, { kid_here: true })) });
    expect(chipNamed(kids.root, 'Pause internet')).toBeUndefined();
    kids.built.destroy();
    const counted = await mount({ today: vi.fn(async () => withNet({ blocks: false }, { adult_here: true })) });
    expect(chipNamed(counted.root, 'Pause internet')).toBeUndefined();
    counted.built.destroy();
  });
});

describe('chores the house knows about (#145)', () => {
  it('says what a sensor chore, an unlock and a feeding are', () => {
    expect(choreLine({ state: 'open', window: { start: null, end: null }, sensor: true, due_at: '2026-11-05T08:00:00', points: 2 }))
      .toMatch(/^by 8:00.* tomorrow · \+2$/);
    expect(choreLine({ state: 'open', window: {}, offered: true, points: 1 })).toBe('Up for grabs · +1');
    expect(unlockWords({ name: 'Screen time', state: 'locked', off_at: null })).toBe('Finish everything today to unlock Screen time');
    expect(unlockWords({ name: 'Screen time', state: 'unlocked', off_at: '20:00' })).toMatch(/^Screen time is unlocked until 8:00/);
    expect(unlockWords({ name: 'Screen time', state: 'unlocked', off_at: null })).toBe('Screen time is unlocked');
    expect(unlockWords({ name: 'Screen time', state: 'ended', off_at: '20:00' })).toBe('Screen time is over for today');
    expect(fedWords({ fed: [] })).toBe('Not fed yet today');
    expect(fedWords({ fed: [{ at: '2026-11-04T07:12:00', by: 'person_sam', by_name: 'Sam' }] })).toMatch(/^Fed at 7:12.* by Sam$/);
    expect(fedWords({ fed: [{ at: '2026-11-04T07:12:00', by: null, by_name: null }] })).toMatch(/^Fed at 7:12/);
  });

  it('says a chore for anyone is for anyone, with when it is due (#157)', () => {
    expect(grabWords({ open: true, state: 'open', window: {}, points: 2 }).filter(Boolean).join(' · ')).toBe('For anyone · +2');
    expect(grabWords({ open: true, state: 'late', window: { end: '17:00' }, points: 0 }).filter(Boolean).join(' · ')).toBe('For anyone · Late');
    expect(grabWords({ open: true, state: 'open', window: { start: null, end: '17:00' }, points: 1 }).filter(Boolean).join(' · ')).toMatch(/^For anyone · by 5:00.* · \+1$/);
    expect(grabWords({ state: 'open', window: {}, from_name: 'Sam', points: 4 }).filter(Boolean).join(' · ')).toBe('Sam is away · +4');
  });

  it('a tap on a chore for anyone claims it for the chosen face (#157)', async () => {
    const withOpen = () => {
      const data = house();
      data.people[1].grabs = [{ id: 'trash', name: 'Take out the trash', points: 2, state: 'open', window: {}, from: null, from_name: null, open: true }];
      return data;
    };
    const io = { today: vi.fn(async () => withOpen()), claim: vi.fn(async () => house()) };
    const { root } = await mount(io);
    const grab = root.querySelector('.hd-chores__item--grab');
    expect(grab.textContent).toContain('Take out the trash');
    expect(grab.textContent).toContain('For anyone · +2');
    grab.click();
    await flush();
    expect(io.claim).toHaveBeenCalledWith('trash', 'local_robin');
  });

  it('offers an away person’s chore, and a tap claims it for the chosen face', async () => {
    const io = { today: vi.fn(async () => house()), claim: vi.fn(async () => {
      const next = house();
      next.people[1].grabs = [];
      next.people[1].chores.push({ id: 'plants', name: 'Water the plants', points: 4, window: {}, state: 'done', once: false, for: 'person_sam', for_name: 'Sam' });
      return next;
    }) };
    const { root, say } = await mount(io);
    expect(root.querySelector('.hd-chores__unlock').textContent).toBe('Finish everything today to unlock Screen time');
    const grab = root.querySelector('.hd-chores__item--grab');
    expect(grab.textContent).toContain('Water the plants');
    expect(grab.textContent).toContain('Sam is away · +4');
    grab.click();
    await flush();
    expect(io.claim).toHaveBeenCalledWith('plants', 'local_robin');
    expect(say).toHaveBeenCalledWith('Water the plants done by Robin');
    expect(root.querySelector('.hd-chores__item--grab')).toBeNull();
    const claimed = items(root).find((r) => r.textContent.includes('Water the plants'));
    expect(claimed.textContent).toContain('Done for Sam');
  });

  it('feeds a pet once: a second feeding inside two hours is asked for twice', async () => {
    let now = new Date('2026-11-04T07:12:00').getTime();
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    const fedOnce = () => {
      const next = house();
      next.pets[0].fed = [{ at: '2026-11-04T07:12:00', by: 'local_robin', by_name: 'Robin' }];
      return next;
    };
    const io = { today: vi.fn(async () => house()), fed: vi.fn(async () => fedOnce()) };
    const { root, built } = await mount(io);
    const pet = () => root.querySelector('.hd-chores__pet');
    expect(pet().textContent).toContain('Not fed yet today');
    pet().click();
    await flush();
    expect(io.fed).toHaveBeenCalledWith('biscuit', 'local_robin', false);
    expect(pet().textContent).toMatch(/Fed at 7:12.* by Robin/);
    expect(pet().classList.contains('is-done')).toBe(true);

    // Twenty minutes on, somebody else goes to feed the dog.
    now += 20 * 60_000;
    pet().click();
    await flush();
    expect(io.fed).toHaveBeenCalledTimes(1);
    expect(pet().textContent).toContain('Tap again to feed anyway');
    now += 2000;
    pet().click();
    await flush();
    expect(io.fed).toHaveBeenLastCalledWith('biscuit', 'local_robin', true);
    built.destroy();
    clock.mockRestore();
  });
});

describe('goals (#136)', () => {
  /** Robin saving for the film (3 points), with `have` of them so far. */
  function saving(have, more = {}) {
    const data = today({ robinPoints: have, ...more });
    data.pick_goals = true;
    data.people[1].goal = { reward: 'film', name: 'Pick the film', cost: 3, have: Math.min(have, 3), to_go: Math.max(0, 3 - have), reached: have >= 3 };
    return data;
  }

  it('says how far there is to go, and when it is reached', () => {
    expect(goalWords({ to_go: 3, reached: false })).toBe('3 more to go');
    expect(goalWords({ to_go: 1, reached: false })).toBe('1 more to go');
    expect(goalWords({ to_go: 0, reached: true })).toMatch(/^Goal reached/);
  });

  it('a chart with no goals set up has no goal on it at all', async () => {
    const { root } = await mount({ today: vi.fn(async () => today()) });
    expect(root.querySelector('.hd-chores__goal')).toBeNull();
    expect(chipNamed(root, 'Choose a goal')).toBeUndefined();
    expect(root.querySelector('[role="progressbar"]')).toBeNull();
  });

  it('draws a bar and the words beside the balance', async () => {
    const { root } = await mount({ today: vi.fn(async () => saving(2)) });
    const goal = root.querySelector('.hd-chores__goal');
    expect(goal.textContent).toContain('Goal: Pick the film');
    expect(goal.textContent).toContain('2 of 3');
    expect(goal.textContent).toContain('1 more to go');
    const bar = goal.querySelector('[role="progressbar"]');
    expect([bar.getAttribute('aria-valuenow'), bar.getAttribute('aria-valuemax')]).toEqual(['2', '3']);
    expect(bar.firstChild.style.getPropertyValue('--hd-chores-progress')).toBe('67%');
    expect(goal.classList.contains('is-reached')).toBe(false);
    // It sits above the day's rows, under the points.
    expect(goal.previousElementSibling.classList.contains('hd-chores__total')).toBe(true);
  });

  it('says so once, calmly, when a tick reaches the goal, and marks the reward to approve', async () => {
    const io = { today: vi.fn(async () => saving(0)), done: vi.fn(async () => saving(3)) };
    const { root, say } = await mount(io);
    items(root)[0].click();
    await flush();
    expect(say).toHaveBeenCalledTimes(1);
    expect(say).toHaveBeenCalledWith('Robin reached a goal: Pick the film');
    const goal = root.querySelector('.hd-chores__goal');
    expect(goal.classList.contains('is-reached')).toBe(true);
    expect(goal.textContent).toMatch(/Goal reached/);
    expect(chipNamed(root, 'Pick the film · 3').classList.contains('is-goal')).toBe(true);
    // Reached before and reached still is not news.
    expect(goalsReached(saving(3), saving(3))).toEqual([]);
    expect(goalsReached(null, saving(3))).toEqual([]);
  });

  it('offers a goal to pick where the house uses goals, from their own rewards', async () => {
    const data = today();
    data.pick_goals = true;
    const io = { today: vi.fn(async () => data), goal: vi.fn(async () => saving(2)) };
    const { root } = await mount(io);
    chipNamed(root, 'Choose a goal').click();
    const offered = [...root.querySelectorAll('.hd-chores__reward')].map((c) => c.textContent);
    expect(offered).toEqual(['Pick the film · 3', 'Park trip · 50']);
    expect(chipNamed(root, 'No goal')).toBeUndefined();
    chipNamed(root, 'Pick the film').click();
    await flush();
    expect(io.goal).toHaveBeenCalledWith('local_robin', 'film');
    expect(root.querySelector('.hd-chores__goal')).not.toBeNull();
    expect(items(root).length).toBeGreaterThan(0);
  });

  it('changes the goal or drops it, and Cancel leaves it', async () => {
    const io = { today: vi.fn(async () => saving(2)), goal: vi.fn(async () => today()) };
    const { root } = await mount(io);
    chipNamed(root, 'Change goal').click();
    chipNamed(root, 'Cancel').click();
    expect(io.goal).not.toHaveBeenCalled();
    expect(root.querySelector('.hd-chores__goal')).not.toBeNull();
    chipNamed(root, 'Change goal').click();
    chipNamed(root, 'No goal').click();
    await flush();
    expect(io.goal).toHaveBeenCalledWith('local_robin', null);
    expect(root.querySelector('.hd-chores__goal')).toBeNull();
  });

  it('says why when the goal did not save, and keeps the chart', async () => {
    const io = { today: vi.fn(async () => saving(2)), goal: vi.fn(async () => { throw Object.assign(new Error('That reward is not offered any more'), { status: 404 }); }) };
    const { root, say } = await mount(io);
    chipNamed(root, 'Change goal').click();
    chipNamed(root, 'Park trip').click();
    await flush();
    expect(say).toHaveBeenCalledWith('That reward is not offered any more');
    expect(root.querySelector('.hd-chores__goal').textContent).toContain('Pick the film');
  });
});

describe('streaks (#136)', () => {
  it('says the days in a row, the next bonus and a day off', () => {
    expect(streakWords({ days: 5 })).toBe('5 days in a row');
    expect(streakNote({ days: 5, next: { days: 7, points: 3 } })).toBe('Bonus at 7 days in a row: +3');
    expect(streakNote({ days: 5, day_off: true, next: { days: 7, points: 3 } })).toBe('Today is a day off. The streak is safe.');
    expect(streakNote({ days: 5 })).toBe('');
    expect(streakNote(undefined)).toBe('');
  });

  it('shows a streak small beside the child, and nothing where there is none', async () => {
    const data = today();
    data.people[1].streak = { days: 4, best: 6, next: { days: 7, points: 3 } };
    const { root } = await mount({ today: vi.fn(async () => data) });
    const [alex, robin] = [...root.querySelectorAll('.hd-chores__person')];
    expect(robin.querySelector('.hd-chores__streak').textContent).toBe('4 days in a row');
    expect(alex.querySelector('.hd-chores__streak')).toBeNull();
    expect(root.querySelector('.hd-chores__streak-note').textContent).toBe('Bonus at 7 days in a row: +3');
    alex.click();
    expect(root.querySelector('.hd-chores__streak-note')).toBeNull();
  });

  it('never says a streak was lost: one that ended is just not drawn', async () => {
    const before = today();
    before.people[1].streak = { days: 9, best: 9 };
    const io = { today: vi.fn(async () => before), done: vi.fn(async () => today()) };
    const { root, say } = await mount(io);
    items(root)[0].click();
    await flush();
    expect(root.querySelector('.hd-chores__streak')).toBeNull();
    expect(say).not.toHaveBeenCalled();
    expect(root.textContent).not.toMatch(/lost|broke|reset/i);
  });
});

describe('whose turn (#136)', () => {
  it('says who is next, a swap and who is away, and nothing for a chore that does not go round', () => {
    expect(turnWords(undefined)).toEqual([]);
    expect(turnWords({})).toEqual([]);
    expect(turnWords({ next_name: 'Sam' })).toEqual(['Sam is next']);
    expect(turnWords({ next_name: 'Alex', swapped: true, away_name: 'Sam' })).toEqual(['Sam is away', 'Swapped for this turn', 'Alex is next']);
    expect(choreLine({ state: 'open', window: { end: '18:00' }, points: 2, turn: { next_name: 'Sam' } })).toMatch(/^by 6:00.* · Sam is next · \+2$/);
    expect(choreLine({ state: 'open', window: {}, points: 1, rotation: true })).toBe('+1');
  });

  it('shows it on the row of whoever has the turn', async () => {
    const data = today();
    data.people[1].chores[0].turn = { next_name: 'Alex' };
    const { root } = await mount({ today: vi.fn(async () => data) });
    expect(items(root)[0].querySelector('.hd-win__row-level').textContent).toContain('Alex is next');
    expect(items(root)[1].querySelector('.hd-win__row-level').textContent).not.toContain('is next');
  });
});

describe('swapping a turn (#136)', () => {
  /** Robin has the dishes this turn; they go round Robin and Sam. */
  const turning = ({ adult = false } = {}) => {
    const data = today({ adult });
    data.people[1].chores[0].turn = { next_name: 'Sam' };
    data.people[1].chores[0].swap_with = [{ id: 'person_sam', name: 'Sam' }];
    return data;
  };
  const names = (root) => items(root).map((node) => node.querySelector('.hd-win__row-name').textContent);
  const swappedView = () => {
    const data = today();
    data.people[1].chores = data.people[1].chores.slice(1);
    return data;
  };

  it('offers it only for a chore that goes round and is not done', async () => {
    const data = turning();
    data.people[1].chores[1].swap_with = [{ id: 'person_sam', name: 'Sam' }];
    data.people[1].chores[1].state = 'done';
    const { root } = await mount({ today: vi.fn(async () => data) });
    const offered = [...root.querySelectorAll('.hd-win__chip')].filter((c) => c.textContent.startsWith('Swap turn'));
    expect(offered.map((c) => c.textContent)).toEqual(['Swap turn: Dishes']);
  });

  it('picks who takes it, then a grown-up’s PIN on a wall; a wrong PIN keeps the pad', async () => {
    const wrong = Object.assign(new Error("That PIN is not a grown-up's"), { status: 403, code: 'pin_wrong' });
    const io = {
      today: vi.fn(async () => turning()),
      swap: vi.fn().mockRejectedValueOnce(wrong).mockResolvedValueOnce(swappedView()),
    };
    const { root, say } = await mount(io);
    chipNamed(root, 'Swap turn').click();
    expect(root.querySelector('.hd-chores__body .hd-win__label').textContent).toContain('Who takes');
    chipNamed(root, 'Sam').click();
    expect(io.swap).not.toHaveBeenCalled();
    expect(root.querySelector('.hd-chores__pin .hd-win__label').textContent).toContain("this time: a grown-up's PIN");
    for (const d of ['1', '2', '3', '4']) chipNamed(root, d).click();
    chipNamed(root, 'Swap').click();
    expect(io.swap).toHaveBeenLastCalledWith('dishes', 'person_sam', '1234');
    await flush();
    expect(say).toHaveBeenLastCalledWith("That PIN is not a grown-up's");
    expect(root.querySelector('.hd-chores__pin')).not.toBeNull();
    for (const d of ['4', '8', '2', '6']) chipNamed(root, d).click();
    chipNamed(root, 'Swap').click();
    await flush();
    expect(root.querySelector('.hd-chores__pin')).toBeNull();
    expect(say).toHaveBeenLastCalledWith('Sam takes Dishes this time. Robin takes Sam’s next turn.');
    expect(names(root)).not.toContain('Dishes');
  });

  it('on a grown-up’s phone, picking is the approval, and Cancel leaves it', async () => {
    const io = { today: vi.fn(async () => turning({ adult: true })), swap: vi.fn(async () => swappedView()) };
    const { root } = await mount(io);
    chipNamed(root, 'Swap turn').click();
    chipNamed(root, 'Cancel').click();
    expect(names(root)).toContain('Dishes');
    chipNamed(root, 'Swap turn').click();
    chipNamed(root, 'Sam').click();
    expect(io.swap).toHaveBeenCalledWith('dishes', 'person_sam');
    await flush();
    expect(root.querySelector('.hd-chores__pin')).toBeNull();
    expect(names(root)).not.toContain('Dishes');
  });
});

describe('allowance wallets (#136)', () => {
  it('asks for no money in a house without wallets', async () => {
    const io = { today: vi.fn(async () => today()), wallets: vi.fn() };
    const { root } = await mount(io);
    expect(io.wallets).not.toHaveBeenCalled();
    expect(root.querySelector('.hd-chores__wallet')).toBeNull();
  });

  it('says what a wallet holds, only for the people this screen was told about', async () => {
    const data = { ...today(), wallets: true };
    const io = { today: vi.fn(async () => data), wallets: vi.fn(async () => ({ currency: 'USD', wallets: { local_robin: { balance: 450, point_value: 10 } } })) };
    const { root } = await mount(io);
    await flush();
    expect(io.wallets).toHaveBeenCalledTimes(1);
    expect(root.querySelector('.hd-chores__wallet').textContent).toBe('In the wallet: $4.50');
    root.querySelectorAll('.hd-chores__person')[0].click();
    expect(root.querySelector('.hd-chores__wallet')).toBeNull();
  });

  it('shows nothing where the server gave no amounts (a wall), and the chart is whole when it fails', async () => {
    const data = { ...today(), wallets: true };
    const wall = await mount({ today: vi.fn(async () => data), wallets: vi.fn(async () => ({ currency: 'USD', wallets: {} })) });
    await flush();
    expect(wall.root.querySelector('.hd-chores__wallet')).toBeNull();
    const broken = await mount({ today: vi.fn(async () => data), wallets: vi.fn(async () => { throw new Error('offline'); }) });
    await flush();
    expect(broken.root.querySelector('.hd-chores__wallet')).toBeNull();
    expect(items(broken.root).length).toBeGreaterThan(0);
    expect(broken.say).not.toHaveBeenCalled();
  });
});

describe('trading points for money (#136)', () => {
  /** Robin's points are worth 10 cents each; the house counts in dollars. */
  function priced({ adult = false, robinPoints = 12 } = {}) {
    const view = { ...today({ adult, robinPoints }), wallets: true, currency: 'USD' };
    view.people[1].point_value = 10;
    return view;
  }
  const wallets = async () => ({ currency: 'USD', wallets: {} });

  it('says what points are worth', () => {
    expect(tradeWorth({ point_value: 10 }, 12, 'USD')).toBe('$1.20');
    expect(tradeWorth({ point_value: 0 }, 12, 'USD')).toBe('');
  });

  it('offers it only to someone whose points have a worth, and who has some', async () => {
    const { root } = await mount({ today: vi.fn(async () => priced()), wallets });
    expect(chipNamed(root, 'Trade points for money')).toBeTruthy();
    root.querySelectorAll('.hd-chores__person')[0].click();
    expect(chipNamed(root, 'Trade points for money')).toBeUndefined();
    const none = await mount({ today: vi.fn(async () => priced({ robinPoints: 0 })), wallets });
    expect(chipNamed(none.root, 'Trade points for money')).toBeUndefined();
  });

  it('asks how many, then a grown-up’s PIN on a wall; a wrong PIN keeps the pad', async () => {
    const wrong = Object.assign(new Error("That PIN is not a grown-up's"), { status: 403, code: 'pin_wrong' });
    const after = { ...priced({ robinPoints: 7 }), traded: { amount: 50 } };
    const io = {
      // The chart is read again after a trade: by then it says what the server did.
      today: vi.fn().mockResolvedValueOnce(priced()).mockResolvedValue(priced({ robinPoints: 7 })),
      wallets: vi.fn(wallets),
      trade: vi.fn().mockRejectedValueOnce(wrong).mockResolvedValueOnce(after),
    };
    const { root, say } = await mount(io);
    chipNamed(root, 'Trade points for money').click();
    expect(root.querySelector('.hd-chores__trade-worth').textContent).toBe('How many points?');
    chipNamed(root, 'Next').click();
    expect(say).toHaveBeenLastCalledWith('How many points?');
    // More than they have is said here; the server would refuse it too.
    for (const d of ['2', '0']) chipNamed(root, d).click();
    chipNamed(root, 'Next').click();
    expect(say).toHaveBeenLastCalledWith('Robin has only 12 points');
    root.querySelector('[aria-label="Delete"]').click();
    root.querySelector('[aria-label="Delete"]').click();
    chipNamed(root, '5').click();
    expect(root.querySelector('.hd-chores__trade-worth').textContent).toBe('5 points = $0.50');
    chipNamed(root, 'Next').click();
    expect(io.trade).not.toHaveBeenCalled();
    expect(root.querySelector('.hd-chores__pin .hd-win__label').textContent).toContain("Trade 5 points for $0.50 for Robin: a grown-up's PIN");
    for (const d of ['1', '2', '3', '4']) chipNamed(root, d).click();
    chipNamed(root, 'Trade').click();
    expect(io.trade).toHaveBeenLastCalledWith('local_robin', 5, '1234');
    await flush();
    expect(say).toHaveBeenLastCalledWith("That PIN is not a grown-up's");
    expect(root.querySelector('.hd-chores__pin-dots').textContent.trim()).toBe('');
    for (const d of ['4', '8', '2', '6']) chipNamed(root, d).click();
    chipNamed(root, 'Trade').click();
    await flush();
    expect(root.querySelector('.hd-chores__pin')).toBeNull();
    expect(root.querySelector('.hd-chores__points').textContent).toBe('7');
    expect(say).toHaveBeenCalledWith('Robin traded 5 points for $0.50');
    await flush();
    expect(io.wallets).toHaveBeenCalledTimes(2);
  });

  it('on a grown-up’s phone, choosing how many is the approval, and Cancel leaves it', async () => {
    const io = { today: vi.fn(async () => priced({ adult: true })), wallets, trade: vi.fn(async () => {
      const answer = priced({ robinPoints: 3 });
      delete answer.adult_here;
      return answer;
    }) };
    const { root, say } = await mount(io);
    chipNamed(root, 'Trade points for money').click();
    chipNamed(root, 'Cancel').click();
    expect(root.querySelector('.hd-chores__pin')).toBeNull();
    chipNamed(root, 'Trade points for money').click();
    chipNamed(root, 'All 12').click();
    expect(root.querySelector('.hd-chores__trade-worth').textContent).toBe('12 points = $1.20');
    chipNamed(root, 'Trade').click();
    expect(io.trade).toHaveBeenCalledWith('local_robin', 12);
    await flush();
    expect(say).toHaveBeenCalledWith('Robin traded 12 points for $1.20');
    // The write's answer does not say who is looking: the phone is still a grown-up's.
    const film = chipNamed(root, 'Pick the film');
    film.click();
    expect(film.textContent).toBe('Tap again to spend 3');
  });
});

describe('allowance money (#346)', () => {
  /** Allowance money is on; Robin's dishes pay 50 cents; this screen may see Robin's wallet. */
  function paying({ adult = false, kid = false } = {}) {
    const view = { ...today({ adult }), wallets: true, money: true, currency: 'USD', ...(kid ? { kid_here: true } : {}) };
    view.people[1].chores[0].pays = 50;
    return view;
  }
  const book = (balance = 450) => ({ currency: 'USD', wallets: { local_robin: {
    balance, point_value: 10, week: 350,
    recent: [{ at: '2026-11-04T16:00:00', amount: 50, kind: 'chore', name: 'Dishes' },
      { at: '2026-11-03T16:00:00', amount: 300, kind: 'earned', points: 30 }],
    goal: { name: 'Bike', amount: 2000, have: balance, reached: false },
  } } });

  it('says the words in whole cents, in the house currency', () => {
    expect(choreLine({ state: 'open', window: {}, points: 2, pays: 50 }, 'USD')).toBe('+2 · +$0.50');
    expect(choreLine({ state: 'open', window: {}, points: 2, pays: 50 })).toBe('+2');
    expect(earnedWords({ kind: 'chore', name: 'Dishes', amount: 50 }, 'USD')).toBe('Dishes · +$0.50');
    expect(earnedWords({ kind: 'allowance', amount: 500 }, 'USD')).toBe('Allowance · +$5.00');
    expect(earnedWords({ kind: 'earned', amount: 300 }, 'JPY')).toBe('Points traded · +¥300');
    expect(savingWords({ name: 'Bike', amount: 2000, have: 325, reached: false }, 'USD')).toBe('Saving for Bike: $3.25 of $20.00');
    expect(savingWords({ name: '', amount: 2000, have: 2000, reached: true }, 'USD')).toBe('Savings goal reached');
    expect(walletWords(book().wallets.local_robin, 'USD')).toEqual(['In the wallet: $4.50', 'Saving for Bike: $4.50 of $20.00']);
    expect(walletWords(undefined, 'USD')).toEqual([]);
  });

  it('shows the balance under the face, what came in, the goal and what a chore pays', async () => {
    const { root } = await mount({ today: vi.fn(async () => paying()), wallets: vi.fn(async () => book()) });
    const robin = root.querySelectorAll('.hd-chores__person')[1];
    expect(robin.querySelector('.hd-chores__purse').textContent).toBe('$4.50');
    expect(root.querySelectorAll('.hd-chores__person')[0].querySelector('.hd-chores__purse')).toBeNull();
    expect([...root.querySelectorAll('.hd-chores__earned')].map((n) => n.textContent)).toEqual(
      ['This week: +$3.50', 'Dishes · +$0.50', 'Points traded · +$3.00']);
    const bar = root.querySelector('.hd-chores__saving .hd-chores__bar');
    expect(bar.getAttribute('aria-valuenow')).toBe('450');
    expect(bar.getAttribute('aria-valuetext')).toBe('Saving for Bike: $4.50 of $20.00');
    expect(root.querySelector('.hd-chores__saving .hd-chores__bar-fill').style.getPropertyValue('--hd-chores-progress')).toBe('23%');
    expect(items(root)[0].querySelector('.hd-win__row-level').textContent).toMatch(/^by 6:00\sPM · \+3 · \+\$0\.50$/);
  });

  it('with the feature off, the wallet is one line as before', async () => {
    const off = { ...paying() };
    delete off.money;
    const { root } = await mount({ today: vi.fn(async () => off), wallets: vi.fn(async () => book()) });
    expect(root.querySelector('.hd-chores__purse')).toBeNull();
    expect(root.querySelector('.hd-chores__earned')).toBeNull();
    expect(root.querySelector('.hd-chores__saving')).toBeNull();
    expect(chipNamed(root, 'Mark paid out')).toBeUndefined();
    expect(items(root)[0].querySelector('.hd-win__row-level').textContent).toMatch(/^by 6:00\sPM · \+3$/);
  });

  it('never offers a payout on a child’s own phone, nor with nothing owed', async () => {
    const kid = await mount({ today: vi.fn(async () => paying({ kid: true })), wallets: vi.fn(async () => book()) });
    expect(kid.root.querySelector('.hd-chores__earned')).toBeTruthy();
    expect(chipNamed(kid.root, 'Mark paid out')).toBeUndefined();
    const empty = await mount({ today: vi.fn(async () => paying()), wallets: vi.fn(async () => book(0)) });
    expect(chipNamed(empty.root, 'Mark paid out')).toBeUndefined();
  });

  it('on a wall: how much, cash or a transfer, then a grown-up’s PIN', async () => {
    const wrong = Object.assign(new Error("That PIN is not a grown-up's"), { status: 403, code: 'pin_wrong' });
    const io = {
      today: vi.fn(async () => paying()),
      wallets: vi.fn().mockResolvedValueOnce(book()).mockResolvedValue(book(250)),
      paid: vi.fn().mockRejectedValueOnce(wrong).mockResolvedValueOnce({ ...paying(), paid: { amount: -200 } }),
    };
    const { root, say } = await mount(io);
    chipNamed(root, 'Mark paid out').click();
    // Nothing typed: all that is owed.
    expect(root.querySelector('.hd-chores__trade-worth').textContent).toBe('$4.50');
    expect(root.querySelector('.hd-chores__pin .hd-win__label').textContent).toBe('Paid out to Robin · $4.50 owed');
    for (const d of ['5', '0', '0']) chipNamed(root, d).click();
    expect(root.querySelector('.hd-chores__trade-worth').textContent).toBe('$5.00');
    chipNamed(root, 'Next').click();
    expect(say).toHaveBeenLastCalledWith('Only $4.50 is owed');
    root.querySelector('[aria-label="Delete"]').click();
    root.querySelector('[aria-label="Delete"]').click();
    for (const d of ['0', '0']) chipNamed(root, d).click();
    expect(root.querySelector('.hd-chores__trade-worth').textContent).toBe('$5.00');
    root.querySelector('[aria-label="Delete"]').click();
    root.querySelector('[aria-label="Delete"]').click();
    root.querySelector('[aria-label="Delete"]').click();
    for (const d of ['2', '0', '0']) chipNamed(root, d).click();
    const transfer = chipNamed(root, 'Transfer');
    transfer.click();
    expect(transfer.getAttribute('aria-pressed')).toBe('true');
    expect(chipNamed(root, 'Cash').getAttribute('aria-pressed')).toBe('false');
    expect(root.textContent).toContain('A record only: Homeframe moves no money.');
    chipNamed(root, 'Next').click();
    expect(io.paid).not.toHaveBeenCalled();
    expect(root.querySelector('.hd-chores__pin .hd-win__label').textContent).toBe("$2.00 paid to Robin by transfer: a grown-up's PIN");
    for (const d of ['1', '2', '3', '4']) chipNamed(root, d).click();
    chipNamed(root, 'Mark paid').click();
    expect(io.paid).toHaveBeenLastCalledWith('local_robin', 200, 'transfer', '1234');
    await flush();
    expect(say).toHaveBeenLastCalledWith("That PIN is not a grown-up's");
    for (const d of ['4', '8', '2', '6']) chipNamed(root, d).click();
    chipNamed(root, 'Mark paid').click();
    await flush();
    expect(root.querySelector('.hd-chores__pin')).toBeNull();
    expect(say).toHaveBeenCalledWith('Marked $2.00 paid to Robin by transfer');
    await flush();
    expect(root.querySelectorAll('.hd-chores__person')[1].querySelector('.hd-chores__purse').textContent).toBe('$2.50');
  });

  it('on a grown-up’s phone, all of it in cash is one tap after the pad', async () => {
    const io = { today: vi.fn(async () => paying({ adult: true })), wallets: vi.fn(async () => book()),
      paid: vi.fn(async () => paying({ adult: true })) };
    const { root, say } = await mount(io);
    chipNamed(root, 'Mark paid out').click();
    chipNamed(root, 'Cancel').click();
    expect(root.querySelector('.hd-chores__pin')).toBeNull();
    chipNamed(root, 'Mark paid out').click();
    chipNamed(root, 'All $4.50').click();
    chipNamed(root, 'Mark paid').click();
    // All of it is sent as all: no amount.
    expect(io.paid).toHaveBeenCalledWith('local_robin', null, 'cash');
    await flush();
    expect(say).toHaveBeenCalledWith('Marked $4.50 paid to Robin in cash');
  });
});

describe('picture routines (#136)', () => {
  /** Robin's bedtime, one step at a time, with a drawing, a photo and a plain step. */
  function walked(done = []) {
    const view = today();
    const robin = view.people[1];
    robin.routines = [{ id: 'bedtime', name: 'Bedtime', points: 1, window: {}, one_at_a_time: true,
      done: done.length === 3,
      steps: [
        { text: 'Teeth', done: done.includes(0), picture: { icon: 'teeth' } },
        { text: 'Pajamas', done: done.includes(1), picture: { url: '/api/wallpapers/img/u/pajamas.jpg?size=sd' } },
        { text: 'Story', done: done.includes(2) },
      ] }];
    return view;
  }

  it('draws a built-in picture or a library photo, and nothing for a name it does not know', () => {
    expect(stepPicture({ icon: 'teeth' }).querySelector('svg')).not.toBeNull();
    expect(stepPicture({ url: '/api/wallpapers/img/u/a.jpg?size=sd' }).querySelector('img').getAttribute('src')).toBe('/api/wallpapers/img/u/a.jpg?size=sd');
    expect(stepPicture({ icon: 'not-drawn-yet' })).toBeNull();
    expect(stepPicture(undefined)).toBeNull();
    expect(nextStep({ steps: [{ done: true }, { done: false }] })).toBe(1);
    expect(nextStep({ steps: [{ done: true }] })).toBe(-1);
  });

  it('a routine that uses neither looks as it always did', async () => {
    const { root } = await mount({ today: vi.fn(async () => today()) });
    expect(root.querySelector('.hd-chores__pic')).toBeNull();
    expect(chipNamed(root, 'Start')).toBeUndefined();
    expect(root.querySelector('.hd-chores__stepper')).toBeNull();
  });

  it('shows a step\u2019s picture small on its row, and offers to start', async () => {
    const { root } = await mount({ today: vi.fn(async () => walked()) });
    expect(root.querySelectorAll('.hd-chores__item--step .hd-chores__pic')).toHaveLength(2);
    expect(chipNamed(root, 'Start')).toBeDefined();
  });

  it('walks one step at a time with one big Done, then goes back to the chart', async () => {
    const answers = [walked([0]), walked([0, 1]), walked([0, 1, 2])];
    const io = { today: vi.fn(async () => walked()), step: vi.fn(async () => answers.shift()) };
    const { root, say } = await mount(io);
    chipNamed(root, 'Start').click();
    const stepper = () => root.querySelector('.hd-chores__stepper');
    expect(stepper().querySelector('.hd-chores__step-text').textContent).toBe('Teeth');
    expect(stepper().textContent).toContain('step 1 of 3');
    expect(stepper().querySelector('.hd-chores__pic--big svg')).not.toBeNull();
    expect(items(root)).toHaveLength(0);
    stepper().querySelector('.hd-chores__step-done').click();
    await flush();
    expect(io.step).toHaveBeenLastCalledWith('bedtime', 0, true);
    expect(stepper().querySelector('.hd-chores__step-text').textContent).toBe('Pajamas');
    expect(stepper().querySelector('.hd-chores__pic--big img')).not.toBeNull();
    stepper().querySelector('.hd-chores__step-done').click();
    await flush();
    expect(stepper().querySelector('.hd-chores__step-text').textContent).toBe('Story');
    expect(stepper().querySelector('.hd-chores__pic')).toBeNull();
    stepper().querySelector('.hd-chores__step-done').click();
    await flush();
    expect(io.step).toHaveBeenLastCalledWith('bedtime', 2, true);
    expect(stepper()).toBeNull();
    expect(say).toHaveBeenCalledWith(expect.stringContaining('is all done'));
    expect(items(root).length).toBeGreaterThan(0);
  });

  it('picks up where it was left, and the rows are one tap away', async () => {
    const { root } = await mount({ today: vi.fn(async () => walked([0])) });
    const resume = chipNamed(root, 'Carry on');
    expect(resume.textContent).toContain('step 2');
    resume.click();
    expect(root.querySelector('.hd-chores__step-text').textContent).toBe('Pajamas');
    chipNamed(root, 'See every step').click();
    expect(root.querySelector('.hd-chores__stepper')).toBeNull();
    expect(items(root).length).toBeGreaterThan(0);
  });
});

describe('homework a grown-up checks (#136)', () => {
  /** Robin's homework: both subjects ticked, waiting for a grown-up. */
  function waiting({ adult = false, checked = false } = {}) {
    const view = today({ adult });
    view.people[1].routines = [{ id: 'homework', name: 'Homework', points: 2, window: { start: '15:00', end: '19:00' },
      kind: 'homework', check: true, waiting: !checked, done: checked,
      steps: [{ text: 'Math', done: true }, { text: 'Reading', done: true }] }];
    return view;
  }

  it('says it waits, and a wall asks for a grown-up’s PIN to check it', async () => {
    const io = { today: vi.fn(async () => waiting()), check: vi.fn(async () => waiting({ checked: true })) };
    const { root, say } = await mount(io);
    expect(root.querySelector('.hd-chores__routine .hd-win__label').textContent).toContain('Waiting for a grown-up to check');
    chipNamed(root, 'Checked').click();
    expect(root.querySelector('.hd-chores__pin .hd-win__label').textContent).toContain("Homework for Robin: a grown-up's PIN");
    for (const d of ['1', '2', '3', '4']) chipNamed(root, d).click();
    chipNamed(root, 'Checked').click();
    expect(io.check).toHaveBeenCalledWith('homework', '1234');
    await flush();
    expect(root.querySelector('.hd-chores__pin')).toBeNull();
    expect(say).toHaveBeenLastCalledWith('Homework for Robin is checked');
    expect(chipNamed(root, 'Checked')).toBeUndefined();
  });

  it('on a grown-up’s phone the tap is the check, and nothing waits once it is done', async () => {
    const io = { today: vi.fn(async () => waiting({ adult: true })), check: vi.fn(async () => waiting({ adult: true, checked: true })) };
    const { root } = await mount(io);
    chipNamed(root, 'Checked').click();
    expect(root.querySelector('.hd-chores__pin')).toBeNull();
    expect(io.check).toHaveBeenCalledWith('homework');
    await flush();
    expect(root.querySelector('.hd-chores__routine').classList.contains('is-done')).toBe(true);
  });
});
