/** The Player on simulated devices: what they report may be right, wrong, zero, missing or uneven. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Note } from '../src/analysis';
import { advance, press, startJudging } from '../src/judge';
import { Player } from '../src/player';
import { CALIBRATION_TAPS, CLICK_PERIOD, calibrate, tapError } from '../src/timing';

interface Device {
  /** Seconds from the audio clock to the speaker, as it really is. */
  real: number;
  output?: number;
  base?: number;
  /** The latency that getOutputTimestamp allows for; leave out for a browser without it. */
  stamp?: number;
  /** Seconds by which the reported times wobble. */
  jitter?: number;
}

/** Page time in milliseconds. */
let now = 0;
let seed = 1;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const wobble = (size: number) => (random() * 2 - 1) * size;

function install(device: Device) {
  const node = () => ({ gain: { value: 0 }, connect() {}, disconnect() {}, start() {}, stop() {}, buffer: null });
  class FakeContext {
    state = 'running';
    destination = {};
    baseLatency = device.base;
    outputLatency = device.output;
    // The audio clock moves in blocks of 10 ms, and is right on average.
    get currentTime() {
      return Math.floor(now / 10) / 100 + 0.005 + wobble(device.jitter ?? 0);
    }
    getOutputTimestamp =
      device.stamp === undefined
        ? undefined
        : () => ({ contextTime: now / 1000 - device.stamp! + wobble(device.jitter ?? 0), performanceTime: now });
    resume = async () => {};
    createGain = node;
    createBufferSource = node;
    createBuffer = () => ({ duration: 60, copyToChannel() {} });
  }
  vi.stubGlobal('AudioContext', FakeContext);
}

