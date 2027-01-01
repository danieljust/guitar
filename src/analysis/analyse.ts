import { ANALYSIS, ENERGY_STEP } from './config';
import { trackBeats } from './beats';
import { novelty, pickOnsets } from './onsets';
import { spectrum } from './spectrum';
import type { Analysis } from './types';

/** `samples` is mono. `progress` receives values from 0 to 1. */
export function analyse(samples: Float32Array, sampleRate: number, progress: (f: number) => void = () => {}): Analysis {
  const duration = samples.length / sampleRate;
  const step = Math.round(ENERGY_STEP * sampleRate);
  const energy: number[] = [];
  let total = 0;
  let peak = 0;
  for (let start = 0; start < samples.length; start += step) {
    const end = Math.min(samples.length, start + step);
    let sum = 0;
    for (let i = start; i < end; i++) {
      const v = samples[i];
      sum += v * v;
      if (Math.abs(v) > peak) peak = Math.abs(v);
    }
    total += sum;
    energy.push(Math.sqrt(sum / (end - start)));
  }
  const rms = Math.sqrt(total / Math.max(1, samples.length));
  const result: Analysis = { duration, beats: [], tempo: 0, beatConfidence: 0, onsets: [], loudness: 20 * Math.log10(rms || 1e-10), energy };
  if (!(peak >= ANALYSIS.silencePeak)) return result;

  // Level everything so that a quietly mastered file behaves like a loud one.
  const spec = spectrum(samples, sampleRate, 0.9 / peak, (f) => progress(f * 0.8));
  const { envelope, median } = novelty(spec);
  progress(0.85);
  result.onsets = pickOnsets(spec, envelope, median).filter((o) => o.time < duration);
  progress(0.9);
  const grid = trackBeats(envelope, spec.hopSeconds, result.onsets);
  // The envelope peaks earlier than the attack by the same delay as the Onsets.
  result.beats = grid.beats.filter((t) => t < duration);
  result.tempo = grid.tempo;
  result.beatConfidence = grid.confidence;
  progress(1);
  return result;
}
