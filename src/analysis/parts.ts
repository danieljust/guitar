/** Groups sounds into Parts and decides which one the Chart follows in each section. */
import { PARTS } from './config';
import type { Onset } from './types';

/**
 * `rhythm` is the drums, bass and riff heard as one line: everything but a bare hi-hat. `hats` is the rest,
 * followed only when there is nothing else.
 */
export type Part = 'melody' | 'rhythm' | 'hats';

/** Whether a sound belongs to a Part: clearly, or only faintly enough to complete a repeated pattern. */
export interface Membership {
  has(onset: Onset, part: Part): boolean;
  faintly(onset: Onset, part: Part): boolean;
  /** A burst across the spectrum that does not ring on: its random peaks can pass for pitch. */
  snare(onset: Onset): boolean;
  /** An attack that is a sound of its own rather than a ripple in noise. */
  standsOut(onset: Onset): boolean;
}

/** `share` of the way up the sorted values. */
function quantile(values: number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(share * (sorted.length - 1))] ?? 0;
}

export function membership(onsets: Onset[]): Membership {
  const threshold = (values: number[], { floor, share }: { floor: number; share: number }) => Math.max(floor, share * quantile(values, 0.9));
  const thump = threshold(onsets.map((o) => o.thump), PARTS.thump);
  const noise = threshold(onsets.map((o) => o.noise), PARTS.noise);
  const tonal = onsets.filter((o) => o.tone >= PARTS.tone.floor);
  const global = PARTS.tone.global * quantile(tonal.map((o) => o.tone), 0.75);

  // The melody is judged against its neighbourhood, so that a quiet verse still has one.
  const tones = new Map<number, number>();
  const toneAt = (time: number) => {
    const key = Math.floor(time);
    let value = tones.get(key);
    if (value === undefined) {
      const near = tonal.filter((o) => Math.abs(o.time - key) <= PARTS.localSeconds).map((o) => o.tone);
      value = Math.max(PARTS.tone.floor, global, PARTS.tone.local * quantile(near, 0.75));
      tones.set(key, value);
    }
    return value;
  };

  // In a dense run each attack sits in the noise of the last, so a loud one needs to stand out less.
  const loud = PARTS.loudShare * quantile(onsets.map((o) => o.strength), 0.9);
  const standsOut = (o: Onset) => o.contrast >= PARTS.contrast || (o.contrast >= PARTS.loudContrast && o.strength >= loud);
  const hat = (o: Onset) => o.noise >= noise && o.width < PARTS.snareWidth && o.thump < thump && o.tone < PARTS.tone.floor;
  const test = (o: Onset, part: Part, ease: number) => {
    if (!standsOut(o)) return false;
    if (part === 'melody') return o.tone >= ease * toneAt(o.time);
    return (part === 'hats') === hat(o);
  };
  const snare = (o: Onset) => o.noise >= noise && o.width >= PARTS.snareWidth && o.sustain < PARTS.rings;
  return { has: (o, part) => test(o, part, 1), faintly: (o, part) => test(o, part, 0.5), snare, standsOut };
}

/**
 * The Lead of each section, given the sounds in it. A melody comes first, but only if it is a line that
 * carries the section and not a few stray tones; otherwise the rhythm, and hats only when there is nothing else.
 */
export function chooseLeads(sections: Onset[][], parts: Membership): (Part | null)[] {
  let previous: Part | null = null;
  return sections.map((sounds) => {
    const count = (part: Part) => sounds.filter((o) => parts.has(o, part)).length;
    const pitched = sounds.filter((o) => parts.has(o, 'melody'));
    // Drum hits alone must not make a passage look pitched.
    const melody = pitched.every((o) => parts.snare(o)) ? 0 : pitched.length;
    const rhythm = count('rhythm');
    const needed = previous === 'melody' ? PARTS.stay : PARTS.enough;
    // Long notes carry a passage however few they are.
    const ringing = sounds.reduce((sum, o) => sum + (parts.has(o, 'melody') ? o.sustain : 0), 0);
    const carries = melody >= (previous === 'melody' ? PARTS.carries / 2 : PARTS.carries) * rhythm || (sounds.length > 1 && ringing >= (sounds[sounds.length - 1].time - sounds[0].time) / 2);
    // Where most of what sounds is pitched, even a few notes are the thing to follow.
    const clear = carries && (melody >= needed || (melody > 0 && melody >= sounds.length / 2));
    const lead: Part | null = clear ? 'melody' : rhythm >= PARTS.stay ? 'rhythm' : count('hats') ? 'hats' : rhythm ? 'rhythm' : null;
    previous = lead ?? previous;
    return lead;
  });
}
