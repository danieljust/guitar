/** The Lead rules, measured on arrangements that resemble mixes. */
import { describe, expect, it } from 'vitest';
import { analyse, LEVELS, makeChart, type Difficulty, type Note } from '../src/analysis';
import { DEMO_RATE, demoMelody, demoTrack } from '../src/demo';
import { arrange, type Song } from './arrange';
import { add, measure, share } from './follow';
import { HELD_BACK, SEEN, TUNED } from './songs';

const DIFFICULTIES: Difficulty[] = ['easy', 'normal', 'hard'];

const chart = (songs: Record<string, Song>) =>
  Object.entries(songs).map(([name, song]) => {
    const mix = arrange(song);
    const analysis = analyse(mix.data, mix.rate);
    const charts = Object.fromEntries(DIFFICULTIES.map((d) => [d, makeChart(analysis, d)])) as Record<Difficulty, Note[]>;
    return { name, mix, analysis, charts };
  });
const tuned = chart({ ...TUNED, ...SEEN });
const all = [...tuned, ...chart(HELD_BACK)];

describe.each(['normal', 'hard'] as const)('%s Charts', (difficulty) => {
  const total = tuned.map((t) => measure(t.mix, t.charts[difficulty])).reduce(add);

  it('have no holes in the Lead', () => expect(share(total.holes)).toBeLessThanOrEqual(0.02));
  it('follow the intended Lead', () => expect(share(total.lead)).toBeGreaterThanOrEqual(0.85));
  it('have no stray Notes', () => expect(share(total.stray)).toBeLessThanOrEqual(0.02));
  it('repeat what the music repeats', () => expect(share(total.repeats)).toBeGreaterThanOrEqual(0.95));
});

describe.each(all)('$name', ({ mix, analysis, charts }) => {
  it.each(DIFFICULTIES)('has playable %s Notes on real sounds', (difficulty) => {
    const level = LEVELS[difficulty];
    const notes = charts[difficulty];
    const counts = measure(mix, notes);
    expect(counts.unreal[0]).toBe(0);
    const errors = counts.errors.map(Math.abs).sort((a, b) => a - b);
    expect(errors[Math.floor(errors.length * 0.95)]).toBeLessThanOrEqual(0.02);
    for (let i = 1; i < notes.length; i++)
      if (notes[i].time > notes[i - 1].time) expect(notes[i].time - notes[i - 1].time).toBeGreaterThanOrEqual(level.gapAny - 1e-6);
    // The stretch is counted in Beats of the grid that was tracked, which may be half the true speed.
    const speed = Math.max(1, Math.round((mix.beat * analysis.tempo) ** -1 * 60));
    expect(counts.longest).toBeLessThanOrEqual(level.longestRest * speed + 0.1);
    expect(makeChart(analysis, difficulty)).toEqual(notes);
  });

  it('never has more Notes on an easier Difficulty, in any section', () => {
    for (const { from, to } of mix.sections) {
      const [easy, normal, hard] = DIFFICULTIES.map((d) => charts[d].filter((n) => n.time >= from - 0.05 && n.time < to - 0.05).length);
      expect(easy).toBeLessThanOrEqual(normal);
      expect(normal).toBeLessThanOrEqual(hard);
    }
  });
});

it('gives a Note to every melody note of the demo Track on Normal and Hard', () => {
  const analysis = analyse(demoTrack(), DEMO_RATE);
  const melody = demoMelody().filter((t) => t >= 2);
  for (const difficulty of ['normal', 'hard'] as const) {
    const times = makeChart(analysis, difficulty).map((n) => n.time);
    const played = melody.filter((t) => times.some((x) => Math.abs(x - t) <= 0.05));
    expect(played.length / melody.length).toBeGreaterThanOrEqual(0.95);
  }
});
