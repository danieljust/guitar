import { ANALYSIS } from './config';
import type { Onset } from './types';

export interface BeatGrid {
  beats: number[];
  tempo: number;
  confidence: number;
}

/** An attack this bright, and not mostly bass, is a snare, clap or cymbal rather than a kick or a tone. */
const BASS_FREE = 0.4;
const NOISY = 0.7;
const NONE: BeatGrid = { beats: [], tempo: 0, confidence: 0 };

export function trackBeats(envelope: Float32Array, hopSeconds: number, onsets: Onset[]): BeatGrid {
  const n = envelope.length;
  if (onsets.length < 4) return NONE;
  // A short blur so that attacks a frame apart still line up.
  const smooth = new Float32Array(n);
  const kernel = [0.135, 0.607, 1, 0.607, 0.135];
  for (let i = 0; i < n; i++) for (let d = -2; d <= 2; d++) smooth[i] += kernel[d + 2] * (envelope[i + d] ?? 0);
  const mean = smooth.reduce((a, b) => a + b, 0) / n;
  const centred = smooth.map((v) => v - mean);

  const maxLag = Math.min(n - 1, Math.ceil((60 / ANALYSIS.tempoRange[0] / hopSeconds) * 4) + 2);
  const ac = new Float64Array(maxLag + 1);
  for (let lag = 0; lag <= maxLag; lag++) {
    let sum = 0;
    for (let i = lag; i < n; i++) sum += centred[i] * centred[i - lag];
    ac[lag] = sum / (n - lag);
  }
  if (!(ac[0] > 0)) return NONE;
  const at = (lag: number) => {
    const i = Math.floor(lag);
    return i + 1 > maxLag ? 0 : ac[i] + (ac[i + 1] - ac[i]) * (lag - i);
  };

  let tempo = 0;
  let best = -Infinity;
  for (let bpm = ANALYSIS.tempoRange[0]; bpm <= ANALYSIS.tempoRange[1]; bpm += 0.25) {
    const lag = 60 / bpm / hopSeconds;
    const octaves = Math.log2(bpm / ANALYSIS.tempoPrior) / ANALYSIS.tempoPriorOctaves;
    // A true pulse also repeats every half Beat and every bar; a dotted rhythm does not.
    const repeats = at(lag) + 0.5 * at(2 * lag) + at(4 * lag) + 0.5 * at(lag / 2);
    const score = repeats * Math.exp(-0.5 * octaves * octaves);
    if (score > best) {
      best = score;
      tempo = bpm;
    }
  }
  const period = 60 / tempo / hopSeconds;
  const confidence = Math.max(0, Math.min(1, (at(period) + at(2 * period)) / 2 / ac[0]));

  const frames = dynamicBeats(smooth, period);
  let beats = frames.map((f) => f * hopSeconds);
  beats = smoothGrid(beats);
  beats = choosePhase(beats, onsets, tempo);

  // The tracker keeps ticking through silence at either end.
  const margin = 30 / tempo;
  const first = onsets[0].time - margin;
  const last = onsets[onsets.length - 1].time + margin;
  beats = beats.filter((t) => t >= Math.max(0, first) && t <= last);
  if (beats.length < 2) return NONE;
  const gaps = beats.slice(1).map((t, i) => t - beats[i]).sort((a, b) => a - b);
  return { beats, tempo: 60 / gaps[gaps.length >> 1], confidence };
}

/** Ellis (2007): pick frames that are loud and about one period apart. */
function dynamicBeats(envelope: Float32Array, period: number): number[] {
  const n = envelope.length;
  const rms = Math.sqrt(envelope.reduce((a, v) => a + v * v, 0) / n) || 1;
  const score = new Float64Array(n);
  const from = new Int32Array(n).fill(-1);
  const near = Math.round(period / 2);
  const far = Math.round(period * 2);
  for (let i = 0; i < n; i++) {
    let best = 0;
    for (let d = near; d <= far && d <= i; d++) {
      const log = Math.log(d / period);
      const value = score[i - d] - ANALYSIS.beatTightness * log * log;
      if (value > best) {
        best = value;
        from[i] = i - d;
      }
    }
    score[i] = best + envelope[i] / rms;
  }
  let end = n - 1;
  for (let i = Math.max(0, n - far); i < n; i++) if (score[i] > score[end]) end = i;
  const path: number[] = [];
  for (let i = end; i >= 0; i = from[i]) path.push(i);
  return path.reverse();
}

