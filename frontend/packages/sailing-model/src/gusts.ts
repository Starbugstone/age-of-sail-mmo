import type { RegionalWeatherSnapshot, WindState } from '@aos/contracts';

/** FNV-1a over the key's UTF-16 code units, modulo 2^32 (portable with 64-bit PHP integers). */
function pulseKey(snapshot: RegionalWeatherSnapshot, pair: number): number {
  const key = `${snapshot.regionId}/${snapshot.revision}/${snapshot.waveSeed}/${pair}`;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  return hash >>> 0;
}

/** Four equal-area gust/lull pairs per UTC-aligned ten minutes. No position or mutable PRNG. */
export function effectiveWind(snapshot: RegionalWeatherSnapshot, serverUtcSec: number): WindState {
  const pair = Math.floor(serverUtcSec / 150);
  const local = serverUtcSec - pair * 150;
  const key = pulseKey(snapshot, pair);
  const plateau = 35 + (key % 36);
  const ramp = (75 - plateau) / 2;
  const phase = local % 75;
  const u = Math.min(1, phase / ramp, (75 - phase) / ramp);
  const height = (7 + ((key >>> 8) % 9)) / 100;
  const firstSign = (key >>> 24) % 2 === 0 ? 1 : -1;
  const gust = 1 + (local < 75 ? firstSign : -firstSign) * height * u * u * (3 - 2 * u);
  // A future slow direction schedule belongs here once planner trials approve it.
  return { fromRad: snapshot.wind.fromRad, speedMs: snapshot.wind.speedMs * gust, gust };
}
