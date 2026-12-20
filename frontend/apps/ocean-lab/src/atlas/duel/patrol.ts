import { angleDelta, clamp } from '@aos/contracts';
import { RemoteTrack, type Duel, type NpcCombat, type SailSetting } from '@aos/net-sync';
import rules from '@shared/data/pve/duel.json';
import type { RemoteSample } from '../../multiplayer/remoteFleet';
import type { Contact } from '../traffic';

type Traffic = RemoteSample & { berth?: { x: number; z: number }; passage?: Contact['passage'] };
type Participant = {
  track: RemoteTrack;
  actorId: number;
  name: string;
  hullId: string;
  gunPairs: number;
  sails: SailSetting;
  rowing: boolean;
  damageFraction: number;
  role: NonNullable<RemoteSample['patrol']>;
  released?: number;
  blend?: boolean;
};

function ease(t: number) {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/** Only the participant's view leaves the public shipping timetable. Keep a single
 * hull, wake and flag per vessel even if the ship drops out of the ten nearest routes. */
export class PatrolFleet {
  private ships: Participant[] = [];
  private encounter = 0;

  get wanted() {
    return this.ships;
  }

  update(d: Duel | undefined, at: number) {
    const n = d?.npc;
    if (!d || !n || d.result) {
      for (const actor of this.ships) actor.released ??= at;
      return;
    }
    const previous = this.encounter === d.id ? this.ships : [];
    this.encounter = d.id;
    function vessel(
      info: Pick<NpcCombat, 'plan' | 'gunPairs' | 'hullId'>,
      name: string,
      sails: SailSetting,
      rowing: boolean,
      damageFraction: number,
      role: Participant['role'],
    ) {
      const { plan, gunPairs, hullId } = info;
      const actorId = plan.actorId;
      const track = previous.find((s) => s.actorId === actorId)?.track ?? new RemoteTrack();
      track.setPlan(plan, at);
      return { actorId, track, name: 'NPC · ' + name, hullId, gunPairs, sails, rowing, damageFraction, role };
    }
    this.ships = [
      vessel(n, d.opponentName, d.opponentSails, d.opponentRowing, 1 - d.opponentHull / rules.hull, n.role),
    ];
    if (n.escort) {
      const ally = n.escort;
      if (ally.withdrawn) {
        const retiring = previous.find((s) => s.actorId === ally.id);
        if (retiring) {
          retiring.released ??= at;
          this.ships.push(retiring);
        }
      } else this.ships.push(vessel(ally, ally.name, ally.sails, ally.rowing, 0, 'ally'));
    }
  }

  /** The caller owns a fresh timetable sample each frame. Honour any final
   * impact before handing the ship back. Never sweep a hull across the sea
   * in a single frame when the original route has moved well away. */
  place(lanes: Traffic[], now: number) {
    if (!this.ships.length) return lanes;
    if (this.ships.some((s) => s.released !== undefined && now - s.released >= 8500))
      this.ships = this.ships.filter((s) => s.released === undefined || now - s.released < 8500);
    for (const actor of this.ships) {
      const since = now - (actor.released ?? Infinity);
      const { actorId, track, name, hullId, gunPairs, sails, rowing, damageFraction, role } = actor;
      const pose = track.pose(now);
      if (!pose) continue;
      const index = lanes.findIndex((s) => s.actorId === actorId);
      const route = lanes[index];
      const ship: Traffic = {
        ...pose,
        actorId,
        kind: 'npc',
        name,
        hullId,
        away: false,
        opacity: 1,
        gunPairs,
        damageFraction,
        duel: { sails, rowing },
        patrol: role,
      };
      // Decide just once. A moving route can cross the blending radius mid-fade.
      if (since > 2500) actor.blend ??= !!route && Math.hypot(route.x - ship.x, route.z - ship.z) < 24;
      if (index === -1) lanes.push({ ...ship, opacity: 1 - ease((since - 2500) / 3000) });
      else if (route) {
        if (since <= 2500) lanes[index] = ship;
        else if (actor.blend) {
          const a = ease((since - 2500) / 6000);
          lanes[index] = {
            ...ship,
            x: ship.x + (route.x - ship.x) * a,
            z: ship.z + (route.z - ship.z) * a,
            h: ship.h + angleDelta(ship.h, route.h) * a,
          };
        } else {
          lanes[index] =
            since < 5500
              ? { ...ship, opacity: 1 - ease((since - 2500) / 3000) }
              : { ...route, opacity: ease((since - 5500) / 3000) };
        }
      }
    }
    return lanes;
  }
}
