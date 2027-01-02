/**
 * Builds a Chart section by section: a steady Pulse wherever something sounds on it, and the Lead on top by rule.
 */
import { AMOUNTS, CHART, DRIVE, LEVELS, PARTS, type Level } from './config';
import { chooseLeads, membership, type Membership, type Part } from './parts';
import { scaleTempo } from './tempo';
import type { Analysis, ChartOptions, Difficulty, Follow, Note, Onset } from './types';

const STRINGS = 5;
const DIFFICULTIES: Difficulty[] = ['easy', 'normal', 'hard'];
/** A Beat in ticks, divisible into halves, quarters and thirds. */
const BEAT = 12;
const BAR = 4 * BEAT;
const SECTION = CHART.sectionBeats * BEAT;
/** Subdivisions of a Beat; swung and triplet phrases use thirds instead. */
const DIVISION = 4;

/** A position on the Beat grid where something sounds. */
interface Slot {
  /** The grid point. */
  time: number;
  /** The attack there, or a blank one where only the regular rise of the level tells of a sound. */
  onset: Onset;
  /** Ticks since the first Beat of the first bar. */
  tick: number;
  /** Counted as sounding because the music goes on, not because anything is struck there. */
  filler?: boolean;
  /** The Part of the section's Lead that this sound belongs to, or null. */
  part: Part | null;
}

interface Selected extends Slot {
  duration: number;
  chord: boolean;
  /** Which section of the Chart the Note is in. */
  section: number;
}

interface Grid {
  times: number[];
  ticks: number[];
  beat: number;
}

interface Section {
  from: number;
  to: number;
  slots: Slot[];
  /** Attacks too weak to count by themselves: Hard takes them where they make a pattern. */
  faint: Slot[];
  lead: Part | null;
  /** 0 for calm to 1 for fully driving. */
  drive: number;
  /** Ticks between the finest grid positions: a third or a quarter of a Beat. */
  step: number;
}

interface Layout {
  sections: Section[];
  grid: Grid;
}

/** One layout per analysis: every Difficulty, Follow and amount is picked from the same one. */
const layouts = new WeakMap<Analysis, Layout | null>();

function layoutOf(analysis: Analysis): Layout | null {
  let layout = layouts.get(analysis);
  if (layout === undefined) layouts.set(analysis, (layout = layOut(analysis)));
  return layout;
}

/** The sections of a Chart, with whether each has a melody to follow and how hard it drives. */
export function sectionsOf(analysis: Analysis): { from: number; to: number; melody: boolean; drive: number }[] {
  return (layoutOf(analysis)?.sections ?? []).map(({ from, to, lead, drive }) => ({ from, to, melody: lead === 'melody', drive }));
}

export function makeChart(analysis: Analysis, difficulty: Difficulty, { follow = 'rhythm', amount = 0 }: ChartOptions = {}): Note[] {
  const level = LEVELS[difficulty];
  const layout = layoutOf(analysis);
  const selected = layout ? choose(layout, difficulty, follow, amount, analysis.duration) : spaceOut(analysis, level);
  const timed = retime(selected, level, analysis.duration);
  return assignStrings(addHolds(timed, layout?.grid ?? null, level, analysis.duration), level);
}

function makeGrid(analysis: Analysis): Grid | null {
  if (analysis.beats.length < 4 || analysis.beatConfidence < CHART.minBeatConfidence) return null;
  let folded = analysis;
  const period = () => (folded.beats[folded.beats.length - 1] - folded.beats[0]) / (folded.beats.length - 1);
  while (period() < CHART.beatSeconds && folded.beats.length >= 8) folded = scaleTempo(folded, 0.5);
  while (period() >= 2 * CHART.beatSeconds) folded = scaleTempo(folded, 2);
  const { duration } = folded;
  const beat = period();
  // Extend to both ends of the Track so that a pickup or an outro still snaps.
  const all = [...folded.beats];
  while (all[0] > 0) all.unshift(all[0] - beat);
  while (all[all.length - 1] < duration) all.push(all[all.length - 1] + beat);
  const triplet = tripletBeats(analysis, all);
  const times: number[] = [];
  const ticks: number[] = [];
  for (let i = 0; i + 1 < all.length; i++) {
    const parts = triplet[i] ? 3 : DIVISION;
    for (let d = 0; d < parts; d++) {
      times.push(all[i] + ((all[i + 1] - all[i]) * d) / parts);
      ticks.push(i * BEAT + (d * BEAT) / parts);
    }
  }
  return { times, ticks, beat };
}

