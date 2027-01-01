export type Difficulty = 'easy' | 'normal' | 'hard';

export interface Onset {
  time: number;
  /** Relative loudness of the attack; only comparable within one Track. */
  strength: number;
  /** How far the attack stands above the sound around it: a few times at most in hiss, far more for a note. */
  contrast: number;
  /** 0 (low) to 1 (high): where the new energy sits in the spectrum. */
  brightness: number;
  /** Seconds the pitched part of the sound keeps ringing; 0 for percussion. */
  sustain: number;
  /** Share of the attack below 200 Hz, used to find the first Beat of a bar. */
  low: number;
  /** How much rose below 200 Hz: a kick or a bass note. */
  thump: number;
  /** How much rose above 2 kHz: a snare, clap or hi-hat. */
  noise: number;
  /** 0 to 1, how much of the middle range rose at once: high for a snare, low for a pitched note. */
  width: number;
  /** Level of the new pitched sound above 200 Hz that is still there after the attack; 0 if none. */
  tone: number;
  /** Fundamental of that sound in octaves (log2 of Hz); 0 if none. */
  pitch: number;
}

export interface Analysis {
  duration: number;
  beats: number[];
  tempo: number;
  beatConfidence: number;
  onsets: Onset[];
  /** Attacks too faint to be Onsets, used to keep a Chart going where nothing louder sounds. */
  weak: Onset[];
  /** RMS of the whole Track in dBFS. */
  loudness: number;
}

export interface Note {
  time: number;
  string: number;
  /** 0 for a Tap, otherwise the length of the Hold in seconds. */
  duration: number;
}
