import { CHART, LEVELS, type Level } from './config';
import { chooseLeads, membership, type Membership, type Part } from './parts';
import type { Analysis, Difficulty, Note, Onset } from './types';

const STRINGS = 5;

/** A moment where something sounds, on the Beat grid if there is one. */
interface Slot {
  /** The grid point, or the Onset itself where there is none. */
  time: number;
  onset: Onset;
  /** Ticks (twelfths of a Beat) since the first Beat of the first bar; NaN without a trusted grid. */
  tick: number;
}

interface Selected extends Slot {
  /** The Part followed here, or null where a Note carries a rest in the Lead. */
  part: Part | null;
  duration: number;
  chord: boolean;
  /** Rings through what would otherwise be an empty stretch, so it must be a Hold. */
  mustHold: boolean;
}

interface Grid {
  times: number[];
  ticks: number[];
  beat: number;
}

/** A Beat in ticks, divisible into halves, quarters and thirds. */
const BEAT = 12;
const BAR = 4 * BEAT;
/** Subdivisions of a Beat; swung and triplet phrases use thirds instead. */
const DIVISION = 4;

const select = (slot: Slot, part: Part | null): Selected => ({ ...slot, part, duration: 0, chord: false, mustHold: false });

export function makeChart(analysis: Analysis, difficulty: Difficulty): Note[] {
  const level = LEVELS[difficulty];
  const grid = makeGrid(analysis);
  const parts = membership(analysis.onsets);
  const { slots, faint } = place(analysis, grid);
  const followed = followLead(slots, parts);
  const lead = grid ? repair(followed, faint, parts) : followed;
  const kept = grid ? simplify(lead, analysis.duration, grid, level) : spaceOut(lead, level);
  const carried = carry(kept, slots, faint, parts, grid, level, analysis.duration);
  const timed = retime(carried, level, analysis.duration);
  return assignStrings(addHolds(timed, grid, level, analysis.duration), level);
}