beforeEach(() => {
  now = 10000;
  seed = 1;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => vi.restoreAllMocks());

/** Lets this many milliseconds pass, drawing at 60 frames a second, and returns what was drawn. */
function pass(player: Player, ms: number) {
  const drawn: number[] = [];
  for (const until = now + ms; now < until; now += 1000 / 60) drawn.push(player.drawnPosition(now));
  return drawn;
}

async function start(device: Device) {
  install(device);
  const player = new Player(() => {});
  player.load({ duration: 60 } as AudioBuffer);
  await player.play();
  pass(player, 2000);
  return player;
}

/** The page time at which this Track time really comes out of the speaker. */
function audibleAt(player: Player, device: Device, track: number) {
  const { anchor } = player as unknown as { anchor: { at: number; offset: number } };
  return (anchor.at + track - anchor.offset + device.real) * 1000;
}

async function calibrateOn(device: Device) {
  install(device);
  const player = new Player(() => {});
  const { first } = await player.metronome(30, CLICK_PERIOD);
  const errors: number[] = [];
  for (let i = 0; i < CALIBRATION_TAPS; i++) {
    const tapped = (first + i * CLICK_PERIOD + device.real + wobble(0.025)) * 1000;
    while (now < tapped) {
      player.speakerTime();
      now += Math.min(1000 / 60, tapped - now);
    }
    errors.push(tapError(player.speakerTime(tapped), first));
  }
  return calibrate(errors)!.offset;
}

/** What the browser's own figures miss by, in milliseconds. */
const DELAYS = [-50, 0, 80, 150, 250];
const REPORTS: [string, (delay: number) => Device][] = [
  ['right', (d) => ({ real: 0.06 + d, output: 0.06, base: 0.01, stamp: 0.06 })],
  ['without getOutputTimestamp', (d) => ({ real: 0.06 + d, output: 0.06, base: 0.01 })],
  ['without outputLatency', (d) => ({ real: 0.06 + d, base: 0.01, stamp: 0.06 })],
  ['with outputLatency zero', (d) => ({ real: 0.06 + d, output: 0, base: 0.01, stamp: 0.06 })],
  ['with a stamp that leaves the delay out', (d) => ({ real: 0.06 + d, output: 0.06, base: 0.01, stamp: 0 })],
  ['with nothing at all', (d) => ({ real: 0.06 + d })],
  ['uneven', (d) => ({ real: 0.06 + d, output: 0.06, base: 0.01, stamp: 0.06, jitter: 0.02 })],
];

describe.each(REPORTS)('a device %s', (name, device) => {
  it.each(DELAYS)('%i ms out is calibrated, and then in time also after seek, pause and resume', async (delay) => {
    const simulated = device(delay / 1000);
    // With no figures at all, the delay the browser misses is the whole of it.
    const missed = name === 'with nothing at all' ? delay + 60 : delay;
    const offset = await calibrateOn(simulated);
    expect(Math.abs(offset - missed)).toBeLessThanOrEqual(15);

    const player = await start(simulated);
    player.setOffset(offset);
    const notes: Note[] = [];
    let judging = startJudging();
    const playNote = (note: Note) => {
      notes.push(note);
      const { time } = note;
      const audible = audibleAt(player, simulated, time);
      let crossed = 0;
      // The position for a frame shown at `now`, a millisecond at a time.
      while (now < audible - 20) now += Math.min(16, audible - 20 - now), player.drawnPosition(now);
      for (let shown = now; !crossed && shown < audible + 40; shown++) if (player.drawnPosition(shown) >= time) crossed = shown;
      expect(Math.abs(crossed - audible)).toBeLessThanOrEqual(15);
      now = audible;
      expect(Math.abs(player.heardAt(now) - time)).toBeLessThanOrEqual(0.015);
      const result = press(judging, notes, 0, player.heardAt(now));
      expect(result.note).toBe(note);
      judging = result.judging;
    };

    const ahead = (seconds: number) => ({ time: player.heardPosition() + seconds, string: 0, duration: 0 });
    playNote(ahead(1));
    player.seek(20);
    await Promise.resolve();
    pass(player, 1500);
    judging = startJudging(player.heardPosition());
    playNote(ahead(1));

    // Pause just before a Note, wait, and carry on.
    pass(player, 500);
    const note = ahead(0.05);
    player.pause();
    now += 3000;
    await player.play();
    judging = advance(judging, [...notes, note], player.heardPosition() - 0.05);
    playNote(note);
    expect(judging).toMatchObject({ hits: 2, misses: 0 });
  });
});

it('draws smoothly and never backwards from uneven audio times', async () => {
  for (const stamp of [0.08, undefined]) {
    const player = await start({ real: 0.08, output: 0.08, stamp, jitter: 0.03 });
    const drawn = pass(player, 5000);
    const steps = drawn.slice(1).map((position, i) => (position - drawn[i]) * 1000);
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...steps.map((step) => Math.abs(step - 1000 / 60)))).toBeLessThan(5);
  }
});

it('moves Notes and judging later for a positive offset', async () => {
  const player = await start({ real: 0.06, output: 0.06 });
  const before = player.heardPosition();
  player.setOffset(100);
  expect(before - player.heardPosition()).toBeCloseTo(0.1, 5);
  player.setOffset(999);
  expect(player.offset).toBe(400);
});

it('follows an output delay that changes while playing', async () => {
  const device = { real: 0.06, output: 0.06, base: 0.01 };
  const player = await start(device);
  (player.audio() as { outputLatency: number }).outputLatency = 0.26;
  const drawn = pass(player, 2000);
  expect(player.speakerTime()).toBeCloseTo(now / 1000 - 0.26, 1);
  // What is drawn waits for the sound rather than stepping back to it.
  expect(drawn.every((position, i) => i === 0 || position >= drawn[i - 1])).toBe(true);
});

it('stays at the start until the Track is heard there', async () => {
  install({ real: 0.06, output: 0.06 });
  const player = new Player(() => {});
  player.load({ duration: 60 } as AudioBuffer);
  await player.play();
  expect(player.heardPosition()).toBe(0);
});

it('does not pause beyond what was played when the audio clock has stopped', async () => {
  const player = await start({ real: 0.06, output: 0.06 });
  const context = player.audio() as unknown as object;
  const stopped = player.position();
  Object.defineProperty(context, 'currentTime', { value: (context as AudioContext).currentTime });
  // The interruption is only noticed later.
  now += 200;
  player.pause();
  expect(player.position()).toBeCloseTo(stopped, 1);
  expect(player.position()).toBeLessThanOrEqual(stopped + 0.011);
});
