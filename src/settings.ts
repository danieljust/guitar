/** The choices that shape a Chart, kept on the device. */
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

export function saveChartSettings(settings: ChartSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Without storage the choice lasts for the visit.
  }
}
