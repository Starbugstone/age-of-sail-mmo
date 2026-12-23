import type { ShipMotionState } from '@aos/contracts';
import type { KrakenOrder, KrakenReport, KrakenWindow, MovementPlan } from '@aos/net-sync';
import { noteDeed } from '../captainLog/soloLog';
import { crewWorked } from '../company/soloCompany';
import { insideHunt } from '../kraken/huntChart';
import { openWaters } from '../kraken/schedule';
import type { SoloStore } from '../soloStore';
import type { SoloHunt } from './hunt';
import { readKraken, settleHunt } from './save';

/** As online: nobody joins in his last seconds. */
const LAST_ENTRY_MS = 20000;
/** Fetch the fight on the way in. At full sail that is about a minute before the rim. */
const FETCH_M = 2200;
const LOOK_MS = 1000;
const REPORT_MS = 200;

/** Each Kraken that is up. A stay cut short by a rest starts when he rises, which gives every hunt
 * its own start time and so its own id. */
export function kraken(now: number, rests: Readonly<Record<number, number>>) {
  return openWaters(now).flatMap((window, id) => {
    const startsMs = Math.max(window.startsMs, rests[id] ?? 0);
    return startsMs > now ? [] : [{ id, window: { ...window, startsMs, maxParticipants: 1, rewardPerExtraSilver: 0 } }];
  });
}

export interface SoloSea {
  store: SoloStore;
  refits(): readonly string[];
  motion(): ShipMotionState;
  /** The chart and the helm. */
  report(report: KrakenReport | undefined, at: number, plan: MovementPlan): void;
  /** The scene. During a hunt it follows every frame. */
  stage(report: KrakenReport | undefined, at: number): void;
  /** The hold changed. */
  cargo(): void;
  /** The ship's place is saved with the hunt, so a reload finds her where she fought. */
  place(): void;
}

/** Finds the two Kraken for a solo voyage and fetches their rules near a hunting ground. Sailing
 * elsewhere costs one look at the schedule a second. */
export function soloKraken(sea: SoloSea) {
  const { store } = sea;
  let saved = readKraken(store);
  let hunt: SoloHunt | undefined;
  let rulebook: { SoloHunt: typeof SoloHunt } | undefined;
  let fetching = false;
  let lookedAt = -Infinity;
  let toldAt = -Infinity;
  let retryAt = -Infinity;
  let told = '';
  let cursor = 0;
  let rev = 0;

  function fetchRules() {
    if (rulebook || fetching) return;
    fetching = true;
    // A failed download is asked for again at the next look.
    void import('./hunt')
      .then((module) => (rulebook = module))
      .catch(() => undefined)
      .finally(() => (fetching = false));
  }
  function idle(now: number): MovementPlan {
    const { pos, headingRad } = sea.motion();
    const start = { x: pos.x, z: pos.z, h: headingRad, v: 0 };
    return {
      v: 1,
      actorId: 0,
      sceneId: 'solo',
      epoch: 1,
      rev: ++rev,
      t0: now,
      start,
      legs: [],
      endMs: now,
      end: 'open',
    };
  }
  function resume(now: number) {
    const last = saved.hunt!;
    // He moved on while the game was closed.
    let gone = now >= last.window.endsMs;
    if (!gone) {
      if (!rulebook) return fetchRules();
      try {
        hunt = rulebook.SoloHunt.resume(store, last, sea.refits(), sea.motion());
      } catch {
        gone = true;
      }
    }
    if (gone) settleHunt(store, last, 0, 0);
    saved = readKraken(store);
    saved.hunt = undefined;
  }
  function look(now: number, ashore: boolean) {
    if (saved.hunt) return resume(now);
    const { pos } = sea.motion();
    const range = ({ x, z }: KrakenWindow) => Math.hypot(x - pos.x, z - pos.z);
    const up = kraken(now, saved.rests ?? {}).sort((a, b) => range(a.window) - range(b.window));
    const [nearest, ...others] = up;
    const report = nearest && { window: nearest.window, others: others.map((k) => k.window) };
    const news = up.map((k) => k.window.startsMs).join();
    if (news !== told) {
      told = news;
      sea.report(report, now, idle(now));
    }
    sea.stage(report, now);
    if (!nearest || range(nearest.window) > FETCH_M) return;
    fetchRules();
    if (!rulebook || ashore || !insideHunt(nearest.window, pos) || now + LAST_ENTRY_MS >= nearest.window.endsMs) return;
    const at = { kraken: nearest.id, window: nearest.window };
    hunt = rulebook.SoloHunt.begin(store, at, sea.refits(), sea.motion(), now);
  }
  function follow(now: number, fight: SoloHunt) {
    if (fight.cursor !== cursor && now >= retryAt) {
      try {
        const silver = fight.keep(now);
        sea.place();
        if (silver) {
          noteDeed(store, { type: 'kraken' }, now);
          crewWorked(store, 'kraken_prize', { total: silver });
        }
      } catch {
        retryAt = now + LOOK_MS;
      }
    }
    // Storage is full. No prize is shown before it is saved.
    if (!fight.fighting && !fight.over) return;
    const report = fight.report(now);
    sea.stage(report, now);
    if (fight.cursor !== cursor || now - toldAt >= REPORT_MS || now < toldAt) {
      cursor = fight.cursor;
      toldAt = now;
      sea.report(report, now, { ...fight.plan(now, sea.motion()), rev: ++rev });
    }
    if (!fight.over) return;
    hunt = undefined;
    cursor = 0;
    told = '';
    lookedAt = now;
    saved = readKraken(store);
  }
  return {
    get fighting() {
      return !!hunt?.fighting;
    },
    step: (before: ShipMotionState, next: ShipMotionState) => hunt?.step(before, next) ?? next,
    /** Once a frame, after the ship has moved. */
    frame(now: number, ashore: boolean) {
      if (!hunt && Math.abs(now - lookedAt) >= LOOK_MS) {
        lookedAt = now;
        look(now, ashore);
      }
      if (hunt) follow(now, hunt);
    },
    order(command: KrakenOrder, now: number) {
      if (!hunt) throw Error('The hunt is not ready.');
      const receipt = hunt.order(command, now, sea.motion());
      if (receipt.opened) sea.cargo();
      return receipt;
    },
    /** The regular save of the voyage. */
    keep(now: number) {
      try {
        if (hunt?.fighting) hunt.keep(now, true);
      } catch {
        /* Private browsing. */
      }
    },
  };
}
