import { describe, expect, it } from 'vitest';
import { makeChart, type Analysis, type Note } from '../src/analysis';
import { advance, HIT_WINDOW, HOLD_GRACE, interrupt, press, release, startJudging, type Judging } from '../src/judge';

const tap = (time: number, string = 0): Note => ({ time, string, duration: 0 });
const hold = (time: number, duration: number, string = 0): Note => ({ time, string, duration });

describe('a press', () => {
  const notes = [tap(5)];

  it.each([
    ['early', -0.1],
    ['late', 0.1],
    ['on the edge of the window', -HIT_WINDOW],
  ])('%s hits the Note', (_, offset) => {
    const { judging, note } = press(startJudging(), notes, 0, 5 + offset);
    expect(note).toBe(notes[0]);
    expect(judging).toMatchObject({ hits: 1, misses: 0, combo: 1 });
  });

  it.each([-0.13, 0.13])('%s s from the Note is outside the window', (offset) => {
    const { judging, note } = press(startJudging(), notes, 0, 5 + offset);
    expect(note).toBeNull();
    expect(judging.hits).toBe(0);
  });

  it('takes the nearest unhit of two close Notes on one String, then the other', () => {
    const close = [tap(5), tap(5.15)];
    const first = press(startJudging(), close, 0, 5.1);
    expect(first.note).toBe(close[1]);
    const second = press(first.judging, close, 0, 5.11);
    expect(second.note).toBe(close[0]);
    expect(second.judging.combo).toBe(2);
    expect(press(second.judging, close, 0, 5.11).note).toBeNull();
  });

  it('on each of two Strings at once hits both', () => {
    const chord = [tap(5, 1), tap(5, 3)];
    const first = press(startJudging(), chord, 1, 5);
    const second = press(first.judging, chord, 3, 5);
    expect([first.note, second.note]).toEqual(chord);
    expect(second.judging).toMatchObject({ hits: 2, combo: 2 });
  });

  it('without a Note is a stray tap, which resets the Combo and counts nothing', () => {
    const hit = press(startJudging(), notes, 0, 5).judging;
    const stray = press(hit, notes, 2, 5);
    expect(stray.note).toBeNull();
    expect(stray.judging).toMatchObject({ hits: 1, misses: 0, combo: 0 });
  });
});

it('misses a Note once its window has passed, which resets the Combo', () => {
  const notes = [tap(5), tap(6)];
  const hit = press(startJudging(), notes, 0, 5).judging;
  expect(advance(hit, notes, 6 + HIT_WINDOW)).toBe(hit);
  const missed = advance(hit, notes, 6.2);
  expect(missed).toMatchObject({ hits: 1, misses: 1, combo: 0 });
  expect(advance(missed, notes, 7)).toBe(missed);
});

describe('a Hold', () => {
  const notes = [hold(5, 2)];
  const held = press(startJudging(), notes, 0, 5).judging;

  it('is done when kept to its end', () => {
    expect(held.outcomes.get(notes[0])).toBe('held');
    const done = advance(held, notes, 7);
    expect(done.outcomes.get(notes[0])).toBe('done');
    expect(done.combo).toBe(1);
  });

  it('forgives a release in its last moments', () => {
    const done = release(held, notes[0], 7 - HOLD_GRACE);
    expect(done.outcomes.get(notes[0])).toBe('done');
    expect(done.combo).toBe(1);
  });

  it('is dropped when released early, which resets the Combo but is not a miss', () => {
    const dropped = release(held, notes[0], 6);
    expect(dropped.outcomes.get(notes[0])).toBe('dropped');
    expect(dropped).toMatchObject({ hits: 1, misses: 0, combo: 0 });
    expect(release(dropped, notes[0], 6.5)).toBe(dropped);
  });

  it('ends without penalty when playing is interrupted', () => {
    const stopped = interrupt(held);
    expect(stopped.outcomes.get(notes[0])).toBe('done');
    expect(stopped.combo).toBe(1);
  });
});

