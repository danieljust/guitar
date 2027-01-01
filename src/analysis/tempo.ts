import type { Analysis } from './types';

/** Corrects a Beat grid that was tracked at half or double speed. Only 2 and 0.5 are meaningful. */
export function scaleTempo(analysis: Analysis, factor: 0.5 | 2): Analysis {
  const { beats, onsets } = analysis;
  if (beats.length < 2) return analysis;
  let scaled: number[];
  if (factor === 2) {
    scaled = beats.flatMap((t, i) => (i + 1 < beats.length ? [t, (t + beats[i + 1]) / 2] : [t]));
  } else {
    // Keep whichever of the two alternating sets carries more of the attacks.
    const weight = (phase: number) =>
      beats
        .filter((_, i) => i % 2 === phase)
        .reduce((sum, t) => sum + onsets.reduce((s, o) => (Math.abs(o.time - t) < 0.05 ? s + o.strength * (1 + o.low) : s), 0), 0);
    const phase = weight(1) > weight(0) ? 1 : 0;
    scaled = beats.filter((_, i) => i % 2 === phase);
  }
  return { ...analysis, beats: scaled, tempo: analysis.tempo * factor };
}

/** Moves the Beat grid half a Beat later, for when it was tracked on the off-beat. */
export function shiftBeats(analysis: Analysis): Analysis {
  const { beats, duration } = analysis;
  if (beats.length < 2) return analysis;
  const shifted = beats.map((t, i) => t + ((beats[i + 1] ?? 2 * t - beats[i - 1]) - t) / 2);
  return { ...analysis, beats: shifted.filter((t) => t < duration) };
}
