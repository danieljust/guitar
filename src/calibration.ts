/** "Set timing": a steady click and a pulsing target to tap along to. */
import type { Player } from './player';
import { CALIBRATION_TAPS, CLICK_PERIOD, calibrate, eventMoment, tapError } from './timing';

const CLICKS = 30;
/** Two touches closer together than this count as one tap. */
const BOUNCE = 0.3;
const TAP_KEYS = ['KeyD', 'KeyF', 'KeyG', 'KeyJ', 'KeyK', 'Space', 'Enter'];

const signed = (ms: number) => `${ms > 0 ? '+' : ''}${ms} ms`;
export const lateness = (ms: number) => (ms ? `${Math.abs(ms)} ms ${ms > 0 ? 'late' : 'early'}` : 'on time');

export function createCalibration(panel: HTMLElement, player: Player, use: (offsetMs: number) => void) {
  const part = <T extends Element = HTMLElement>(selector: string) => panel.querySelector<T & HTMLElement>(selector)!;
  const pad = part('.pad');
  const text = part('p');
  const useButton = part<HTMLButtonElement>('.use');
  const againButton = part<HTMLButtonElement>('.again');
  let stopClicks: (() => void) | null = null;
  /** The run being listened to; a newer one, or closing, makes older ones give up. */
  let run = 0;
  let first = 0;
  let errors: number[] = [];
  let lastTap = 0;
  let result = 0;

  function silence() {
    run++;
    stopClicks?.();
    stopClicks = null;
    // Hidden but still taking its room, so that no button moves under a finger that is still tapping.
    pad.style.visibility = 'hidden';
  }

  function finish() {
    const found = calibrate(errors);
    silence();
    againButton.hidden = false;
    useButton.hidden = !found;
    if (found) {
      result = found.offset;
      text.textContent = `Your taps land ${lateness(found.offset)}. "Use it" sets the timing to ${signed(found.offset)}.`;
    } else {
      text.textContent =
        errors.length < CALIBRATION_TAPS
          ? 'Not enough taps. Tap once for every click.'
          : 'Those taps were too uneven to measure. Tap once for every click, in time with the sound.';
    }
    // Not a button: one Space or Enter too many must not choose anything.
    panel.focus();
  }

  async function start() {
    silence();
    const current = run;
    player.pause();
    errors = [];
    lastTap = -Infinity;
    panel.hidden = false;
    pad.style.visibility = '';
    useButton.hidden = againButton.hidden = true;
    text.textContent = `Tap with each click you hear. 0 of ${CALIBRATION_TAPS}`;
    pad.focus();
    const metronome = await player.metronome(CLICKS, CLICK_PERIOD);
    if (current !== run) return metronome.stop();
    first = metronome.first;
    stopClicks = metronome.stop;
    const draw = () => {
      if (current !== run) return;
      // The clicks as the browser takes them to sound; the offset set before plays no part.
      const now = player.speakerTime() - first;
      const since = now < 0 ? 1 : (now / CLICK_PERIOD) % 1;
      pad.style.setProperty('--pulse', String(Math.max(0, 1 - since * 4)));
      // The clicks have run out and the taps did not keep up.
      if (now > CLICKS * CLICK_PERIOD) return finish();
      requestAnimationFrame(draw);
    };
    draw();
  }

  function tap(timeStamp: number) {
    if (!stopClicks) return;
    const time = player.speakerTime(eventMoment(timeStamp, performance.now(), performance.timeOrigin));
    if (time < first - CLICK_PERIOD / 2 || time - lastTap < BOUNCE) return;
    lastTap = time;
    errors.push(tapError(time, first));
    text.textContent = `Tap with each click you hear. ${errors.length} of ${CALIBRATION_TAPS}`;
    if (errors.length >= CALIBRATION_TAPS) finish();
  }

  function close() {
    silence();
    panel.hidden = true;
  }

  pad.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    tap(event.timeStamp);
  });
  pad.addEventListener('contextmenu', (event) => event.preventDefault());
  window.addEventListener('keydown', (event) => {
    if (panel.hidden || !TAP_KEYS.includes(event.code)) return;
    if (event.target instanceof HTMLButtonElement && event.target !== pad) return;
    // Space must not scroll the page either, during a run or just after it.
    event.preventDefault();
    if (!event.repeat) tap(event.timeStamp);
  });
  document.addEventListener('visibilitychange', () => document.hidden && close());
  againButton.addEventListener('click', () => void start());
  useButton.addEventListener('click', () => {
    use(result);
    close();
  });
  part('.cancel').addEventListener('click', close);

  return { start, close };
}
