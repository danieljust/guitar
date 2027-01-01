/** Playing along: turns touches and keys into judged presses, and shows the count. */
import type { Note } from './analysis';
import type { Highway } from './highway';
import { advance, interrupt, press, release, startJudging } from './judge';
import type { Player } from './player';
import { eventMoment, measure, type Press } from './timing';

const KEYS = ['KeyD', 'KeyF', 'KeyG', 'KeyJ', 'KeyK'];
const VIBRATION_MS = 25;
/** Misses are also counted a little late, for presses that arrive just behind their frame. */
const QUEUE_SLACK = 0.05;

function vibrate() {
  try {
    navigator.vibrate?.(VIBRATION_MS);
  } catch {
    // Blocked, for instance in a frame. The Hit is still shown.
  }
}

export function createPlay(canvas: HTMLCanvasElement, score: HTMLElement, highway: Highway, player: Player, chart: () => Note[], measured: () => void) {
  let judging = startJudging();
  let on = false;
  /** Recent presses, for the timing suggestion. */
  let presses: Press[] = [];
  /** The Track time of the last frame. */
  let lastFrame = Infinity;
  /** What is down now: a pointer id or a key code, with its String and the Note it hit. */
  const down = new Map<number | string, { string: number; note: Note | null }>();
  const pressed = [false, false, false, false, false];
  const held = [false, false, false, false, false];
  const combo = score.querySelector<HTMLElement>('b')!;
  const counts = score.querySelector<HTMLElement>('span')!;

  function show() {
    combo.textContent = String(judging.combo);
    counts.textContent = `Hit ${judging.hits} · Missed ${judging.misses}`;
  }

  /** The judged Track time of an event. */
  const heard = (timeStamp: number) => player.heardAt(eventMoment(timeStamp, performance.now(), performance.timeOrigin));

  function start(source: number | string, string: number, timeStamp: number) {
    if (down.has(source)) return;
    let note: Note | null = null;
    // Paused or watching, a press only shows on the target.
    if (on && player.playing) {
      const time = heard(timeStamp);
      presses = measure(presses, chart(), string, time, player.offset);
      measured();
      ({ judging, note } = press(judging, chart(), string, time));
      if (note) {
        highway.strike(string);
        vibrate();
        if (!highway.reducedMotion()) combo.animate([{ transform: 'scale(1.5)' }, { transform: 'none' }], 160);
      }
      show();
    }
    highway.tap(string);
    down.set(source, { string, note });
  }

  function end(source: number | string, timeStamp: number) {
    const entry = down.get(source);
    if (!entry) return;
    down.delete(source);
    if (!entry.note) return;
    const before = judging;
    judging = release(judging, entry.note, heard(timeStamp));
    if (judging === before) return;
    if (judging.outcomes.get(entry.note) === 'dropped') highway.still(entry.string);
    show();
  }

  /** Lets go of everything, without counting it against the player. */
  function drop() {
    down.clear();
    judging = interrupt(judging);
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button) return;
    const string = highway.stringAt(event.clientX, event.clientY);
    if (string < 0) return;
    event.preventDefault();
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // The pointer is already gone.
    }
    start(event.pointerId, string, event.timeStamp);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    canvas.addEventListener(type, (event) => end(event.pointerId, event.timeStamp));
  // A long press must not open a menu.
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  window.addEventListener('keydown', (event) => {
    const string = KEYS.indexOf(event.code);
    if (string < 0 || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    start(event.code, string, event.timeStamp);
  });
  window.addEventListener('keyup', (event) => end(event.code, event.timeStamp));
  window.addEventListener('blur', drop);
  show();

  /** Starts the timing measurement afresh, as after a change of offset. */
  function forget() {
    presses = [];
    measured();
  }

  return {
    drop,
    forget,
    presses: () => presses,
    /** Starts counting afresh from this Track time, as after a seek or with a new Chart. */
    restart(from: number) {
      down.clear();
      judging = startJudging(from);
      forget();
      show();
    },
    setOn(value: boolean, from: number) {
      on = value;
      score.hidden = !value;
      this.restart(from);
    },
    /** Call once a frame, with the Track time heard now; returns what the highway needs to draw. */
    update(now: number) {
      if (on && player.playing) {
        const before = judging;
        // Only up to the last frame: after a stall, presses made in time may still be queued
        // behind this one, and they have all been handled by the next.
        judging = advance(judging, chart(), Math.min(now, lastFrame) - QUEUE_SLACK);
        if (judging !== before) show();
      }
      lastFrame = player.playing ? now : Infinity;
      pressed.fill(false);
      held.fill(false);
      for (const { string, note } of down.values()) {
        pressed[string] = true;
        if (note && judging.outcomes.get(note) === 'held') held[string] = true;
      }
      return { outcomes: judging.outcomes, pressed, held };
    },
    /** The Track has ended: everything left over is settled. */
    finish(duration: number) {
      if (!on) return;
      judging = advance(judging, chart(), duration + 1);
      drop();
      show();
    },
  };
}
