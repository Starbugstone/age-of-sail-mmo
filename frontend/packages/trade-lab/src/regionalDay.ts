import { scheduleHash } from '@aos/contracts';
import { contracts, contractKinds } from './contracts';
import { patrol } from './patrol';

/** One public server draw per region, independent of simulation speed and the local calendar. */
export interface RegionalDay {
  readonly seed: number;
  readonly utcDay: number;
}

const uint32 = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
export function isRegionalDay(value: unknown): value is RegionalDay {
  return (
    !!value &&
    typeof value === 'object' &&
    'seed' in value &&
    'utcDay' in value &&
    uint32(value.seed) &&
    uint32(value.utcDay)
  );
}

/** Independent keys let the demo add events without moving existing ones. Keep private outcome rolls separate. */
export function regionalEvents(region: string, day: RegionalDay) {
  if (!isRegionalDay(day)) throw new RangeError('Invalid regional day or seed');
  const { utcDay, seed } = day;
  const draw = (kind: string) => scheduleHash(`${region}/events/1/${utcDay}/${seed}/${kind}`);
  return {
    utcDay,
    seed,
    merchantSeed: draw('merchants'),
    rescueIndex: draw('rescue') % contracts.rescue.sites.length,
    featured: contractKinds[draw('commission') % contractKinds.length]!,
    rushAfterSec: patrol.rush.afterSec + (draw('kestrel') % (patrol.rush.maxDelaySec + 1)),
  } as const;
}

export type RegionalEvents = ReturnType<typeof regionalEvents>;