/** For each Beat, whether its phrase is swung or in triplets: whichever explains the off-beat Onsets better. */
function tripletBeats({ onsets }: Analysis, beats: number[]): boolean[] {
  const phrases: { straight: number; triplet: number; onThirds: number; all: number; count: number }[] = [];
  let i = 0;
  for (const { time, strength } of onsets) {
    while (i + 2 < beats.length && beats[i + 1] <= time) i++;
    const length = beats[i + 1] - beats[i];
    const at = (time - beats[i]) / length;
    if (Math.min(at, 1 - at) * length < CHART.snapTolerance) continue;
    const fit = (positions: number[]) =>
      strength * Math.max(0, 1 - (Math.min(...positions.map((p) => Math.abs(at - p))) * length) / CHART.subdivisionError);
    const phrase = (phrases[Math.floor(i / CHART.sectionBeats)] ??= { straight: 0, triplet: 0, onThirds: 0, all: 0, count: 0 });
    phrase.straight += fit([0.25, 0.5, 0.75]);
    const third = fit([1 / 3, 2 / 3]);
    phrase.triplet += third;
    phrase.onThirds += third > 0 ? strength : 0;
    phrase.all += strength;
    phrase.count++;
  }
  const total = { straight: 0, triplet: 0, onThirds: 0, all: 0 };
  for (const p of Object.values(phrases)) {
    total.straight += p.straight;
    total.triplet += p.triplet;
    total.onThirds += p.onThirds;
    total.all += p.all;
  }
  // Dense sixteenths also come near thirds now and then; swing and triplets put nearly everything there.
  const decide = (p: typeof total) => p.triplet > CHART.tripletBias * p.straight && p.onThirds > CHART.tripletShare * p.all;
  const overall = decide(total);
  return beats.map((_, beat) => {
    const phrase = phrases[Math.floor(beat / CHART.sectionBeats)];
    // A few off-beats are not enough to overrule the rest of the Track.
    return phrase && phrase.count >= 4 ? decide(phrase) : overall;
  });
}

/** Two attacks on one grid point are heard as one sound with the qualities of both. */
function together(a: Onset, b: Onset): Onset {
  const main = a.strength >= b.strength ? a : b;
  const pitched = a.tone >= b.tone ? a : b;
  return {
    ...main,
    thump: Math.max(a.thump, b.thump),
    noise: Math.max(a.noise, b.noise),
    width: Math.max(a.width, b.width),
    tone: pitched.tone,
    pitch: pitched.pitch,
    sustain: pitched.sustain,
  };
}

/** An attack on a grid point, and whether it stands out from its surroundings. */
interface Heard {
  onset: Onset;
  real: boolean;
}

const blank = (time: number): Onset => ({ time, strength: 0, contrast: 0, brightness: 0.5, sustain: 0, low: 0, thump: 0, noise: 0, width: 0, tone: 0, pitch: 0 });

/** The largest rise in level within a few frames of `time`. */
function riseAt({ rise, riseHop }: Analysis, time: number): number {
  const at = Math.round(time / riseHop);
  let most = 0;
  for (let n = at - 3; n <= at + 3; n++) most = Math.max(most, rise[n] ?? 0);
  return most;
}

/**
 * The grid points of a section that have a sound without an attack of their own: those whose place in the bar
 * has a rise in level, bar after bar, that the moments right beside it do not.
 */
function regular(analysis: Analysis, grid: Grid, indices: number[], shift: number): number[] {
  const places = new Map<number, { index: number; rise: number }[]>();
  let beside = 0;
  for (const index of indices) {
    const at = mod(grid.ticks[index] - shift, BAR);
    if (!places.has(at)) places.set(at, []);
    places.get(at)!.push({ index, rise: riseAt(analysis, grid.times[index]) });
    beside += riseAt(analysis, grid.times[index] + grid.beat / 8);
  }
  beside /= indices.length || 1;
  const found: number[] = [];
  for (const group of places.values()) {
    const mean = group.reduce((sum, s) => sum + s.rise, 0) / group.length;
    if (group.length < CHART.regularBars || mean < Math.max(CHART.leastRise, CHART.regularRise * beside)) continue;
    // Nor is the tail of a much bigger sound a sixteenth before it a sound of its own.
    const before = group.reduce((sum, s) => sum + riseAt(analysis, grid.times[s.index] - grid.beat / 4), 0) / group.length;
    if (mean < CHART.tailShare * before) continue;
    for (const s of group) if (s.rise >= CHART.barShare * mean) found.push(s.index);
  }
  return found;
}