it('leaves Notes before a seek alone', () => {
  const notes = [tap(5), tap(20), tap(30)];
  const sought = startJudging(20.05);
  expect(press(sought, notes, 0, 20.05).note).toBeNull();
  expect(advance(sought, notes, 31)).toMatchObject({ hits: 0, misses: 1 });
});

it('judges the new Chart from where the Difficulty was changed', () => {
  const analysis: Analysis = {
    duration: 40,
    rise: new Float32Array(0),
  flatness: new Float32Array(0),
    riseHop: 1,
    sound: new Float32Array(0),
    levels: [],
    onsets: Array.from({ length: 300 }, (_, i) => ({ time: 2 + i / 8, strength: 1, contrast: 100, brightness: (i % 5) / 4, sustain: 0, low: 0.2, thump: 1, noise: 0, width: 0, tone: 0, pitch: 0 })),
    beats: Array.from({ length: 80 }, (_, i) => i / 2),
    tempo: 120,
    beatConfidence: 1,
    loudness: -12,
  };
  const easy = makeChart(analysis, 'easy');
  const hard = makeChart(analysis, 'hard');
  expect(hard.length).toBeGreaterThan(easy.length);
  const played = press(startJudging(), easy, easy[0].string, easy[0].time).judging;
  expect(played.hits).toBe(1);
  const changed = startJudging(20);
  const moved = advance(changed, hard, 20);
  expect(moved).toBe(changed);
  const next = hard.find((n) => n.time >= 20)!;
  expect(press(moved, hard, next.string, next.time).note).toBe(next);
});

describe('a press made in time that arrives after its Note was counted as missed', () => {
  const notes = [tap(4), tap(5), tap(5.1, 1), tap(6)];
  const played = press(startJudging(), notes, 0, 4).judging;

  it('hits it after all, and gives back the miss and the Combo', () => {
    const stalled = advance(played, notes.slice(0, 2), 5.4);
    expect(stalled).toMatchObject({ hits: 1, misses: 1, combo: 0 });
    const late = press(stalled, notes, 0, 5.013);
    expect(late.note).toBe(notes[1]);
    expect(late.judging).toMatchObject({ hits: 2, misses: 0, combo: 2 });
    expect(late.judging.outcomes.get(notes[1])).toBe('done');
  });

  it('does so one by one for several, in the order the presses were made', () => {
    const stalled = advance(played, notes.slice(0, 3), 5.4);
    const first = press(stalled, notes, 0, 5).judging;
    expect(first).toMatchObject({ hits: 2, misses: 1, combo: 0 });
    expect(press(first, notes, 1, 5.1).judging).toMatchObject({ hits: 3, misses: 0, combo: 3 });
  });

  it('keeps the Combo broken by another Note that was really missed', () => {
    const stalled = advance(played, notes.slice(0, 3), 5.4);
    expect(press(stalled, notes, 1, 5.1).judging).toMatchObject({ hits: 2, misses: 1, combo: 1 });
  });

  it.each([
    ['a stray tap', (judging: Judging) => press(judging, notes.slice(0, 2), 3, 5.3).judging],
    ['a Hold dropped', (judging: Judging) => {
      const held = hold(5.3, 2, 2);
      return release(press(judging, [held], 2, 5.3).judging, held, 5.4);
    }],
  ])('does not give back a Combo that %s has broken since', (_, broke) => {
    const since = broke(advance(played, notes.slice(0, 2), 5.4));
    const late = press(since, notes, 0, 5.013).judging;
    expect(late.misses).toBe(0);
    expect(late.combo).toBe(1);
  });

  it('only counts if it was made inside the hit window', () => {
    const stalled = advance(played, notes.slice(0, 2), 5.4);
    const outside = press(stalled, notes, 0, 5.13);
    expect(outside.note).toBeNull();
    expect(outside.judging.misses).toBe(1);
  });
});
