import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyse, makeChart } from '../src/analysis';
import { CLICK_RATE, renderClicks } from '../src/clicks';
import { DEMO_RATE, demoTrack } from '../src/demo';
import { Player } from '../src/player';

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

describe('Player', () => {
  /** Records what would be heard: where in each buffer, and when on the clock, playback starts. */
  const starts: { duration: number; when: number; offset: number }[] = [];
  class Source {
    buffer!: { duration: number };
    connect() {}
    disconnect() {}
    stop() {}
    start(when: number, offset: number) {
      starts.push({ duration: this.buffer.duration, when, offset });
    }
  }
  class Context {
    static last: Context;
    currentTime = 10;
    state = 'running';
    destination = {};
    constructor() {
      Context.last = this;
    }
    createGain = () => ({ gain: { value: 1 }, connect() {} });
    createBufferSource = () => new Source();
    createBuffer = (_: number, length: number, rate: number) => ({ duration: length / rate, copyToChannel() {} });
    resume = async () => {};
  }

  const setUp = async () => {
    starts.length = 0;
    vi.stubGlobal('AudioContext', Context);
    const player = new Player(() => {});
    player.load({ duration: 60 } as AudioBuffer);
    await player.play();
    return player;
  };
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** Clock time at which the start of the Track would have sounded. */
  const anchors = () => starts.map((s) => s.when - s.offset);

  it('keeps music and clicks on one anchor through a new Chart, a pause and a seek', async () => {
    const player = await setUp();
    Context.last.currentTime += 7;
    player.setClicks('note', [1, 2]);
    expect(starts).toHaveLength(4);
    for (const anchor of anchors()) expect(anchor).toBeCloseTo(anchors()[0]);

    for (const act of [() => (player.pause(), player.play()), () => player.seek(40)]) {
      starts.length = 0;
      await act();
      await Promise.resolve();
      Context.last.currentTime += 1;
      player.setClicks('beat', [3]);
      expect(starts).toHaveLength(4);
      for (const anchor of anchors()) expect(anchor).toBeCloseTo(anchors()[0]);
    }
    expect(player.position()).toBeCloseTo(40.92);
  });

  it('places an event at the Track time that was heard when it happened, allowing for latency once', async () => {
    const player = await setUp();
    Object.assign(Context.last, { outputLatency: 0.2 });
    Context.last.currentTime += 5;
    vi.spyOn(performance, 'now').mockReturnValue(9000);
    // 5 s on the clock, less 0.08 s of lead-in and 0.2 s of latency.
    expect(player.heardPosition()).toBeCloseTo(4.72);
    expect(player.heardAt(8900)).toBeCloseTo(4.62);
    vi.restoreAllMocks();
  });

  it('stops, and does not start over, when sought to the end', async () => {
    const player = await setUp();
    starts.length = 0;
    player.seek(60);
    await Promise.resolve();
    expect(player.playing).toBe(false);
    expect(player.position()).toBe(60);
    expect(starts).toEqual([]);
  });
});
