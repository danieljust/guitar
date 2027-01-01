import { CLICK_RATE, renderClicks } from './clicks';
import { createClock } from './clock';
import { clampOffset } from './timing';

export type ClickKind = 'note' | 'beat';

const CLICK_SOUND: Record<ClickKind, { hz: number; gain: number }> = {
  note: { hz: 2100, gain: 0.5 },
  beat: { hz: 850, gain: 0.6 },
};

/** Closer to the end than this counts as at the end. */
const END = 0.05;

interface Layer {
  buffer: AudioBuffer | null;
  gain: GainNode;
  source: AudioBufferSourceNode | null;
}

/**
 * Plays the Track and its click layers from one shared anchor on the audio clock,
 * so that clicks, music and the visual position cannot drift apart.
 */
export class Player {
  private context: AudioContext | null = null;
  private layers!: Record<'music' | ClickKind, Layer>;
  private track: AudioBuffer | null = null;
  private clickTimes: Record<ClickKind, number[]> = { note: [], beat: [] };
  private enabled: Record<ClickKind, boolean> = { note: true, beat: false };
  private volume = 0.8;
  /** Track time `offset` sounds at context time `at`. */
  private anchor = { at: 0, offset: 0 };
  private paused = 0;
  private clock = createClock();
  /** The last position given for drawing, which never goes back while playing. */
  private drawn = -Infinity;
  /** The timing offset in milliseconds; see timing.ts. */
  offset = 0;
  playing = false;

  constructor(private onStop: () => void) {}

  /** Must first be called from a tap or click, or the browser keeps the audio muted. */
  audio(): AudioContext {
    if (this.context) return this.context;
    // Without this, the mute switch on an iPhone silences Web Audio.
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'playback';
    const context = (this.context = new AudioContext());
    const layer = (volume: number): Layer => {
      const gain = context.createGain();
      gain.gain.value = volume;
      gain.connect(context.destination);
      return { buffer: null, gain, source: null };
    };
    this.layers = { music: layer(this.volume), note: layer(+this.enabled.note), beat: layer(+this.enabled.beat) };
    context.onstatechange = () => {
      if (context.state !== 'running' && this.playing) this.pause();
    };
    return context;
  }

  get duration() {
    return this.track?.duration ?? 0;
  }

  load(track: AudioBuffer) {
    this.pause();
    this.track = track;
    this.paused = 0;
    this.clickTimes = { note: [], beat: [] };
    if (this.context) for (const name of ['note', 'beat'] as const) this.layers[name].buffer = null;
  }

  setClicks(kind: ClickKind, times: number[]) {
    this.clickTimes[kind] = times;
    if (!this.context) return;
    this.renderLayer(kind);
    if (this.playing) this.start(kind);
  }

  setClicksEnabled(kind: ClickKind, on: boolean) {
    this.enabled[kind] = on;
    if (this.context) this.layers[kind].gain.gain.value = +on;
  }

  setVolume(volume: number) {
    this.volume = volume;
    if (this.context) this.layers.music.gain.gain.value = volume;
  }

  async play() {
    if (!this.track || this.playing) return;
    const context = this.audio();
    await context.resume();
    if (this.playing) return;
    this.layers.music.buffer = this.track;
    this.renderLayer('note');
    this.renderLayer('beat');
    if (this.paused >= this.duration - END) this.paused = 0;
    this.anchor = { at: context.currentTime + 0.08, offset: this.paused };
    this.clock.reset();
    this.drawn = -Infinity;
    this.playing = true;
    for (const name of ['music', 'note', 'beat'] as const) this.start(name);
  }

  pause() {
    if (!this.playing) return;
    // Where the player has heard up to, not where the audio clock is, so that
    // nothing still on its way to the speaker is skipped on resume.
    this.paused = Math.min(this.trackAt(performance.now()), this.position());
    this.playing = false;
    for (const layer of Object.values(this.layers)) this.stop(layer);
    this.onStop();
  }