/** Puts every attack on its nearest grid point and splits the Track into sections. */
function layOut(analysis: Analysis): Layout | null {
  const grid = makeGrid(analysis);
  if (!grid) return null;
  const parts = membership(analysis.onsets);
  const attacks = new Map<number, Heard>();
  let i = 0;
  for (const onset of analysis.onsets) {
    while (i + 1 < grid.times.length && Math.abs(grid.times[i + 1] - onset.time) <= Math.abs(grid.times[i] - onset.time)) i++;
    if (Math.abs(grid.times[i] - onset.time) > CHART.snapTolerance) continue;
    const held = attacks.get(i);
    const real = parts.standsOut(onset);
    // A sound that stands out is not mixed with the ripples around it.
    if (!held || (real && !held.real)) attacks.set(i, { onset, real });
    else if (real) held.onset = together(held.onset, onset);
  }
  const real = [...attacks].filter(([, a]) => a.real);
  if (!real.length) return { sections: [], grid };

  // Of four Beats the bar starts on one of the two alternate ones struck harder, the one with more bass.
  const bass = [0, 0, 0, 0];
  const struck = [0, 0];
  for (const [index, { onset }] of real) {
    if (mod(grid.ticks[index], BEAT) !== 0) continue;
    const phase = mod(grid.ticks[index] / BEAT, 4);
    bass[phase] += onset.strength * onset.low;
    struck[phase % 2] += onset.strength;
  }
  const strong = struck[1] > struck[0] ? 1 : 0;
  let shift = (bass[strong + 2] > bass[strong] ? strong + 2 : strong) * BEAT;
  // Sections are counted from the first bar that has a sound.
  shift += Math.floor((grid.ticks[real[0][0]] - shift) / BAR) * BAR;

  const indices = new Map<number, number[]>();
  grid.ticks.forEach((tick, index) => {
    const key = Math.floor((tick - shift) / SECTION);
    if (!indices.has(key)) indices.set(key, []);
    indices.get(key)!.push(index);
  });
  const sorted = Float32Array.from(analysis.sound).sort();
  const loudest = sorted[Math.floor(0.9 * (sorted.length - 1))] ?? 0;
  const found = [...indices.values()].flatMap((points) => {
    const heard = new Map<number, Onset>();
    for (const index of points) if (attacks.get(index)?.real) heard.set(index, attacks.get(index)!.onset);
    const attacked = [...heard.values()];
    for (const index of regular(analysis, grid, points, shift)) if (!heard.has(index)) heard.set(index, attacks.get(index)?.onset ?? blank(grid.times[index]));
    const slots: Omit<Slot, 'part'>[] = [...heard].sort((a, b) => a[0] - b[0]).map(([index, onset]) => ({ time: grid.times[index], tick: grid.ticks[index] - shift, onset }));
    // Thirds where the grid was divided that way.
    const step = points.some((index) => mod(grid.ticks[index], BEAT) === BEAT / 3) ? BEAT / 3 : BEAT / DIVISION;
    carry(analysis, loudest, grid, points, shift, slots);
    if (!slots.length) return [];
    return [{ from: grid.times[points[0]], to: grid.times[points[0]] + CHART.sectionBeats * grid.beat, points, slots, attacked, step }];
  });
  const leads = chooseLeads(
    found.map((s) => s.attacked),
    parts,
  );

  const levels = [...analysis.levels].sort((a, b) => a - b);
  const loud = levels[Math.floor(0.9 * (levels.length - 1))] ?? 0;
  const ramp = (v: number, [from, to]: number[]) => Math.min(1, Math.max(0, (v - from) / (to - from)));
  const sections = found.map(({ from, to, points, slots, step }, n): Section => {
    const lead = leads[n];
    const seconds = Math.max(grid.beat, Math.min(to, analysis.duration) - Math.max(from, 0));
    const inside = analysis.levels.slice(Math.max(0, Math.floor(from)), Math.ceil(to));
    const db = inside.length ? 10 * Math.log10(inside.reduce((sum, v) => sum + 10 ** (v / 10), 0) / inside.length) : loud;
    const played = slots.filter((s) => !s.filler);
    const struck = played.filter((s) => mod(s.tick, BEAT) === 0 && (!s.onset.contrast || drum(s.onset, parts))).length;
    const mean =
      (ramp(db - loud, DRIVE.quieter) + ramp(played.length / seconds, DRIVE.attacksPerSecond) + ramp(struck / (seconds / grid.beat), DRIVE.beatsStruck)) / 3;
    const drive = ramp(mean, DRIVE.range);
    if (drive >= CHART.wallDrive) fillWall(analysis, grid, points, shift, slots);
    const have = new Set(slots.filter((s) => !s.filler).map((s) => s.tick));
    const faint = points.flatMap((index) => {
      const attack = attacks.get(index);
      const tick = grid.ticks[index] - shift;
      if (!attack || attack.real || attack.onset.contrast < CHART.faintContrast || have.has(tick)) return [];
      return [{ time: grid.times[index], tick, onset: attack.onset, part: null }];
    });
    return { from, to, lead, step, drive, faint, slots: slots.map((s) => ({ ...s, part: lead && s.onset.contrast && parts.has(s.onset, lead) ? lead : null })) };
  });
  return { sections, grid };
}

