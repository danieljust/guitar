/** The promises of a Chart, measured on arrangements that resemble mixes. */
import { describe, expect, it } from 'vitest';
import { analyse, LEVELS, makeChart, scaleTempo, type Difficulty, type Follow, type Note } from '../src/analysis';
import { arrange, type Arrangement, type Song } from './arrange';
import { HELD_BACK, SEEN, TUNED } from './songs';

const DIFFICULTIES: Difficulty[] = ['easy', 'normal', 'hard'];
const songs: Record<string, Song> = { ...TUNED, ...SEEN, ...HELD_BACK };
const charted = Object.entries(songs).map(([name, song]) => {
  const mix = arrange(song);
  const analysis = analyse(mix.data, mix.rate);
  const sounds = [...mix.sounds].sort((a, b) => a - b);
  const charts = (follow: Follow) => Object.fromEntries(DIFFICULTIES.map((d) => [d, makeChart(analysis, d, { follow })])) as Record<Difficulty, Note[]>;
  return { name, mix, sounds, analysis, rhythm: charts('rhythm'), melody: charts('melody') };
});

const near = (times: number[], t: number, within = 0.05) => times.some((x) => Math.abs(x - t) <= within);
const pressed = (chart: Note[], t: number) => chart.some((n) => Math.abs(n.time - t) <= 0.05 || (n.duration > 0 && n.time < t && n.time + n.duration >= t - 0.05));

/** Share of Beats with a sound that have a Note, at whichever half of the Beat the Chart counts from. */
function steadiness(mix: Arrangement, sounds: number[], chart: Note[]) {
  return Math.max(
    ...[0, mix.beat / 2].map((phase) => {
      const beats: number[] = [];
      for (let t = mix.offset + phase; t < sounds[sounds.length - 1]; t += mix.beat) if (t >= 2 && near(sounds, t, 0.035)) beats.push(t);
      return beats.filter((t) => pressed(chart, t)).length / (beats.length || 1);
    }),
  );
}

describe.each(charted)('$name', ({ mix, sounds, analysis, rhythm, melody }) => {
  describe.each(['rhythm', 'melody'] as const)('following %s', (follow) => {
    const charts = follow === 'rhythm' ? rhythm : melody;

    it.each(DIFFICULTIES)('has playable %s Notes on real sounds', (difficulty) => {
      const level = LEVELS[difficulty];
      const notes = charts[difficulty];
      // A sixteenth after a kick, its falling pitch can pass for a sound of its own.
      expect(notes.filter((n) => !near(sounds, n.time)).length).toBeLessThanOrEqual(0.12 * notes.length);
      const presses = notes.map((n) => n.time);
      for (let i = 1; i < presses.length; i++)
        if (presses[i] > presses[i - 1]) expect(presses[i] - presses[i - 1]).toBeGreaterThanOrEqual(level.gapAny - 1e-6);
      expect(makeChart(analysis, difficulty, { follow })).toEqual(notes);
    });

    it('never has more Notes on an easier Difficulty, in any section', () => {
      for (const { from, to } of mix.sections) {
        const [easy, normal, hard] = DIFFICULTIES.map((d) => charts[d].filter((n) => n.time >= from - 0.05 && n.time < to - 0.05).length);
        expect(easy).toBeLessThanOrEqual(normal);
        expect(normal).toBeLessThanOrEqual(hard);
      }
    });
  });

  it.each(['normal', 'hard'] as const)('keeps the Pulse on %s', (difficulty) => {
    expect(steadiness(mix, sounds, rhythm[difficulty])).toBeGreaterThanOrEqual(0.97);
  });

  it('is hardly changed by a tempo tracked at half or double', () => {
    for (const factor of [0.5, 2] as const) {
      const times = makeChart(scaleTempo(analysis, factor), 'normal').map((n) => n.time);
      expect(Math.abs(times.length / rhythm.normal.length - 1)).toBeLessThan(0.15);
      expect(rhythm.normal.filter((n) => near(times, n.time, 0.04)).length / rhythm.normal.length).toBeGreaterThanOrEqual(0.85);
    }
  });
});

it.each([
  ['easy', 0.9],
  ['normal', 0.95],
] as const)('plays the melody on %s when following it', (difficulty, least) => {
  let notes = 0;
  let found = 0;
  for (const { mix, melody } of charted) {
    const times = melody[difficulty].map((n) => n.time);
    for (const t of mix.parts.melody) {
      if (t < 2 || !mix.sections.some((s) => s.lead === 'melody' && t >= s.from && t < s.to)) continue;
      notes++;
      if (near(times, t)) found++;
    }
  }
  expect(found / notes).toBeGreaterThanOrEqual(least);
});
