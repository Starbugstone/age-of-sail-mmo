import { clamp, type BoardingParty } from '@aos/contracts';
import type { DeckStation } from './crew';
import trader from './specs/three-mast-trader.json';

// Trader plank heights and tangents from hull.py. The front pair stand aft of
// the bow fittings, the third hand outboard of the foremast and inside the shrouds.
const lookout = { x: -1.6, z: 9.25, y: 2.87458, slopeX: 0.06059, slopeZ: 0.06743 };
const starboard = { x: 1.68, z: 9.03, y: 2.85515, slopeX: -0.05979, slopeZ: 0.06543 };
const port = { x: -1.69, z: 7.88, y: 2.77851, slopeX: 0.04899, slopeZ: 0.0632 };

function turn(from: number, to: number, u: number) {
  return from + (((to - from + 540) % 360) - 180) * u;
}

/** Keep each hand on their own side of the mast even as the bearing crosses zero. */
export function rushStation(p: DeckStation, party: BoardingParty, still: boolean) {
  const cue = party.rush;
  if (!cue) return;
  const bearing = (cue.bearingRad * 180) / Math.PI;
  const age = still ? Infinity : party.age;
  const face = clamp(age / 0.45, 0, 1);
  if (party.defenders || p.job === 'rail') {
    // The local watch can work its own rail without crossing hatches, sweeps or cargo.
    if (p.job !== 'rail' && p.job !== 'capstan') return;
    if (Math.sign(p.x) !== party.side || (!party.defenders && Math.abs(bearing) < 45)) return;
    const yaw = turn(p.yaw, party.side * clamp(Math.abs(bearing), 62, 120), face);
    return { ...p, yaw };
  }
  const signal = p.job === 'lookout';
  if (!signal && p.job !== 'capstan') return;
  const end = signal ? lookout : p.x > 0 ? starboard : port;
  // Step out past the handspike before going forward. The lookout backs up
  // a pace to signal, leaving room to work both sides of the bow.
  const t = age - (end === port ? 0.18 : 0);
  const across = signal ? 0 : clamp(t / 0.48, 0, 1);
  const u = clamp(signal ? t / 1.05 : (t - 0.48) / (end === port ? 1.34 : 1.92), 0, 1);
  const x = p.x + (end.x - p.x) * (signal ? u : across);
  const z = p.z + (end.z - p.z) * u;
  const { crown, sheer } = trader.capstanDeck;
  const startY = p.y + (x - p.x) * (p.slopeX + (x - p.x) * crown);
  const y = startY + (end.y - startY) * u - sheer * (end.z - p.z) ** 2 * u * (1 - u);
  const aim = clamp(bearing, -70, 70) + Math.sign(end.x) * (signal ? 12 : 22);
  const yaw = signal ? turn(p.yaw, aim, face) : turn(turn(p.yaw, 0, face), aim, clamp(4 * u - 3, 0, 1));
  return {
    ...p,
    x,
    y,
    z,
    yaw,
    slopeX: p.slopeX + (end.slopeX - p.slopeX) * u,
    slopeZ: p.slopeZ + (end.slopeZ - p.slopeZ) * u,
  };
}

/** How long a hand takes to reach the bow or turn to the bulwark, and in how many steps. */
export function rushWalk(p: DeckStation, party: BoardingParty) {
  if (party.defenders || p.job === 'rail') return { sec: 0.6, steps: 2 };
  if (p.job === 'lookout') return { sec: 1.05, steps: 4 };
  return p.x > 0 ? { sec: 2.4, steps: 9 } : { sec: 2, steps: 6 };
}
