import type { Note } from './analysis';

const LOOKAHEAD = 1.8;
const CREAM = '#fbeccb';
const TURQUOISE = '#3fd8cb';

/** Draws the five Strings with Notes falling to the Strike line. */
export function createHighway(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d')!;
  let width = 0;
  let height = 0;
  const resize = () => {
    const ratio = window.devicePixelRatio || 1;
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
  };
  new ResizeObserver(resize).observe(canvas);
  resize();

  return (now: number, notes: Note[], beats: number[], playing: boolean) => {
    context.clearRect(0, 0, width, height);
    const strike = height - 28;
    const column = width / 5;
    const y = (time: number) => strike - ((time - now) / LOOKAHEAD) * strike;
    const x = (string: number) => (string + 0.5) * column;

    context.fillStyle = 'rgba(251, 236, 203, 0.12)';
    for (const beat of beats) if (beat >= now && beat < now + LOOKAHEAD) context.fillRect(0, y(beat), width, 1);

    // How recently each String was struck.
    const ringing = [0, 0, 0, 0, 0];
    for (const note of notes) {
      const since = now - note.time - note.duration;
      if (playing && now >= note.time && since < 0.25) ringing[note.string] = Math.max(ringing[note.string], 1 - Math.max(0, since) / 0.25);
    }

    context.lineWidth = 2;
    for (let string = 0; string < 5; string++) {
      context.strokeStyle = `rgba(251, 236, 203, ${0.3 + 0.6 * ringing[string]})`;
      context.beginPath();
      for (let py = 0; py <= height; py += 8) {
        const wave = Math.sin(py / 14 + now * 90) * Math.sin((Math.PI * py) / height) * 4 * ringing[string];
        context.lineTo(x(string) + wave, py);
      }
      context.stroke();
    }

    context.fillStyle = CREAM;
    context.fillRect(0, strike - 1.5, width, 3);
    const radius = Math.min(column * 0.34, 30);
    for (let string = 0; string < 5; string++) {
      context.strokeStyle = CREAM;
      context.globalAlpha = 0.5 + 0.5 * ringing[string];
      context.beginPath();
      context.roundRect(x(string) - radius - 3, strike - 13, 2 * radius + 6, 26, 13);
      context.stroke();
    }
    context.globalAlpha = 1;

    for (const note of notes) {
      const end = note.time + note.duration;
      if (end < now - 0.08 || note.time > now + LOOKAHEAD) continue;
      const centre = x(note.string);
      if (note.duration) {
        const bottom = Math.min(y(note.time), strike);
        context.fillStyle = TURQUOISE;
        context.globalAlpha = 0.75;
        context.fillRect(centre - radius * 0.35, y(end), radius * 0.7, Math.max(0, bottom - y(end)));
        context.globalAlpha = 1;
      }
      context.fillStyle = note.duration ? TURQUOISE : CREAM;
      context.beginPath();
      // A held head waits on the Strike line until the Hold ends.
      const head = note.duration && now > note.time && now < end ? strike : y(note.time);
      context.roundRect(centre - radius, head - 9, 2 * radius, 18, 9);
      context.fill();
    }
  };
}
