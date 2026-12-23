import { smooth } from '@aos/contracts';

// Uneven rests on the captain's local animation clock, independent of stride.
const starts = [2.4, 6.1, 11.45, 14.4, 19.05, 22.35];

export function blinkAt(seconds: number) {
  const time = seconds % 26.4;
  for (const start of starts) {
    const age = time - start;
    if (age <= 0) break;
    if (age >= 0.3) continue;
    // Close in 90 ms, stay together for 45 ms, ease open over 165 ms.
    const t = Math.min(age / 0.09, 1, (0.3 - age) / 0.165);
    return smooth(t);
  }
  return 0;
}
