/** Synthetic Tracks with known ground truth. Everything is seeded, so tests are repeatable. */
export const RATE = 22050;

export function rng(seed = 1) {
  return () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
}

export class Mix {
  readonly data: Float32Array;
  readonly onsets: number[] = [];
  private random = rng(7);
  constructor(seconds: number, readonly rate = RATE) {
    this.data = new Float32Array(Math.round(seconds * rate));
  }

  private add(time: number, seconds: number, fn: (t: number) => number) {
    const start = Math.round(time * this.rate);
    const length = Math.round(seconds * this.rate);
    for (let i = 0; i < length && start + i < this.data.length; i++) this.data[start + i] += fn(i / this.rate);
    this.onsets.push(time);
  }

  kick(time: number, gain = 0.8) {
    this.add(time, 0.18, (t) => gain * Math.sin(2 * Math.PI * (55 * t + (90 / 30) * (1 - Math.exp(-30 * t)))) * Math.exp(-22 * t) * Math.min(1, t / 0.001));
  }

  snare(time: number, gain = 0.5) {
    this.add(time, 0.15, (t) => gain * (this.random() * 2 - 1 + 0.5 * Math.sin(2 * Math.PI * 190 * t)) * Math.exp(-28 * t));
  }

  hat(time: number, gain = 0.15) {
    let last = 0;
    this.add(time, 0.05, (t) => {
      const v = this.random() * 2 - 1;
      const high = v - last;
      last = v;
      return gain * high * Math.exp(-90 * t);
    });
  }

  /** A pitched note with harmonics; `vibrato` is the relative pitch swing. */
  tone(time: number, hz: number, seconds: number, gain = 0.25, vibrato = 0, decay = 0.6) {
    let phase = 0;
    this.add(time, seconds + 0.03, (t) => {
      phase += (2 * Math.PI * hz * (1 + vibrato * Math.sin(2 * Math.PI * 5.5 * t))) / this.rate;
      const envelope = Math.min(1, t / 0.006) * Math.exp(-decay * t) * (t > seconds ? Math.max(0, 1 - (t - seconds) / 0.03) : 1);
      return gain * envelope * (Math.sin(phase) + 0.4 * Math.sin(2 * phase) + 0.2 * Math.sin(3 * phase));
    });
  }

  noise(gain: number, from = 0, to = this.data.length / this.rate) {
    for (let i = Math.round(from * this.rate); i < Math.round(to * this.rate) && i < this.data.length; i++)
      this.data[i] += gain * (this.random() * 2 - 1);
  }

  /** Ground truth with attacks that coincide merged into one. */
  truth() {
    const sorted = [...this.onsets].sort((a, b) => a - b);
    return sorted.filter((t, i) => i === 0 || t - sorted[i - 1] > 0.03);
  }
}

export function drums(bpm: number, seconds = 30, offset = 0.5, rate = RATE) {
  const mix = new Mix(seconds, rate);
  const beat = 60 / bpm;
  const beats: number[] = [];
  for (let i = 0; offset + i * beat < seconds - 0.2; i++) {
    const t = offset + i * beat;
    beats.push(t);
    if (i % 2 === 0) mix.kick(t);
    else mix.snare(t);
    mix.hat(t);
    mix.hat(t + beat / 2);
  }
  return { mix, beats };
}

const SCALE = [220, 261.63, 293.66, 329.63, 392, 440, 523.25, 587.33];

/** Drums, bass and a syncopated melody with quiet and loud sections and some long notes. */
export function band(bpm = 112, seconds = 60, offset = 0.35) {
  const mix = new Mix(seconds);
  const beat = 60 / bpm;
  const beats: number[] = [];
  const random = rng(11);
  const holds: number[] = [];
  for (let bar = 0; offset + (bar + 1) * 4 * beat < seconds; bar++) {
    const t = offset + bar * 4 * beat;
    const section = Math.floor(bar / 4) % 3;
    const loud = section === 0 ? 0.35 : 1;
    for (let b = 0; b < 4; b++) {
      beats.push(t + b * beat);
      mix.hat(t + b * beat, 0.1 * loud);
      mix.hat(t + (b + 0.5) * beat, 0.08 * loud);
    }
    mix.kick(t, 0.8 * loud);
    mix.kick(t + 2.5 * beat, 0.6 * loud);
    mix.snare(t + beat, 0.45 * loud);
    mix.snare(t + 3 * beat, 0.45 * loud);
    mix.tone(t, 55, beat * 0.9, 0.3 * loud, 0, 3);
    mix.tone(t + 1.5 * beat, 65.4, beat * 0.4, 0.3 * loud, 0, 3);
    if (section === 2) {
      holds.push(t);
      mix.tone(t, SCALE[Math.floor(random() * 8)], beat * 3, 0.3, 0.008, 0.2);
    } else {
      for (const at of [0, 0.75, 1.5, 2.5, 3.25, 3.5])
        mix.tone(t + at * beat, SCALE[Math.floor(random() * 8)], beat * 0.22, 0.25 * loud, 0, 4);
    }
  }
  mix.noise(0.004);
  return { mix, beats, holds };
}

