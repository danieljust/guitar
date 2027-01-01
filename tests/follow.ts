/** What a player who has locked on to the Lead experiences, measured on the Notes alone. */
import type { Note } from '../src/analysis';
import type { Arrangement } from './arrange';

const NEAR = 0.05;
const LEAD_IN = 2;

export interface Counts {
  /** Melody Onsets with a Note, out of all of them. */
  melody: [number, number];
  /** Lead Onsets without a Note although their metrical layer is kept. */
  holes: [number, number];
  /** Lead Onsets in a metrical layer a section leaves out altogether: not holes, but taps not there. */
  dropped: [number, number];
  /** Sections in which the Notes follow the intended Lead. */
  lead: [number, number];
  /** Notes that are neither on the Lead nor carrying the pulse through its rest. */
  stray: [number, number];
  /** Pairs of identical bars with the same Note times. */
  repeats: [number, number];
  /** Notes with no sound within 50 ms. */
  unreal: [number, number];
  /** Longest stretch without a Note, in Beats, from the first Note to the last sound. */
  longest: number;
  /** Note time minus the time of the nearest true sound, in seconds. */
  errors: number[];
}

const has = (times: number[], t: number, near = NEAR) => times.some((x) => Math.abs(x - t) <= near);

export function measure(song: Arrangement, chart: Note[]): Counts {
  const counts: Counts = { melody: [0, 0], holes: [0, 0], dropped: [0, 0], lead: [0, 0], stray: [0, 0], repeats: [0, 0], unreal: [0, 0], longest: 0, errors: [] };
  const { beat, offset } = song;
  const times = [...new Set(chart.map((n) => n.time))];
  const beatsFrom = (t: number) => (t - offset) / beat;
  /** 0 for a Beat, 1 for an off-beat (straight or swung), 2 for anything finer. */
  const layer = (t: number) => {
    const at = beatsFrom(t) - Math.floor(beatsFrom(t));
    const near = (p: number) => Math.abs(at - p) * beat < 0.04;
    return near(0) || near(1) ? 0 : near(0.5) || near(2 / 3) || near(1 / 3) ? 1 : 2;
  };

  for (const t of times) {
    counts.unreal[1]++;
    if (!has(song.sounds, t)) counts.unreal[0]++;
    counts.errors.push(song.sounds.reduce((best, x) => (Math.abs(t - x) < Math.abs(best) ? t - x : best), Infinity));
  }

  // A Hold fills its own length; silence is not a stretch the player misses anything in.
  const sorted = [...chart].sort((a, b) => a.time - b.time);
  const end = song.sounds[song.sounds.length - 1];
  let free = sorted[0]?.time ?? end;
  for (const note of [...sorted, { time: end, duration: 0 }]) {
    const silent = !song.sounds.some((x) => x > free + NEAR && x < note.time - NEAR);
    if (!silent) counts.longest = Math.max(counts.longest, (note.time - free) / beat);
    free = Math.max(free, note.time + note.duration);
  }

  for (const { from, to, lead } of song.sections) {
    const inside = (t: number) => t >= Math.max(LEAD_IN, from - NEAR) && t < to - NEAR;
    const notes = times.filter(inside);
    // The drums are one line: kick, bass and snare together.
    const lines = { melody: song.parts.melody, drums: [...song.parts.low, ...song.parts.snare].sort((a, b) => a - b), hats: song.parts.hats };
    /** On the line, or on a Beat inside a stretch it leaves for a Beat and more on either side. */
    const belongs = (t: number, line: number[]) => {
      if (has(line, t)) return true;
      const before = Math.max(from - beat, ...line.filter((x) => x < t));
      const after = Math.min(to, ...line.filter((x) => x > t));
      return layer(t) === 0 && after - before > 1.75 * beat;
    };
    const names = ['melody', 'drums', 'hats'] as const;
    const scores = names.map((name) => {
      const line = distinct(lines[name].filter(inside));
      if (!line.length || !notes.length) return 0;
      const recall = line.filter((t) => has(notes, t)).length / line.length;
      const precision = notes.filter((t) => belongs(t, lines[name])).length / notes.length;
      return (2 * recall * precision) / (recall + precision || 1);
    });
    counts.lead[1]++;
    if (notes.length && names[scores.indexOf(Math.max(...scores))] === lead) counts.lead[0]++;

    const onsets = distinct(lines[lead].filter(inside));
    if (lead === 'melody') {
      counts.melody[1] += onsets.length;
      counts.melody[0] += onsets.filter((t) => has(notes, t)).length;
    }
    for (const kind of [0, 1, 2]) {
      const members = onsets.filter((t) => layer(t) === kind);
      const missed = members.filter((t) => !has(notes, t)).length;
      // Beats can never be dropped; a finer layer is kept if any of it is there.
      counts.dropped[1] += members.length;
      if (kind && missed === members.length) {
        counts.dropped[0] += missed;
        continue;
      }
      counts.holes[0] += missed;
      counts.holes[1] += members.length;
    }
    for (const t of notes) {
      counts.stray[1]++;
      if (!belongs(t, lines[lead])) counts.stray[0]++;
    }
  }

  const bar = 4 * beat;
  const within = (i: number) => times.map((t) => t - offset - i * bar).filter((t) => t >= -NEAR && t < bar - NEAR);
  const last = new Map<string, number>();
  song.bars.forEach((key, i) => {
    if (offset + i * bar < LEAD_IN) return;
    const earlier = last.get(key);
    last.set(key, i);
    if (earlier === undefined) return;
    const a = within(earlier);
    const b = within(i);
    counts.repeats[1]++;
    if (a.length === b.length && a.every((t) => has(b, t, 0.04))) counts.repeats[0]++;
  });
  return counts;
}

/** Sounds struck together are one. */
const distinct = (times: number[]) => times.filter((t, i) => !i || t - times[i - 1] > 0.03);

export function add(a: Counts, b: Counts): Counts {
  const pair = (key: Exclude<keyof Counts, 'longest' | 'errors'>): [number, number] => [a[key][0] + b[key][0], a[key][1] + b[key][1]];
  return {
    melody: pair('melody'),
    holes: pair('holes'),
    dropped: pair('dropped'),
    lead: pair('lead'),
    stray: pair('stray'),
    repeats: pair('repeats'),
    unreal: pair('unreal'),
    longest: Math.max(a.longest, b.longest),
    errors: [...a.errors, ...b.errors],
  };
}

export const share = ([part, whole]: [number, number]) => (whole ? part / whole : 0);
