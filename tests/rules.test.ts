/** Chart rules, each checked on a hand-written analysis that puts that rule to work. */
import { describe, expect, it } from 'vitest';
import { makeChart, LEVELS, type Analysis, type Note, type Onset } from '../src/analysis';

const onset = (time: number, extra: Partial<Onset> = {}): Onset => ({ time, strength: 1, brightness: 0.5, sustain: 0, low: 0.2, ...extra });

/** A Track at 120 BPM with exactly these Onsets. */
const track = (duration: number, onsets: Onset[]): Analysis => ({
  duration,
  onsets,
  beats: Array.from({ length: Math.floor(duration * 2) }, (_, i) => i / 2),
  tempo: 120,
  beatConfidence: 1,
  loudness: -12,
  energy: Array<number>(Math.ceil(duration * 2)).fill(0.2),
});

it.each(['easy', 'normal', 'hard'] as const)('caps the peak density on %s when Onsets come in bursts', (difficulty) => {
  // Three seconds of 16ths in every eight, so the phrase budget all wants to land in the burst.
  const onsets = Array.from({ length: 480 }, (_, i) => i / 8 + 2).filter((t) => (t - 2) % 8 < 3);
  const chart = makeChart(track(62, onsets.map((t) => onset(t))), difficulty);
  for (const { time } of chart) {
    const window = chart.filter((n) => n.time >= time && n.time <= time + 2);
    expect(window.length).toBeLessThanOrEqual(LEVELS[difficulty].peakPerSecond * 2);
  }
});

describe.each(['normal', 'hard'] as const)('%s Taps during a Hold', (difficulty) => {
  // A long sound every eight seconds, over steady 8ths whose pitch wanders across the range.
  const onsets = Array.from({ length: 240 }, (_, i) =>
    onset(2 + i / 4, i % 32 === 0 ? { sustain: 4, strength: 3, brightness: (i / 32) % 3 / 2 } : { brightness: (i % 7) / 6 }),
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
  const onsets = Array.from({ length: 120 }, (_, i) => onset(2 + i / 2, { low: (4 + i) % 4 === 2 ? 0.9 : 0.1 }));
  const chart = makeChart(track(64, onsets), 'hard');
  const chords = chart.filter((n, i) => chart[i + 1]?.time === n.time);
  expect(chords.length).toBeGreaterThan(3);
  for (const { time } of chords) expect((time * 2) % 4).toBeCloseTo(2);
});

it.each([
  ['a trusted Beat', 1],
  ['raw Onsets', 0],
])('ends a Hold by the end of the Track, on %s', (_, beatConfidence) => {
  const analysis = track(12, [onset(3), onset(5), onset(7), onset(10.5, { sustain: 5 })]);
  const chart = makeChart({ ...analysis, beatConfidence }, 'normal');
  const last = chart[chart.length - 1];
  expect(last.duration).toBeGreaterThan(0.5);
  expect(last.time + last.duration).toBeLessThanOrEqual(12);
});
