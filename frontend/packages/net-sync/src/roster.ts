/**
 * The nearby ships of one scene, as the last sync reported them. Each actor has a RemoteTrack.
 * A ship that leaves the roster keeps playing its last plan while it fades, then it is removed.
 */
import type { RosterEntry } from './protocol';
import { RemoteTrack } from './remoteTrack';
import type { TrajectoryPose } from './trajectory';
import { resolveTuning, type NetSyncTuning } from './tuning';

export interface RosterChange {
  /** Actors seen for the first time: create their ship. */
  spawned: RosterEntry[];
  /** Known actors with a newer plan, a changed name, kind or hull, or restored while fading. */
  updated: RosterEntry[];
  /** Actors that just left the roster and started to fade. */
  departed: number[];
  /** Actors whose fade has finished: dispose of their ship. */
  removed: number[];
}

interface Actor {
  entry: RosterEntry;
  track: RemoteTrack;
  /** Server time the actor left the roster, or null while it is listed. */
  departedAtMs: number | null;
}

export class Roster {
  private readonly tuning: NetSyncTuning;
  private readonly actors = new Map<number, Actor>();

  constructor(tuning?: Partial<NetSyncTuning>) {
    this.tuning = resolveTuning(tuning);
  }

  /** Replace the roster with `entries`, received at server time `serverNow`. */
  apply(entries: readonly RosterEntry[], serverNow: number): RosterChange {
    const removed = this.sweep(serverNow);
    const change: RosterChange = { spawned: [], updated: [], departed: [], removed };
    const listed = new Set<number>();
    for (const entry of entries) {
      if (listed.has(entry.actorId)) continue;
      listed.add(entry.actorId);
      const actor = this.actors.get(entry.actorId);
      if (actor === undefined) {
        const track = new RemoteTrack(this.tuning);
        track.setPlan(entry.plan, serverNow);
        this.actors.set(entry.actorId, { entry, track, departedAtMs: null });
        change.spawned.push(entry);
        continue;
      }
      const restored = actor.departedAtMs !== null;
      const applied = actor.track.setPlan(entry.plan, serverNow);
      const relabelled =
        actor.entry.name !== entry.name ||
        actor.entry.kind !== entry.kind ||
        actor.entry.hullId !== entry.hullId ||
        actor.entry.offlineVoyage !== entry.offlineVoyage ||
        (actor.entry.away ?? false) !== (entry.away ?? false);
      actor.departedAtMs = null;
      actor.entry = applied === 'ignored' ? { ...entry, plan: actor.entry.plan } : entry;
      if (restored || relabelled || applied !== 'ignored') change.updated.push(actor.entry);
    }
    for (const [actorId, actor] of this.actors) {
      if (listed.has(actorId) || actor.departedAtMs !== null) continue;
      actor.departedAtMs = serverNow;
      change.departed.push(actorId);
    }
    return change;
  }

  /** Remove the actors whose fade has finished and return their ids. Safe to call every frame. */
  sweep(serverNow: number): number[] {
    const removed: number[] = [];
    for (const [actorId, actor] of this.actors) {
      if (actor.departedAtMs !== null && serverNow - actor.departedAtMs >= this.tuning.departFadeMs) {
        this.actors.delete(actorId);
        removed.push(actorId);
      }
    }
    return removed;
  }

  /** 1 while listed, falling to 0 over `departFadeMs` after leaving, 0 for an unknown actor. */
  opacity(actorId: number, serverNow: number): number {
    const actor = this.actors.get(actorId);
    if (actor === undefined) return 0;
    if (actor.departedAtMs === null) return 1;
    if (!(this.tuning.departFadeMs > 0)) return 0;
    const faded = (serverNow - actor.departedAtMs) / this.tuning.departFadeMs;
    return Math.min(Math.max(1 - faded, 0), 1);
  }

  /** Pose to draw for an actor at server time `serverNow`, or null for an unknown actor. */
  pose(actorId: number, serverNow: number): TrajectoryPose | null {
    return this.actors.get(actorId)?.track.pose(serverNow) ?? null;
  }

  entry(actorId: number): RosterEntry | null {
    return this.actors.get(actorId)?.entry ?? null;
  }

  /** Every actor that still has a ship, fading ones included. */
  actorIds(): number[] {
    return [...this.actors.keys()];
  }

  /** Forget everyone at once, for a scene change or a new join. Returns the ids dropped. */
  clear(): number[] {
    const ids = this.actorIds();
    this.actors.clear();
    return ids;
  }
}
