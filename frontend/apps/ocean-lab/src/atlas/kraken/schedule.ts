import type { KrakenWindow } from '@aos/net-sync';
import rules from '@shared/data/pve/kraken-online.json';
import tuning from '@shared/data/pve/kraken.json';

/** The checksum PHP calls crc32. The server draws the hunting grounds and each breach from it. */
export function crc32(text: string) {
  let crc = -1;
  for (const byte of new TextEncoder().encode(text)) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

/** Where each Kraken is now, in the order of `haunts`. The server's twin is Schedule::open, and
 * kraken-schedule-parity.json holds the two together. A solo voyage has no event seed. */
export function openWaters(now: number, seed = ''): KrakenWindow[] {
  const { periodMs, haunts, maxParticipants, rewardSilver, rewardPerExtraSilver } = rules;
  return haunts.map((waters, kraken) => {
    const offset = (kraken * periodMs) / haunts.length;
    const slot = Math.floor((now - offset) / periodMs);
    const startsMs = slot * periodMs + offset;
    return {
      ...waters[(slot + crc32(`kraken.waters.${kraken}.${seed}`)) % waters.length]!,
      startsMs,
      endsMs: startsMs + periodMs,
      radiusM: tuning.escapeRadiusM,
      maxParticipants,
      rewardSilver,
      rewardPerExtraSilver,
    };
  });
}

/** The draws behind one breach, as in Attack::breach. */
export function breachDraw(startsMs: number, wave: number, salt: number) {
  return crc32(`${Math.floor(startsMs / rules.periodMs)}.${wave}.${salt}`) / 0x100000000;
}
