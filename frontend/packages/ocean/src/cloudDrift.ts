import sky from '@shared/data/ocean/sky.json';

const { veerDeg, headings, hysteresis, speeds } = sky.drift;
const H = sky.deck.heightM;
const TURN = 2 * Math.PI;
const STEP = TURN / headings;

export interface DeckPoint {
  x: number;
  z: number;
}

/** The wind aloft: one of a few headings and speeds, so every captain under the same wind shares it. */
export interface CloudTrack {
  readonly heading: number;
  readonly band: number;
}

/** Cloud motion heading, clockwise from north: downwind, veered with height. */
const aloft = (windFromRad: number) => (windFromRad + Math.PI + (veerDeg * Math.PI) / 180) / STEP;
const wrap = (x: number, period: number) => x - period * Math.floor(x / period);

/**
 * The track for a wind. The clouds' place follows from the clock and the track alone (cloudField),
 * so a captain who joins late sees the same clouds as one who has sailed all day. A wind that
 * wavers across a boundary keeps the track in use.
 */
export function cloudTrack(windFromRad: number, windSpeedMs: number, current?: CloudTrack): CloudTrack {
  const turn = aloft(windFromRad);
  let heading = wrap(Math.round(turn), headings);
  let band = speeds.findIndex((s) => windSpeedMs < s.belowMs);
  if (current) {
    const off = Math.abs(wrap(turn - current.heading + headings / 2, headings) - headings / 2);
    if (off < 0.5 + hysteresis) heading = current.heading;
    const from = current.band ? speeds[current.band - 1]!.belowMs : -Infinity;
    if (windSpeedMs > from - 2 * hysteresis && windSpeedMs < speeds[current.band]!.belowMs + 2 * hysteresis)
      band = current.band;
  }
  return heading === current?.heading && band === current.band ? current : { heading, band };
}

/**
 * Where on the cloud field a ship lies, in deck heights: its place in the world less the way the
 * clouds have drifted by `utcSec`. Kept unwrapped, so two readings of one track can be subtracted.
 */
export function cloudField(track: CloudTrack, utcSec: number, eastM: number, northM: number): DeckPoint {
  const angle = track.heading * STEP;
  const run = speeds[track.band]!.aloftMs * utcSec;
  return { x: (eastM - Math.sin(angle) * run) / H, z: (northM - Math.cos(angle) * run) / H };
}

/** The same place on the one tile of noise that the field repeats. */
export function onTile(p: DeckPoint): DeckPoint {
  return { x: wrap(p.x, sky.deck.tile), z: wrap(p.z, sky.deck.tile) };
}

/** CPU mirror of deckPoint() in skyBake.ts: where view ray d (unit, y up) meets the curved deck. */
export function deckPoint(d: { x: number; y: number; z: number }): DeckPoint {
  const k = sky.deck.curve;
  const scale = 2 / (d.y + Math.sqrt(d.y * d.y + 4 * k));
  return { x: d.x * scale, z: d.z * scale };
}