/** Adds the half Beats that have no attack of their own where a section is a wall of sound. */
function fillWall({ sound, riseHop }: Analysis, grid: Grid, points: number[], shift: number, slots: Omit<Slot, 'part'>[]) {
  const frames = [...sound.subarray(Math.round(grid.times[points[0]] / riseHop), Math.round(grid.times[points[points.length - 1]] / riseHop))].sort((a, b) => a - b);
  if (frames.length < 2 || frames[Math.floor(0.1 * frames.length)] < CHART.wallFloor * frames[Math.floor(0.9 * frames.length)]) return;
  const typical = frames[frames.length >> 1];
  const have = new Set(slots.map((s) => s.tick));
  // Only between attacks: a wall with none around it may as well be noise.
  const attacks = slots.filter((s) => s.onset.contrast).map((s) => s.tick);
  const between = (tick: number) => attacks.some((a) => a >= tick - BAR && a <= tick) && attacks.some((a) => a <= tick + BAR && a >= tick);
  // Where the half Beats would follow each other too fast to be a Pulse, only the Beats.
  const apart = grid.beat >= 2 * CHART.shortestHalf ? BEAT / 2 : BEAT;
  for (const index of points) {
    const tick = grid.ticks[index] - shift;
    const time = grid.times[index];
    if (mod(tick, apart) === 0 && !have.has(tick) && between(tick) && (sound[Math.round(time / riseHop)] ?? 0) >= typical / 2) slots.push({ time, tick, onset: blank(time), filler: true });
  }
  slots.sort((a, b) => a.tick - b.tick);
}

/**
 * Keeps the Pulse going where the drums stop but the music does not: every Beat (every second one where they
 * are very short) counts as sounding while notes, chords or voices can be heard there. Steady noise and
 * silence do not count.
 */
function carry({ sound, flatness, riseHop }: Analysis, loud: number, grid: Grid, points: number[], shift: number, slots: Omit<Slot, 'part'>[]) {
  const have = new Set(slots.map((s) => s.tick));
  // Pulse positions with attacks just before and just after a Beat carry the Pulse over it by themselves.
  const struck = slots.filter((s) => layer(s.tick) <= 3).map((s) => s.tick);
  const apart = grid.beat < CHART.carrySeconds ? 2 * BEAT : BEAT;
  const covered = (tick: number) => struck.some((t) => t < tick && tick - t <= (2 * apart) / 3) && struck.some((t) => t > tick && t - tick <= (2 * apart) / 3);
  const median = (values: Float32Array, at: number) => values.slice(Math.max(0, at - 4), at + 5).sort()[Math.min(4, values.length >> 1)];
  for (const index of points) {
    const tick = grid.ticks[index] - shift;
    const time = grid.times[index];
    if (mod(tick, apart) !== 0 || have.has(tick) || covered(tick)) continue;
    const at = Math.round(time / riseHop);
    // Still sounding half a Beat on, so that the tail of the last sound is not carried.
    const after = Math.round((time + grid.beat / 2) / riseHop);
    if (Math.min(median(sound, at), 2 * median(sound, after)) >= CHART.audible * loud && median(flatness, at) <= CHART.noiseFlatness) slots.push({ time, tick, onset: blank(time), filler: true });
  }
  slots.sort((a, b) => a.tick - b.tick);
}

