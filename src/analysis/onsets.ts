import { ANALYSIS } from './config';
import type { Spectrum } from './spectrum';
import type { Onset } from './types';

/** Detection function minus its local median: what stands out from the background. */
export function novelty(s: Spectrum): { envelope: Float32Array; median: Float32Array } {
  const reach = Math.round(ANALYSIS.medianSeconds / s.hopSeconds);
  const median = new Float32Array(s.frames);
  const envelope = new Float32Array(s.frames);
  const sorted: number[] = [];
  const position = (v: number) => {
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid] < v) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  let next = 0;
  for (let n = 0; n < s.frames; n++) {
    for (; next < s.frames && next <= n + reach; next++) sorted.splice(position(s.flux[next]), 0, s.flux[next]);
    if (n - reach - 1 >= 0) sorted.splice(position(s.flux[n - reach - 1]), 1);
    median[n] = sorted[sorted.length >> 1];
    envelope[n] = Math.max(0, s.flux[n] - median[n]);
  }
  return { envelope, median };
}

/** `sensitivity` below 1 lowers the threshold, to find fainter attacks. */
export function pickOnsets(s: Spectrum, envelope: Float32Array, median: Float32Array, sensitivity = 1): Onset[] {
  const { flux } = s;
  const neighbourhood = Math.max(1, Math.round(ANALYSIS.minOnsetGap / s.hopSeconds));
  const local = Math.round(ANALYSIS.localSeconds / s.hopSeconds);
  const peaks: number[] = [];
  for (let n = 0; n < s.frames; n++) {
    if (flux[n] < median[n] * (1 + (ANALYSIS.thresholdRatio - 1) * sensitivity) + ANALYSIS.thresholdFloor * sensitivity) continue;
    let isPeak = true;
    for (let d = 1; d <= neighbourhood && isPeak; d++) {
      if (n - d >= 0 && flux[n - d] >= flux[n]) isPeak = false;
      if (n + d < s.frames && flux[n + d] > flux[n]) isPeak = false;
    }
    if (isPeak) peaks.push(n);
  }

  const mask = Math.round(ANALYSIS.maskSeconds / s.hopSeconds);
  const kept = peaks.filter((n, i) => {
    // A faint ripple right after a loud attack is its tail, not a new sound.
    for (let j = i - 1; j >= 0 && n - peaks[j] <= mask; j--) if (envelope[n] < envelope[peaks[j]] * ANALYSIS.maskShare) return false;
    let strongest = 0;
    for (let j = i; j >= 0 && n - peaks[j] <= local; j--) strongest = Math.max(strongest, envelope[peaks[j]]);
    for (let j = i; j < peaks.length && peaks[j] - n <= local; j++) strongest = Math.max(strongest, envelope[peaks[j]]);
    return envelope[n] >= strongest * ANALYSIS.thresholdLocalShare;
  });

  return kept.map((n, i) => {
    // Parabolic fit around the peak gives sub-frame timing.
    const a = n > 0 ? flux[n - 1] : 0;
    const c = n + 1 < s.frames ? flux[n + 1] : 0;
    const curve = a - 2 * flux[n] + c;
    const shift = curve < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / curve)) : 0;
    return {
      time: Math.max(0, (n + shift) * s.hopSeconds + ANALYSIS.onsetDelay),
      strength: envelope[n],
      contrast: flux[n] / (median[n] + 1e-6),
      brightness: s.brightness[n],
      low: s.lowShare[n],
      sustain: sustain(s, n, kept[i + 1]),
      thump: around(s.thump, n),
      noise: around(s.noise, n),
      width: around(s.width, n),
      ...newTone(s, n),
    };
  });
}

/**
 * Follows the pitched partials that start at frame `onset` until they fade or are struck again.
 * Noise and drums have no stable partials, so they get 0.
 */
