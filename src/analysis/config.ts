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
  /** Notes per second aimed at in a calm and in a driving section, where that many sounds exist. */
  target: [number, number];
  /** Seconds between Pulse positions aimed at; the Pulse is the nearest division or multiple of the Beat. */
  pulse: number;
  /** What is added to the Pulse: places half way between, any place of the bar, or also every clear attack. */
  adds: 'half' | 'any' | 'attacks';
  gapAny: number;
  gapSame: number;
  /** Most of a section's Notes that get a second one, on strong accents that repeat. */
  doubles: number;
  holdShare: number;
  holdMinBeats: number;
}

export const LEVELS: Record<Difficulty, Level> = {
  easy: { target: [2.5, 3.5], pulse: 0.37, adds: 'half', gapAny: 0.17, gapSame: 0.3, doubles: 0, holdShare: 0.15, holdMinBeats: 0.5 },
  // The gap lets single sixteenths through up to 135 BPM.
  normal: { target: [4.2, 4.8], pulse: 0.23, adds: 'any', gapAny: 0.11, gapSame: 0.22, doubles: 0.1, holdShare: 0.15, holdMinBeats: 0.5 },
  hard: { target: [4.5, 7.5], pulse: 0.23, adds: 'attacks', gapAny: 0.11, gapSame: 0.2, doubles: 0.15, holdShare: 0.15, holdMinBeats: 0.5 },
};

/** The five steps of "Amount of Notes", from -2 to 2: factors on the targets and on the Pulse spacing. */
export const AMOUNTS = { target: [0.6, 0.8, 1, 1.15, 1.3], pulse: [1.6, 1.25, 1, 0.9, 0.7] };

/** How hard a section drives, from 0 to 1: the mean of three ramps, each from nothing to full. */
export const DRIVE = {
  /** Loudness in dB against the Track's loud end. */
  quieter: [-12, -3],
  attacksPerSecond: [1.5, 3.5],
  /** Share of Beats with a drum or bass on them. */
  beatsStruck: [0.25, 0.9],
  /** The mean that counts as calm, and the one that counts as fully driving. */
  range: [0.45, 0.75],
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
  /** The Beat is doubled or halved into this octave, so a tempo tracked at the wrong one changes nothing. */
  beatSeconds: 0.33,
  snapTolerance: 0.05,
  /** A Note is timed by the grid unless that moves it further than this off its sound. */
  timeTolerance: 0.02,
  /**
   * A position of the bar has a sound where, over the bars of a section, the level rises there this many times
   * more than right beside it. Steady noise does not, however loud; drums in a wall of sound do.
   */
  regularRise: 1.35,
  /** Bars needed to judge that, the least rise that counts, and how much of the section's each bar must reach. */
  regularBars: 3,
  leastRise: 0.5,
  barShare: 0.5,
  tailShare: 0.4,
  /**
   * In a wall of sound (the quiet tenth of a section at least this loud against its loud tenth) that also drives,
   * something sounds at every half Beat, whether or not an attack can be made out there.
   */
  wallFloor: 0.22,
  wallDrive: 0.75,
  shortestHalf: 0.22,
  /** How far a weak attack must stand out for Hard to take it as part of a pattern. */
  faintContrast: 2.5,
  /** Level against the Track's loud end at which something is still playing, and the most even spectrum that is not noise. */
  audible: 0.015,
  noiseFlatness: 0.8,
  /** How much better triplets must explain the off-beat Onsets before they replace halves and quarters. */
  tripletBias: 1.3,
  /** And how much of the off-beat strength must sit near a third. */
  tripletShare: 0.6,
  /** Timing error at which an Onset no longer counts as fitting either subdivision. */
  subdivisionError: 0.035,
  leadIn: 2,
  /** A section is four bars: the Lead and the Pulse change only between sections. */
  sectionBeats: 16,
  minHoldSeconds: 0.4,
  maxHoldSeconds: 4,
  /** Below this gap thumbs alternate. */
  fastGap: 0.3,
  /** The least time between two presses of one thumb. */
  thumbGap: 0.19,
};
