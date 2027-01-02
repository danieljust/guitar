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
  /** Rise in level (not in log level) of the three bands, each against its own mean: drums show even in a wall of sound. */
  rise: Float32Array;
  /** Total magnitude of the frame. */
  level: Float32Array;
  /** 0 to 1, how even the spectrum between 200 and 4000 Hz is: high for noise, low for notes and chords. */
  flatness: Float32Array;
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
  const bandRise = [new Float32Array(frames), new Float32Array(frames), new Float32Array(frames)];
  const loudness = new Float32Array(frames);
  const flatness = new Float32Array(frames);
  // Judged in stretches, so that a slope across the whole range does not look like a peak.
  const stretches = [200, 500, 1000, 2000, 4000].map((hz) => Math.round(hz / binHz));
  const linear = Array.from({ length: ANALYSIS.fluxLag + 1 }, () => new Float32Array(half));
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
    const level = linear[n % linear.length];
    const earlier = linear[(n + 1) % linear.length];
    for (let k = 0; k < half; k++) {
      const m = Math.hypot(re[k], im[k]) * scale;
      level[k] = m;
      loudness[n] += m;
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
      let gain = 0;
      for (let k = edges[band]; k < edges[band + 1]; k++) gain += Math.max(0, level[k] - earlier[k]);
      bandRise[band][n] = gain;
      const contribution = (ANALYSIS.bandWeights[band] * sum) / (edges[band + 1] - edges[band]);
      weighted += contribution;
      if (band === 0) {
        lowShare[n] = contribution;
        thump[n] = sum / (edges[1] - edges[0]);
      }
      if (band === 2) noise[n] = sum / (edges[3] - edges[2]);
    }
    for (let s = 0; s + 1 < stretches.length; s++) {
      let log = 0;
      let sum = 0;
      for (let k = stretches[s]; k < stretches[s + 1]; k++) {
        log += Math.log(level[k] + 1e-9);
        sum += level[k] + 1e-9;
      }
      const count = stretches[s + 1] - stretches[s];
      flatness[n] += Math.exp(log / count) / (sum / count) / (stretches.length - 1);
    }
    flux[n] = weighted;
    lowShare[n] = weighted > 0 ? lowShare[n] / weighted : 0;
    // 60 Hz maps to 0, 8 kHz to 1.
    brightness[n] = rise > 0 ? clamp((pitchSum / rise - Math.log2(60)) / Math.log2(8000 / 60)) : 0;

    if (n % 512 === 0) progress(n / frames);
  }
  const total = new Float32Array(frames);
  for (const band of bandRise) {
    const mean = band.reduce((a, b) => a + b, 0) / frames || 1;
    for (let n = 0; n < frames; n++) total[n] += band[n] / mean / bandRise.length;
  }
  return { flatness, level: loudness, rise: total, frames, hopSeconds: hop / sampleRate, binHz, bins, magnitude, flux, lowShare, brightness, thump, noise, width };
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));
