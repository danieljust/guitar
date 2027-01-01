/** "Five Lamps", the built-in Track: an original piece synthesised here, so there is no audio asset. */
const BPM = 108;
const BEAT = 60 / BPM;
const BARS = 28;
export const DEMO_RATE = 44100;

// Roots of a four-bar loop: D minor, B flat, F, C (MIDI numbers).
const ROOTS = [38, 34, 41, 36];
// Melody phrases as [beat, MIDI note, length in beats].
const VERSE = [
  [[0, 69, 0.5], [1, 72, 0.5], [2, 74, 1], [3.5, 72, 0.5]],
  [[0, 70, 0.5], [0.5, 69, 0.5], [1.5, 65, 1], [3, 67, 0.5]],
  [[0, 69, 0.5], [1, 72, 0.5], [2, 77, 1], [3.5, 76, 0.5]],
  [[0, 74, 0.5], [1, 72, 0.5], [2, 67, 0.5], [3, 72, 0.5]],
];
const CHORUS = [
  [[0, 81, 0.5], [0.5, 79, 0.5], [1.5, 77, 0.5], [2, 74, 0.5], [2.5, 77, 0.5], [3.5, 79, 0.5]],
  [[0, 77, 0.5], [1, 74, 0.5], [1.5, 72, 0.5], [2, 70, 1], [3.5, 74, 0.5]],
  [[0, 81, 0.5], [0.5, 79, 0.5], [1.5, 77, 0.5], [2, 81, 0.5], [2.5, 84, 0.5], [3.5, 81, 0.5]],
  [[0, 79, 0.5], [1, 76, 0.5], [2, 72, 0.5], [2.5, 74, 0.5], [3, 76, 0.5]],
];
const BRIDGE = [[[0, 74, 3.5]], [[0, 77, 3.5]], [[0, 81, 1.75], [2, 79, 1.75]], [[0, 76, 3.5]]];

/** Intro (4), verse (8), chorus (8), bridge (4), chorus (4). */
const partOf = (bar: number) => (bar < 4 ? 'intro' : bar < 12 ? 'verse' : bar < 20 ? 'chorus' : bar < 24 ? 'bridge' : 'chorus');
const phraseOf = (part: string) => (part === 'verse' ? VERSE : part === 'chorus' ? CHORUS : part === 'bridge' ? BRIDGE : null);

/** When each melody note of the Track starts, for measuring Charts against. */
export function demoMelody(): number[] {
  return Array.from({ length: BARS }, (_, bar) => (phraseOf(partOf(bar))?.[bar % 4] ?? []).map(([beat]) => (bar * 4 + beat) * BEAT)).flat();
}

export function demoTrack(): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.ceil((BARS * 4 * BEAT + 1.5) * DEMO_RATE));
  let seed = 1;
  const noise = () => (seed = (seed * 48271) % 2147483647) / 1073741823 - 1;

  const add = (time: number, seconds: number, wave: (t: number) => number) => {
    const start = Math.round(time * DEMO_RATE);
    const length = Math.min(Math.round(seconds * DEMO_RATE), out.length - start);
    for (let i = 0; i < length; i++) out[start + i] += wave(i / DEMO_RATE);
  };
  const kick = (time: number, gain: number) =>
    add(time, 0.22, (t) => gain * Math.sin(2 * Math.PI * (52 * t + 3 * (1 - Math.exp(-30 * t)))) * Math.exp(-18 * t) * Math.min(1, t / 0.001));
  const snare = (time: number, gain: number) =>
    add(time, 0.18, (t) => gain * (0.8 * noise() + 0.5 * Math.sin(2 * Math.PI * 185 * t)) * Math.exp(-26 * t));
  const hat = (time: number, gain: number) => {
    let last = 0;
    add(time, 0.06, (t) => {
      const v = noise();
      const high = v - last;
      last = v;
      return gain * high * Math.exp(-80 * t);
    });
  };
  const voice = (time: number, midi: number, seconds: number, gain: number, decay: number, vibrato = 0) => {
    const hz = 440 * 2 ** ((midi - 69) / 12);
    let phase = 0;
    add(time, seconds + 0.05, (t) => {
      // Vibrato eases in, as a player's would.
      phase += (2 * Math.PI * hz * (1 + vibrato * Math.min(1, t * 2) * Math.sin(2 * Math.PI * 5.5 * t))) / DEMO_RATE;
      const envelope = Math.min(1, t / 0.005) * Math.exp(-decay * t) * Math.min(1, Math.max(0, (seconds + 0.05 - t) / 0.05));
      return gain * envelope * (Math.sin(phase) + 0.35 * Math.sin(2 * phase) + 0.15 * Math.sin(3 * phase));
    });
  };

  for (let bar = 0; bar < BARS; bar++) {
    const start = bar * 4 * BEAT;
    const at = (beat: number) => start + beat * BEAT;
    const part = partOf(bar);
    const root = ROOTS[bar % 4];
    const level = part === 'intro' ? 0.6 : part === 'verse' ? 0.8 : part === 'bridge' ? 0.5 : 1;

    for (let i = 0; i < 8; i++) if (part !== 'bridge' || i % 2 === 0) hat(at(i / 2), (i % 2 ? 0.06 : 0.1) * level);
    kick(at(0), 0.7 * level);
    if (part !== 'bridge') {
      kick(at(2), 0.65 * level);
      if (part === 'chorus') kick(at(2.5), 0.5);
      if (part !== 'intro' || bar >= 2) {
        snare(at(1), 0.35 * level);
        snare(at(3), 0.35 * level);
      }
    } else snare(at(2), 0.2);

    if (part === 'bridge') voice(at(0), root + 12, 3.6 * BEAT, 0.12, 0.3);
    else for (const [beat, octave] of [[0, 0], [1.5, 0], [2.5, 12]]) voice(at(beat), root + octave, 0.4 * BEAT, 0.22, 4);

    const phrase = phraseOf(part);
    for (const [beat, midi, length] of phrase?.[bar % 4] ?? [])
      if (part === 'bridge') voice(at(beat), midi, length * BEAT, 0.22, 0.25, 0.006);
      else voice(at(beat), midi, length * BEAT * 0.85, 0.2, 3);
  }
  kick(BARS * 4 * BEAT, 0.7);

  let peak = 0;
  for (const v of out) peak = Math.max(peak, Math.abs(v));
  for (let i = 0; i < out.length; i++) out[i] *= 0.8 / peak;
  return out;
}
