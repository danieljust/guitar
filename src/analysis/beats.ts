import { ANALYSIS } from './config';
import type { Onset } from './types';

export interface BeatGrid {
  beats: number[];
  tempo: number;
  confidence: number;
}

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
  beats = alignToOnsets(beats, onsets);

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

/** Removes any remaining constant offset between the grid and the Onsets that sit on it. */
function alignToOnsets(beats: number[], onsets: Onset[]): number[] {
  const offsets: number[] = [];
  let j = 0;
  for (const beat of beats) {
    while (j + 1 < onsets.length && Math.abs(onsets[j + 1].time - beat) <= Math.abs(onsets[j].time - beat)) j++;
    const offset = onsets[j].time - beat;
    if (Math.abs(offset) < 0.05) offsets.push(offset);
  }
  if (!offsets.length) return beats;
  offsets.sort((a, b) => a - b);
  const shift = offsets[offsets.length >> 1];
  return beats.map((t) => t + shift);
}