function makeGrid(analysis: Analysis): Grid | null {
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

/**
 * Puts every Onset on the grid (`slots`), and every faint attack too (`faint`). An Onset off the grid keeps its
 * own time unless it is a flam of one that is on it.
 */
function place(analysis: Analysis, grid: Grid | null): { slots: Slot[]; faint: Slot[] } {
  const { onsets, weak } = analysis;
  if (!grid) {
    const raw = (list: Onset[]) => list.map((onset) => ({ time: onset.time, onset, tick: NaN }));
    return { slots: raw(onsets), faint: raw(weak) };
  }
  const snap = (list: Onset[]) => {
    const byTick = new Map<number, Slot>();
    const loose: Onset[] = [];
    let i = 0;
    for (const onset of list) {
      while (i + 1 < grid.times.length && Math.abs(grid.times[i + 1] - onset.time) <= Math.abs(grid.times[i] - onset.time)) i++;
      if (Math.abs(grid.times[i] - onset.time) > CHART.snapTolerance) {
        loose.push(onset);
        continue;
      }
      const tick = grid.ticks[i];
      const held = byTick.get(tick);
      byTick.set(tick, { time: grid.times[i], tick, onset: held ? together(held.onset, onset) : onset });
    }
    return { byTick, loose };
  };

  const strong = snap(onsets);
  // The bar starts on whichever of four Beats gets the most bass.
  const phases = [0, 0, 0, 0];
  for (const { tick, onset } of strong.byTick.values())
    if (mod(tick, BEAT) === 0) phases[mod(tick / BEAT, 4)] += onset.strength * onset.low;
  const shift = phases.indexOf(Math.max(...phases)) * BEAT;

  const slots = [...strong.byTick.values()];
  const apart = CHART.fastGap / 2;
  let i = 0;
  for (const onset of strong.loose) {
    while (i + 1 < grid.times.length && grid.times[i + 1] <= onset.time) i++;
    if (onset.time < grid.times[0] || slots.some((s) => Math.abs(s.time - onset.time) < apart)) continue;
    // Between grid points: the finest layer.
    slots.push({ time: onset.time, tick: grid.ticks[i] + 1, onset });
  }
  const finish = (list: Slot[]) => list.map((s) => ({ ...s, tick: s.tick - shift })).sort((a, b) => a.time - b.time);
  return { slots: finish(slots), faint: finish([...snap(weak).byTick.values()]) };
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

const sectionOf = (slot: Slot) => Math.floor(Number.isNaN(slot.tick) ? slot.time / CHART.sectionSeconds : slot.tick / (CHART.sectionBeats * BEAT));

/** The sounds of the Lead, section by section. */
function followLead(slots: Slot[], parts: Membership): Selected[] {
  const sections = new Map<number, Slot[]>();
  for (const slot of slots) {
    const key = sectionOf(slot);
    if (!sections.has(key)) sections.set(key, []);
    sections.get(key)!.push(slot);
  }
  const list = [...sections.values()];
  const leads = chooseLeads(
    list.map((section) => section.map((s) => s.onset)),
    parts,
  );
  return list.flatMap((section, i) => {
    const part = leads[i];
    return part ? section.filter((s) => parts.has(s.onset, part)).map((s) => select(s, part)) : [];
  });
}

/**
 * Where most repeats of a bar have a Lead sound and one lacks it, the sound is taken there if anything of
 * the Part can be heard, however faintly.
 */
function repair(lead: Selected[], faint: Slot[], parts: Membership): Selected[] {
  const bars = new Map<number, Selected[]>();
  for (const slot of lead) {
    const bar = Math.floor(slot.tick / BAR);
    if (!bars.has(bar)) bars.set(bar, []);
    bars.get(bar)!.push(slot);
  }
  const groups: { part: Part | null; rhythm: Set<number>; bars: { bar: number; ticks: Set<number> }[] }[] = [];
  for (const [bar, members] of bars) {
    const ticks = new Set(members.map((s) => mod(s.tick, BAR)));
    const part = members[0].part;
    let group = groups.find((g) => {
      if (g.part !== part) return false;
      const shared = [...ticks].filter((t) => g.rhythm.has(t)).length;
      return shared >= CHART.sameBar * (ticks.size + g.rhythm.size - shared);
    });
    if (!group) groups.push((group = { part, rhythm: ticks, bars: [] }));
    group.bars.push({ bar, ticks });
  }

  const sounds = new Map(faint.map((s) => [s.tick, s]));
  const added: Selected[] = [];
  for (const { part, bars: repeats } of groups) {
    if (repeats.length < 3 || !part) continue;
    const times = new Map<number, number>();
    for (const { ticks } of repeats) for (const tick of ticks) times.set(tick, (times.get(tick) ?? 0) + 1);
    for (const [position, count] of times) {
      if (2 * count <= repeats.length) continue;
      for (const { bar, ticks } of repeats) {
        const sound = sounds.get(bar * BAR + position);
        if (!ticks.has(position) && sound && parts.faintly(sound.onset, part)) added.push(select(sound, part));
      }
    }
  }
  return [...lead, ...added].sort((a, b) => a.time - b.time);
}

/** Metrical layers, coarsest first: first Beat of the bar, third, the other Beats, off-beats, anything finer. */
function layer(tick: number): number {
  if (mod(tick, BAR) === 0) return 0;
  if (mod(tick, 2 * BEAT) === 0) return 1;
  const within = mod(tick, BEAT);
  if (within === 0) return 2;
  // The half-Beat, or the thirds of a swung one.
  return within === 6 || within === 4 || within === 8 ? 3 : 4;
}

/** In each section keeps the most layers that respect the ceiling and the minimum gap of the Difficulty. */
function simplify(lead: Selected[], duration: number, grid: Grid, level: Level): Selected[] {
  const playable = lead.filter((s) => s.time >= CHART.leadIn && s.time < duration - 0.05);
  const length = CHART.sectionBeats * grid.beat;
  const kept: Selected[] = [];
  for (let from = 0; from < playable.length; ) {
    let to = from;
    while (to < playable.length && sectionOf(playable[to]) === sectionOf(playable[from])) to++;
    const section = playable.slice(from, to);
    const following = playable[to] && layer(playable[to].tick) === 0 ? playable[to] : undefined;
    // The first and last sections may be cut short by the ends of the Track.
    const seconds = Math.max(length / 4, Math.min(length, from ? duration - section[0].time : section[section.length - 1].time - CHART.leadIn + grid.beat));
    const most = level.ceiling * seconds;
    let chosen: Selected[] = [];
    for (let finest = 4; finest >= 0; finest--) {
      chosen = section.filter((s) => layer(s.tick) <= finest);
      const run = [...kept.slice(-1), ...chosen, ...(following ? [following] : [])];
      if (chosen.length <= most && run.every((s, i) => !i || s.time - run[i - 1].time >= level.gapAny)) break;
    }
    if (level.chords) {
      const chords = chosen.filter((s) => s.part === 'melody' && mod(s.tick, BAR) === 0 && s.onset.low > 0.5);
      if (chosen.length + chords.length <= most) for (const chord of chords) chord.chord = true;
    }
    for (const s of chosen) if (!kept.length || s.time - kept[kept.length - 1].time >= level.gapAny) kept.push(s);
    from = to;
  }
  return kept;
}

/** Without a Beat grid there are no layers: the Lead is thinned to the minimum gap alone. */
function spaceOut(lead: Selected[], level: Level): Selected[] {
  const kept: Selected[] = [];
  for (const s of lead) {
    if (s.time < CHART.leadIn) continue;
    if (!kept.length || s.time - kept[kept.length - 1].time >= level.gapAny) kept.push(s);
  }
  return kept;
}

/**
 * Once the Chart has started, no stretch longer than the Difficulty allows is left empty while anything can
 * be heard. Rests are carried by every Beat that has a sound (on Easy, the first and third of the bar); where
 * that leaves too long a stretch, by the sound on the coarsest layer nearest its middle.
 */
function carry(kept: Selected[], slots: Slot[], faint: Slot[], parts: Membership, grid: Grid | null, level: Level, duration: number): Selected[] {
  if (!kept.length) return kept;
  const beat = grid ? grid.beat : 0.5;
  const limit = level.longestRest * beat * 1.05;
  // Only a real attack may fill a rest: noise is full of faint ripples.
  const sounds = [...slots, ...faint]
    .filter((s) => parts.standsOut(s.onset) && s.time >= CHART.leadIn && s.time < duration - 0.05)
    .sort((a, b) => a.time - b.time);
  const pulse = level.longestRest > 2 ? 1 : 2;

  /** Where a Note stops filling the silence: its own time, or the end of a Hold worth making. */
  const end = (s: Selected) => {
    const ring = Math.min(s.onset.sustain, CHART.maxHoldSeconds);
    const minimum = Math.max(CHART.minHoldSeconds, level.holdMinBeats * beat);
    return s.part === 'melody' && ring >= minimum ? s.time + ring : s.time;
  };

  // After the last Note the music is over with the last sound, not with the file.
  const last = sounds.reduce((latest, s) => Math.max(latest, s.time), 0);
  const result: Selected[] = [];
  let next = 0;
  kept.forEach((note, index) => {
    result.push(note);
    const following = kept[index + 1];
    const until = following ? following.time : Math.min(last, duration);
    let from = note.time;
    if (until - from <= limit) return;
    const covered = end(note);
    if (covered > from) {
      note.mustHold = true;
      from = Math.min(covered, until);
    }
    if (until - from <= limit) return;

    // A hand back to the Lead needs a little room.
    const room = Math.max(level.gapAny, beat / 2 - 0.03);
    while (next < sounds.length && sounds[next].time <= note.time) next++;
    const inside: Slot[] = [];
    for (let i = next; i < sounds.length && sounds[i].time <= until - (following ? room : 0); i++)
      if (sounds[i].time >= from + (from > note.time ? 0 : room)) inside.push(sounds[i]);

    const fill = grid ? inside.filter((s) => layer(s.tick) <= pulse) : [];
    const chosen: Slot[] = [];
    for (const s of fill) if (!chosen.length || s.time - chosen[chosen.length - 1].time >= level.gapAny) chosen.push(s);
    for (;;) {
      const times = [from, ...chosen.map((s) => s.time), until];
      const between = (i: number) => inside.filter((s) => s.time - times[i - 1] >= level.gapAny && times[i] - s.time >= level.gapAny);
      // A stretch with nothing audible in it (a silence, or one long sound) stays empty; later ones do not.
      const i = times.findIndex((t, j) => j && t - times[j - 1] > limit && between(j).length);
      if (i < 0) break;
      const middle = (times[i - 1] + times[i]) / 2;
      const options = between(i);
      const rank = (s: Slot) => (grid ? layer(s.tick) : 0);
      options.sort((a, b) => rank(a) - rank(b) || Math.abs(a.time - middle) - Math.abs(b.time - middle) || a.time - b.time);
      chosen.push(options[0]);
      chosen.sort((a, b) => a.time - b.time);
    }
    result.push(...chosen.map((s) => select(s, null)));
  });
  return result;
}

/**
 * Times each Note by its sound wherever the grid point is audibly off it, keeping the order and the minimum
 * gap. A Note that cannot be placed within 50 ms of its sound is left out.
 */
function retime(notes: Selected[], level: Level, duration: number): Selected[] {
  const result: Selected[] = [];
  let last = -Infinity;
  for (const note of notes) {
    const wanted = Math.abs(note.time - note.onset.time) > CHART.timeTolerance ? note.onset.time : note.time;
    // Beats a hair closer than the gap on the grid stay the gap apart.
    const time = Math.max(wanted, CHART.leadIn, last + level.gapAny + 1e-9);
    if (time - note.onset.time > CHART.snapTolerance || time >= duration - 0.05) continue;
    result.push({ ...note, time });
    last = time;
  }
  return result;
}

/** Turns the longest-ringing Notes into Holds. When in doubt a Note stays a Tap. */
function addHolds(selected: Selected[], grid: Grid | null, level: Level, duration: number): Selected[] {
  const beat = grid ? grid.beat : 0.5;
  const minimum = Math.max(CHART.minHoldSeconds, level.holdMinBeats * beat);
  const release = Math.max(level.gapAny, beat / 2);
  const ringing = selected
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => c.part === 'melody' && c.onset.sustain >= minimum)
    .sort((a, b) => Number(b.c.mustHold) - Number(a.c.mustHold) || b.c.onset.sustain - a.c.onset.sustain || a.i - b.i);
  let remaining = Math.max(1, Math.floor(selected.length * level.holdShare));
  for (const { c, i } of ringing) {
    if (remaining <= 0 && !c.mustHold) break;
    let end = Math.min(duration, c.time + Math.min(c.onset.sustain, CHART.maxHoldSeconds));
    for (let j = i + 1; j < selected.length && selected[j].time < end + release; j++) {
      const other = selected[j];
      // Easy never asks for a Tap during a Hold; no Difficulty asks for a second Hold.
      if (!level.tapsDuringHold || other.duration) end = Math.min(end, other.time - release);
    }
    if (grid) end = floorToGrid(grid, end);
    const overlapsEarlier = selected.slice(0, i).some((o) => o.duration && o.time + o.duration + release > c.time + 0.02);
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

/** A semitone, with a little slack. */
const STEP = 1 / 14;

/** Strings follow the Lead: up moves right, down moves left, a repeat stays close. */
function assignStrings(selected: Selected[], level: Level): Note[] {
  const notes: Note[] = [];
  const lastOn = Array<number>(STRINGS).fill(-Infinity);
  const counts = Array<number>(STRINGS).fill(0);
  const thumbs = [
    { time: -Infinity, string: 0 },
    { time: -Infinity, string: 4 },
  ];
  let hold: { until: number; thumb: number; string: number } | null = null;
  let previous = { time: -Infinity, string: 2, thumb: RIGHT, height: 0, repeats: 0 };
  let released = -Infinity;
  const bars = new Map<string, number[]>();
  let reuse: number[] | undefined;
  let bar = NaN;
  let barNotes: number[] = [];
  let barKey = '';

  selected.forEach((c, index) => {
    // A bar with the same rhythm and contour as an earlier one gets the same Strings.
    if (!Number.isNaN(c.tick) && Math.floor(c.tick / BAR) !== bar) {
      if (barKey) bars.set(barKey, barNotes);
      bar = Math.floor(c.tick / BAR);
      const members = selected.slice(index, index + BAR).filter((o) => Math.floor(o.tick / BAR) === bar);
      barKey = members.map((o, i) => `${mod(o.tick, BAR)}:${i ? Math.sign(Math.round((height(o) - height(members[i - 1])) / STEP / 2)) : 0}`).join();
      reuse = bars.get(barKey);
      barNotes = [];
    }
    if (hold && c.time >= hold.until) {
      released = hold.until;
      hold = null;
    }

    const around = selected.slice(Math.max(0, index - 24), index + 24).filter((o) => Math.abs(o.time - c.time) < 4).map(height);
    const range = Math.max(...around) - Math.min(...around);
    const rank = range > STEP ? around.filter((h) => h < height(c) - STEP).length / Math.max(1, around.length - 1) : 0.5;
    let target = Math.round(Math.min(1, rank * 1.2) * (STRINGS - 1));
    const change = index ? height(c) - previous.height : 0;
    if (change > STEP) target = Math.max(target, Math.min(STRINGS - 1, previous.string + 1));
    else if (change < -STEP) target = Math.min(target, Math.max(0, previous.string - 1));
    else if (index) target = previous.string;

    const remembered = reuse?.[barNotes.length];
    let best: { string: number; thumb: number; cost: number } | null = null;
    for (let string = 0; string < STRINGS; string++) {
      for (const thumb of [LEFT, RIGHT]) {
        if (thumb === LEFT ? string > 2 : string < 2) continue;
        if (hold && (thumb === hold.thumb || string === hold.string)) continue;
        if (c.time - lastOn[string] < level.gapSame - 1e-9) continue;
        let cost = Math.abs(string - target) + (6 * Math.max(0, counts[string] - notes.length / STRINGS)) / Math.max(4, notes.length / STRINGS);
        if (string === previous.string && previous.repeats >= 2) cost += 5;
        if (c.time - thumbs[thumb].time < CHART.fastGap && Math.abs(string - thumbs[thumb].string) > 1) cost += 10;
        if (c.time - previous.time < CHART.fastGap && thumb === previous.thumb) cost += 1.5;
        if (string === remembered) cost -= 3;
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
    if (c.chord && !hold && c.time - released >= level.gapAny) {
      const other = thumb === LEFT ? RIGHT : LEFT;
      const options = (other === RIGHT ? [3, 4] : [1, 0]).filter((s) => s !== string && c.time - lastOn[s] >= level.gapSame - 1e-9);
      if (options.length) put(options.sort((a, b) => counts[a] - counts[b])[0], other, 0);
    }
    previous = { time: c.time, string, thumb, height: height(c), repeats: string === previous.string ? previous.repeats + 1 : 1 };
  });
  return notes;
}

const mod = (a: number, n: number) => ((a % n) + n) % n;
