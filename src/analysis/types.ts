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
  /** How much the level rose, frame by frame, against the Track's average; `riseHop` seconds a frame. */
  rise: Float32Array;
  riseHop: number;
  /** How much sounds in each of the same frames, relative only within the Track. */
  sound: Float32Array;
  /** For the same frames, near 1 where what sounds is noise and near 0 where it is notes or chords. */
  flatness: Float32Array;
  /** RMS of each second of the Track in dBFS. */
  levels: number[];
  /** RMS of the whole Track in dBFS. */
  loudness: number;
}

export interface Note {
  time: number;
  string: number;
  /** 0 for a Tap, otherwise the length of the Hold in seconds. */
  duration: number;
}

/** What the Chart is built on: the steady Pulse, or the melody played whole. */
export type Follow = 'rhythm' | 'melody';

export interface ChartOptions {
  follow?: Follow;
  /** "Amount of Notes", -2 to 2. */
  amount?: number;
}