function sustain(s: Spectrum, onset: number, nextOnset: number | undefined): number {
  const { magnitude, bins, binHz, hopSeconds, frames } = s;
  const attack = Math.round(0.07 / hopSeconds);
  const start = onset + attack;
  const until = Math.min(frames, nextOnset === undefined ? frames : Math.max(nextOnset, start));
  const span = Math.min(Math.round(0.1 / hopSeconds), until - start);
  if (span < 2) return 0;
  const before = onset - Math.round(0.05 / hopSeconds);
  const first = Math.max(3, Math.round(150 / binHz));
  const mean = new Float64Array(bins);
  for (let n = start; n < start + span; n++) for (let k = 0; k < bins; k++) mean[k] += magnitude[n * bins + k] / span;

  const partials: { bin: number; level: number }[] = [];
  for (let k = first; k < bins - 3; k++) {
    if (mean[k] < mean[k - 1] || mean[k] < mean[k + 1] || mean[k] < 0.01) continue;
    const around: number[] = [];
    for (let j = Math.max(0, k - 10); j <= Math.min(bins - 1, k + 10); j++) around.push(mean[j]);
    around.sort((x, y) => x - y);
    if (mean[k] < around[around.length >> 1] * ANALYSIS.sustainPeakRatio) continue;
    // Only partials that this Onset brought in, not ones already ringing.
    if (before >= 0 && mean[k] < 1.5 * magnitude[before * bins + k]) continue;
    partials.push({ bin: k, level: mean[k] });
  }
  partials.sort((x, y) => y.level - x.level);
  partials.length = Math.min(partials.length, 3);
  if (!partials.length) return 0;

  const levelAt = (n: number) =>
    partials.reduce((sum, { bin }) => {
      let m = 0;
      for (let k = bin - 2; k <= bin + 2; k++) m = Math.max(m, magnitude[n * bins + k]);
      return sum + m;
    }, 0);
  const reference = partials.reduce((sum, p) => sum + p.level, 0);
  const last = Math.min(frames, onset + Math.round(ANALYSIS.sustainMaxSeconds / hopSeconds));
  const recent: number[] = [];
  let end = start;
  let misses = 0;
  for (let n = start; n < last && misses < 4; n++) {
    const level = levelAt(n);
    const struckAgain = recent.length >= 8 && level > 1.6 * Math.min(...recent);
    if (struckAgain) break;
    recent.push(level);
    if (recent.length > 8) recent.shift();
    if (level < reference * ANALYSIS.sustainLevel) misses++;
    else {
      misses = 0;
      end = n;
    }
  }
  return (end - onset) * hopSeconds;
}

/** The bands of an attack can peak a frame either side of the total. */
const around = (values: Float32Array, n: number) => Math.max(values[n], values[n - 1] ?? 0, values[n + 1] ?? 0);

/**
 * Pitched sound that starts at frame `onset`: spectral peaks that were not there before and are still there
 * once a drum hit has mostly died away. Partials are grouped by fundamental, and what belongs to a
 * fundamental below 200 Hz (bass, kick) is left out.
 */
function newTone(s: Spectrum, onset: number): { tone: number; pitch: number } {
  const { magnitude, bins, binHz, hopSeconds, frames } = s;
  const from = onset + Math.round(ANALYSIS.toneWindow[0] / hopSeconds);
  const to = Math.min(frames - 1, onset + Math.round(ANALYSIS.toneWindow[1] / hopSeconds));
  const before = Math.max(0, onset - Math.round(0.05 / hopSeconds));
  const mean = new Float64Array(bins);
  for (let n = from; n <= to; n++) for (let k = 0; k < bins; k++) mean[k] += magnitude[n * bins + k] / (to - from + 1);

  const peaks: { hz: number; level: number }[] = [];
  for (let k = 2; k < bins - 2; k++) {
    if (mean[k] < ANALYSIS.tonePeakFloor || mean[k] < mean[k - 1] || mean[k] <= mean[k + 1]) continue;
    const near = Array.from(mean.subarray(Math.max(0, k - 12), k + 13)).sort((a, b) => a - b);
    if (mean[k] < ANALYSIS.tonePeakRatio * near[near.length >> 1]) continue;
    let old = 0;
    for (let n = before; n < onset - 2; n++) old = Math.max(old, magnitude[n * bins + k]);
    const a = mean[k - 1];
    const c = mean[k + 1];
    const shift = (0.5 * (a - c)) / (a - 2 * mean[k] + c || -1);
    // A note already ringing also wavers; only a clear rise is a new one.
    if (mean[k] - old > ANALYSIS.toneRise * mean[k]) peaks.push({ hz: (k + shift) * binHz, level: mean[k] - old });
  }

  const harmonicOf = (hz: number, base: number) => {
    const h = Math.round(hz / base);
    return h >= 1 && h <= 6 && Math.abs(hz - h * base) < Math.max(0.03 * hz, binHz) ? h : 0;
  };
  // Harmonics of a bass note fade as they climb; a peak that stands well above that is a sound of its own.
  const ofBass = (p: { hz: number; level: number }) =>
    peaks.some((b) => b.hz < ANALYSIS.toneFromHz && harmonicOf(p.hz, b.hz) > 1 && p.level * harmonicOf(p.hz, b.hz) <= 1.5 * b.level);
  const own = peaks.filter((p) => p.hz >= ANALYSIS.toneFromHz && !ofBass(p));
  let tone = 0;
  let pitch = 0;
  for (const base of own) {
    let sum = 0;
    for (const p of own) {
      const h = harmonicOf(p.hz, base.hz);
      if (h) sum += p.level / h;
    }
    if (sum > tone) {
      tone = sum;
      pitch = Math.log2(base.hz);
    }
  }
  return { tone, pitch };
}
