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

export const ENERGY_STEP = 0.5;

export interface Level {
  /** Subdivisions of a Beat that Notes may snap to; swung and triplet phrases use thirds instead of 2 or 4. */
  division: number;
  notesPerSecond: number;
  peakPerSecond: number;
  gapAny: number;
  gapSame: number;
  chordShare: number;
  holdShare: number;
  holdMinBeats: number;
  tapsDuringHold: boolean;
}

export const LEVELS: Record<Difficulty, Level> = {
  easy: { division: 1, notesPerSecond: 1.2, peakPerSecond: 2, gapAny: 0.4, gapSame: 0.6, chordShare: 0, holdShare: 0.1, holdMinBeats: 1, tapsDuringHold: false },
  normal: { division: 2, notesPerSecond: 2.2, peakPerSecond: 4, gapAny: 0.22, gapSame: 0.35, chordShare: 0.05, holdShare: 0.15, holdMinBeats: 0.5, tapsDuringHold: true },
  hard: { division: 4, notesPerSecond: 3.5, peakPerSecond: 6, gapAny: 0.14, gapSame: 0.25, chordShare: 0.1, holdShare: 0.15, holdMinBeats: 0.5, tapsDuringHold: true },
};

export const CHART = {
  /** Below this the Beat grid is not trusted and Notes stay on raw Onsets. */
  minBeatConfidence: 0.15,
  snapTolerance: 0.05,
  /** How much better triplets must explain the off-beat Onsets before they replace halves and quarters. */
  tripletBias: 1.3,
  /** And how much of the off-beat strength must sit near a third. */
  tripletShare: 0.6,
  /** A Beat this strong, relative to its surroundings, outranks every off-beat. */
  strongBeat: 0.25,
  /** Timing error at which an Onset no longer counts as fitting either subdivision. */
  subdivisionError: 0.035,
  leadIn: 2,
  phraseBeats: 16,
  peakWindow: 2,
  minHoldSeconds: 0.4,
  maxHoldSeconds: 4,
  /** Below this gap the same thumb moves at most one String and thumbs alternate. */
  fastGap: 0.3,
};
