import { CHART, ENERGY_STEP, LEVELS, type Level } from './config';
import type { Analysis, Difficulty, Note, Onset } from './types';

const STRINGS = 5;

interface Candidate {
  time: number;
  onset: Onset;
  score: number;
  /** A strong sound on a Beat: kept ahead of anything between Beats. */
  main: boolean;
  /** Ticks (twelfths of a Beat) since the first Beat of the first bar; NaN without a trusted grid. */
  tick: number;
}

interface Selected extends Candidate {
  duration: number;
  chord: boolean;
}

interface Grid {
  times: number[];
  ticks: number[];
  beat: number;
}

/** A Beat in ticks, divisible into halves, quarters and thirds. */
const BEAT = 12;

export function makeChart(analysis: Analysis, difficulty: Difficulty): Note[] {
  const level = LEVELS[difficulty];
  const grid = makeGrid(analysis, level.division);
  const candidates = scoreCandidates(analysis, grid);
  const thinned = thin(analysis, grid, candidates, level);
  const selected = addChords(addHolds(thinned, grid, level, analysis.duration), grid, level);
  return assignStrings(selected, grid, level);
}

function makeGrid(analysis: Analysis, division: number): Grid | null {
  const { beats, beatConfidence, duration } = analysis;
  if (beats.length < 4 || beatConfidence < CHART.minBeatConfidence) return null;
  const beat = (beats[beats.length - 1] - beats[0]) / (beats.length - 1);
  // Extend to both ends of the Track so that a pickup or an outro still snaps.
  const all = [...beats];
  while (all[0] > 0) all.unshift(all[0] - beat);
  while (all[all.length - 1] < duration) all.push(all[all.length - 1] + beat);
  const triplet = tripletBeats(analysis, all);
  const times: number[] = [];
  const ticks: number[] = [];
  for (let i = 0; i + 1 < all.length; i++) {
    const parts = division === 1 ? 1 : triplet[i] ? 3 : division;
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
    const phrase = (phrases[Math.floor(i / CHART.phraseBeats)] ??= { straight: 0, triplet: 0, onThirds: 0, all: 0, count: 0 });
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
    const phrase = phrases[Math.floor(beat / CHART.phraseBeats)];
    // A few off-beats are not enough to overrule the rest of the Track.
    return phrase && phrase.count >= 4 ? decide(phrase) : overall;
  });
}

function scoreCandidates(analysis: Analysis, grid: Grid | null): Candidate[] {
  const { onsets, duration } = analysis;
  let snapped: Candidate[] = [];
  if (grid) {
    const byIndex = new Map<number, Candidate>();
    let i = 0;
    for (const onset of onsets) {
      while (i + 1 < grid.times.length && Math.abs(grid.times[i + 1] - onset.time) <= Math.abs(grid.times[i] - onset.time)) i++;
      if (Math.abs(grid.times[i] - onset.time) > CHART.snapTolerance) continue;
      const held = byIndex.get(i);
      if (!held || onset.strength > held.onset.strength) byIndex.set(i, { time: grid.times[i], onset, score: 0, main: false, tick: grid.ticks[i] });
    }
    snapped = [...byIndex.values()];
    // The bar starts on whichever of four Beats gets the most bass.
    const phases = [0, 0, 0, 0];
    for (const c of snapped)
      if (c.tick % BEAT === 0) phases[(c.tick / BEAT) % 4] += c.onset.strength * c.onset.low;
    const downbeat = phases.indexOf(Math.max(...phases));
    for (const c of snapped) c.tick -= downbeat * BEAT;
  } else {
    snapped = onsets.map((onset) => ({ time: onset.time, onset, score: 0, main: false, tick: NaN }));
  }

  let lo = 0;
  for (const c of snapped) {
    while (onsets[lo].time < c.time - 2) lo++;
    let loudest = 0;
    for (let j = lo; j < onsets.length && onsets[j].time <= c.time + 2; j++) loudest = Math.max(loudest, onsets[j].strength);
    const relative = c.onset.strength / (loudest || 1);
    c.score = relative * (grid ? metricalWeight(c.tick) : 1);
    c.main = mod(c.tick, BEAT) === 0 && relative >= CHART.strongBeat;
  }
  return snapped.filter((c) => c.time >= CHART.leadIn && c.time < duration - 0.05);
}

function metricalWeight(tick: number): number {
  const within = mod(tick, BEAT);
  if (within === 0) return mod(tick, 4 * BEAT) === 0 ? 1 : 0.8;
  // The half-Beat, or its swung counterpart.
  return within === 6 || within === 8 ? 0.5 : 0.3;
}

