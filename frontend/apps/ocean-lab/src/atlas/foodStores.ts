import { foodTrial } from '@shared/data/economy/coastal-markets.json';
import { foodDelays } from '@shared/data/economy/market-events.json';
import type { Line } from './markets';

export const foods = ['fresh-fish', 'grain', 'salted-fish'];
type Stock = Record<string, number>;

// Mirror FoodStores::consume. Keep fractional remainders in commodity order.
export function consume(units: Stock, lines: Record<string, Line>, need: number) {
  while (need > 0) {
    const weights: Stock = {};
    let sum = 0;
    for (const id of foods) {
      if (units[id]! > 0) {
        weights[id] = Math.floor((10000 * units[id]!) / lines[id]!.target);
        sum += weights[id];
      }
    }
    if (!sum) break;
    let remaining = need,
      best = '',
      largest = -1;
    for (const [id, weight] of Object.entries(weights)) {
      const take = Math.min(units[id]!, Math.floor((weight * need) / sum));
      units[id]! -= take;
      remaining -= take;
      const fraction = (weight * need) % sum;
      if (units[id] && fraction > largest) {
        best = id;
        largest = fraction;
      }
    }
    if (remaining && best) {
      units[best]!--;
      remaining--;
    }
    need = remaining;
  }
}

export function priceFood(lines: Record<string, Line>, stock: Stock, rank: number, localExportDuringDelay?: string) {
  const ids = foods.filter((id) => lines[id]);
  const ratio = (id: string) => Math.floor((10000 * stock[id]!) / lines[id]!.target);
  for (const id of ids) {
    const line = lines[id]!;
    const other = Math.max(0, ...ids.filter((k) => k !== id).map(ratio));
    if (rank === 4) line.residentReserve = Math.ceil((line.target * foodTrial.villageReservePercent) / 100);
    line.substituteBp = other;
    if (Math.max(other, ratio(id)) < foodTrial.shortPercent * 100) line.cause = 'Famished';
    else {
      if (line.cause === 'Famished') delete line.cause;
      if (localExportDuringDelay && id !== localExportDuringDelay) line.cause ??= foodDelays.cause;
    }
  }
}
