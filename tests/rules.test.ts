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
  weak: [],
  beats: Array.from({ length: Math.floor(duration * 2) }, (_, i) => i / 2),
  tempo: 120,
  beatConfidence: 1,
  loudness: -12,
});

it.each([
  ['easy', 0.5],
  ['normal', 0.5],
  ['hard', 0.25],
] as const)('simplifies %s by dropping whole layers, never single Notes', (difficulty, spacing) => {
  // Steady 16ths at 120 BPM: 8 a second, over every ceiling.
  const chart = makeChart(track(34, Array.from({ length: 256 }, (_, i) => onset(2 + i / 8))), difficulty);
  expect(chart.length / 32).toBeLessThanOrEqual(LEVELS[difficulty].ceiling * 1.1);
  const steps = new Set(chart.slice(1).map((n, i) => n.time - chart[i].time).filter((step) => step > 0));
  expect([...steps]).toEqual([spacing]);
});

it('follows the melody over the drums, and gives every one of its sounds a Note', () => {
  const drums = Array.from({ length: 68 }, (_, i) => onset(i / 2));
  const melody = Array.from({ length: 34 }, (_, i) => note(0.25 + i, { pitch: 9 + (i % 4) / 12 }));
  const chart = makeChart(track(34, [...drums, ...melody].sort((a, b) => a.time - b.time)), 'hard');
  // The first is before the Chart starts, the last after the Track ends.
  const expected = melody.slice(2).map((o) => o.time);
  expect(expected.filter((time) => !chart.some((n) => n.time === time))).toEqual([]);
  // Between them, the Beats carry the pulse: nothing else is charted on the off-beats.
  expect(chart.filter((n) => (n.time * 2) % 1 !== 0).map((n) => n.time)).toEqual(expected);
});

it('takes a faint sound where repeats of a bar have a louder one', () => {
  const onsets = Array.from({ length: 128 }, (_, i) => note(2 + i / 4)).filter((_, i) => i !== 41);
  const analysis = track(34, onsets);
  const missing = 2 + 41 / 4;
  expect(makeChart(analysis, 'hard').some((n) => n.time === missing)).toBe(false);
  const heard = { ...analysis, weak: [note(missing, { tone: 0.05 })] };
  expect(makeChart(heard, 'hard').some((n) => n.time === missing)).toBe(true);
});

it('leaves no long stretch empty while something sounds', () => {
  // A melody that stops half way, over hats too faint to lead.
  const melody = Array.from({ length: 32 }, (_, i) => note(2 + i / 2));
  const hats = Array.from({ length: 24 }, (_, i) => onset(18 + i / 2, { thump: 0, noise: 0.05 }));
  for (const [difficulty, limit] of [['easy', 2], ['normal', 1], ['hard', 1]] as const) {
    const times = makeChart(track(31, [...melody, ...hats]), difficulty).map((n) => n.time);
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeLessThanOrEqual(limit);
    expect(times[times.length - 1]).toBeGreaterThan(28);
  }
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

it('puts chords on the first Beat of the bar, found by its bass', () => {
  // The bar starts on the third Beat of the grid.
  const onsets = Array.from({ length: 120 }, (_, i) => note(2 + i / 2, { low: (4 + i) % 4 === 2 ? 0.9 : 0.1 }));
  const chart = makeChart(track(64, onsets), 'hard');
  const chords = chart.filter((n, i) => chart[i + 1]?.time === n.time);
  expect(chords.length).toBeGreaterThan(3);
  for (const { time } of chords) expect((time * 2) % 4).toBeCloseTo(2);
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

it('carries later rests after one with nothing to fill it', () => {
  // A melody, three seconds of nothing, then faint hats with another rest in them.
  const melody = Array.from({ length: 32 }, (_, i) => note(2 + i / 2));
  const hats = Array.from({ length: 16 }, (_, i) => onset(21 + i / 2, { thump: 0, noise: 0.05 }));
  const times = makeChart(track(30, [...melody, ...hats]), 'normal').map((n) => n.time);
  expect(times.filter((t) => t >= 21).length).toBeGreaterThan(6);
});

it('puts no Note on ripples in noise', () => {
  const melody = Array.from({ length: 16 }, (_, i) => note(2 + i / 2));
  const ripples = Array.from({ length: 40 }, (_, i) => onset(10 + i / 2, { contrast: 2 }));
  const analysis = { ...track(30, [...melody, ...ripples, note(29)]), weak: ripples };
  expect(makeChart(analysis, 'hard').filter((n) => n.time > 10 && n.time < 29)).toEqual([]);
});

it('follows the rhythm, not a few stray tones in it', () => {
  // A riff on every half Beat, of which one note in six reads as pitched.
  const onsets = Array.from({ length: 120 }, (_, i) => (i % 6 ? onset(2 + i / 4) : note(2 + i / 4)));
  const chart = makeChart(track(34, onsets), 'hard');
  expect(chart.length).toBeGreaterThan(110);
});
