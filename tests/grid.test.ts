import { describe, expect, it } from 'vitest';
import { analyse, makeChart, shiftBeats, type Difficulty, type Onset } from '../src/analysis';
import { trackBeats } from '../src/analysis/beats';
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

/** A kick or snare on every Beat, with whatever `extra` adds `at` that far through each. */
function backbeat(bpm: number, at: number, extra: (mix: Mix, time: number) => void) {
  const mix = new Mix(30);
  const beat = 60 / bpm;
  const beats: number[] = [];
  const between: number[] = [];
  for (let i = 0; 0.5 + i * beat < 29; i++) {
    const t = 0.5 + i * beat;
    if (i % 2) mix.snare(t, 0.6);
    else mix.kick(t, 0.8);
    extra(mix, t + beat * at);
    if (t > 2.1) {
      beats.push(t);
      if (t + beat * at < 29) between.push(t + beat * at);
    }
  }
  return { mix, beats, between };
}

describe.each([76, 85, 90])('a plain backbeat at %i BPM', (bpm) => {
  it.each([
    ['a hat', (mix: Mix, t: number) => mix.hat(t, 0.5), 'beats'],
    // A pitched sound is the Lead, so the Chart follows it rather than the drums.
    ['a pluck', (mix: Mix, t: number) => mix.tone(t, 440, 0.08, 0.5, 0, 8), 'between'],
  ] as const)('stays on the pulse with %s three quarters through each Beat', (_, sound, followed) => {
    const track = backbeat(bpm, 0.75, sound);
    const analysis = analyse(track.mix.data, track.mix.rate);
    expect(match(analysis.beats, track.beats, 0.035).precision).toBeGreaterThan(0.9);
    expect(match(makeChart(analysis, 'normal').map((n) => n.time), track[followed], 0.05).recall).toBeGreaterThan(0.9);
  });
});

it.each([100, 120])('keeps the Beats under loud swung off-beats at %i BPM', (bpm) => {
  const { mix, beats, between } = backbeat(bpm, 2 / 3, (m, t) => m.tone(t, 220, 0.15, 0.9));
  const analysis = analyse(mix.data, mix.rate);
  expect(match(analysis.beats, beats, 0.035).recall).toBeGreaterThan(0.9);
  // Normal with the Pulse first has room for three of the four off-beats of a bar; the melody is played whole.
  for (const [difficulty, follow, least] of [['normal', 'rhythm', 0.7], ['normal', 'melody', 0.9], ['hard', 'rhythm', 0.9]] as const) {
    const times = makeChart(analysis, difficulty, { follow }).map((n) => n.time);
    expect(match(times, between, 0.05).recall, `${difficulty} ${follow}`).toBeGreaterThan(least);
  }
});

it('moves a grid tracked on the off-beat to where the snares are', () => {
  // The loudest attacks, and so the tracker, sit half a Beat after the snares.
  const hopSeconds = 0.01;
  const envelope = new Float32Array(3000);
  const onsets: Onset[] = [];
  const at = (time: number, loud: number, low: number, brightness: number) => {
    envelope[Math.round(time / hopSeconds)] = loud;
    onsets.push({ time, strength: loud, contrast: 100, brightness, low, sustain: 0, thump: 0, noise: 0, width: 0, tone: 0, pitch: 0 });
  };
  for (let i = 0; i < 56; i++) {
    const beat = 1 + i / 2;
    at(beat, 0.8, i % 2 ? 0.1 : 0.6, i % 2 ? 0.9 : 0.2);
    at(beat + 0.25, 1, 0.4, 0.3);
  }
  const { beats, tempo } = trackBeats(envelope, hopSeconds, onsets);
  expect(tempo).toBeCloseTo(120, 0);
  const onBeat = beats.filter((t) => Math.abs(t * 2 - Math.round(t * 2)) < 0.1);
  expect(onBeat.length / beats.length).toBeGreaterThan(0.95);
});
