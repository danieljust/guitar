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
      const found = suggestion(playAlong(delay, 16, seed), 0);
      if (delay === 0) expect(found).toBeNull();
      else expect(Math.abs(found!.offset - delay)).toBeLessThanOrEqual(20);
    }
  });

  it('gives a late player a positive offset, and judges them on time with it', () => {
    const found = suggestion(playAlong(150, 16, 1), 0)!;
    expect(found.late).toBeGreaterThan(0);
    expect(found.offset).toBeGreaterThan(0);
    expect(Math.abs(summarise(playAlong(150, 16, 2, found.offset), found.offset)!.median)).toBeLessThan(25);
  });

  it('adds to an offset already set', () => {
    expect(suggestion(playAlong(150, 16, 1, 60), 60)!.offset).toBeCloseTo(150, -2);
  });

  it('needs 12 presses', () => {
    expect(suggestion(playAlong(100, 11, 1), 0)).toBeNull();
    expect(suggestion(playAlong(100, 12, 1), 0)).not.toBeNull();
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
    expect(measure([], close, 0, 4.9, 0)).toHaveLength(1);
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
