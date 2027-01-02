import type { Note } from './analysis';
import type { Outcome } from './judge';
import { STRING_COLOURS } from './strings';

const LOOKAHEAD = 1.8;
const CREAM = '#fbeccb';
/** Room below the Strike line, for thumbs. */
export const BELOW = 48;
/** Presses this far above the Strike line, and anywhere below it, count. */
const REACH = 110;
const NOTE_HEIGHT = 22;
const TARGET_SCALE = 1.3;
/** Milliseconds each part of the Hit effect lasts. */
const FLASH = 220;
const BURST = 260;
const RING = 360;
const RINGING = 500;
/** A passed Note has faded away after this many seconds. */
const FADE = 0.3;

export interface View {
  outcomes: ReadonlyMap<Note, Outcome>;
  pressed: boolean[];
  /** Strings with a Hold being kept down. */
  held: boolean[];
  multiplier: number;
}

/** One design's drawing of the five Strings. Playing, judging and timing do not know which it is. */
export interface Highway {
  reducedMotion(): boolean;
  /** The String a press at this place in the window belongs to, or -1 if it is too far up. */
  stringAt(clientX: number, clientY: number): number;
  /** A Hit on this String. */
  strike(string: number): void;
  /** Any press on this String, so that even the shortest one shows. */
  tap(string: number): void;
  /** Ends the effect of a Hit at once. */
  still(string: number): void;
  draw(now: number, notes: Note[], beats: number[], view: View): void;
}

/** Index of the first item at or after `time`, in a list sorted by time. */
export function firstAt<T>(list: readonly T[], time: number, of: (item: T) => number): number {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (of(list[middle]) < time) low = middle + 1;
    else high = middle;
  }
  return low;
}

const longest = new WeakMap<readonly Note[], number>();

/** The Notes that sound at some time between `from` and `to`, without looking at the rest of a long Chart. */
export function notesBetween(notes: readonly Note[], from: number, to: number): Note[] {
  let reach = longest.get(notes);
  if (reach === undefined) longest.set(notes, (reach = notes.reduce((most, note) => Math.max(most, note.duration), 0)));
  const found: Note[] = [];
  for (let i = firstAt(notes, from - reach, (note) => note.time); i < notes.length && notes[i].time <= to; i++)
    if (notes[i].time + notes[i].duration >= from) found.push(notes[i]);
  return found;
}

/** The same in both designs, so that switching moves nothing under the thumbs. */
export function stringUnder(surface: Element, clientX: number, clientY: number): number {
  const box = surface.getBoundingClientRect();
  if (clientY - box.top < box.height - BELOW - REACH) return -1;
  return Math.max(0, Math.min(4, Math.floor((clientX - box.left) / (box.width / 5))));
}

const left = (age: number, length: number) => Math.max(0, 1 - age / length);

