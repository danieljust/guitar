import type { Difficulty } from './types';

/** Every tunable value of the analysis and Chart generation. */
export const ANALYSIS = {
  windowSeconds: 0.046,
  logGain: 100,
  fluxLag: 2,
  /** Half-width, in bins, of the max filter that ignores vibrato. */
  vibratoBins: 1,
  bandEdgesHz: [200, 2000],
  bandWeights: [0.3, 0.4, 0.3],
  medianSeconds: 0.5,
  thresholdRatio: 2.2,
  thresholdFloor: 0.014,
  /** An Onset must also reach this share of the strongest peak within `localSeconds`. */
  thresholdLocalShare: 0.025,
  localSeconds: 2,
  minOnsetGap: 0.03,
  maskSeconds: 0.1,
  maskShare: 0.1,
  /** Added to frame-centre times; measured on synthetic attacks. */
  onsetDelay: 0,
  silencePeak: 0.002,
  /** A rise in log magnitude that counts a bin towards `width`. */
  clearRise: 0.4,
  /** Where, after an attack, to listen for a new pitched sound (seconds). */
  toneWindow: [0.045, 0.095],
  toneFromHz: 200,
  tonePeakFloor: 0.005,
  /** How far a spectral peak must stand above its surroundings to count as pitched. */
  tonePeakRatio: 3,
  /** Share of a peak that must be new. */
  toneRise: 0.3,
  /** Threshold of faint attacks relative to Onsets, and how far they must be from one. */
  weakShare: 0.4,
  weakApart: 0.05,
  tempoRange: [70, 180],
  tempoPrior: 120,
  tempoPriorOctaves: 0.9,
  beatTightness: 100,
  /** Beats each side used to smooth the tracked grid. */
  beatSmoothing: 6,
  /** How much clearer the backbeat must be elsewhere before the grid moves there. */
  backbeatRatio: 1.5,
  /** Both relative to the strongest Onset: the weakest attack that counts, and the least contrast. */
  backbeatFloor: 0.15,
  backbeatContrast: 0.22,
  sustainMaxSeconds: 6,
  sustainLevel: 0.5,
  sustainPeakRatio: 6,
};

export interface Level {
  /** Most Notes per second, averaged over a section. It picks the metrical layers kept; it is not a target. */
  ceiling: number;
  gapAny: number;
  gapSame: number;
  /** Longest stretch, in Beats, without a Note while the music goes on. */
  longestRest: number;
  /** A second Note on the first Beat of a bar, when a kick sounds with the melody there. */
  chords: boolean;
  holdShare: number;
  holdMinBeats: number;
  tapsDuringHold: boolean;
}

export const LEVELS: Record<Difficulty, Level> = {
  easy: { ceiling: 2, gapAny: 0.4, gapSame: 0.6, longestRest: 4, chords: false, holdShare: 0.1, holdMinBeats: 1, tapsDuringHold: false },
  normal: { ceiling: 3.5, gapAny: 0.17, gapSame: 0.35, longestRest: 2, chords: false, holdShare: 0.15, holdMinBeats: 0.5, tapsDuringHold: true },
  hard: { ceiling: 5.5, gapAny: 0.14, gapSame: 0.25, longestRest: 2, chords: true, holdShare: 0.15, holdMinBeats: 0.5, tapsDuringHold: true },
};

/** Which Onsets make up each Part. Shares are of the Track's loud end for that measure; floors are absolute. */
export const PARTS = {
  /** How far an attack must stand out of its surroundings to count at all; steady noise does not. */
  contrast: 5,
  /** What is enough for an attack at least `loudShare` as strong as the Track's loud ones. */
  loudContrast: 3.5,
  loudShare: 0.15,
  tone: { floor: 0.015, local: 0.4, global: 0.2 },
  thump: { floor: 0.25, share: 0.35 },
  noise: { floor: 0.08, share: 0.3 },
  snareWidth: 0.25,
  /** Seconds a pitched sound rings, at least, where a drum does not. */
  rings: 0.1,
  /** Seconds either side over which the loudness of the melody is judged. */
  localSeconds: 8,
  /** Melody Onsets that make it worth following for a section, and fewer that keep it the Lead. */
  enough: 4,
  stay: 2,
  /** A melody carries a section only if it has this share of what could be followed there. */
  carries: 0.25,
};

export const CHART = {
  /** Below this the Beat grid is not trusted and Notes stay on raw Onsets. */
  minBeatConfidence: 0.15,
  snapTolerance: 0.05,
  /** A Note is timed by the grid unless that moves it further than this off its sound. */
  timeTolerance: 0.02,
  /** How much better triplets must explain the off-beat Onsets before they replace halves and quarters. */
  tripletBias: 1.3,
  /** And how much of the off-beat strength must sit near a third. */
  tripletShare: 0.6,
  /** Timing error at which an Onset no longer counts as fitting either subdivision. */
  subdivisionError: 0.035,
  leadIn: 2,
  /** A section is four bars: the Lead and the layers kept change only between sections. */
  sectionBeats: 16,
  /** Section length when there is no trusted Beat. */
  sectionSeconds: 8,
  /** Bars sharing this much of their rhythm are repeats of one another. */
  sameBar: 0.6,
  minHoldSeconds: 0.4,
  maxHoldSeconds: 4,
  /** Below this gap the same thumb moves at most one String and thumbs alternate. */
  fastGap: 0.3,
};
