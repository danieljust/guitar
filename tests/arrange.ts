/** Synthetic arrangements that resemble mixes, with a known melody, accompaniment and intended Lead. */
import { Mix, rng, RATE } from './synth';

export type PartName = 'melody' | 'low' | 'snare' | 'hats';

/** [Beat within the bar, MIDI note, length in Beats] */
export type Phrase = [number, number, number][];

export interface Section {
  /** Beats of the bar on which each drum sounds. */
  kick?: number[];
  snare?: number[];
  hat?: number[];
  bass?: boolean;
  /** Beats of the bar on which the bass plays; [0, 1.5, 2, 3.5] unless said otherwise. */
  bassline?: number[];
  pads?: boolean;
  /** Beats on which a short chord is struck. */
  stabs?: number[];
  /** One phrase per bar, repeated every `melody.length` bars. */
  melody?: Phrase[];
}

export interface Song {
  bpm: number;
  sections: Section[];
  voice?: 'synth' | 'vocal' | 'pluck';
  /** A second, quieter sound playing the melody too. */
  doubled?: boolean;
  melodyGain?: number;
  drumGain?: number;
  /** Soft clipping of the whole mix; 0 for none. */
  drive?: number;
  seed?: number;
}

export const BARS_PER_SECTION = 4;
const OFFSET = 0.6;
const JITTER = 0.01;
const ROOTS = [38, 34, 41, 36];

export interface Arrangement {
  data: Float32Array;
  rate: number;
  beat: number;
  offset: number;
  /** True times of each Part's Onsets. */
  parts: Record<PartName, number[]>;
  /** Every sound, of any kind. */
  sounds: number[];
  sections: { from: number; to: number; lead: 'melody' | 'drums' }[];
  /** For each bar, a description of what is in it: equal descriptions mean a repeated bar. */
  bars: string[];
}

const hertz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export function arrange(song: Song): Arrangement {
  const { bpm, sections, voice = 'synth', melodyGain = 1, drumGain = 1, drive = 0 } = song;
  const beat = 60 / bpm;
  const bar = 4 * beat;
  const total = sections.length * BARS_PER_SECTION * bar;
  const mix = new Mix(OFFSET + total + 1);
  const random = rng(song.seed ?? 5);
  const parts: Record<PartName, number[]> = { melody: [], low: [], snare: [], hats: [] };
  const sounds: number[] = [];
  const bars: string[] = [];

  /** Adds a sustained sound with partials, a soft or hard attack and optional vibrato. */
  const play = (time: number, midi: number, seconds: number, gain: number, partials: number[], attack: number, decay: number, vibrato = 0) => {
    const start = Math.round(time * RATE);
    const length = Math.round((seconds + 0.05) * RATE);
    const hz = hertz(midi);
    let phase = 0;
    for (let i = 0; i < length && start + i < mix.data.length; i++) {
      const t = i / RATE;
      phase += (2 * Math.PI * hz * (1 + vibrato * Math.min(1, t * 3) * Math.sin(2 * Math.PI * 5.6 * t))) / RATE;
      const envelope = Math.min(1, t / attack) * Math.exp(-decay * t) * Math.max(0, Math.min(1, (seconds + 0.05 - t) / 0.05));
      let v = 0;
      for (let h = 0; h < partials.length; h++) v += partials[h] * Math.sin((h + 1) * phase);
      mix.data[start + i] += gain * envelope * v;
    }
  };

  sections.forEach((section, s) => {
    for (let b = 0; b < BARS_PER_SECTION; b++) {
      const index = s * BARS_PER_SECTION + b;
      const start = OFFSET + index * bar;
      // Every sound gets its own small timing error, as a player's would.
      const at = (position: number) => start + position * beat + (random() * 2 - 1) * JITTER;
      const add = (part: PartName | null, time: number) => {
        sounds.push(time);
        if (part) parts[part].push(time);
      };
      const human = () => 0.9 + 0.2 * random();
      for (const p of section.kick ?? []) {
        const t = at(p);
        mix.kick(t, 0.6 * drumGain * human());
        add('low', t);
      }
      for (const p of section.snare ?? []) {
        const t = at(p);
        mix.snare(t, 0.35 * drumGain * human());
        add('snare', t);
      }
      for (const p of section.hat ?? []) {
        const t = at(p);
        mix.hat(t, 0.12 * drumGain * human());
        add('hats', t);
      }
      const root = ROOTS[index % 4];
      if (section.bass)
        for (const p of section.bassline ?? [0, 1.5, 2, 3.5]) {
          const t = at(p);
          play(t, root + (p > 3 ? 12 : 0), 0.45 * beat, 0.16, [1, 0.5, 0.25, 0.12], 0.008, 3);
          add('low', t);
        }
      if (section.pads) {
        const t = at(0);
        for (const interval of [24, 27, 31]) play(t, root + interval, 3.9 * beat, 0.035, [1, 0.4, 0.2], 0.09, 0.2);
        add(null, t);
      }
      for (const p of section.stabs ?? []) {
        const t = at(p);
        for (const interval of [24, 28, 31]) play(t, root + interval, 0.25 * beat, 0.05, [1, 0.5, 0.3, 0.2], 0.006, 5);
        add(null, t);
      }
      const phrase = section.melody?.[b % section.melody.length] ?? [];
      for (const [position, midi, length] of phrase) {
        const t = at(position);
        const seconds = length * beat * 0.9;
        const gain = 0.17 * melodyGain * human();
        if (voice === 'vocal') play(t, midi, seconds, gain, [1, 0.7, 0.45, 0.3, 0.15, 0.08], 0.05, 0.7, 0.012);
        else if (voice === 'pluck') play(t, midi, seconds, gain * 1.2, [1, 0.6, 0.4, 0.25, 0.15], 0.004, 6);
        else play(t, midi, seconds, gain, [1, 0.35, 0.15], 0.006, 2.5);
        if (song.doubled) play(t + 0.006, midi + 12, Math.min(seconds, 0.15), gain * 0.4, [1, 0.3], 0.004, 9);
        add('melody', t);
      }
      bars.push(JSON.stringify(section));
      bars[index] += b % (section.melody?.length ?? 1);
      // Bass and chords follow the four-bar loop.
      if (section.bass || section.pads || section.stabs) bars[index] += `/${index % 4}`;
    }
  });

  mix.noise(0.003);
  compress(mix.data, drive);
  for (const list of Object.values(parts)) list.sort((a, b) => a - b);
  sounds.sort((a, b) => a - b);
  return {
    data: mix.data,
    rate: RATE,
    beat,
    offset: OFFSET,
    parts,
    sounds,
    bars,
    sections: sections.map((section, s) => ({
      from: OFFSET + s * BARS_PER_SECTION * bar,
      to: OFFSET + (s + 1) * BARS_PER_SECTION * bar,
      lead: section.melody ? 'melody' : 'drums',
    })),
  };
}

/** A fast compressor with make-up gain, then optional soft clipping. */
function compress(data: Float32Array, drive: number) {
  let level = 0;
  const release = Math.exp(-1 / (0.12 * RATE));
  for (let i = 0; i < data.length; i++) {
    level = Math.max(Math.abs(data[i]), level * release);
    if (level > 0.3) data[i] *= (0.3 + (level - 0.3) / 3) / level;
    data[i] = drive ? Math.tanh(drive * data[i]) / Math.tanh(drive) : data[i] * 1.6;
  }
}
