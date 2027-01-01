export type Difficulty = 'easy' | 'normal' | 'hard';

export interface Onset {
  time: number;
  /** Relative loudness of the attack; only comparable within one Track. */
  strength: number;
  /** 0 (low) to 1 (high): where the new energy sits in the spectrum. */
  brightness: number;
  /** Seconds the pitched part of the sound keeps ringing; 0 for percussion. */
  sustain: number;
  /** Share of the attack below 200 Hz, used to find the first Beat of a bar. */
  low: number;
}

export interface Analysis {
  duration: number;
  beats: number[];
  tempo: number;
  beatConfidence: number;
  onsets: Onset[];
  /** RMS of the whole Track in dBFS. */
  loudness: number;
  /** RMS per `ENERGY_STEP` seconds. */
  energy: number[];
}

export interface Note {
  time: number;
  string: number;
  /** 0 for a Tap, otherwise the length of the Hold in seconds. */
  duration: number;
}
