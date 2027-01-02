/** Chart rules, each checked on a hand-written analysis that puts that rule to work. */
import { describe, expect, it } from 'vitest';
import { makeChart, LEVELS, type Analysis, type Note, type Onset } from '../src/analysis';

/** A drum hit unless given a `tone`. */
const onset = (time: number, extra: Partial<Onset> = {}): Onset => ({
  time, strength: 1, contrast: 100, brightness: 0.5, sustain: 0, low: 0.2, thump: 1, noise: 0, width: 0, tone: 0, pitch: 0, ...extra,
});
/** A note of a melody, which is the only thing that can be held. */
const note = (time: number, extra: Partial<Onset> = {}) => onset(time, { thump: 0, tone: 0.2, pitch: 9, ...extra });

/** A Track at 120 BPM with exactly these Onsets. */
const track = (duration: number, onsets: Onset[]): Analysis => ({
  duration,
  onsets,
  rise: new Float32Array(0),
  flatness: new Float32Array(0),
  riseHop: 1,
  sound: new Float32Array(0),
  levels: [],
  beats: Array.from({ length: Math.floor(duration * 2) }, (_, i) => i / 2),
  tempo: 120,
  beatConfidence: 1,
  loudness: -12,
});

it.each([
  ['easy', 0.5],
  ['normal', 0.25],
] as const)('keeps a steady Pulse on %s, whole places at a time', (difficulty, spacing) => {
  // Steady 16ths at 120 BPM: 8 a second, over every target.
  const chart = makeChart(track(34, Array.from({ length: 256 }, (_, i) => onset(2 + i / 8))), difficulty);
  expect(chart.length / 32).toBeLessThanOrEqual(LEVELS[difficulty].target[1] * 1.1);
  for (let t = 2; t < 33.5; t += spacing) expect(chart.some((n) => Math.abs(n.time - t) < 0.001), `${t}`).toBe(true);
  // What is added to the Pulse is added in every bar.
  const bar = (i: number) => chart.filter((n) => n.time >= 2 + 2 * i && n.time < 4 + 2 * i).map((n) => n.time - 2 * i);
  expect(bar(5)).toEqual(bar(4));
});

/** Drums on every half Beat and a melody a quarter Beat after each second. */
const mixed = () => {
  const drums = Array.from({ length: 128 }, (_, i) => onset(2 + i / 4));
  const melody = Array.from({ length: 64 }, (_, i) => note(2.125 + i / 2, { pitch: 9 + (i % 4) / 12 }));
  return { melody, analysis: track(34, [...drums, ...melody].sort((a, b) => a.time - b.time)) };
};

it.each(['easy', 'normal', 'hard'] as const)('plays the whole melody on %s only when it is to be followed', (difficulty) => {
  const { melody, analysis } = mixed();
  const missing = (follow: 'rhythm' | 'melody') => {
    const chart = makeChart(analysis, difficulty, { follow });
    return melody.filter((o) => o.time < 33.9 && !chart.some((n) => Math.abs(n.time - o.time) < 0.001)).length;
  };
  expect(missing('melody')).toBe(0);
  if (difficulty === 'easy') expect(missing('rhythm')).toBeGreaterThan(40);
});

it('has more Notes with each step of the amount', () => {
  const { analysis } = mixed();
  const counts = [-2, -1, 0, 1, 2].map((amount) => makeChart(analysis, 'normal', { amount }).length);
  expect(counts).toEqual([...counts].sort((a, b) => a - b));
  expect(counts[4]).toBeGreaterThan(counts[0]);
});

/** Sound all the way through: notes and chords unless `flatness` says noise. */
const sounding = (analysis: Analysis, flatness: number): Analysis => ({
  ...analysis,
  riseHop: 0.01,
  rise: new Float32Array(analysis.duration * 100),
  sound: new Float32Array(analysis.duration * 100).fill(1),
  flatness: new Float32Array(analysis.duration * 100).fill(flatness),
});

