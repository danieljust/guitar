/** The choices that shape a Chart, and its look, kept on the device. */
import type { Follow } from './analysis';

export interface ChartSettings {
  follow: Follow;
  amount: number;
}

const KEY = 'chart';

export function loadChartSettings(): ChartSettings {
  try {
    const { follow, amount } = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return { follow: follow === 'melody' ? 'melody' : 'rhythm', amount: Number.isInteger(amount) && Math.abs(amount) <= 2 ? amount : 0 };
  } catch {
    return { follow: 'rhythm', amount: 0 };
  }
}

const DESIGN_KEY = 'design';

export interface DesignSettings {
  design: 'classic' | 'modern';
  /** Modern only, as are the two below. */
  effects: { pbr: boolean; reflections: boolean; bloom: boolean; beams: boolean; grade: boolean };
  quality: 'auto' | 'Low' | 'Medium' | 'High';
  palette: 'auto' | 'blue' | 'violet' | 'red';
}

export function loadDesignSettings(): DesignSettings {
  const settings: DesignSettings = { design: 'modern', effects: { pbr: false, reflections: true, bloom: true, beams: false, grade: true }, quality: 'auto', palette: 'auto' };
  try {
    const saved = JSON.parse(localStorage.getItem(DESIGN_KEY) ?? '{}');
    if (saved.design === 'classic') settings.design = 'classic';
    for (const name of Object.keys(settings.effects) as (keyof DesignSettings['effects'])[])
      if (typeof saved.effects?.[name] === 'boolean') settings.effects[name] = saved.effects[name];
    if (['Low', 'Medium', 'High'].includes(saved.quality)) settings.quality = saved.quality;
    if (['blue', 'violet', 'red'].includes(saved.palette)) settings.palette = saved.palette;
  } catch {
    // Without storage, or with something odd in it, the defaults.
  }
  return settings;
}

export function saveDesignSettings(settings: DesignSettings) {
  try {
    localStorage.setItem(DESIGN_KEY, JSON.stringify(settings));
  } catch {
    // Without storage the choice lasts for the visit.
  }
}

export function saveChartSettings(settings: ChartSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Without storage the choice lasts for the visit.
  }
}
