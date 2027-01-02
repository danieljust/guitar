/**
 * Run at build time only (see build.mjs): the real analysis and makeChart on the built-in tune,
 * cut to the section the demo loops, so that the phone does not have to analyse anything.
 */
import { analyse, makeChart } from '../../src/analysis';
import { DEMO_RATE, demoTrack } from '../../src/demo';

/** Bars 9 to 24 of "Five Lamps" at 108 BPM: verse, chorus and the bridge with its Holds. */
const BEAT = 60 / 108;
const FROM = 32 * BEAT;
const LENGTH = 64 * BEAT;

const analysis = analyse(demoTrack(), DEMO_RATE);
const inside = (time: number) => time >= FROM - 0.03 && time < FROM + LENGTH - 0.03;

export default {
  from: FROM,
  length: LENGTH,
  beats: analysis.beats.filter(inside).map((time) => time - FROM),
  notes: makeChart(analysis, 'normal')
    .filter((note) => inside(note.time))
    .map((note) => ({ ...note, time: note.time - FROM, duration: Math.min(note.duration, FROM + LENGTH - note.time - 0.1) })),
};