/** Keeps the strongest candidates of each phrase, within the density limits of the Difficulty. */
function thin(analysis: Analysis, grid: Grid | null, candidates: Candidate[], level: Level): Selected[] {
  const { duration, energy } = analysis;
  const length = CHART.phraseBeats * (grid ? grid.beat : 0.5);
  const origin = grid ? (candidates.find((c) => mod(c.tick, CHART.phraseBeats * BEAT) === 0)?.time ?? 0) % length : 0;
  const start = Math.min(CHART.leadIn, duration);
  const edges = [start];
  for (let t = origin; t < duration; t += length) if (t > start) edges.push(t);
  edges.push(duration);

  const sorted = [...energy].sort((a, b) => a - b);
  const median = sorted[sorted.length >> 1] || sorted[sorted.length - 1] || 1;
  const factors = edges.slice(1).map((end, i) => {
    const from = Math.floor(edges[i] / ENERGY_STEP);
    const part = energy.slice(from, Math.max(from + 1, Math.ceil(end / ENERGY_STEP)));
    const rms = Math.sqrt(part.reduce((a, v) => a + v * v, 0) / (part.length || 1));
    // A quiet passage still gets its share: silence has no Onsets, so it stays empty anyway.
    return Math.min(1.3, Math.max(0.5, rms / median));
  });
  const spans = factors.map((_, i) => edges[i + 1] - edges[i]);
  const meanFactor = factors.reduce((a, f, i) => a + f * spans[i], 0) / (duration - start || 1);

  // Chords are added afterwards and count towards the average.
  const perSecond = (level.notesPerSecond * (1 - level.chordShare)) / Math.max(1, meanFactor);
  const maxInWindow = level.peakPerSecond * CHART.peakWindow;
  const chosen: Selected[] = [];
  let allowance = 0;
  for (let i = 0; i < factors.length; i++) {
    allowance += perSecond * factors[i] * spans[i];
    const breathe = grid && i % 2 === 1;
    const inPhrase = candidates
      .filter((c) => c.time >= edges[i] && c.time < edges[i + 1] && factors[i] > 0)
      .filter((c) => !breathe || c.time < edges[i + 1] - grid.beat - 0.01 || c.score > 0.75)
      // The next phrase is chosen later, but its first main Beat must not be crowded out.
      .filter((c) => c.main || !candidates.some((m) => m.main && m.time >= edges[i + 1] && m.time - c.time < level.gapAny))
      .sort((a, b) => Number(b.main) - Number(a.main) || b.score - a.score || a.time - b.time);
    for (const c of inPhrase) {
      if (allowance < 1) break;
      if (!fits(chosen, c.time, level.gapAny, maxInWindow)) continue;
      const at = chosen.findIndex((o) => o.time > c.time);
      chosen.splice(at < 0 ? chosen.length : at, 0, { ...c, duration: 0, chord: false });
      allowance--;
    }
    // Unused budget of a sparse phrase must not crowd a later one.
    allowance = Math.min(allowance, 1);
  }
  return chosen;
}

/** True if a Note at `time` keeps the minimum gap and the peak cap. */
function fits(chosen: Selected[], time: number, gap: number, maxInWindow: number): boolean {
  if (chosen.some((o) => Math.abs(o.time - time) < gap - 1e-9)) return false;
  return peakOk([...chosen.filter((o) => Math.abs(o.time - time) <= CHART.peakWindow).flatMap((o) => (o.chord ? [o.time, o.time] : [o.time])), time], maxInWindow);
}

function peakOk(times: number[], maxInWindow: number): boolean {
  times.sort((a, b) => a - b);
  for (let i = maxInWindow; i < times.length; i++) if (times[i] - times[i - maxInWindow] <= CHART.peakWindow) return false;
  return true;
}

function addChords(selected: Selected[], grid: Grid | null, level: Level): Selected[] {
  if (!grid || !level.chordShare) return selected;
  let remaining = Math.floor(selected.length * level.chordShare);
  const downbeats = selected
    .filter((c) => mod(c.tick, 4 * BEAT) === 0 && c.score > 0.6)
    .filter((c) => !selected.some((o) => o.duration && c.time >= o.time && c.time < o.time + o.duration + level.gapAny))
    .sort((a, b) => b.score - a.score || a.time - b.time);
  for (const c of downbeats) {
    if (!remaining) break;
    const times = selected.filter((o) => Math.abs(o.time - c.time) <= CHART.peakWindow).flatMap((o) => (o.chord ? [o.time, o.time] : [o.time]));
    if (!peakOk([...times, c.time], level.peakPerSecond * CHART.peakWindow)) continue;
    c.chord = true;
    remaining--;
  }
  return selected;
}