const drum = (o: Onset, parts: Membership) => o.thump >= PARTS.thump.floor || (o.noise >= PARTS.noise.floor && parts.snare(o));

/** Metrical layers, coarsest first: first Beat of the bar, third, the other Beats, off-beats, anything finer. */
function layer(tick: number): number {
  if (mod(tick, BAR) === 0) return 0;
  if (mod(tick, 2 * BEAT) === 0) return 1;
  const within = mod(tick, BEAT);
  if (within === 0) return 2;
  // The half-Beat, or the thirds of a swung one.
  return within === 6 || within === 4 || within === 8 ? 3 : 4;
}

/**
 * The positions of each section, Difficulty by Difficulty, so that a harder one builds on an easier one.
 */
function choose({ sections, grid }: Layout, difficulty: Difficulty, follow: Follow, amount: number, duration: number): Selected[] {
  const result: Selected[] = [];
  sections.forEach((section, number) => {
    const inside = (s: Slot) => s.time >= CHART.leadIn && s.time < duration - 0.05;
    const slots = section.slots.filter(inside);
    if (!slots.length) return;
    // A section may be cut short by the ends of the Track.
    const seconds = Math.max((section.to - section.from) / 4, Math.min(section.to, duration) - Math.max(section.from, CHART.leadIn));
    const melody = follow === 'melody' && section.lead === 'melody';
    let chosen: Slot[] = [];
    let taken: Selected[] = [];
    for (const easier of DIFFICULTIES) {
      chosen = pick(section, slots, section.faint.filter(inside), LEVELS[easier], chosen, { beat: grid.beat, seconds, melody, amount });
      taken = chosen.sort((a, b) => a.time - b.time).map((s) => ({ ...s, duration: 0, chord: false, section: number }));
      addDoubles(taken, LEVELS[easier].doubles * AMOUNTS.doubles[amount + 2], amount > 0);
      if (easier === difficulty) break;
    }
    result.push(...taken);
  });
  return result;
}

/** Slots that are taken together: one place of the bar in every bar, or a single note of a melody. */
interface Group {
  slots: Slot[];
  /** Taken whatever the target says: the Pulse, or the melody being followed. */
  pulse: boolean;
  /** Lower is taken first. */
  rank: number[];
}

/**
 * One Difficulty's positions in a section, starting from those of the easier one. Following the rhythm, the
 * Pulse is the Beat on Easy and the half Beat above; whole places of the bar are added on top. Following a
 * melody, it is the melody and the Beat.
 */
