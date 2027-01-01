import { describe, expect, it } from 'vitest';
import { analyse, makeChart, shiftBeats, type Difficulty } from '../src/analysis';
import { band, drums, match, Mix, offbeatKicks, swung } from './synth';

const SWING: [number, [Difficulty, number][]][] = [
  // At 130 BPM the Beats alone fill Normal, and leave Hard room for under half of the off-beats.
  [90, [['normal', 0.35], ['hard', 0.75]]],
  [130, [['hard', 0.4]]],
];

describe.each(SWING)('swing at %i BPM', (bpm, expected) => {
  const { mix, offbeats } = swung(bpm);
  const analysis = analyse(mix.data, mix.rate);
  const truth = mix.truth();

  it.each(expected)('puts %s Notes on the swung off-beat', (difficulty, share) => {
    const times = makeChart(analysis, difficulty).map((n) => n.time);
    expect(match(times, offbeats, 0.05).recall).toBeGreaterThan(share);
    for (const time of times) expect(Math.min(...truth.map((t) => Math.abs(t - time)))).toBeLessThanOrEqual(0.05);
  });
});

it('keeps straight material on halves and quarters', () => {
  const { mix } = band(112);
  const analysis = analyse(mix.data, mix.rate);
  const { beats } = analysis;
  const thirds = makeChart(analysis, 'hard').filter((n) => {
    const i = beats.findIndex((b, j) => b <= n.time && n.time < beats[j + 1]);
    if (i < 0) return false;
    const at = (n.time - beats[i]) / (beats[i + 1] - beats[i]);
    return Math.min(Math.abs(at - 1 / 3), Math.abs(at - 2 / 3)) < 0.02;
  });
  expect(thirds).toEqual([]);
});

describe('Beat phase', () => {
  it.each([80, 120])('is not pulled off by off-beat kicks at %i BPM', (bpm) => {
    const { mix, beats } = offbeatKicks(bpm);
    expect(match(analyse(mix.data, mix.rate).beats, beats, 0.035).precision).toBeGreaterThan(0.9);
  });

  it('can be shifted by hand, and back', () => {
    const analysis = analyse(drums(120).mix.data, 22050);
    const shifted = shiftBeats(analysis);
    expect(shifted.beats[0]).toBeCloseTo((analysis.beats[0] + analysis.beats[1]) / 2);
    const back = shiftBeats(shifted).beats;
    expect(match(back, analysis.beats, 0.01).precision).toBeGreaterThan(0.95);
    expect(makeChart(shifted, 'easy')).not.toEqual(makeChart(analysis, 'easy'));
  });
});

it('charts a quiet plucked intro, and leaves real silence empty', () => {
  const mix = new Mix(70);
  for (let i = 0; 1 + i * 0.5 < 20; i++) mix.tone(1 + i * 0.5, 220 + (i % 6) * 40, 0.3, 0.012, 0, 5);
  // Silence from 20 s to 26 s.
  for (let i = 0; 26 + i * 0.5 < 69; i++) {
    const t = 26 + i * 0.5;
    if (i % 2) mix.snare(t, 0.7);
    else mix.kick(t);
    mix.tone(t, 110, 0.45, 0.4);
  }
  const chart = makeChart(analyse(mix.data, mix.rate), 'normal');
  expect(chart.filter((n) => n.time < 20).length).toBeGreaterThan(15);
  expect(chart.filter((n) => n.time > 20.5 && n.time < 25.9)).toEqual([]);
});

/** A kick or snare on every Beat, with whatever `extra` adds between them. */
function backbeat(bpm: number, extra: (mix: Mix, time: number, beat: number) => void) {
  const mix = new Mix(30);
  const beat = 60 / bpm;
  const beats: number[] = [];
  for (let i = 0; 0.5 + i * beat < 29; i++) {
    const t = 0.5 + i * beat;
    if (i % 2) mix.snare(t, 0.6);
    else mix.kick(t, 0.8);
    extra(mix, t, beat);
    if (t > 2.1) beats.push(t);
  }
  return { mix, beats };
}

describe.each([76, 85, 90])('a plain backbeat at %i BPM', (bpm) => {
  it.each([
    ['a hat', (mix: Mix, t: number) => mix.hat(t, 0.5)],
    ['a pluck', (mix: Mix, t: number) => mix.tone(t, 440, 0.08, 0.5, 0, 8)],
  ])('stays on the pulse with %s three quarters through each Beat', (_, sound) => {
    const { mix, beats } = backbeat(bpm, (m, t, beat) => sound(m, t + beat * 0.75));
    const analysis = analyse(mix.data, mix.rate);
    expect(match(analysis.beats, beats, 0.035).precision).toBeGreaterThan(0.9);
    expect(match(makeChart(analysis, 'normal').map((n) => n.time), beats, 0.05).recall).toBeGreaterThan(0.9);
  });
});

it.each([100, 120])('keeps the Beats under loud swung off-beats at %i BPM', (bpm) => {
  const { mix, beats } = backbeat(bpm, (m, t, beat) => m.tone(t + (beat * 2) / 3, 220, 0.15, 0.9));
  const analysis = analyse(mix.data, mix.rate);
  for (const difficulty of ['normal', 'hard'] as const) {
    const times = makeChart(analysis, difficulty).map((n) => n.time);
    expect(match(times, beats, 0.05).recall, difficulty).toBeGreaterThan(0.9);
  }
});
