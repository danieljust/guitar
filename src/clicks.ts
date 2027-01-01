export const CLICK_RATE = 22050;

/** A track of short clicks, one starting exactly at each time. */
export function renderClicks(times: number[], duration: number, hz: number, gain: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.max(1, Math.ceil(duration * CLICK_RATE)));
  const click = Float32Array.from({ length: Math.round(0.03 * CLICK_RATE) }, (_, i) => {
    const t = i / CLICK_RATE;
    return gain * Math.cos(2 * Math.PI * hz * t) * Math.exp(-170 * t);
  });
  for (const time of times) {
    const start = Math.round(time * CLICK_RATE);
    for (let i = 0; i < click.length && start + i < out.length; i++) if (start + i >= 0) out[start + i] += click[i];
  }
  return out;
}
