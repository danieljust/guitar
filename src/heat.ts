/** The Modern palette that suits a Track: tempo, loudness and Onset density make one "heat", 0 to 1. */
import type { Analysis } from './analysis';

const part = (value: number, cold: number, hot: number) => Math.max(0, Math.min(1, (value - cold) / (hot - cold)));

export function heatOf({ tempo, loudness, onsets, duration }: Pick<Analysis, 'tempo' | 'loudness' | 'onsets' | 'duration'>): number {
  // Tempo in BPM, loudness in dBFS, Onsets per second.
  return (part(tempo, 70, 170) + part(loudness, -24, -9) + part(onsets.length / (duration || 1), 1, 7)) / 3;
}

export const paletteFor = (heat: number): 'blue' | 'violet' | 'red' => (heat < 0.4 ? 'blue' : heat < 0.65 ? 'violet' : 'red');