/** Turns the longest-ringing Notes into Holds. When in doubt a Note stays a Tap. */
function addHolds(selected: Selected[], grid: Grid | null, level: Level, duration: number): Selected[] {
  const beat = grid ? grid.beat : 0.5;
  const minimum = Math.max(CHART.minHoldSeconds, level.holdMinBeats * beat);
  const release = Math.max(level.gapAny, beat / 2);
  const ringing = selected
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => c.onset.sustain >= minimum)
    .sort((a, b) => b.c.onset.sustain - a.c.onset.sustain || a.i - b.i);
  let remaining = Math.max(1, Math.floor(selected.length * level.holdShare));
  for (const { c, i } of ringing) {
    if (!remaining) break;
    let end = Math.min(duration, c.time + Math.min(c.onset.sustain, CHART.maxHoldSeconds));
    for (let j = i + 1; j < selected.length && selected[j].time < end + release; j++) {
      const other = selected[j];
      // Easy never asks for a Tap during a Hold; no Difficulty asks for a second Hold.
      if (!level.tapsDuringHold || other.duration) end = Math.min(end, other.time - release);
    }
    if (grid) end = floorToGrid(grid, end);
    const overlapsEarlier = selected.slice(0, i).some((o) => o.duration && o.time + o.duration + release > c.time);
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

/** Higher sounds lean right, subject to what two thumbs can reach. */
function assignStrings(selected: Selected[], grid: Grid | null, level: Level): Note[] {
  const notes: Note[] = [];
  const lastOn = Array<number>(STRINGS).fill(-Infinity);
  const counts = Array<number>(STRINGS).fill(0);
  const thumbs = [
    { time: -Infinity, string: 0 },
    { time: -Infinity, string: 4 },
  ];
  let hold: { until: number; thumb: number; string: number } | null = null;
  let previous = { time: -Infinity, string: 2, thumb: RIGHT, brightness: 0.5, repeats: 0 };
  const barTicks = 4 * BEAT;
  const bars = new Map<string, number[]>();
  let reuse: number[] | undefined;
  let bar = NaN;
  let barNotes: number[] = [];
  let barKey = '';

  const phraseBrightness = (time: number) => selected.filter((o) => Math.abs(o.time - time) < 4).map((o) => o.onset.brightness);

  selected.forEach((c, index) => {
    // A bar with the same rhythm and contour as an earlier one gets the same Strings.
    if (grid && Math.floor(c.tick / barTicks) !== bar) {
      if (barKey) bars.set(barKey, barNotes);
      bar = Math.floor(c.tick / barTicks);
      const members = selected.slice(index).filter((o) => Math.floor(o.tick / barTicks) === bar);
      barKey = members.map((o, i) => `${mod(o.tick, barTicks)}:${i ? Math.sign(Math.round((o.onset.brightness - members[i - 1].onset.brightness) * 12)) : 0}`).join();
      reuse = bars.get(barKey);
      barNotes = [];
    }
    if (hold && c.time >= hold.until) hold = null;

    const around = phraseBrightness(c.time);
    const low = Math.min(...around);
    const high = Math.max(...around);
    const rank = high - low > 0.05 ? around.filter((b) => b < c.onset.brightness).length / Math.max(1, around.length - 1) : 0.5;
    let target = Math.round(rank * (STRINGS - 1));
    const change = c.onset.brightness - previous.brightness;
    // Follow the contour: a higher sound should not move left, nor a lower one right.
    if (change > 0.03) target = Math.max(target, Math.min(STRINGS - 1, previous.string + 1));
    if (change < -0.03) target = Math.min(target, Math.max(0, previous.string - 1));

    const remembered = reuse?.[barNotes.length];
    let best: { string: number; thumb: number; cost: number } | null = null;
    for (let string = 0; string < STRINGS; string++) {
      for (const thumb of [LEFT, RIGHT]) {
        if (thumb === LEFT ? string > 2 : string < 2) continue;
        if (hold && (thumb === hold.thumb || string === hold.string)) continue;
        if (c.time - lastOn[string] < level.gapSame - 1e-9) continue;
        if (string === previous.string && previous.repeats >= 2) continue;
        const gap = c.time - thumbs[thumb].time;
        if (gap < CHART.fastGap && Math.abs(string - thumbs[thumb].string) > 1) continue;
        let cost = Math.abs(string - target) + (6 * Math.max(0, counts[string] - notes.length / STRINGS)) / Math.max(4, notes.length / STRINGS);
        if (c.time - previous.time < CHART.fastGap && thumb === previous.thumb) cost += 1.5;
        if (string === previous.string) cost += 0.4;
        if (string === remembered) cost -= 2;
        if (!best || cost < best.cost) best = { string, thumb, cost };
      }
    }
    if (!best) return;
    const { string, thumb } = best;

    const put = (s: number, t: number, duration: number) => {
      notes.push({ time: c.time, string: s, duration });
      lastOn[s] = c.time + duration;
      counts[s]++;
      thumbs[t] = { time: c.time + duration, string: s };
    };
    put(string, thumb, c.duration);
    barNotes.push(string);
    if (c.duration) hold = { until: c.time + c.duration, thumb, string };
    if (c.chord && !hold) {
      const other = thumb === LEFT ? RIGHT : LEFT;
      const options = (other === RIGHT ? [3, 4] : [1, 0]).filter((s) => s !== string && c.time - lastOn[s] >= level.gapSame - 1e-9);
      if (options.length) put(options.sort((a, b) => counts[a] - counts[b])[0], other, 0);
    }
    previous = { time: c.time, string, thumb, brightness: c.onset.brightness, repeats: string === previous.string ? previous.repeats + 1 : 1 };
  });
  return notes;
}

const mod = (a: number, n: number) => ((a % n) + n) % n;
