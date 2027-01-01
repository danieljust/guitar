import { describe, expect, it } from 'vitest';
import type { Note } from '../src/analysis';
import {
  CALIBRATION_TAPS,
  CLICK_PERIOD,
  calibrate,
  eventMoment,
  loadOffset,
  measure,
  saveOffset,
  suggestion,
  summarise,
  tapError,
  type Press,
} from '../src/timing';

/** The same numbers every run. */
function random(seed: number) {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647;
}

/** Notes every half second, over all five Strings in turn. */
const notes: Note[] = Array.from({ length: 400 }, (_, i) => ({ time: 2 + i / 2, string: i % 5, duration: 0 }));
const DELAYS = [-50, 0, 80, 150, 250];
const SEEDS = Array.from({ length: 200 }, (_, i) => i * 7919 + 1);

/** A player `delay` ms out, with up to 25 ms of scatter, tapping the first `count` Notes. */
function playAlong(delay: number, count: number, seed: number, offset = 0): Press[] {
  const next = random(seed);
  let presses: Press[] = [];
  for (const note of notes.slice(0, count)) {
    const time = note.time + (delay - offset + (next() * 50 - 25)) / 1000;
    presses = measure(presses, notes, note.string, time, offset);
  }
  return presses;
}

describe('"Fix timing"', () => {
  it.each(DELAYS)('finds a device delay of %i ms within 20 ms', (delay) => {
    for (const seed of SEEDS) {
      const found = suggestion(playAlong(delay, 30, seed), 0);
      if (delay === 0) expect(found).toBeNull();
      else expect(Math.abs(found!.offset - delay)).toBeLessThanOrEqual(20);
    }
  });

  it('gives a late player a positive offset, and judges them on time with it', () => {
    const found = suggestion(playAlong(150, 30, 1), 0)!;
    expect(found.late).toBeGreaterThan(0);
    expect(found.offset).toBeGreaterThan(0);
    expect(Math.abs(summarise(playAlong(150, 30, 2, found.offset), found.offset)!.median)).toBeLessThan(25);
  });

  it('adds to an offset already set', () => {
    expect(suggestion(playAlong(150, 30, 1, 60), 60)!.offset).toBeCloseTo(150, -2);
  });

  it('needs 20 presses', () => {
    expect(suggestion(playAlong(100, 19, 1), 0)).toBeNull();
    expect(suggestion(playAlong(100, 20, 1), 0)).not.toBeNull();
  });

  /** Presses with these errors in milliseconds, each on a Note of its own. */
  const presses = (errors: number[]): Press[] => errors.map((error, i) => ({ note: notes[i], error: error / 1000 }));
  const repeat = (pattern: number[], count: number) => Array.from({ length: count }, (_, i) => pattern[i % pattern.length]);

  it.each([50, -50])('is offered within 30 presses to a player %i ms out', (delay) => {
    for (const seed of SEEDS) expect(suggestion(playAlong(delay, 30, seed), 0)).not.toBeNull();
  });

  it('is offered to a centred but unsteady player in under 2 Tracks in 100', () => {
    for (const scatter of [25, 40, 60, 80, 120]) {
      const next = random(scatter);
      let offered = 0;
      for (let track = 0; track < 100; track++) {
        let recent: Press[] = [];
        for (const note of notes) {
          const error = Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next()) * scatter;
          recent = measure(recent, notes, note.string, note.time + error / 1000, 0);
          if (suggestion(recent, 0)) {
            offered++;
            break;
          }
        }
      }
      expect(offered).toBeLessThan(2);
    }
  });

  it('is not offered for taps that fall in two groups, however far from the Notes', () => {
    expect(suggestion(presses(repeat([70, 230], 30)), 0)).toBeNull();
  });

  it('is not offered when more than one tap in five is far from the rest', () => {
    expect(suggestion(presses(repeat([100, 100, 100, 100, 100, 100, 100, 250, 250, 250], 30)), 0)).toBeNull();
  });

  it('takes the median, which a few wild taps do not move', () => {
    const wild = presses(repeat([100, 100, 100, 100, 100, 100, 100, 100, 100, -250], 30));
    expect(suggestion(wild, 0)!.offset).toBe(100);
    expect(summarise(wild, 0)!.median).toBe(100);
  });

  it('never asks for more than 400 ms either way', () => {
    expect(suggestion(presses(repeat([450], 30)), 200)!.offset).toBe(400);
    expect(suggestion(presses(repeat([-450], 30)), -200)!.offset).toBe(-400);
  });

  it('is not offered for random tapping, at any rate', () => {
    for (const perSecond of [0.5, 1, 2, 3, 4, 8, 16]) {
      for (const seed of SEEDS) {
        const next = random(seed);
        let presses: Press[] = [];
        for (let time = 2; time < 60; time += (2 * next()) / perSecond) {
          presses = measure(presses, notes, Math.floor(next() * 5), time, 0);
          expect(suggestion(presses, 0)).toBeNull();
        }
      }
    }
  });

  it('is not offered for mashing all Strings or one', () => {
    for (const every of [0.05, 0.1, 0.2, 0.3, 0.45]) {
      let all: Press[] = [];
      let one: Press[] = [];
      for (let time = 2; time < 60; time += every) {
        for (let string = 0; string < 5; string++) all = measure(all, notes, string, time, 0);
        one = measure(one, notes, 2, time, 0);
        expect(suggestion(all, 0)).toBeNull();
        expect(suggestion(one, 0)).toBeNull();
      }
    }
  });

  it('skips a press that two Notes could claim', () => {
    const close: Note[] = [{ time: 5, string: 0, duration: 0 }, { time: 5.4, string: 0, duration: 0 }];
    expect(measure([], close, 0, 5.25, 0)).toEqual([]);
    expect(measure([], close, 0, 4.5, 0)).toEqual([expect.objectContaining({ note: null })]);
    expect(measure([], close, 0, 4.8, 0)).toHaveLength(1);
  });

  it.each([0.4, 0.5, 0.6, 0.7, 0.8])('never has the sign wrong on Notes of one String %s s apart', (gap) => {
    const even: Note[] = Array.from({ length: 200 }, (_, i) => ({ time: 2 + i * gap, string: 0, duration: 0 }));
    for (let delay = -400; delay <= 400; delay += 10) {
      let recent: Press[] = [];
      for (const note of even.slice(5, 100)) recent = measure(recent, even, 0, note.time + delay / 1000, 0);
      const found = suggestion(recent, 0);
      if (found) expect(Math.sign(found.offset)).toBe(Math.sign(delay));
    }
  });
});