function pick(
  { step, drive, slots: all }: Section,
  slots: Slot[],
  faint: Slot[],
  level: Level,
  easier: Slot[],
  { beat, seconds, melody, amount }: { beat: number; seconds: number; melody: boolean; amount: number },
): Slot[] {
  const gap = level.gapAny * 0.97;
  // The half-Beat, or a third where swung; Beats only where that is too fast to play.
  const half = step === BEAT / 3 ? step : BEAT / 2;
  const off = (half / BEAT) * beat >= gap ? half : BEAT;
  const bars = new Set(all.map((s) => Math.floor(s.tick / BAR))).size;
  const places = (from: Slot[]) => {
    const found = new Map<number, Slot[]>();
    for (const s of from) {
      const at = mod(s.tick, BAR);
      if (!found.has(at)) found.set(at, []);
      found.get(at)!.push(s);
    }
    return [...found];
  };
  const strength = (group: Slot[]) => group.reduce((sum, s) => sum + s.onset.strength, 0);

  /** What may be taken, best first. `more` counts the steps of an amount above the middle. */
  const candidates = (more: number, thin: boolean): Group[] => {
    // Anything finer than the half Beat has to be a figure that comes back bar after bar; less surely with more.
    const often = (count: number) => count >= [0.75, 0.5, 0.25][more] * bars;
    let from = slots;
    if (level.adds === 'attacks' && (drive >= 0.5 || more > 0)) {
      const have = new Set(slots.map((s) => s.tick));
      const weak = places(faint.filter((s) => !have.has(s.tick))).filter(([at, group]) => often(group.length + slots.filter((s) => mod(s.tick, BAR) === at).length));
      from = [...slots, ...weak.flatMap(([, group]) => group)];
    }
    return places(from).flatMap(([at, group]): Group[] => {
      const onBeat = at % BEAT === 0;
      const led = group.filter((s) => s.part).length;
      if (melody) {
        const tune = group.filter((s) => s.part);
        // When thinning, the first and third Beat stay, so that the tune has something to stand on.
        const notes = tune.map((s) => ({ slots: [s], pulse: true, rank: [thin ? 1 : 0, layer(s.tick)] }));
        const rest = group.filter((s) => !s.part);
        if (onBeat) return [...notes, { slots: rest, pulse: true, rank: [thin && layer(at) < 2 ? 0 : 2, layer(at)] }];
        return more > 0 && (at % off === 0 || (more > 1 && often(rest.filter((s) => !s.filler).length))) ? [...notes, { slots: rest, pulse: false, rank: [3, -strength(rest)] }] : notes;
      }
      const pulse = onBeat || (level.adds !== 'half' && at % off === 0);
      if (pulse) return [{ slots: group, pulse, rank: [0, layer(at)] }];
      if (at % off !== 0) {
        const played = group.filter((s) => !s.filler).length;
        // Normal adds the Lead's own figures, and any other only where the music drives.
        if ((level.adds === 'half' && more < 2) || !often(played) || (level.adds === 'any' && !led && drive < 0.5 && !more)) return [];
        return [{ slots: group, pulse, rank: [2, -led, -strength(group)] }];
      }
      return [{ slots: group, pulse, rank: [1, -strength(group)] }];
    });
  };

  const take = (groups: Group[], most: number, forced: boolean) => {
    const chosen = [...easier];
    const fits = (s: Slot) => !chosen.includes(s) && chosen.every((c) => Math.abs(c.time - s.time) >= gap);
    groups.sort((a, b) => a.rank.reduce((order, v, i) => order || v - b.rank[i], 0));
    for (const group of groups) {
      if (forced && group.pulse) {
        for (const s of group.slots) if (fits(s)) chosen.push(s);
        continue;
      }
      const room = group.slots.filter(fits);
      // A place is taken in every bar or not at all.
      if (chosen.length + room.length <= most) chosen.push(...room);
    }
    return chosen;
  };

  const [calm, busy] = level.target;
  const most = (calm + (busy - calm) * drive) * seconds;
  const factor = AMOUNTS.target[amount + 2];
  const middle = take(candidates(0, false), most, true);
  if (amount === 0) return middle;
  // More or fewer than in the middle, whatever the target: a Track may not hold that many sounds.
  if (amount > 0) return take(candidates(amount, false), Math.max(most, middle.length) * factor, true);
  return take(candidates(0, true), middle.length * factor, false);
}

/** A second Note on accents: the first Beat of the bar, and Beats with a kick or snare (`any`: whatever they hold), in every bar alike. */
function addDoubles(section: Selected[], share: number, any: boolean) {
  let left = Math.round(section.length * share);
  const bars = new Set(section.map((s) => Math.floor(s.tick / BAR))).size;
  // A Note with another right beside it leaves no thumb free for a second one.
  const room = (s: Selected, i: number) => [section[i - 1], section[i + 1]].every((o) => !o || Math.abs(o.time - s.time) >= CHART.thumbGap + 0.01);
  const drum = ({ onset }: Selected) => onset.noise >= PARTS.noise.floor || onset.thump >= PARTS.thump.floor;
  for (const at of [0, BEAT, 3 * BEAT, 2 * BEAT]) {
    const accents = section.filter((s, i) => mod(s.tick, BAR) === at && (any || at === 0 || drum(s)) && room(s, i));
    if (!left || 2 * accents.length < bars || accents.length > 2 * left) continue;
    for (const s of accents) s.chord = true;
    left = Math.max(0, left - accents.length);
  }
}

