/** A main-thread stall must not lose a press made on time. */
import { beforeEach, expect, it, vi } from 'vitest';
import type { Note } from '../src/analysis';
import type { Highway } from '../src/highway';
import { createPlay } from '../src/play';
import type { Player } from '../src/player';

let now = 0;

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});

it('still hits a Note pressed on time when a stall delays the press by 250 ms', () => {
  const element = () => ({ textContent: '', animate() {} });
  const parts = { b: element(), span: element() };
  const score = { hidden: false, querySelector: (name: 'b' | 'span') => parts[name] } as unknown as HTMLElement;
  const highway = { strike() {}, tap() {}, still() {}, reducedMotion: () => true, stringAt: () => 0 } as unknown as Highway;
  const player = { playing: true, offset: 0, heardAt: (moment: number) => moment / 1000, heardPosition: () => now / 1000 };
  // Notes at the edge of the window too: pressed 110 ms after.
  const notes: Note[] = [{ time: 5, string: 0, duration: 0 }, { time: 7, string: 0, duration: 0 }];
  const play = createPlay(new EventTarget() as HTMLCanvasElement, score, highway, player as unknown as Player, () => notes, () => {});
  play.setOn(true, 0);
  const frame = (at: number) => play.update((now = at) / 1000);
  const key = (type: string, at: number) => {
    const event = Object.assign(new Event(type), { code: 'KeyD' });
    Object.defineProperty(event, 'timeStamp', { value: at });
    window.dispatchEvent(event);
  };

  for (const [pressed, time] of [[5000, 5000], [7110, 7000]]) {
    frame(time - 40);
    // The stall: the next frame comes 250 ms after the press was made, ahead of it.
    frame(pressed + 250);
    key('keydown', pressed);
    key('keyup', pressed + 20);
    frame(pressed + 266);
  }
  expect(parts.span.textContent).toBe('Hit 2 · Missed 0');
});
