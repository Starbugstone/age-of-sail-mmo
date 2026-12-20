import { clamp, type Vec2 } from '@aos/contracts';
import type { KrakenWindow } from '@aos/net-sync';
import movement from '@shared/data/sailing/movement.json';
import type { LabelBox } from '../chart';

const utc = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });

export function huntNotice(area: KrakenWindow | null, now: number) {
  if (!area || !(now >= area.announcedMs && now < area.endsMs) || !Number.isFinite(new Date(area.endsMs).getTime()))
    return null;
  const active = now >= area.startsMs;
  const minutes = Math.ceil(((active ? area.endsMs : area.startsMs) - now) / 60000);
  const hours = Math.floor(minutes / 60);
  const left = [hours && hours + ' h', minutes % 60 && (minutes % 60) + ' min'].filter(Boolean).join(' ');
  return {
    area,
    active,
    countdown: active ? left + ' left' : 'in ' + left,
    hours: utc.format(area.startsMs) + '–' + utc.format(area.endsMs) + ' UTC',
  };
}

export function insideHunt(area: KrakenWindow, point: Vec2) {
  return Math.hypot(area.x - point.x, area.z - point.z) < area.radiusM;
}

/** A chart opened on the ship and a tap on the Kraken mark can both select
 * the current station. Keep deliberate moves within the hunt available. */
export function atHuntStation(area: KrakenWindow, ship: Vec2, point: Vec2) {
  if (!insideHunt(area, ship) || !insideHunt(area, point)) return false;
  if (Math.hypot(point.x - ship.x, point.z - ship.z) <= movement.stopRadiusM) return true;
  return Math.hypot(point.x - area.x, point.z - area.z) < 1 && Math.hypot(ship.x - area.x, ship.z - area.z) < 75;
}

export function routeEntersHunt(area: KrakenWindow, from: Vec2, stops: readonly Vec2[]) {
  for (const to of stops) {
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const lengthSq = dx * dx + dz * dz;
    const t = lengthSq ? clamp(((area.x - from.x) * dx + (area.z - from.z) * dz) / lengthSq, 0, 1) : 0;
    if (insideHunt(area, { x: from.x + t * dx, z: from.z + t * dz })) return true;
    from = to;
  }
  return false;
}

export function huntMark(
  { x, y }: { x: number; y: number },
  radius: number,
  width: number,
  height: number,
  labels: readonly LabelBox[],
) {
  if (!width || !height) return null;
  if (x + radius < 0 || y + radius < 0 || x - radius > width || y - radius > height) return null;
  const offset = Math.max(34, radius * 0.75 + 22);
  const options = [1, -1].flatMap((side) =>
    [-1, 1, 0].map((up) => ({
      left: clamp(x + side * (up ? offset : offset * Math.SQRT2), 24, width - 24),
      top: clamp(y + up * offset, 24, Math.max(24, height - 76)),
    })),
  );
  const clear = options.filter((p) => Math.hypot(p.left - x, p.top - y) >= radius + 24);
  const { left, top } =
    clear.find(
      (p) => !labels.some((b) => p.left + 23 > b.l && p.left - 23 < b.r && p.top + 23 > b.t && p.top - 23 < b.b),
    ) ??
    clear[0] ??
    options[0]!;
  const fraction = Math.min(1, radius / Math.max(1, Math.hypot(left - x, top - y)));
  return { x, y, radius, left, top, rimX: x + (left - x) * fraction, rimY: y + (top - y) * fraction };
}