/** Classic: flat Strings with Notes falling to the Strike line, and what a Hit does to them. */
export function createClassic(surface: HTMLElement): Highway & { destroy(): void } {
  const canvas = surface.appendChild(document.createElement('canvas'));
  const context = canvas.getContext('2d')!;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  /** When each String was last hit and last pressed, on the page's clock. */
  const struck = [-1e9, -1e9, -1e9, -1e9, -1e9];
  const tapped = [-1e9, -1e9, -1e9, -1e9, -1e9];
  let width = 0;
  let height = 0;
  let strike = 0;
  let column = 0;
  let noteWidth = 0;
  let beam: CanvasGradient;
  /** How far each String is bent in the frame being drawn. */
  const bend = [0, 0, 0, 0, 0];
  const resize = () => {
    const ratio = window.devicePixelRatio || 1;
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    strike = height - BELOW;
    column = width / 5;
    noteWidth = Math.min(column * 0.68, 60);
    beam = context.createLinearGradient(0, strike - 180, 0, strike);
    beam.addColorStop(0, 'rgba(255, 250, 235, 0)');
    beam.addColorStop(1, 'rgba(255, 250, 235, 0.55)');
  };
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  const x = (string: number) => (string + 0.5) * column;

  /** A pill centred on a String. */
  const pill = (centre: number, middle: number, w: number, h: number) => {
    context.beginPath();
    context.roundRect(centre - w / 2, middle - h / 2, w, h, h / 2);
  };

  /** One String, or the part of it between two heights, bent into a standing wave of this size. */
  const line = (string: number, size: number, from = 0, to = height) => {
    const wave = (py: number) => x(string) + (size && size * Math.sin((3 * Math.PI * py) / height));
    context.beginPath();
    context.moveTo(wave(from), from);
    if (size) for (let py = from + 6; py < to; py += 6) context.lineTo(wave(py), py);
    context.lineTo(wave(to), to);
    context.stroke();
  };

  function strings(clock: number, view: View) {
    for (let string = 0; string < 5; string++) {
      const age = clock - struck[string];
      let size = 0;
      let phase = 0;
      if (!reduced.matches) {
        if (age < RINGING) {
          size = 12 * Math.exp(-age / 180) * left(age, RINGING);
          phase = age;
        }
        if (view.held[string] && size < 5) {
          size = 5;
          phase = clock;
        }
      }
      const lit = Math.max(left(age, RINGING), view.held[string] ? 0.7 : 0);
      context.strokeStyle = STRING_COLOURS[string];
      if (size) {
        // Both extremes, faintly: what the eye sees of a fast String.
        context.globalAlpha = 0.25;
        context.lineWidth = 2;
        line(string, size);
        line(string, -size);
      }
      context.globalAlpha = 0.55 + 0.45 * lit;
      context.lineWidth = 2 + 2 * lit;
      bend[string] = size * Math.cos(phase * 0.09);
      line(string, bend[string]);
    }
    context.globalAlpha = 1;
  }

  function targets(clock: number, view: View) {
    const w = noteWidth * TARGET_SCALE;
    const h = NOTE_HEIGHT * TARGET_SCALE;
    for (let string = 0; string < 5; string++) {
      const centre = x(string);
      // Full for the first moments, then fading.
      const flash = Math.min(1, 1.5 * left(clock - struck[string], FLASH));
      // Dark inside, so that the String and the line do not run through it.
      context.fillStyle = 'rgb(44, 9, 21)';
      pill(centre, strike, w, h);
      context.fill();
      const press = view.pressed[string] ? 1 : left(clock - tapped[string], 120);
      if (view.held[string]) {
        context.fillStyle = STRING_COLOURS[string];
        context.fill();
      } else if (press) {
        context.fillStyle = STRING_COLOURS[string];
        context.globalAlpha = 0.45 * press;
        context.fill();
      }
      if (flash) {
        context.fillStyle = beam;
        context.globalAlpha = flash;
        context.fillRect(centre - column / 2, strike - 180, column, 180);
        context.fillStyle = '#fff';
        pill(centre, strike, w, h);
        context.fill();
      }
      context.globalAlpha = view.held[string] || flash ? 1 : 0.85;
      context.strokeStyle = view.held[string] ? '#fff' : STRING_COLOURS[string];
      context.lineWidth = 2;
      // Inset by half the line, so that the target measures exactly w by h.
      pill(centre, strike, w - 2, h - 2);
      context.stroke();
      context.globalAlpha = 1;
    }
  }

  /** The burst and the expanding ring, above everything else. */
  function effects(clock: number) {
    if (reduced.matches) return;
    for (let string = 0; string < 5; string++) {
      const age = clock - struck[string];
      if (age >= RING) continue;
      const centre = x(string);
      const ring = left(age, RING);
      const grow = 1 - ring * ring;
      context.strokeStyle = STRING_COLOURS[string];
      context.globalAlpha = ring;
      context.lineWidth = 1 + 5 * ring;
      pill(centre, strike, noteWidth * TARGET_SCALE + 50 * grow, NOTE_HEIGHT * TARGET_SCALE + 50 * grow);
      context.stroke();
      if (age >= BURST) continue;
      // Sparks fly from where the Note was, mostly upwards.
      const burst = left(age, BURST);
      const far = 30 + 65 * (1 - burst * burst);
      context.globalAlpha = Math.min(1, 2 * burst);
      for (let spark = 0; spark < 9; spark++) {
        const angle = Math.PI * (0.9 + (spark * 1.2) / 8);
        const size = (spark % 2 ? 8 : 13) * (0.4 + 0.6 * burst);
        context.fillStyle = spark % 2 ? STRING_COLOURS[string] : '#fff';
        context.fillRect(centre + Math.cos(angle) * far - size / 2, strike + Math.sin(angle) * far - size / 2, size, size);
      }
    }
    context.globalAlpha = 1;
  }

  function fallingNotes(now: number, notes: Note[], view: View) {
    const y = (time: number) => strike - ((time - now) / LOOKAHEAD) * strike;
    for (const note of notesBetween(notes, now - FADE, now + LOOKAHEAD)) {
      const end = note.time + note.duration;
      const outcome = view.outcomes.get(note);
      if (outcome === 'done') continue;
      const centre = x(note.string);
      const colour = STRING_COLOURS[note.string];
      const passed = Math.max(0, now - end);
      const faded = outcome === 'missed' || outcome === 'dropped' ? 0.35 : 1;
      context.globalAlpha = faded * left(passed, FADE);
      if (note.duration) {
        // A Hold that was hit shortens into its target.
        const hit = outcome === 'held' || outcome === 'dropped';
        const bottom = hit ? strike : y(note.time);
        if (outcome === 'held') {
          // Shakes along with its String.
          context.strokeStyle = colour;
          context.lineWidth = noteWidth * 0.3;
          if (bottom > y(end)) line(note.string, bend[note.string], Math.max(0, y(end)), bottom);
          continue;
        }
        context.fillStyle = colour;
        context.globalAlpha *= 0.75;
        context.fillRect(centre - noteWidth * 0.18, y(end), noteWidth * 0.36, Math.max(0, bottom - y(end)));
        if (hit) continue;
        context.globalAlpha = faded * left(passed, FADE);
      }
      context.fillStyle = colour;
      pill(centre, y(note.time), noteWidth, NOTE_HEIGHT);
      context.fill();
      // A dark edge against the String and the background; a dark bar marks a Hold.
      context.strokeStyle = '#000';
      context.lineWidth = 2;
      context.stroke();
      if (note.duration) {
        context.fillStyle = '#11131f';
        pill(centre, y(note.time), noteWidth * 0.45, NOTE_HEIGHT * 0.26);
        context.fill();
      }
    }
    context.globalAlpha = 1;
  }

  return {
    reducedMotion: () => reduced.matches,
    stringAt: (clientX, clientY) => stringUnder(surface, clientX, clientY),
    strike(string: number) {
      struck[string] = performance.now();
    },
    tap(string: number) {
      tapped[string] = performance.now();
    },
    still(string: number) {
      struck[string] = -1e9;
    },
    draw(now: number, notes: Note[], beats: number[], view: View) {
      const clock = performance.now();
      context.clearRect(0, 0, width, height);
      context.fillStyle = 'rgba(251, 236, 203, 0.12)';
      for (let i = firstAt(beats, now, Number); i < beats.length && beats[i] < now + LOOKAHEAD; i++)
        context.fillRect(0, strike - ((beats[i] - now) / LOOKAHEAD) * strike, width, 1);
      strings(clock, view);
      context.fillStyle = CREAM;
      context.fillRect(0, strike - 1.5, width, 3);
      targets(clock, view);
      fallingNotes(now, notes, view);
      effects(clock);
    },
    destroy() {
      observer.disconnect();
      canvas.remove();
    },
  };
}
