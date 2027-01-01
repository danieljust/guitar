/** The arrangements the Lead rules are measured on. The held-back ones were never used for tuning. */
import type { Phrase, Section, Song } from './arrange';

const EIGHTHS = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5];
const rock: Section = { kick: [0, 2, 2.5], snare: [1, 3], hat: EIGHTHS };
const floor: Section = { kick: [0, 1, 2, 3], snare: [1, 3], hat: [0.5, 1.5, 2.5, 3.5] };
const half: Section = { kick: [0, 1.75], snare: [2], hat: [0, 1, 2, 3] };

const VERSE: Phrase[] = [
  [[0, 69, 0.5], [1, 72, 0.5], [2, 74, 1], [3.5, 72, 0.5]],
  [[0, 70, 0.5], [0.5, 69, 0.5], [1.5, 65, 1], [3, 67, 0.5]],
  [[0, 69, 0.5], [1, 72, 0.5], [2, 77, 1], [3.5, 76, 0.5]],
  [[0, 74, 0.5], [1, 72, 0.5], [2, 67, 0.5], [3, 72, 0.5]],
];
const CHORUS: Phrase[] = [
  [[0, 81, 0.5], [0.5, 79, 0.5], [1.5, 77, 0.5], [2, 74, 0.5], [2.5, 77, 0.5], [3.5, 79, 0.5]],
  [[0, 77, 0.5], [1, 74, 0.5], [1.5, 72, 0.5], [2, 70, 1], [3.5, 74, 0.5]],
];
const SYNCOPATED: Phrase[] = [
  [[0, 72, 0.5], [0.75, 75, 0.5], [1.5, 77, 0.5], [2.5, 79, 0.5], [3.25, 77, 0.25], [3.5, 75, 0.5]],
  [[0.5, 72, 0.5], [1.25, 70, 0.5], [2, 72, 0.5], [2.75, 75, 0.5], [3.5, 70, 0.5]],
];
const CALL: Phrase[] = [
  [[0, 74, 0.5], [0.5, 76, 0.5], [1, 77, 0.5], [2, 81, 1]],
  [],
  [[0, 79, 0.5], [0.5, 77, 0.5], [1, 76, 0.5], [2, 74, 1]],
  [[2, 69, 0.5], [3, 72, 0.5]],
];
const SLOW: Phrase[] = [
  [[0, 67, 1.5], [1.5, 69, 0.5], [2, 71, 1], [3, 74, 1]],
  [[0, 72, 2], [2.5, 71, 0.5], [3, 69, 1]],
  [[0, 67, 1], [1, 64, 1], [2, 67, 1.5], [3.5, 69, 0.5]],
  [[0, 71, 3]],
];
const RUNS: Phrase[] = [
  [[0, 72, 0.25], [0.25, 74, 0.25], [0.5, 76, 0.25], [0.75, 77, 0.25], [1, 79, 0.5], [2, 76, 0.5], [2.5, 72, 0.5], [3, 74, 0.5]],
  [[0, 77, 0.5], [0.5, 76, 0.5], [1, 74, 0.25], [1.25, 72, 0.25], [1.5, 74, 0.5], [2, 69, 1], [3.5, 71, 0.5]],
];
const SHUFFLE: Phrase[] = [
  [[0, 69, 0.4], [2 / 3, 72, 0.3], [1, 74, 0.4], [2, 76, 0.4], [2 + 2 / 3, 74, 0.3], [3, 72, 0.6]],
  [[0, 67, 0.6], [1 + 2 / 3, 69, 0.3], [2, 72, 0.6], [3, 69, 0.4], [3 + 2 / 3, 67, 0.3]],
];

export const TUNED: Record<string, Song> = {
  pop: {
    bpm: 100,
    sections: [{ ...rock, bass: true, pads: true, melody: VERSE }, { ...rock, bass: true, pads: true, melody: CHORUS }, { ...rock, bass: true, pads: true, melody: VERSE }, { ...rock, bass: true, pads: true, melody: CHORUS }],
  },
  'soft melody, loud drums': {
    bpm: 120,
    melodyGain: 0.55,
    drumGain: 1.6,
    sections: [{ ...rock, bass: true, melody: VERSE }, { ...rock, bass: true, melody: CHORUS }, { ...rock, bass: true, melody: VERSE }, { ...floor, bass: true, melody: CHORUS }],
  },
  syncopated: {
    bpm: 92,
    sections: Array<Section>(4).fill({ ...rock, bass: true, melody: SYNCOPATED }),
  },
  resting: {
    bpm: 128,
    sections: Array<Section>(5).fill({ ...floor, bass: true, pads: true, melody: CALL }),
  },
  'changing Lead': {
    bpm: 110,
    sections: [rock, { ...rock, bass: true, melody: VERSE }, { ...rock, bass: true }, { ...floor, bass: true, melody: CHORUS }, rock, { ...rock, bass: true, melody: VERSE }],
  },
  'drums only': {
    bpm: 140,
    sections: [rock, rock, half, floor, rock],
  },
  'dense distorted': {
    bpm: 150,
    drive: 3,
    sections: Array<Section>(6).fill({ ...floor, bass: true, pads: true, stabs: [1.5, 3.5], melody: CHORUS }),
  },
  'slow vocal': {
    bpm: 76,
    voice: 'vocal',
    sections: Array<Section>(4).fill({ ...half, bass: true, pads: true, melody: SLOW }),
  },
  fast: {
    bpm: 172,
    sections: [{ ...rock, bass: true, melody: VERSE }, { ...rock, bass: true, melody: CHORUS }, { ...rock, bass: true, melody: VERSE }, { ...rock, bass: true, melody: CHORUS }, { ...rock, bass: true, melody: VERSE }, { ...rock, bass: true, melody: CHORUS }],
  },
};