it('carries the Pulse through a breakdown while notes sound, but not through noise', () => {
  // Drums, then ten seconds with no attack, then drums again.
  const drums = Array.from({ length: 64 }, (_, i) => onset(i < 32 ? 2 + i / 2 : 28 + (i - 32) / 2));
  const analysis = track(45, drums);
  const inside = (flatness: number) => makeChart(sounding(analysis, flatness), 'normal').filter((n) => n.time > 18 && n.time < 28);
  expect(inside(0.9)).toEqual([]);
  const times = inside(0.4).map((n) => n.time);
  for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeLessThanOrEqual(1.001);
  expect(times.length).toBeGreaterThan(8);
});

it('times a Note by its sound where the grid is audibly off it', () => {
  const onsets = Array.from({ length: 32 }, (_, i) => onset(2 + i + (i % 2 ? 0.035 : 0.01)));
  const times = makeChart(track(36, onsets), 'normal').map((n) => n.time);
  expect(times.slice(0, 4)).toEqual([2, 3.035, 4, 5.035]);
});

describe.each(['normal', 'hard'] as const)('%s Taps during a Hold', (difficulty) => {
  // A long sound every eight seconds, over steady 8ths whose pitch wanders across the range.
  const onsets = Array.from({ length: 240 }, (_, i) =>
    note(2 + i / 4, i % 32 === 0 ? { sustain: 4, strength: 3, pitch: 8 + ((i / 32) % 3) / 2 } : { pitch: 8 + (i % 7) / 6 }),
  );
  const chart = makeChart(track(64, onsets), difficulty);
  const holds = chart.filter((n) => n.duration);
  const during = (hold: Note) => chart.filter((n) => n.time > hold.time && n.time < hold.time + hold.duration);

  it('all belong to the other thumb', () => {
    expect(holds.flatMap(during).length).toBeGreaterThan(10);
    for (const hold of holds) {
      const strings = during(hold).map((n) => n.string);
      const leftFree = strings.every((s) => s <= 2 && s < Math.max(hold.string, 2));
      const rightFree = strings.every((s) => s >= 2 && s > Math.min(hold.string, 2));
      expect(leftFree || rightFree, `Hold on ${hold.string}, Taps on ${strings}`).toBe(true);
    }
  });
});

it('puts double Notes on the first Beat of the bar, found by its bass, and none on Easy', () => {
  // The bar starts on the third Beat of the grid.
  const onsets = Array.from({ length: 240 }, (_, i) => note(2 + i / 4, { low: i % 8 === 4 ? 0.9 : 0.1 }));
  const doubles = (d: 'easy' | 'hard') => {
    const chart = makeChart(track(64, onsets), d);
    return chart.filter((n, i) => chart[i + 1]?.time === n.time);
  };
  expect(doubles('easy')).toEqual([]);
  expect(doubles('hard').length).toBeGreaterThan(3);
  for (const { time } of doubles('hard')) expect((time * 2) % 4).toBeCloseTo(2);
});

it.each([
  ['a trusted Beat', 1],
  ['raw Onsets', 0],
])('ends a Hold by the end of the Track, on %s', (_, beatConfidence) => {
  const analysis = track(12, [note(3), note(5), note(7), note(10.5, { sustain: 5 })]);
  const chart = makeChart({ ...analysis, beatConfidence }, 'normal');
  const last = chart[chart.length - 1];
  expect(last.duration).toBeGreaterThan(0.5);
  expect(last.time + last.duration).toBeLessThanOrEqual(12);
});

it('puts no Note on ripples in noise', () => {
  const melody = Array.from({ length: 16 }, (_, i) => note(2 + i / 2));
  const ripples = Array.from({ length: 40 }, (_, i) => onset(10 + i / 2, { contrast: 2 }));
  const analysis = { ...track(30, [...melody, ...ripples, note(29)]), weak: ripples };
  expect(makeChart(analysis, 'hard').filter((n) => n.time > 10 && n.time < 29)).toEqual([]);
});