/** Without a Beat grid there is no Pulse: the attacks that stand out, thinned to a playable spacing. */
function spaceOut(analysis: Analysis, level: Level): Selected[] {
  const parts = membership(analysis.onsets);
  const apart = level.adds === 'half' ? 0.28 : 0.17;
  const kept: Selected[] = [];
  for (const onset of analysis.onsets) {
    if (onset.time < CHART.leadIn || !parts.standsOut(onset) || (kept.length && onset.time - kept[kept.length - 1].time < apart)) continue;
    kept.push({ time: onset.time, onset, tick: NaN, part: parts.has(onset, 'melody') ? 'melody' : null, duration: 0, chord: false, section: 0 });
  }
  return kept;
}

/**
 * Times each Note by its sound wherever the grid point is audibly off it, keeping the order and the minimum
 * gap. A Note that cannot be placed within 50 ms of its sound is left out.
 */
function retime(notes: Selected[], level: Level, duration: number): Selected[] {
  const result: Selected[] = [];
  let last = -Infinity;
  for (const note of notes) {
    const sound = note.onset.contrast ? note.onset.time : note.time;
    const wanted = Math.abs(note.time - sound) > CHART.timeTolerance ? sound : note.time;
    // Positions a hair closer than the gap stay the gap apart.
    const time = Math.max(wanted, CHART.leadIn, last + level.gapAny + 1e-9);
    if (time - sound > CHART.snapTolerance || time >= duration - 0.05) continue;
    result.push({ ...note, time });
    last = time;
  }
  return result;
}

/** Turns the longest-ringing melody Notes into Holds. When in doubt a Note stays a Tap. */
function addHolds(selected: Selected[], grid: Grid | null, level: Level, duration: number): Selected[] {
  const beat = grid ? grid.beat : 0.5;
  const minimum = Math.max(CHART.minHoldSeconds, level.holdMinBeats * beat);
  const release = Math.max(level.gapAny, beat / 2 - 0.03);
  const ringing = selected
    .filter((c) => c.part === 'melody' && c.onset.sustain >= minimum)
    .sort((a, b) => b.onset.sustain - a.onset.sustain || a.time - b.time);
  let remaining = Math.max(1, Math.floor(selected.length * level.holdShare));
  for (const c of ringing) {
    if (remaining <= 0) break;
    let end = Math.min(duration, c.time + Math.min(c.onset.sustain, CHART.maxHoldSeconds));
    // Taps go on under a Hold, but there is never a second Hold.
    for (const other of selected) if (other.duration && other.time > c.time) end = Math.min(end, other.time - release);
    if (grid) end = floorToGrid(grid, end);
    const overlapsEarlier = selected.some((o) => o.duration && o.time < c.time && o.time + o.duration + release > c.time + 0.02);
    if (end - c.time < minimum - 0.02 || overlapsEarlier) continue;
    c.duration = end - c.time;
    remaining--;
  }
  return selected;
}

/** The last Beat, half-Beat or third at or before `time`. */
function floorToGrid(grid: Grid, time: number): number {
  let best = -Infinity;
  // Holds may end a hair after the grid point their sound stops on.
  for (let i = 0; i < grid.times.length && grid.times[i] <= time + 0.03; i++) if (grid.ticks[i] % (BEAT / 4) !== 0 || grid.ticks[i] % (BEAT / 2) === 0) best = grid.times[i];
  return Math.min(best, time);
}

const LEFT = 0;
const RIGHT = 1;

/** What the ear follows up and down: the note of a melody, the brightness of anything else. In octaves. */
const height = ({ part, onset }: Selected) => (part === 'melody' ? onset.pitch : 5 * onset.brightness);

/**
 * In a fast passage the thumbs alternate, each staying near its place: the left on `centre`, the right two
 * Strings above, and `centre` follows the Lead's pitch a step at a time. Slower Notes take the String of their pitch.
 * A place of the bar keeps its String from bar to bar, unless the melody moves or a thumb is busy.
 */
