import type { ShipMotionState } from '@aos/contracts';
import type { KrakenOrder, KrakenReport, KrakenWindow, MovementPlan } from '@aos/net-sync';
import { insideHunt } from '../kraken/huntChart';
import { openWaters } from '../kraken/schedule';
import { savedRefits, type Refit } from '../shipyard';
import type { SoloStore } from '../soloStore';
import type { SoloHunt } from './hunt';
import { readKraken, settleHunt, type KrakenSave, type SavedHunt } from './save';

/** As online: no hunt begins in his last seconds. One already begun may still be taken up. */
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
  /** The refits aboard as a hunt begins or goes on. Another tab may have fitted some since the page opened. */
  refitted(refits: readonly Refit[]): void;
  motion(): ShipMotionState;
  /** The chart and the helm. */
  report(report: KrakenReport | undefined, at: number, plan: MovementPlan): void;
  /** The scene. During a hunt it follows every frame. */
  stage(report: KrakenReport | undefined, at: number): void;
  /** What the ship carries changed: the hold, or the guns. */
  cargo(): void;
  /** The ship's place is saved with the hunt, so a reload finds her where she fought. */
  place(): void;
  /** A word to the captain. */
  say(text: string): void;
}

/** Finds the two Kraken for a solo voyage and fetches their rules near a hunting ground. Sailing
 * elsewhere costs one look at the schedule a second. */
export function soloKraken(sea: SoloSea) {
  const { store } = sea;
  /** The page opened in the middle of a hunt. */
  let left = !!readKraken(store).hunt;
  /** The hunt that another tab took from this one. Forgotten when the captain asks for it here again. */
  let lost = 0;
  let hunt: SoloHunt | undefined;
  let rulebook: { SoloHunt: typeof SoloHunt } | undefined;
  let fetching = false;
  let lookedAt = -Infinity;
  let toldAt = -Infinity;
  let failedAt = -Infinity;
  /** The Kraken that the chart was last told of. Undefined while the helm still shows a fight. */
  let told: string | undefined = '';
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
  function refits() {
    const aboard = savedRefits(store);
    sea.refitted(aboard);
    sea.cargo();
    return aboard;
  }
  /** Takes up a hunt from the save, or lets it go when he moved on meanwhile or it cannot be read. */
  function resume(now: number, last: SavedHunt, seen: KrakenSave) {
    const up = now < last.window.endsMs;
    if (up && !rulebook) return fetchRules();
    const next = up ? rulebook!.SoloHunt.resume(store, last, refits(), sea.motion(), now) : undefined;
    take(next, seen, () => {
      settleHunt(store, last, 0, 0, now);
      if (up) sea.say('The hunt you left could not be read. The Kraken is still about.');
    });
  }
  /** While storage is full, or when another tab was quicker, nothing begins. The next look tries again. */
  function take(next: SoloHunt | undefined, seen: KrakenSave, orElse?: () => void) {
    try {
      if (next) next.take(seen);
      else orElse?.();
      hunt = next;
      left = false;
    } catch {
      /* Not saved, so not begun. */
    }
  }
  function look(now: number, ashore: boolean) {
    // Another tab may have fought since the last look.
    const seen = readKraken(store);
    const { rests = {}, hunt: held } = seen;
    const { pos } = sea.motion();
    // Another tab may have sailed away since and saved her place. He waits in his ring for her return.
    left &&= !!held && (now >= held.window.endsMs || insideHunt(held.window, pos));
    if (left) return resume(now, held!, seen);
    const range = ({ x, z }: KrakenWindow) => Math.hypot(x - pos.x, z - pos.z);
    const up = kraken(now, rests).sort((a, b) => range(a.window) - range(b.window));
    const [nearest, ...others] = up;
    if (!nearest || !insideHunt(nearest.window, pos)) lost = 0;
    const report = nearest && { window: nearest.window, others: others.map((k) => k.window) };
    const news = up.map((k) => k.window.startsMs).join();
    if (news !== told) {
      told = news;
      sea.report(report, now, idle(now));
    }
    sea.stage(report, now);
    if (!nearest || range(nearest.window) > FETCH_M) return;
    fetchRules();
    if (!rulebook || ashore || !insideHunt(nearest.window, pos)) return;
    const { startsMs } = nearest.window;
    if (startsMs === lost) return;
    if (held?.window.startsMs === startsMs) return resume(now, held, seen);
    if (now + LAST_ENTRY_MS >= nearest.window.endsMs) return;
    const at = { kraken: nearest.id, window: nearest.window };
    take(rulebook.SoloHunt.begin(store, at, refits(), sea.motion(), now), seen);
  }
  function leave(now: number) {
    hunt = undefined;
    cursor = 0;
    told = undefined;
    lookedAt = now;
  }
  function follow(now: number, fight: SoloHunt) {
    if (fight.cursor !== cursor && Math.abs(now - failedAt) >= LOOK_MS) {
      try {
        fight.keep(now);
        sea.place();
      } catch {
        failedAt = now;
      }
    }
    // Storage is full. No prize is shown before it is saved.
    if (!fight.fighting && !fight.over) return;
    // A fight that another tab took over goes on there, whatever became of it here.
    if (!fight.lost) {
      const report = fight.report(now);
      sea.stage(report, now);
      if (fight.cursor !== cursor || now - toldAt >= REPORT_MS || now < toldAt) {
        cursor = fight.cursor;
        toldAt = now;
        sea.report(report, now, { ...fight.plan(now, sea.motion()), rev: ++rev });
      }
    }
    if (!fight.over) return;
    leave(now);
    if (!fight.lost) return;
    lost = fight.id;
    sea.say(
      readKraken(store).hunt?.window.startsMs === lost
        ? 'Another tab has taken over this hunt. To take it back, sail out of the ring and in again, or leave this tab and return.'
        : 'This hunt ended in another tab.',
    );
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
    /** The captain came back to this tab, so a hunt that another tab took over may go on here. */
    shown(now: number) {
      this.keep(now);
      if (hunt?.lost) leave(-Infinity);
      lost = 0;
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