  seek(time: number) {
    const resume = this.playing;
    this.pause();
    this.paused = Math.max(0, Math.min(this.duration, time));
    // Seeking to the end stops there; playing again from it would start over.
    if (resume && this.paused < this.duration - END) void this.play();
  }

  /** Track time on the audio clock. */
  position(): number {
    if (!this.playing || !this.context) return this.paused;
    const time = this.anchor.offset + Math.max(0, this.context.currentTime - this.anchor.at);
    return Math.min(time, this.duration);
  }

  setOffset(ms: number) {
    this.offset = clampOffset(ms);
    this.drawn = -Infinity;
  }

  /** The audio context time coming out of the speaker at this moment on the page's clock. */
  speakerTime(moment = performance.now()): number {
    if (!this.context) return 0;
    this.clock.sample(this.context, performance.now());
    return this.clock.at(moment);
  }

  /**
   * The one definition of "now" for drawing, judging and measuring: the Track time the player is
   * taken to hear at this moment on the page's clock, with the timing offset allowed for.
   */
  heardAt(moment: number): number {
    return (this.playing ? this.trackAt(moment) : this.paused) - this.offset / 1000;
  }

  heardPosition(): number {
    return this.heardAt(performance.now());
  }

  /** `heardAt` for a picture that will be on screen at this moment. */
  drawnPosition(shownAt: number): number {
    const position = this.heardAt(shownAt);
    return this.playing ? (this.drawn = Math.max(this.drawn, position)) : position;
  }

  /** The whole Track has been heard, and taps for its last Notes have had their time. */
  ended(): boolean {
    return this.playing && this.trackAt(performance.now()) - Math.max(0, this.offset) / 1000 >= this.duration;
  }

  /** What the device reports and what is made of it, in seconds, for the timing details. */
  delays() {
    const context = this.context;
    if (!context) return null;
    return {
      base: context.baseLatency as number | undefined,
      output: context.outputLatency as number | undefined,
      used: context.currentTime - this.speakerTime(),
    };
  }

  /** A steady click through the same audio output, for tapping along. `first` is a context time. */
  async metronome(count: number, period: number) {
    const context = this.audio();
    await context.resume();
    this.clock.reset();
    const times = Array.from({ length: count }, (_, i) => i * period);
    const data = renderClicks(times, count * period, CLICK_SOUND.note.hz, CLICK_SOUND.note.gain);
    const source = context.createBufferSource();
    source.buffer = context.createBuffer(1, data.length, CLICK_RATE);
    source.buffer.copyToChannel(data, 0);
    source.connect(context.destination);
    const first = context.currentTime + 0.5;
    source.start(first);
    return {
      first,
      stop: () => {
        source.stop();
        source.disconnect();
      },
    };
  }

  private trackAt(moment: number): number {
    return this.anchor.offset + Math.max(0, this.speakerTime(moment) - this.anchor.at);
  }

  private renderLayer(kind: ClickKind) {
    const { hz, gain } = CLICK_SOUND[kind];
    const data = renderClicks(this.clickTimes[kind], this.duration, hz, gain);
    const buffer = this.context!.createBuffer(1, data.length, CLICK_RATE);
    buffer.copyToChannel(data, 0);
    this.layers[kind].buffer = buffer;
  }

  private start(name: 'music' | ClickKind) {
    const layer = this.layers[name];
    const context = this.context!;
    this.stop(layer);
    if (!layer.buffer) return;
    // Joining late (a new Chart during playback) skips ahead by the same amount.
    const when = Math.max(this.anchor.at, context.currentTime + 0.02);
    const offset = this.anchor.offset + when - this.anchor.at;
    if (offset >= layer.buffer.duration) return;
    const source = context.createBufferSource();
    source.buffer = layer.buffer;
    source.connect(layer.gain);
    source.start(when, offset);
    layer.source = source;
  }

  private stop(layer: Layer) {
    layer.source?.stop();
    layer.source?.disconnect();
    layer.source = null;
  }
}
