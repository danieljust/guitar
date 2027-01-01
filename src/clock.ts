/**
 * Which audio context time is coming out of the speaker at a moment on the page's clock.
 * Browsers report this unevenly, so the gap between the two clocks is followed smoothly.
 */

/** Seconds over which new readings replace old ones. */
const SETTLE = 1;
/** A reading this far off is ignored, unless they stay off for this long: then the clocks really moved. */
const FAR = 0.1;
const FAR_FOR = 0.25;
/** A getOutputTimestamp delay outside these bounds is nonsense, as some browsers report around a resume. */
const MIN_DELAY = -0.02;
const MAX_DELAY = 0.6;

/** What an AudioContext says about itself. Anything but `currentTime` may be missing or wrong. */
export interface AudioReading {
  currentTime: number;
  baseLatency?: number;
  outputLatency?: number;
  getOutputTimestamp?: () => AudioTimestamp;
}

function follower() {
  let value: number | null = null;
  let count = 0;
  let last = 0;
  let farSince: number | null = null;
  return {
    get value() {
      return value;
    },
    add(reading: number, now: number) {
      if (value !== null && Math.abs(reading - value) > FAR) {
        farSince ??= now;
        if (now - farSince < FAR_FOR) return;
        value = null;
      }
      farSince = null;
      if (value === null) {
        value = reading;
        count = 1;
      } else if (now > last) {
        // A plain average at first, so that one uneven first reading does not linger.
        value += (reading - value) * Math.max(Math.min(1, (now - last) / SETTLE), 1 / ++count);
      }
      last = now;
    },
  };
}

export function createClock() {
  let stamped = follower();
  let reported = follower();
  /** Context time heard = page time in seconds + this. */
  const gap = () => {
    const a = stamped.value;
    const b = reported.value!;
    // The longer delay of the two: a browser that leaves the output delay out of one of
    // them has it in the other, and where both are right they agree, so it counts once.
    return a === null ? b : Math.min(a, b);
  };
  return {
    /** Forgets the past, as when playing starts. */
    reset() {
      stamped = follower();
      reported = follower();
    },
    /** Takes a reading. `now` is the page's clock in milliseconds. */
    sample(audio: AudioReading, now: number) {
      const seconds = now / 1000;
      reported.add(audio.currentTime - (audio.outputLatency || audio.baseLatency || 0) - seconds, seconds);
      const stamp = audio.getOutputTimestamp?.();
      if (!stamp?.contextTime || !stamp.performanceTime) return;
      const delay = audio.currentTime - stamp.contextTime - (now - stamp.performanceTime) / 1000;
      if (delay >= MIN_DELAY && delay <= MAX_DELAY) stamped.add(stamp.contextTime - stamp.performanceTime / 1000, seconds);
    },
    /** Context time heard at this moment on the page's clock, in milliseconds. Needs one sample. */
    at: (moment: number) => moment / 1000 + gap(),
  };
}
