import { CHART, ENERGY_STEP, LEVELS, type Level } from './config';
import type { Analysis, Difficulty, Note, Onset } from './types';

const STRINGS = 5;

interface Candidate {
  time: number;
  onset: Onset;
  score: number;
  /** Grid steps since the first Beat of the first bar; NaN without a trusted grid. */
  step: number;
}

interface Selected extends Candidate {
  duration: number;
  chord: boolean;
}

interface Grid {
  times: number[];
  division: number;
  beat: number;
}

export function makeChart(analysis: Analysis, difficulty: Difficulty): Note[] {
  const level = LEVELS[difficulty];
  const grid = makeGrid(analysis, level.division);
  const candidates = scoreCandidates(analysis, grid);
  const selected = addChords(addHolds(thin(analysis, grid, candidates, level), grid, level), grid, level);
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
  const times: number[] = [];
  for (let i = 0; i + 1 < all.length; i++)
    for (let d = 0; d < division; d++) times.push(all[i] + ((all[i + 1] - all[i]) * d) / division);
  return { times, division, beat };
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
      if (!held || onset.strength > held.onset.strength) byIndex.set(i, { time: grid.times[i], onset, score: 0, step: i });
    }
    snapped = [...byIndex.values()];
    // The bar starts on whichever of four Beats gets the most bass.
    const phases = [0, 0, 0, 0];
    for (const c of snapped)
      if (c.step % grid.division === 0) phases[(c.step / grid.division) % 4] += c.onset.strength * c.onset.low;
    const downbeat = phases.indexOf(Math.max(...phases));
    for (const c of snapped) c.step -= downbeat * grid.division;
  } else {
    snapped = onsets.map((onset) => ({ time: onset.time, onset, score: 0, step: NaN }));
  }

  let lo = 0;
  for (const c of snapped) {
    while (onsets[lo].time < c.time - 2) lo++;
    let loudest = 0;
    for (let j = lo; j < onsets.length && onsets[j].time <= c.time + 2; j++) loudest = Math.max(loudest, onsets[j].strength);
    const relative = c.onset.strength / (loudest || 1);
    c.score = relative * (grid ? metricalWeight(c.step, grid.division) : 1);
  }
  return snapped.filter((c) => c.time >= CHART.leadIn && c.time < duration - 0.05);
}

function metricalWeight(step: number, division: number): number {
  const within = mod(step, division);
  if (within === 0) return mod(step, 4 * division) === 0 ? 1 : 0.8;
  return within * 2 === division ? 0.5 : 0.3;
}

/** Keeps the strongest candidates of each phrase, within the density limits of the Difficulty. */
function thin(analysis: Analysis, grid: Grid | null, candidates: Candidate[], level: Level): Selected[] {
  const { duration, energy } = analysis;
  const length = CHART.phraseBeats * (grid ? grid.beat : 0.5);
  const origin = grid ? (candidates.find((c) => mod(c.step, CHART.phraseBeats * grid.division) === 0)?.time ?? 0) % length : 0;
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
    return rms < 0.05 * median ? 0 : Math.min(1.3, Math.max(0.5, rms / median));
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
      .sort((a, b) => b.score - a.score || a.time - b.time);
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
    .filter((c) => mod(c.step, 4 * grid.division) === 0 && c.score > 0.6)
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
function addHolds(selected: Selected[], grid: Grid | null, level: Level): Selected[] {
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
    let end = c.time + Math.min(c.onset.sustain, CHART.maxHoldSeconds);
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

function floorToGrid(grid: Grid, time: number): number {
  const half = grid.division >= 2 ? grid.division / 2 : 1;
  let best = -Infinity;
  for (let i = 0; i < grid.times.length && grid.times[i] <= time + 0.03; i += half) best = grid.times[i];
  return best;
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
  const barSteps = grid ? 4 * grid.division : 0;
  const bars = new Map<string, number[]>();
  let reuse: number[] | undefined;
  let bar = NaN;
  let barNotes: number[] = [];
  let barKey = '';

  const phraseBrightness = (time: number) => selected.filter((o) => Math.abs(o.time - time) < 4).map((o) => o.onset.brightness);

  selected.forEach((c, index) => {
    // A bar with the same rhythm and contour as an earlier one gets the same Strings.
    if (grid && Math.floor(c.step / barSteps) !== bar) {
      if (barKey) bars.set(barKey, barNotes);
      bar = Math.floor(c.step / barSteps);
      const members = selected.slice(index).filter((o) => Math.floor(o.step / barSteps) === bar);
      barKey = members.map((o, i) => `${mod(o.step, barSteps)}:${i ? Math.sign(Math.round((o.onset.brightness - members[i - 1].onset.brightness) * 12)) : 0}`).join();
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