describe('calibration', () => {
  const run = (delay: number, seed: number, scatter = 25) => {
    const next = random(seed);
    return Array.from({ length: CALIBRATION_TAPS }, (_, i) => tapError(3 + i * CLICK_PERIOD + (delay + (next() * 2 - 1) * scatter) / 1000, 3));
  };

  it.each(DELAYS)('finds a device delay of %i ms within 15 ms', (delay) => {
    for (const seed of SEEDS) expect(Math.abs(calibrate(run(delay, seed))!.offset - delay)).toBeLessThanOrEqual(15);
  });

  const taps = (errors: number[]) => [0, 0, 0, 0, ...errors];

  it('takes the median, which a few wild taps do not move', () => {
    expect(calibrate(taps([100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 450, 450].map((ms) => ms / 1000)))!.offset).toBe(100);
  });

  it('rejects taps spread between two places, although each is close to the middle', () => {
    expect(calibrate(taps(Array.from({ length: 12 }, (_, i) => (i % 2 ? 0.07 : -0.07))))).toBeNull();
  });

  it('rejects a run with one tap in three far from the rest', () => {
    expect(calibrate(taps([...Array<number>(8).fill(0.1), ...Array<number>(4).fill(0.3)]))).toBeNull();
  });

  it('never asks for more than 400 ms either way', () => {
    expect(calibrate(taps(Array<number>(12).fill(0.43)))!.offset).toBe(400);
    expect(calibrate(taps(Array<number>(12).fill(-0.43)))!.offset).toBe(-400);
  });

  it('ignores the first four taps', () => {
    const errors = run(100, 1);
    errors.splice(0, 4, 0.4, -0.3, 0.35, -0.2);
    expect(Math.abs(calibrate(errors)!.offset - 100)).toBeLessThanOrEqual(15);
  });

  it('rejects random taps and an unfinished run', () => {
    for (const seed of SEEDS) expect(calibrate(run(0, seed, CLICK_PERIOD * 500))).toBeNull();
    expect(calibrate(run(0, 1).slice(1))).toBeNull();
  });
});

describe('an event time', () => {
  const origin = 1.7e12;

  it('is used as it is, also when counted from 1970', () => {
    expect(eventMoment(5000, 5200, origin)).toBe(5000);
    expect(eventMoment(origin + 5000, 5200, origin)).toBe(5000);
  });

  it('from another clock counts as now', () => {
    expect(eventMoment(900000, 5200, origin)).toBe(5200);
    expect(eventMoment(3, 60000, origin)).toBe(60000);
    expect(eventMoment(0, 60000, origin)).toBe(60000);
  });
});

describe('the stored offset', () => {
  const stub = (storage: unknown) => Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => storage });

  it('survives, and is all that is stored', () => {
    const stored = new Map<string, string>();
    stub({
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    });
    saveOffset(-60);
    expect([...stored.values()]).toEqual(['-60']);
    expect(loadOffset()).toBe(-60);
    saveOffset(0);
    expect(stored.size).toBe(0);
    stored.set('fivestring.timingOffset', '9999');
    expect(loadOffset()).toBe(400);
  });

  it('is zero, without an error, when storage is blocked or missing', () => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get: () => {
        throw new Error('SecurityError');
      },
    });
    expect(loadOffset()).toBe(0);
    expect(() => saveOffset(50)).not.toThrow();
    stub(undefined);
    expect(loadOffset()).toBe(0);
    expect(() => saveOffset(50)).not.toThrow();
  });
});
