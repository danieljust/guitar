/**
 * Lining taps up with sound. The timing offset is in milliseconds; positive means the player
 * hears and taps later than the browser expects, so Notes and judging move later.
 */
import type { Note } from './analysis';

export const OFFSET_LIMIT = 400;
const KEY = 'fivestring.timingOffset';

export const clampOffset = (ms: number) => (Number.isFinite(ms) ? Math.round(Math.max(-OFFSET_LIMIT, Math.min(OFFSET_LIMIT, ms))) : 0);

export function loadOffset(): number {
  try {
    return clampOffset(Number(localStorage.getItem(KEY) ?? 0));
  } catch {
    return 0; // Storage is blocked or missing.
  }
}

export function saveOffset(ms: number) {
  try {
    if (ms) localStorage.setItem(KEY, String(ms));
    else localStorage.removeItem(KEY);
  } catch {
    // The offset then lasts until the page is closed.
  }
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Median distance from the median: how unsteady the values are, unmoved by a few wild ones. */
export function spread(values: number[]): number {
  const centre = median(values);
  return median(values.map((value) => Math.abs(value - centre)));
}

/** The share of values no further than `reach` from the median. */
const near = (values: number[], reach: number) => {
  const centre = median(values);
  return values.filter((value) => Math.abs(value - centre) <= reach).length / values.length;
};

/** When an event happened, on the clock of `performance.now()`, in milliseconds. */
export function eventMoment(timeStamp: number, now: number, timeOrigin: number): number {
  // Some browsers count event times from 1970.
  const moment = timeStamp > 1e11 ? timeStamp - timeOrigin : timeStamp;
  // Any other clock cannot be translated, so the press counts from when it is handled.
  return moment > now - 5000 && moment < now + 50 ? Math.min(moment, now) : now;
}

// Measuring from play.

/** A press further than this from every Note on its String says nothing about timing. Seconds. */
const MEASURE_WINDOW = 0.3;
/** Any other Note on the String this close, before the offset, could be the one that was meant. */
const ALIAS_WINDOW = OFFSET_LIMIT / 1000 + 0.05;
const RECENT = 40;
const MIN_PRESSES = 20;
const STEADY_REACH = 0.06;
const STEADY_SHARE = 0.8;
/** At most this share of recent presses may be without a Note of their own, or it is mashing. */
const MAX_STRAYS = 0.25;
/** Smaller than this is not worth mentioning. */
const WORTH_FIXING_MS = 35;
/**
 * The median must also be this many standard errors from zero. It is high because the question is asked
 * again at every press, and an unsteady player who is centred must almost never be told otherwise.
 */
const STANDARD_ERRORS = 6;

export interface Press {
  /** The Note it was measured against; null for a press with no Note of its own. */
  note: Note | null;
  /** Seconds after the Note, before any timing offset. */
  error: number;
}

/** Adds a press on a String at this judged Track time, keeping the most recent ones. */
export function measure(presses: Press[], notes: Note[], string: number, time: number, offsetMs: number): Press[] {
  const own = notes.filter((note) => note.string === string);
  const close = own.filter((note) => Math.abs(note.time - time) <= MEASURE_WINDOW);
  // Two Notes in reach: a late tap on one looks like an early tap on the next, even by the most
  // the offset can be, so neither counts.
  const meant = own.filter((note) => close.includes(note) || Math.abs(time + offsetMs / 1000 - note.time) <= ALIAS_WINDOW);
  if (close.length && meant.length > 1) return presses;
  const note = close[0];
  const fresh = note && !presses.some((press) => press.note === note);
  const press = fresh ? { note, error: time - note.time + offsetMs / 1000 } : { note: null, error: 0 };
  return [...presses, press].slice(-RECENT);
}

const errorsOf = (presses: Press[]) => presses.filter((press) => press.note).map((press) => press.error);

/** Median and spread of recent presses as they are judged now, in milliseconds. Positive is late. */
export function summarise(presses: Press[], offsetMs: number) {
  const errors = errorsOf(presses);
  if (!errors.length) return null;
  return { count: errors.length, median: Math.round(median(errors) * 1000 - offsetMs), spread: Math.round(spread(errors) * 1000) };
}

/** What "Fix timing" would do, or null where there are too few or too scattered presses to tell. */
export function suggestion(presses: Press[], offsetMs: number): { late: number; offset: number } | null {
  const errors = errorsOf(presses);
  if (errors.length < MIN_PRESSES || presses.length - errors.length > presses.length * MAX_STRAYS) return null;
  if (near(errors, STEADY_REACH) < STEADY_SHARE) return null;
  const late = Math.round(median(errors) * 1000 - offsetMs);
  // The standard error of a median, with the deviation estimated from the spread.
  const uncertainty = (1.25 * 1.48 * spread(errors) * 1000) / Math.sqrt(errors.length);
  if (Math.abs(late) < Math.max(WORTH_FIXING_MS, STANDARD_ERRORS * uncertainty)) return null;
  const offset = clampOffset(median(errors) * 1000);
  return offset !== offsetMs ? { late, offset } : null;
}

// Tap-along calibration.

export const CLICK_PERIOD = 0.9;
export const CALIBRATION_TAPS = 16;
const SKIPPED_TAPS = 4;
const MAX_SPREAD = 0.05;
const RUN_REACH = 0.1;

/** How long after its nearest click a tap came, in seconds. `first` is when the first click sounds. */
export function tapError(time: number, first: number): number {
  const since = time - first;
  return since - Math.round(since / CLICK_PERIOD) * CLICK_PERIOD;
}

/** The offset that a whole run of taps asks for, or null if they were too unsteady. */
export function calibrate(errors: number[]): { offset: number; spread: number } | null {
  const counted = errors.slice(SKIPPED_TAPS);
  if (errors.length < CALIBRATION_TAPS || spread(counted) > MAX_SPREAD || near(counted, RUN_REACH) < STEADY_SHARE) return null;
  return { offset: clampOffset(median(counted) * 1000), spread: Math.round(spread(counted) * 1000) };
}