/** Local straight-line fit: removes frame jitter but follows tempo drift. */
function smoothGrid(beats: number[]): number[] {
  const reach = ANALYSIS.beatSmoothing;
  if (beats.length < 4) return beats;
  return beats.map((_, i) => {
    const lo = Math.max(0, Math.min(i - reach, beats.length - 2 * reach - 1));
    const hi = Math.min(beats.length - 1, Math.max(i + reach, 2 * reach));
    const count = hi - lo + 1;
    let meanI = 0;
    let meanT = 0;
    for (let j = lo; j <= hi; j++) {
      meanI += j / count;
      meanT += beats[j] / count;
    }
    let num = 0;
    let den = 0;
    for (let j = lo; j <= hi; j++) {
      num += (j - meanI) * (beats[j] - meanT);
      den += (j - meanI) ** 2;
    }
    return meanT + (num / den) * (i - meanI);
  });
}

/**
 * The tracker can settle on the off-beat when a syncopated kick outweighs the Beat. Snares and claps
 * (attacks without bass) settle it: they fall on every other Beat, or, if the grid runs at half speed,
 * on each of its Beats once it is moved a quarter.
 */
function choosePhase(beats: number[], onsets: Onset[], tempo: number): number[] {
  if (beats.length < 8) return beats;
  const moved = (f: number) => beats.slice(0, -1).map((t, i) => t + (beats[i + 1] - t) * f);
  // Faint ticks such as ride cymbals sit everywhere and say nothing about the Beat.
  const floor = ANALYSIS.backbeatFloor * Math.max(...onsets.map((o) => o.strength));
  const measure = (f: number) => {
    const grid = moved(f);
    const hits = [0, 0];
    let count = 0;
    let low = 0;
    let total = 0;
    let lo = 0;
    grid.forEach((time, i) => {
      while (lo < onsets.length && onsets[lo].time < time - 0.05) lo++;
      let noise = 0;
      let bass = 0;
      let loudest = 0;
      for (let j = lo; j < onsets.length && onsets[j].time <= time + 0.05; j++) {
        const o = onsets[j];
        if (o.low < BASS_FREE && o.brightness > NOISY && o.strength >= floor) noise = Math.max(noise, o.strength);
        bass = Math.max(bass, o.strength * o.low);
        loudest = Math.max(loudest, o.strength);
      }
      hits[i % 2] += noise / grid.length;
      low += bass / grid.length;
      total += loudest / grid.length;
      if (noise) count++;
    });
    return { alternation: 2 * Math.abs(hits[0] - hits[1]), mean: hits[0] + hits[1], share: count / grid.length, low, total };
  };

  const now = measure(0);
  const other = measure(0.5);
  const clearer = Math.max(ANALYSIS.backbeatRatio * now.alternation, (floor * ANALYSIS.backbeatContrast) / ANALYSIS.backbeatFloor);
  // Nor may it move to where there is clearly less going on.
  if (other.alternation > clearer && other.low >= 0.4 * now.low && other.total >= 0.75 * now.total) return moved(0.5);
  // At half speed, something strong halfway between the Beats means they are already on the pulse.
  if (tempo <= 90 && other.total < 0.5 * now.total)
    for (const f of [0.25, 0.75]) {
      const there = measure(f);
      if (there.share > 0.8 && measure((f + 0.5) % 1).share < 0.2 && now.share < 0.6 && there.mean > floor) return moved(f);
    }
  return beats;
}
