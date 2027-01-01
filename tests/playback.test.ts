import { expect, it } from 'vitest';
import { analyse, makeChart } from '../src/analysis';
import { CLICK_RATE, renderClicks } from '../src/clicks';
import { DEMO_RATE, demoTrack } from '../src/demo';

it('starts each click on its time, without drift', () => {
  const data = renderClicks([0.5, 100.25, 239], 240, 2000, 0.5);
  for (const time of [0.5, 100.25, 239]) {
    const at = Math.round(time * CLICK_RATE);
    expect(data[at - 1]).toBe(0);
    expect(data[at]).toBeCloseTo(0.5);
  }
});

it('charts the demo Track with a trusted Beat and some Holds', () => {
  const analysis = analyse(demoTrack(), DEMO_RATE);
  expect(analysis.tempo).toBeCloseTo(108, 0);
  expect(analysis.beatConfidence).toBeGreaterThan(0.3);
  const chart = makeChart(analysis, 'normal');
  expect(chart.length / analysis.duration).toBeGreaterThan(1.3);
  expect(chart.some((n) => n.duration)).toBe(true);
});
