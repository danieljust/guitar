import { ANALYSIS } from './config';
import { trackBeats } from './beats';
import { novelty, pickOnsets } from './onsets';
import { spectrum } from './spectrum';
import type { Analysis } from './types';

/** `samples` is mono. `progress` receives values from 0 to 1. */
export function analyse(samples: Float32Array, sampleRate: number, progress: (f: number) => void = () => {}): Analysis {
  const duration = samples.length / sampleRate;
  let total = 0;
  let peak = 0;
  for (const v of samples) {
    total += v * v;
    if (Math.abs(v) > peak) peak = Math.abs(v);
  }
  const rms = Math.sqrt(total / Math.max(1, samples.length));
  const result: Analysis = { duration, beats: [], tempo: 0, beatConfidence: 0, onsets: [], rise: new Float32Array(0), riseHop: 1, sound: new Float32Array(0), flatness: new Float32Array(0), levels: [], loudness: 20 * Math.log10(rms || 1e-10) };
  if (!(peak >= ANALYSIS.silencePeak)) return result;
  const second = Math.round(sampleRate);
  for (let from = 0; from < samples.length; from += second) {
    const part = samples.subarray(from, from + second);
    let sum = 0;
    for (const v of part) sum += v * v;
    result.levels.push(10 * Math.log10(sum / part.length || 1e-20));
  }

  // Level everything so that a quietly mastered file behaves like a loud one.
  const spec = spectrum(samples, sampleRate, 0.9 / peak, (f) => progress(f * 0.8));
  const { envelope, median } = novelty(spec);
  progress(0.85);
  result.onsets = pickOnsets(spec, envelope, median).filter((o) => o.time < duration);
  result.rise = spec.rise;
  result.sound = spec.level;
  result.flatness = spec.flatness;
  result.riseHop = spec.hopSeconds;
  progress(0.9);
  const grid = trackBeats(envelope, spec.hopSeconds, result.onsets);
  // The envelope peaks earlier than the attack by the same delay as the Onsets.
  result.beats = grid.beats.filter((t) => t < duration);
  result.tempo = grid.tempo;
  result.beatConfidence = grid.confidence;
  progress(1);
  return result;
}
