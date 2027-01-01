import { ANALYSIS } from './config';
import { createFft } from './fft';

export interface Spectrum {
  frames: number;
  hopSeconds: number;
  binHz: number;
  /** Bins kept per frame in `magnitude` (enough to follow pitched sounds). */
  bins: number;
  magnitude: Float32Array;
  /** Onset detection function: weighted rise in log magnitude over three bands. */
  flux: Float32Array;
  lowShare: Float32Array;
  brightness: Float32Array;
  /** Mean rise per bin below 200 Hz and above 2 kHz. */
  thump: Float32Array;
  noise: Float32Array;
  /** Share of the bins between 200 Hz and 2 kHz that rose clearly. */
  width: Float32Array;
}

/** Frame `n` is centred on sample `n * hop`. */
export function spectrum(samples: Float32Array, sampleRate: number, gain: number, progress: (f: number) => void): Spectrum {
  const size = 2 ** Math.round(Math.log2(sampleRate * ANALYSIS.windowSeconds));
  const hop = size / 4;
  const half = size / 2;
  const frames = Math.floor(samples.length / hop) + 1;
  const binHz = sampleRate / size;
  const bins = Math.min(half, Math.ceil(4500 / binHz));
  const fft = createFft(size);
  const window = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  const scale = gain / (size / 4);

  const edges = [1, ...ANALYSIS.bandEdgesHz.map((hz) => Math.round(hz / binHz)), half];
  const magnitude = new Float32Array(frames * bins);
  const flux = new Float32Array(frames);
  const lowShare = new Float32Array(frames);
  const brightness = new Float32Array(frames);
  const thump = new Float32Array(frames);
  const noise = new Float32Array(frames);
  const width = new Float32Array(frames);
  const history = Array.from({ length: ANALYSIS.fluxLag + 1 }, () => new Float32Array(half));
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const spread = ANALYSIS.vibratoBins;

  for (let n = 0; n < frames; n++) {
    for (let i = 0; i < size; i++) {
      const s = n * hop - half + i;
      re[i] = s >= 0 && s < samples.length ? samples[s] * window[i] : 0;
      im[i] = 0;
    }
    fft(re, im);
    const current = history[n % history.length];
    // Before the start there is silence, which is what the zeroed buffers hold.
    const previous = history[(n + 1) % history.length];
    for (let k = 0; k < half; k++) {
      const m = Math.hypot(re[k], im[k]) * scale;
      if (k < bins) magnitude[n * bins + k] = m;
      current[k] = Math.log(1 + ANALYSIS.logGain * m);
    }

    let weighted = 0;
    let rise = 0;
    let pitchSum = 0;
    for (let band = 0; band < 3; band++) {
      let sum = 0;
      for (let k = edges[band]; k < edges[band + 1]; k++) {
        let before = previous[k];
        for (let d = 1; d <= spread; d++) {
          if (k - d >= 0) before = Math.max(before, previous[k - d]);
          if (k + d < half) before = Math.max(before, previous[k + d]);
        }
        const up = current[k] - before;
        if (band === 1 && up > ANALYSIS.clearRise) width[n] += 1 / (edges[2] - edges[1]);
        if (up > 0) {
          sum += up;
          pitchSum += up * Math.log2(k * binHz);
        }
      }
      rise += sum;
      const contribution = (ANALYSIS.bandWeights[band] * sum) / (edges[band + 1] - edges[band]);
      weighted += contribution;
      if (band === 0) {
        lowShare[n] = contribution;
        thump[n] = sum / (edges[1] - edges[0]);
      }
      if (band === 2) noise[n] = sum / (edges[3] - edges[2]);
    }
    flux[n] = weighted;
    lowShare[n] = weighted > 0 ? lowShare[n] / weighted : 0;
    // 60 Hz maps to 0, 8 kHz to 1.
    brightness[n] = rise > 0 ? clamp((pitchSum / rise - Math.log2(60)) / Math.log2(8000 / 60)) : 0;

    if (n % 512 === 0) progress(n / frames);
  }
  return { frames, hopSeconds: hop / sampleRate, binHz, bins, magnitude, flux, lowShare, brightness, thump, noise, width };
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));
