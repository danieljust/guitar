import { describe, expect, it } from 'vitest';
import { analyse, LEVELS, makeChart, scaleTempo, type Difficulty, type Note } from '../src/analysis';
import { band, busy, drums, irregular, match, Mix } from './synth';

const DIFFICULTIES: Difficulty[] = ['easy', 'normal', 'hard'];
const material = {
  busy: busy(),
  band: band(112).mix,
  'fast band': band(170).mix,
  drums: drums(174).mix,
  irregular: irregular(),
};
const analyses = Object.fromEntries(Object.entries(material).map(([name, mix]) => [name, analyse(mix.data, mix.rate)]));
const cases = Object.keys(material).flatMap((name) => DIFFICULTIES.map((d) => [name, d] as const));

describe.each(cases)('%s Chart on %s', (name, difficulty) => {
  const level = LEVELS[difficulty];
  const analysis = analyses[name];
  const chart = makeChart(analysis, difficulty);
  const EPS = 1e-6;

  it('keeps the density limits', () => {
    expect(chart.length).toBeGreaterThan(0);
    expect(chart.length / analysis.duration).toBeLessThanOrEqual(level.notesPerSecond * 1.02);
    const times = chart.map((n) => n.time);
    for (const from of times) {
      const inWindow = times.filter((t) => t >= from && t <= from + 2).length;
      expect(inWindow).toBeLessThanOrEqual(level.peakPerSecond * 2);
    }
    for (const a of chart)
      for (const b of chart) {
        if (a === b) continue;
        const gap = Math.abs(a.time - b.time);
        if (gap > 0) expect(gap).toBeGreaterThanOrEqual(level.gapAny - EPS);
        if (a.string === b.string) expect(gap).toBeGreaterThanOrEqual(level.gapSame - EPS);
      }
  });

  it('can be played with two thumbs', () => {
    expect([...chart].sort((a, b) => a.time - b.time)).toEqual(chart);
    const end = (n: Note) => n.time + n.duration;
    for (const note of chart) {
      expect(note.string).toBeGreaterThanOrEqual(0);
      expect(note.string).toBeLessThanOrEqual(4);
      const held = chart.filter((h) => h.duration && h.time < note.time && end(h) >= note.time - EPS);
      const together = chart.filter((n) => n.time === note.time);
      expect(held.length + together.length).toBeLessThanOrEqual(2);
      expect(held.some((h) => h.string === note.string)).toBe(false);
      if (!level.tapsDuringHold) expect(held).toEqual([]);
      if (!level.chordShare) expect(together).toHaveLength(1);
    }
  });

  it('is the same every time', () => {
    const mix = material[name as keyof typeof material];
    expect(makeChart(analyse(mix.data, mix.rate), difficulty)).toEqual(chart);
  });

  it('keeps the limits after a tempo correction', () => {
    for (const factor of [0.5, 2] as const) {
      const times = makeChart(scaleTempo(analysis, factor), difficulty).map((n) => n.time);
      for (let i = 1; i < times.length; i++) if (times[i] > times[i - 1]) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(level.gapAny - EPS);
    }
  });
});

it.each(['busy', 'band', 'fast band'])('has more Notes at each Difficulty: %s', (name) => {
  const [easy, normal, hard] = DIFFICULTIES.map((d) => makeChart(analyses[name], d).length);
  expect(easy).toBeLessThan(normal);
  expect(normal).toBeLessThan(hard);
});

it('puts Notes on sounds', () => {
  for (const name of ['band', 'fast band', 'busy'] as const) {
    const truth = material[name].truth();
    for (const difficulty of DIFFICULTIES) {
      const times = [...new Set(makeChart(analyses[name], difficulty).map((n) => n.time))];
      expect(match(times, truth, 0.035).precision, `${name} ${difficulty}`).toBeGreaterThanOrEqual(0.95);
    }
  }
});

describe('Holds', () => {
  it('come from sustained tones, vibrato included', () => {
    const mix = new Mix(14);
    for (let i = 0; i < 4; i++) mix.tone(2.5 + i * 2.5, 440 + i * 60, 2, 0.4, i % 2 ? 0.02 : 0, 0.1);
    const analysis = analyse(mix.data, mix.rate);
    for (const difficulty of DIFFICULTIES) {
      const holds = makeChart(analysis, difficulty).filter((n) => n.duration);
      expect(holds.length).toBeGreaterThan(0);
      for (const hold of holds) expect(hold.duration).toBeGreaterThan(1);
    }
  });

  it('do not come from percussion', () => {
    const analysis = analyse(drums(120).mix.data, 22050);
    for (const difficulty of DIFFICULTIES) expect(makeChart(analysis, difficulty).filter((n) => n.duration)).toEqual([]);
  });

  it('survive over drums', () => {
    const { mix, holds } = band(112);
    const chart = makeChart(analyse(mix.data, mix.rate), 'normal').filter((n) => n.duration);
    expect(chart.length).toBeGreaterThan(0);
    expect(match(chart.map((n) => n.time), holds, 0.035).precision).toBe(1);
  });
});

it('uses every String', () => {
  const chart = makeChart(analyses.band, 'normal');
  for (let string = 0; string < 5; string++) {
    const share = chart.filter((n) => n.string === string).length / chart.length;
    expect(share).toBeGreaterThan(0.1);
    expect(share).toBeLessThan(0.32);
  }
});
