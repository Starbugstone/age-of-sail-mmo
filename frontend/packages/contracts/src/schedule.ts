import type { WildlifeEvent } from './wildlife';

/** Low unsigned word of a product. All intermediate integers also fit signed 64-bit PHP. */
function multiply32(a: number, b: number): number {
  const cross = (a >>> 16) * (b & 65535) + (a & 65535) * (b >>> 16);
  return ((a & 65535) * (b & 65535) + (cross & 65535) * 65536) >>> 0;
}

/** FNV-1a over UTF-16 code units, followed by the MurmurHash3 32-bit finaliser. */
export function scheduleHash(key: string): number {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = multiply32(hash ^ key.charCodeAt(i), 16777619);
  hash = multiply32(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = multiply32(hash ^ (hash >>> 13), 0xc2b2ae35);
  return (hash ^ (hash >>> 16)) >>> 0;
}

/** World position of the shared group centre; the caller owns the output buffer. */
export function wildlifePosition(
  event: WildlifeEvent,
  utc: number,
  out: { x: number; z: number; headingRad: number },
): void {
  const track = event.track;
  const age = Math.max(0, utc - event.startUtcSec);
  if (track.kind === 'lane') {
    const dx = track.to.x - track.from.x,
      dz = track.to.z - track.from.z;
    const length = Math.hypot(dx, dz);
    const t = length ? Math.max(0, Math.min(1, (track.startM + age * track.speedMs * track.direction) / length)) : 0;
    out.x = track.from.x + dx * t;
    out.z = track.from.z + dz * t;
    out.headingRad = Math.atan2(dx * track.direction, dz * track.direction);
  } else {
    const angle = track.periodSec ? (age * 2 * Math.PI) / track.periodSec : 0;
    out.x = track.centre.x + track.radiusM * Math.sin(angle);
    out.z = track.centre.z + track.radiusM * Math.cos(angle);
    out.headingRad = angle + Math.PI / 2;
  }
}
