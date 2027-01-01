/** Groups sounds into Parts and decides which one the Chart follows in each section. */
import { PARTS } from './config';
import type { Onset } from './types';

/**
 * `rhythm` is kick, bass, snare and clap: heard as one line, the backbeat. `any` is every Onset, for a passage
 * whose sounds fit no Part, such as a very quiet intro: it must not be left empty.
 */
export type Part = 'melody' | 'rhythm' | 'hats' | 'any';

/** Whether a sound belongs to a Part: clearly, or only faintly enough to complete a repeated pattern. */
export interface Membership {
  has(onset: Onset, part: Part): boolean;
  faintly(onset: Onset, part: Part): boolean;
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
  const hats = threshold(onsets.map((o) => o.noise), PARTS.hats);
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

  const test = (o: Onset, part: Part, ease: number) => {
    if (part === 'any') return true;
    if (part === 'melody') return o.tone >= ease * toneAt(o.time);
    const snare = o.noise >= ease * noise && o.width >= ease * PARTS.snareWidth;
    if (part === 'rhythm') return snare || o.thump >= ease * thump;
    return o.noise >= ease * hats;
  };
  return { has: (o, part) => test(o, part, 1), faintly: (o, part) => test(o, part, 0.5) };
}

/**
 * The Lead of each section, given the sounds in it. A clear melody comes first, then the rhythm of the
 * drums and bass, and hats only when there is nothing else.
 */
export function chooseLeads(sections: Onset[][], parts: Membership): (Part | null)[] {
  let previous: Part | null = null;
  return sections.map((sounds) => {
    const count = (part: Part) => sounds.filter((o) => parts.has(o, part)).length;
    const melody = count('melody');
    // Where most of what sounds is pitched, even a few notes are the thing to follow.
    const clear = melody >= PARTS.enough || (melody > 0 && melody >= sounds.length / 2);
    let lead: Part | null;
    if (clear || (previous === 'melody' && melody >= PARTS.stay)) lead = 'melody';
    else if (count('rhythm') >= PARTS.stay) lead = 'rhythm';
    else lead = (['hats', 'rhythm', 'melody'] as const).find((part) => count(part) > 0) ?? (sounds.length ? 'any' : null);
    if (lead !== 'any') previous = lead ?? previous;
    return lead;
  });
}