/** Held back at first; looked at once, so now part of the tuned set. */
export const SEEN: Record<string, Song> = {
  'doubled vocal': {
    bpm: 124,
    voice: 'vocal',
    doubled: true,
    seed: 101,
    sections: [floor, { ...floor, bass: true, melody: VERSE }, { ...floor, bass: true, pads: true, melody: CHORUS }, { ...floor, bass: true, melody: VERSE }, { ...floor, bass: true, pads: true, melody: CHORUS }],
  },
  shuffle: {
    bpm: 86,
    voice: 'pluck',
    seed: 202,
    sections: Array<Section>(4).fill({ kick: [0, 2], snare: [1, 3], hat: [0, 2 / 3, 1, 1 + 2 / 3, 2, 2 + 2 / 3, 3, 3 + 2 / 3], bass: true, bassline: [0, 1 + 2 / 3, 2, 3 + 2 / 3], melody: SHUFFLE }),
  },
  'runs over stabs': {
    bpm: 72,
    seed: 303,
    sections: Array<Section>(4).fill({ ...half, bass: true, stabs: [0.5, 1.5, 2.5, 3.5], melody: RUNS }),
  },
  'quiet vocal, loud bass': {
    bpm: 160,
    voice: 'vocal',
    melodyGain: 0.7,
    drive: 2,
    seed: 404,
    sections: [{ ...rock, bass: true, melody: SLOW }, { ...rock, bass: true, melody: SLOW }, { ...rock, bass: true }, { ...rock, bass: true, melody: CALL }, { ...rock, bass: true, melody: CALL }],
  },
};

const BALLAD: Phrase[] = [
  [[0, 64, 1], [1, 67, 1], [2.5, 69, 0.5], [3, 71, 1]],
  [[0, 72, 1.5], [2, 71, 0.5], [2.5, 69, 0.5], [3, 67, 1]],
];
const HOOK: Phrase[] = [
  [[0, 76, 0.5], [0.5, 76, 0.5], [1.5, 79, 0.5], [2, 81, 0.5], [3, 79, 0.5]],
  [[0, 74, 0.5], [1, 74, 0.5], [1.5, 76, 0.5], [2.5, 72, 0.5], [3, 71, 0.5], [3.5, 69, 0.5]],
];
const RIFF: Phrase[] = [
  [[0, 57, 0.5], [0.5, 60, 0.5], [1, 62, 0.5], [2, 57, 0.5], [2.75, 64, 0.25], [3, 62, 0.5]],
];
const TRIPLETS: Phrase[] = [
  [[0, 72, 0.3], [1 / 3, 74, 0.3], [2 / 3, 76, 0.3], [1, 77, 0.8], [2, 79, 0.6], [3, 76, 0.8]],
  [[0, 74, 0.8], [1, 72, 0.3], [1 + 2 / 3, 71, 0.3], [2, 72, 0.8], [3, 67, 0.8]],
];

export const HELD_BACK: Record<string, Song> = {
  'ballad over pads': {
    bpm: 82,
    voice: 'vocal',
    melodyGain: 0.8,
    seed: 505,
    sections: [{ hat: [0, 1, 2, 3], kick: [0], snare: [2], pads: true }, ...Array<Section>(4).fill({ ...half, bass: true, pads: true, melody: BALLAD })],
  },
  'hook and drum break': {
    bpm: 116,
    voice: 'pluck',
    seed: 606,
    drive: 1.5,
    sections: [{ ...floor, bass: true, melody: HOOK }, { ...floor, bass: true, melody: HOOK }, floor, { ...floor, bass: true, stabs: [0.5, 2.5], melody: HOOK }, { ...floor, bass: true, stabs: [0.5, 2.5], melody: HOOK }],
  },
  'low riff': {
    bpm: 134,
    seed: 707,
    drumGain: 1.3,
    sections: Array<Section>(5).fill({ ...rock, bass: true, melody: RIFF }),
  },
  triplets: {
    bpm: 96,
    doubled: true,
    seed: 808,
    sections: Array<Section>(4).fill({ kick: [0, 2], snare: [1, 3], hat: [0, 1, 2, 3], bass: true, bassline: [0, 2], pads: true, melody: TRIPLETS }),
  },
};
