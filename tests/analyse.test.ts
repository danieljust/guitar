import { describe, expect, it } from 'vitest';
import { analyse, makeChart, scaleTempo } from '../src/analysis';
import { band, drums, irregular, match, Mix } from './synth';

/** The true pulse at the speed nearest the tracked one. */
function pulse(beats: number[], ratio: number) {
  if (ratio < 0.75) return [beats.filter((_, i) => i % 2 === 0), beats.filter((_, i) => i % 2 === 1)];
  if (ratio > 1.5) return [beats.flatMap((t, i) => (i + 1 < beats.length ? [t, (t + beats[i + 1]) / 2] : [t]))];
  return [beats];
}

describe.each([
  ['drums', drums],
  ['syncopated band', band],
] as const)('Beat tracking on %s', (_, make) => {
  it.each([80, 120, 150, 174])('follows %i BPM', (bpm) => {
    const { mix, beats } = make(bpm);
    const result = analyse(mix.data, mix.rate);
    const ratio = [0.5, 1, 2].find((r) => Math.abs(result.tempo / bpm / r - 1) < 0.01);
    expect(ratio, `tracked ${result.tempo}`).toBeDefined();
    const best = Math.max(...pulse(beats, ratio!).map((p) => match(result.beats, p, 0.035).precision));
    expect(best).toBeGreaterThanOrEqual(0.9);
    // Nor may the grid skip stretches of the Track.
    expect(result.beats.length).toBeGreaterThan(0.9 * beats.length * ratio!);
  });
});

describe('Onsets', () => {
  it.each([
    ['drums', drums(120).mix],
    ['syncopated band with quiet sections', band(112).mix],
    ['band at 170 BPM', band(170).mix],
    ['44.1 kHz', drums(100, 20, 0.5, 44100).mix],
    ['48 kHz', drums(128, 20, 0.5, 48000).mix],
    ['irregular attacks', irregular()],
  ])('are found and well timed: %s', (_, mix) => {
    const found = analyse(mix.data, mix.rate).onsets.map((o) => o.time);
    const result = match(found, mix.truth(), 0.03);
    expect(result.recall).toBeGreaterThanOrEqual(0.85);
    expect(result.precision).toBeGreaterThanOrEqual(0.9);
    expect(Math.abs(result.meanError)).toBeLessThan(0.006);
  });

  it('do not depend on how loud the file was mastered', () => {
    const { mix } = band(112, 20);
    const quiet = mix.data.map((v) => v * 0.05);
    expect(analyse(quiet, mix.rate).onsets.length).toBe(analyse(mix.data, mix.rate).onsets.length);
  });
});

describe('awkward input', () => {
  it('keeps an initial offset', () => {
    const { mix } = drums(120, 30, 5.2);
    const result = analyse(mix.data, mix.rate);
    expect(result.onsets[0].time).toBeCloseTo(5.2, 1);
    expect(result.beats[0]).toBeGreaterThan(4.9);
  });

  it('finds nothing in silence', () => {
    const result = analyse(new Float32Array(22050 * 10), 22050);
    expect(result.onsets).toEqual([]);
    expect(result.beats).toEqual([]);
    expect(makeChart(result, 'hard')).toEqual([]);
  });

  it.each([0, 10, 1000, 4000])('survives a clip of %i samples', (length) => {
    const data = new Mix(1).data.slice(0, length).fill(0.5);
    const result = analyse(data, 22050);
    expect(() => makeChart(result, 'hard')).not.toThrow();
    expect(() => scaleTempo(result, 2)).not.toThrow();
  });

  it('does not trust a Beat in noise', () => {
    const mix = new Mix(20);
    mix.noise(0.3);
    const result = analyse(mix.data, mix.rate);
    expect(result.beatConfidence).toBeLessThan(0.15);
    expect(result.onsets.length).toBeLessThan(20);
  });

  it('keeps Notes on raw Onsets when there is no steady Beat', () => {
    const mix = irregular();
    const result = analyse(mix.data, mix.rate);
    const times = new Set(result.onsets.map((o) => o.time));
    const chart = makeChart(result, 'hard');
    expect(chart.length).toBeGreaterThan(10);
    expect(chart.every((n) => times.has(n.time))).toBe(true);
  });
});

describe('tempo correction', () => {
  const result = analyse(drums(120).mix.data, 22050);

  it('doubles and halves the Beat grid', () => {
    const double = scaleTempo(result, 2);
    expect(double.tempo).toBeCloseTo(result.tempo * 2);
    expect(double.beats.length).toBe(result.beats.length * 2 - 1);
    const half = scaleTempo(result, 0.5);
    expect(half.tempo).toBeCloseTo(result.tempo / 2);
    expect(match(half.beats, result.beats, 0.001).precision).toBe(1);
  });

  it('changes the Chart', () => {
    expect(makeChart(scaleTempo(result, 0.5), 'easy')).not.toEqual(makeChart(result, 'easy'));
  });
});

it('puts no Notes on a long stretch of hiss', () => {
  const { mix } = drums(120, 12);
  const long = new Mix(45);
  long.data.set(mix.data);
  long.noise(0.05, 12, 45);
  const chart = makeChart(analyse(long.data, long.rate), 'normal');
  expect(chart.filter((n) => n.time > 13).length).toBeLessThan(5);
});
