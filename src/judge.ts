/** Judging a Chart being played along to: pure functions over Track times in seconds. */
import type { Note } from './analysis';

/** A press this close to a Note, before or after, hits it. */
export const HIT_WINDOW = 0.12;
/** A Hold released this close to its end counts as kept. */
export const HOLD_GRACE = 0.15;

/** `held`: a Hold being kept down. `done`: hit, nothing left to do. `dropped`: a Hold released early. */
export type Outcome = 'held' | 'done' | 'dropped' | 'missed';

export interface Judging {
  /** Earlier Notes are left alone: playing started (or restarted) here. */
  from: number;
  outcomes: ReadonlyMap<Note, Outcome>;
  hits: number;
  misses: number;
  combo: number;
  /** What misses have taken since the last other break, in case presses made in time are still to arrive. */
  broken: { combo: number; hits: number; notes: readonly Note[] } | null;
}

export const startJudging = (from = 0): Judging => ({ from, outcomes: new Map(), hits: 0, misses: 0, combo: 0, broken: null });

/** Moves on to `now`: Notes whose window has passed are missed, and Holds that reached their end are done. */
export function advance(judging: Judging, notes: Note[], now: number): Judging {
  let { misses, combo } = judging;
  const missed: Note[] = [];
  let outcomes: Map<Note, Outcome> | null = null;
  const set = (note: Note, outcome: Outcome) => (outcomes ??= new Map(judging.outcomes)).set(note, outcome);
  for (const note of notes) {
    if (note.time < judging.from) continue;
    const outcome = judging.outcomes.get(note);
    if (outcome === 'held' && now >= note.time + note.duration) set(note, 'done');
    else if (!outcome && now > note.time + HIT_WINDOW) {
      set(note, 'missed');
      missed.push(note);
      misses++;
      combo = 0;
    }
  }
  if (!outcomes) return judging;
  let { broken } = judging;
  if (missed.length) broken = { combo: judging.combo, hits: judging.hits, ...broken, notes: [...(broken?.notes ?? []), ...missed] };
  return { ...judging, outcomes, misses, combo, broken };
}

/** The Combo after a missed Note turns out to have been hit. `judging` already counts the hit. */
function mend(judging: Judging, note: Note): Pick<Judging, 'combo' | 'broken'> {
  const { broken, outcomes, hits } = judging;
  // Something else has broken the Combo since, so there is nothing to give back.
  if (!broken?.notes.includes(note)) return { combo: judging.combo, broken };
  const notes = broken.notes.filter((other) => other !== note);
  if (!notes.length) return { combo: broken.combo + hits - broken.hits, broken: null };
  // Other misses stand: only the Notes hit after the last of them are in a row.
  const last = Math.max(...notes.map((other) => other.time));
  let combo = 0;
  for (const [other, outcome] of outcomes) if (outcome !== 'missed' && other.time > last) combo++;
  return { combo, broken: { ...broken, notes } };
}

/**
 * A press on a String hits the nearest Note in the window. Without one it is a stray tap, and `note` is null.
 * `time` is when the press was made: after a stall it can arrive once its Note has been counted as missed,
 * and then the Note is hit after all.
 */
export function press(judging: Judging, notes: Note[], string: number, time: number): { judging: Judging; note: Note | null } {
  const current = advance(judging, notes, time);
  let nearest: Note | null = null;
  for (const note of notes) {
    const outcome = current.outcomes.get(note);
    if (note.string !== string || note.time < current.from || (outcome && outcome !== 'missed')) continue;
    const distance = Math.abs(note.time - time);
    // The tolerance keeps a press exactly on the edge of the window inside it.
    if (distance <= HIT_WINDOW + 1e-9 && (!nearest || distance < Math.abs(nearest.time - time))) nearest = note;
  }
  if (!nearest) return { judging: { ...current, combo: 0, broken: null }, note: null };
  const outcomes = new Map(current.outcomes).set(nearest, nearest.duration ? 'held' : 'done');
  const next = { ...current, outcomes, hits: current.hits + 1, combo: current.combo + 1 };
  if (!current.outcomes.has(nearest)) return { judging: next, note: nearest };
  return { judging: { ...next, misses: current.misses - 1, ...mend(next, nearest) }, note: nearest };
}

/** The player lets go of a Note. Only an early release of a Hold matters. */
export function release(judging: Judging, note: Note, time: number): Judging {
  if (judging.outcomes.get(note) !== 'held') return judging;
  const kept = time >= note.time + note.duration - HOLD_GRACE;
  const outcomes = new Map(judging.outcomes).set(note, kept ? 'done' : 'dropped');
  return kept ? { ...judging, outcomes } : { ...judging, outcomes, combo: 0, broken: null };
}

/** Playing was interrupted (a pause, a hidden tab): Holds end without counting against the player. */
export function interrupt(judging: Judging): Judging {
  const outcomes = new Map(judging.outcomes);
  for (const [note, outcome] of outcomes) if (outcome === 'held') outcomes.set(note, 'done');
  return { ...judging, outcomes };
}
