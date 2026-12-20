import type { FrameContext, ShipVisual } from '@aos/contracts';
import type { Duel, Volley } from '@aos/net-sync';
import gunnery from '@shared/data/pve/gunnery.json';
import { recoil } from '../../battleStaging';
import { createShot } from '../gunnery/broadside';
import { lastImpact } from './helm';
import type { DuelStage } from './scene';

type Gun = ReturnType<typeof createShot>;
type Battery = {
  local: boolean;
  source: ShipVisual;
  guns: Map<number, Gun>;
  report?: { fire: number; impact: number; dueMs: number; hit: boolean; kick: number; heard: boolean };
};

/** Keep the ripple and a short visible flight when a defender learns of
 * a broadside late. Never play historical shots on reconnect. */
export function flight(round: Volley['rounds'][number], index: number, now: number, fire: number) {
  const ripple = index * gunnery.rippleSec;
  return { fired: fire + ripple, arrives: fire + Math.max((round.dueMs - now) / 1000, ripple + 0.16) };
}

export function createBatteries(h: DuelStage) {
  const batteries = new Map<number, Battery>();
  const arrivals: { time: number; dueMs: number; seq: number; gun: Gun }[] = [];
  let seq = -1;
  function dispose() {
    arrivals.length = 0;
    for (const battery of batteries.values()) for (const gun of battery.guns.values()) gun.dispose();
    batteries.clear();
  }

  function discharge(
    v: Volley,
    crew: 'player' | 'enemy' | 'escort',
    source: ShipVisual,
    target: ShipVisual,
    time: number,
    now: number,
    impactOnly: boolean,
  ) {
    const local = crew === 'player';
    const bank = (local ? 0 : crew === 'enemy' ? 2 : 4) + Number(v.side === 'starboard');
    let b = batteries.get(bank);
    if (!b || source !== b.source) {
      if (b) for (const gun of b.guns.values()) gun.dispose();
      b = { local, source, guns: new Map() };
      batteries.set(bank, b);
    }
    const contact = v.rounds.find((r) => r.damage > 0);
    const hit = !!contact;
    const fromRight =
      (contact?.hitX ??
        (v.from.x - v.target.x) * Math.cos(v.target.h) - (v.from.z - v.target.z) * Math.sin(v.target.h)) > 0;
    const kick =
      crew === 'escort'
        ? 0
        : local
          ? impactOnly
            ? 0
            : ((v.side === 'starboard' ? -1 : 1) * v.rounds.length) / 5
          : fromRight
            ? -0.75
            : 0.75;
    let impact = Infinity;
    for (const [i, r] of v.rounds.entries()) {
      let gun = b.guns.get(r.station);
      if (!gun) {
        gun = createShot(h.scene, source, h.sampler);
        b.guns.set(r.station, gun);
      }
      const timing = impactOnly ? { fired: time, arrives: time } : flight(r, i, now, time);
      arrivals.push({ time: timing.arrives, seq: v.seq, dueMs: r.dueMs, gun });
      if (!hit || r.damage) impact = Math.min(impact, timing.arrives);
      gun.setRound({
        station: r.station,
        side: v.side,
        heading: v.from.h,
        course: Math.atan2(r.x - v.from.x, r.z - v.from.z),
        ...timing,
        damage: r.damage,
        hit: r.damage > 0,
        aim: 'hull',
        offset: 0,
        wood: true,
        impactOnly,
        ...(r.damage && r.hitX !== undefined && r.hitZ !== undefined
          ? { contact: { ship: target, x: r.hitX, z: r.hitZ } }
          : {}),
        point: { x: r.x - h.origin.x, y: r.damage ? 1.55 : 0, z: r.z - h.origin.z },
      });
    }
    b.report = { fire: time, impact, dueMs: (contact ?? v.rounds[0]!).dueMs, hit, kick, heard: false };
    if (!impactOnly) h.audio.impact('fire', local ? 1 : 0.91, local ? 1 : 0.66);
  }
  return {
    update(ctx: FrameContext, d: Duel, now: number, low: boolean, rebase: boolean) {
      if (rebase) dispose();
      const cutoff = lastImpact(d);
      // The report may arrive by receipt or sync, and includes the last four volleys.
      for (const shot of d.volleys) {
        if (shot.seq <= seq) continue;
        const crew = shot.actorId === d.opponentId ? 'enemy' : shot.actorId === d.npc?.escort?.id ? 'escort' : 'player';
        // A close-range hit may decide a fight between defender polls. If it
        // arrives with the result, play the contact without firing guns again.
        // A rejoin on a finished fight never creates a battery (see scene.ts).
        const rounds = d.result
          ? shot.rounds.filter((r) => r.dueMs === cutoff && r.damage && cutoff === d.resolvedMs)
          : shot.rounds;
        if ((d.result || now - shot.atMs < 3500) && rounds.some((r) => now <= r.dueMs + 1600)) {
          const source = crew === 'player' ? h.ship : h.peer(shot.actorId);
          const target = crew === 'enemy' ? h.ship : h.peer(d.opponentId);
          if (!source || !target) break;
          discharge(d.result ? { ...shot, rounds } : shot, crew, source, target, ctx.timeSec, now, !!d.result);
        }
        seq = shot.seq;
      }
      for (let i = arrivals.length - 1; i >= 0; i--) {
        const r = arrivals[i]!;
        if (r.dueMs > cutoff) r.gun.setRound();
        else if (ctx.timeSec >= r.time) h.impact?.(d.id, r.seq, r.dueMs);
        else continue;
        arrivals.splice(i, 1);
      }
      for (const b of batteries.values()) {
        if (b.report && b.report.dueMs > cutoff) b.report = undefined;
        const s = b.report;
        if (s && !s.heard && ctx.timeSec >= s.impact) {
          if (ctx.timeSec - s.impact < 0.65) h.audio.impact(s.hit ? 'hit' : 'splash', 1, b.local ? 0.72 : 1);
          s.heard = true;
        }
        for (const gun of b.guns.values()) gun.update(ctx, low);
      }
    },
    roll(time: number) {
      let total = 0;
      for (const b of batteries.values()) {
        const s = b.report;
        if (s && (b.local || s.hit)) total += recoil(time - (b.local ? s.fire : s.impact), s.kick);
      }
      return total;
    },
    dispose,
  };
}