/** Greedy one-to-one matching of detected times to ground truth. */
export function match(found: number[], truth: number[], tolerance: number) {
  const used = new Set<number>();
  const errors: number[] = [];
  for (const t of truth) {
    let best = -1;
    for (let i = 0; i < found.length; i++)
      if (!used.has(i) && Math.abs(found[i] - t) <= tolerance && (best < 0 || Math.abs(found[i] - t) < Math.abs(found[best] - t))) best = i;
    if (best >= 0) {
      used.add(best);
      errors.push(found[best] - t);
    }
  }
  return {
    recall: errors.length / truth.length,
    precision: found.length ? errors.length / found.length : 0,
    meanError: errors.reduce((a, b) => a + b, 0) / (errors.length || 1),
    meanAbs: errors.reduce((a, b) => a + Math.abs(b), 0) / (errors.length || 1),
  };
}

/** Far more attacks than any Difficulty can keep: 16ths at 150 BPM over long pads. */
export function busy(seconds = 45) {
  const mix = new Mix(seconds);
  const step = 60 / 150 / 4;
  for (let i = 0; 0.2 + i * step < seconds - 0.3; i++) {
    const t = 0.2 + i * step;
    if (i % 4 === 0) mix.kick(t);
    if (i % 8 === 4) mix.snare(t);
    mix.hat(t, 0.3);
    if (i % 32 === 0) mix.tone(t, SCALE[(i / 32) % 8], 2, 0.3, 0.006, 0.15);
    else if (i % 3 === 0) mix.tone(t, SCALE[(i * 5) % 8] * 2, 0.07, 0.2, 0, 10);
  }
  return mix;
}

/** Attacks at irregular times: nothing for a Beat tracker to hold on to. */
export function irregular(seconds = 30) {
  const mix = new Mix(seconds);
  const random = rng(3);
  for (let t = 0.3; t < seconds - 1; t += 0.15 + random() * 0.9)
    if (random() < 0.5) mix.kick(t);
    else mix.tone(t, 200 + random() * 600, 0.1);
  return mix;
}

/** Kick and snare on the Beat, with a pitched pluck on every swung off-beat. */
export function swung(bpm: number, seconds = 45) {
  const mix = new Mix(seconds);
  const beat = 60 / bpm;
  const offbeats: number[] = [];
  for (let i = 0; 0.5 + i * beat < seconds - 1; i++) {
    const t = 0.5 + i * beat;
    if (i % 2) mix.snare(t, 0.4);
    else mix.kick(t, 0.7);
    mix.hat(t, 0.15);
    offbeats.push(t + (beat * 2) / 3);
    mix.tone(t + (beat * 2) / 3, 300 + (i % 5) * 40, 0.15, 0.4);
  }
  return { mix, offbeats };
}

/** Kicks on 1, the "and" of 1, and the end of 3, which outweigh the Beat; only the snares give it away. */
export function offbeatKicks(bpm: number, seconds = 40) {
  const mix = new Mix(seconds);
  const beat = 60 / bpm;
  const beats: number[] = [];
  for (let i = 0; 0.7 + i * beat < seconds - 1; i++) {
    const t = 0.7 + i * beat;
    beats.push(t);
    if (i % 4 === 0) {
      mix.kick(t);
      mix.kick(t + beat / 2);
    }
    if (i % 2) mix.snare(t);
    if (i % 4 === 2) {
      mix.kick(t + beat / 2);
      mix.kick(t + beat * 0.75);
    }
    mix.hat(t, 0.06);
    mix.hat(t + beat / 2, 0.06);
  }
  return { mix, beats };
}