function assignStrings(selected: Selected[], level: Level): Note[] {
  const notes: Note[] = [];
  const lastOn = Array<number>(STRINGS).fill(-Infinity);
  const counts = Array<number>(STRINGS).fill(0);
  const thumbs = [
    { time: -Infinity, string: 1 },
    { time: -Infinity, string: 3 },
  ];
  let hold: { until: number; thumb: number; string: number } | null = null;
  let released = -Infinity;
  let previous = { time: -Infinity, thumb: RIGHT, string: 2, repeats: 0 };
  let centre = 1;
  let low = 0;
  let high = 0;
  let phrase = 0;
  /** The String each place of the bar was last given in this phrase of four sections. */
  const groove = new Map<number, { string: number; pitch: number }>();

  selected.forEach((c, index) => {
    if (hold && c.time >= hold.until) {
      released = hold.until;
      hold = null;
    }
    // The range of pitch around here, over Notes of the same kind.
    while (selected[low].time < c.time - 4) low++;
    while (high + 1 < selected.length && selected[high + 1].time < c.time + 4) high++;
    const around = selected.slice(low, high + 1).filter((o) => (o.part === 'melody') === (c.part === 'melody')).map(height);
    const below = around.filter((h) => h < height(c) - 1 / 14).length;
    const above = around.filter((h) => h > height(c) + 1 / 14).length;
    const rank = below + above ? below / (below + above) : 0.5;
    if (Math.floor(c.section / 4) !== phrase) {
      phrase = Math.floor(c.section / 4);
      groove.clear();
    }
    const at = mod(c.tick, BAR);
    const before = groove.get(at);
    const kept = before && (c.part !== 'melody' || Math.abs(c.onset.pitch - before.pitch) < 1 / 14) ? before.string : -1;
    // Only the Lead steers a fast run; without one it drifts from section to section.
    const goal = c.part ? Math.round(rank * 2) : mod(c.section + 1, 3);
    centre += Math.sign(goal - centre);

    const fast = c.time - previous.time < CHART.fastGap;
    let best: { string: number; thumb: number; cost: number } | null = null;
    for (let string = 0; string < STRINGS; string++) {
      for (const thumb of [LEFT, RIGHT]) {
        if (thumb === LEFT ? string > 2 : string < 2) continue;
        if (hold && (thumb === hold.thumb || string === hold.string)) continue;
        if (c.time - lastOn[string] < level.gapSame - 1e-9) continue;
        // No thumb presses twice in a moment, so a run is always shared between the two.
        if (c.time - thumbs[thumb].time < CHART.thumbGap) continue;
        const want = fast ? centre + 2 * thumb : c.part ? rank * (STRINGS - 1) : centre + 2 * thumb;
        let cost = Math.abs(string - want) + (12 * Math.max(0, counts[string] - notes.length / STRINGS)) / Math.max(4, notes.length / STRINGS);
        if (c.time - thumbs[thumb].time < 2 * CHART.fastGap && Math.abs(string - thumbs[thumb].string) > 1) cost += 10;
        if (thumb === previous.thumb) cost += fast ? 6 : 0.5;
        if (string === previous.string && previous.repeats >= 2) cost += 4;
        // Not where that would repeat a String in a fast passage.
        if (string === kept && !(fast && string === previous.string)) cost -= 100;
        if (!best || cost < best.cost) best = { string, thumb, cost };
      }
    }
    if (!best) return;
    const { string, thumb } = best;
    if (!Number.isNaN(at)) groove.set(at, { string, pitch: c.onset.pitch });

    const put = (s: number, t: number, duration: number) => {
      notes.push({ time: c.time, string: s, duration });
      lastOn[s] = c.time + duration;
      counts[s]++;
      thumbs[t] = { time: c.time + duration, string: s };
    };
    put(string, thumb, c.duration);
    if (c.duration) hold = { until: c.time + c.duration, thumb, string };
    // Two presses at once only with both thumbs free, and not in the middle of a run.
    const next = selected[index + 1];
    if (c.chord && !hold && c.time - released >= CHART.thumbGap && (!next || next.time - c.time >= CHART.thumbGap)) {
      const other = thumb === LEFT ? RIGHT : LEFT;
      const options = (other === RIGHT ? [3, 4] : [1, 0]).filter((s) => s !== string && c.time - lastOn[s] >= level.gapSame - 1e-9);
      if (options.length && c.time - thumbs[other].time >= CHART.thumbGap) put(options.sort((a, b) => counts[a] - counts[b])[0], other, 0);
    }
    previous = { time: c.time, thumb, string, repeats: string === previous.string ? previous.repeats + 1 : 1 };
  });
  return notes;
}

const mod = (a: number, n: number) => ((a % n) + n) % n;
