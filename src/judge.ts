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
}

export const startJudging = (from = 0): Judging => ({ from, outcomes: new Map(), hits: 0, misses: 0, combo: 0 });

/** Moves on to `now`: Notes whose window has passed are missed, and Holds that reached their end are done. */
export function advance(judging: Judging, notes: Note[], now: number): Judging {
  let { misses, combo } = judging;
  let outcomes: Map<Note, Outcome> | null = null;
  const set = (note: Note, outcome: Outcome) => (outcomes ??= new Map(judging.outcomes)).set(note, outcome);
  for (const note of notes) {
    if (note.time < judging.from) continue;
    const outcome = judging.outcomes.get(note);
    if (outcome === 'held' && now >= note.time + note.duration) set(note, 'done');
    else if (!outcome && now > note.time + HIT_WINDOW) {
      set(note, 'missed');
      misses++;
      combo = 0;
    }
  }
  return outcomes ? { ...judging, outcomes, misses, combo } : judging;
}

/** A press on a String hits the nearest Note in the window. Without one it is a stray tap, and `note` is null. */
export function press(judging: Judging, notes: Note[], string: number, time: number): { judging: Judging; note: Note | null } {
  const current = advance(judging, notes, time);
  let nearest: Note | null = null;
  for (const note of notes) {
    if (note.string !== string || note.time < current.from || current.outcomes.has(note)) continue;
    const distance = Math.abs(note.time - time);
    // The tolerance keeps a press exactly on the edge of the window inside it.
    if (distance <= HIT_WINDOW + 1e-9 && (!nearest || distance < Math.abs(nearest.time - time))) nearest = note;
  }
  if (!nearest) return { judging: { ...current, combo: 0 }, note: null };
  const outcomes = new Map(current.outcomes).set(nearest, nearest.duration ? 'held' : 'done');
  return { judging: { ...current, outcomes, hits: current.hits + 1, combo: current.combo + 1 }, note: nearest };
}

/** The player lets go of a Note. Only an early release of a Hold matters. */
export function release(judging: Judging, note: Note, time: number): Judging {
  if (judging.outcomes.get(note) !== 'held') return judging;
  const kept = time >= note.time + note.duration - HOLD_GRACE;
  const outcomes = new Map(judging.outcomes).set(note, kept ? 'done' : 'dropped');
  return { ...judging, outcomes, combo: kept ? judging.combo : 0 };
}

/** Playing was interrupted (a pause, a hidden tab): Holds end without counting against the player. */
export function interrupt(judging: Judging): Judging {
  const outcomes = new Map(judging.outcomes);
  for (const [note, outcome] of outcomes) if (outcome === 'held') outcomes.set(note, 'done');
  return { ...judging, outcomes };
}
