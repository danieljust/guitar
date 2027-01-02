import { describe, expect, it } from 'vitest';
import type { Note } from '../src/analysis';
import { heatOf, paletteFor } from '../src/heat';
import { notesBetween } from '../src/highway';

describe('notesBetween', () => {
  // Eight minutes of Taps with a long Hold among them.
  const notes: Note[] = Array.from({ length: 3600 }, (_, i) => ({ time: i * 0.133, string: i % 5, duration: i === 100 ? 20 : 0 }));

  it('gives what a look at every Note would give', () => {
    for (const from of [-5, 0, 13.3, 30, 200.05, 478, 600])
      expect(notesBetween(notes, from, from + 2.2)).toEqual(notes.filter((n) => n.time + n.duration >= from && n.time <= from + 2.2));
  });

  it('copes with an empty Chart', () => expect(notesBetween([], 0, 2)).toEqual([]));
});

describe('palette from heat', () => {
  const track = (tempo: number, loudness: number, perSecond: number) => paletteFor(heatOf({ tempo, loudness, duration: 10, onsets: new Array(perSecond * 10) }));

  it('goes from blue through violet to red', () => {
    expect([track(70, -24, 1), track(120, -16, 4), track(170, -9, 7)]).toEqual(['blue', 'violet', 'red']);
  });
});
