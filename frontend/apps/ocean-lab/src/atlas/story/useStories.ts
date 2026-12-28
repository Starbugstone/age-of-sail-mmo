import { computed, onScopeDispose, shallowRef, watch, type Ref } from 'vue';
import type { Vec2 } from '@aos/contracts';
import { readNews } from '../captainLog/serverLog';
import type { Town } from '../chart';
import { loadLater, twice } from '../later';
import { mass, soloInventory, soloPart, type Manifest } from '../markets';
import type { Moment } from '../captainLog/moments';
import { newCommandId, OrderRefused, read, requestInventory } from '../marketRequest';
import { steps } from '../fleetStanding';
import type { Outpost } from '../outposts';
import type { Giver, QuestMark } from '../quest/questMark';
import type { Reading } from '../sailing';
import { memoryStore, type SoloStore } from '../soloStore';
import { TIMEOUT_MS } from '../../apiRequest';
import { growingWait } from '../growingWait';
import { unansweredOrders } from '../unanswered';
import { SETTLED_MS } from '../useRereads';
import type { Dress } from './dress';
import type * as Engine from './engine';
import { applyStory, type ServerStory, type StoryNews } from './serverStory';
import type { Regard } from './storyData';
import type { Situation } from './storyRules';
import type { Tale } from './tale';
import type { QuestPin } from '../quest/questPins';

const LOOK_MS = 1000;
/** How often the server is asked whether something waits at sea, once it is time. */
const ASK_MS = 180_000;
/** An order without an answer can no longer reach the server once it is this old. */
const GONE_MS = TIMEOUT_MS + SETTLED_MS;
/** Thanks older than this are no news: they were earned before this page could tell of them. */
const FRESH_MS = 86_400_000;

/** Something the captain may open here, or sail to. */
export interface Call {
  readonly kind: 'meet' | 'sail' | 'sight' | 'greeting';
  readonly id: string;
  readonly title: string;
  readonly line: string;
  readonly at?: Vec2;
  readonly rangeM?: number;
  readonly tone?: Regard['tone'];
  readonly mark?: QuestMark;
  /** A promise whose place is still far off. It can wait for what is near. */
  readonly far?: boolean;
}
/** What a choice came to, as the outcome page shows it. */
export interface Told {
  readonly encounter: string;
  readonly choice: string;
  readonly end: number;
  readonly silverMinor: number;
  readonly standing: number;
  readonly goods: Readonly<Record<string, number>>;
  /** She sails on the side of the Pirates, so standing with Merchants is what she loses by. */
  readonly pirate?: boolean;
}
interface StoryReceipt {
  encounter: string;
  choice: string;
  end: number;
  silverMinor: number;
  change: number;
  [good: `good:${string}`]: number;
}

/**
 * The captain's stories on this page (docs/stories.md). Solo and as a guest the rules run here and
 * the result lies beside the purse. Online the server decides everything: this mirrors its state to
 * show what waits, and asks nothing of its own while sailing.
 */
export function useStories(o: {
  online: boolean;
  /** The online captain this tab sails, when it is known. */
  captain: number | null;
  store: SoloStore;
  /** Where this browser keeps an order until its answer is here. */
  settings: SoloStore;
  /** The story that is open on the screen: it tells what came of it itself. */
  reading(): string | undefined;
  tell(news: readonly Moment[]): void;
  ship: Ref<Reading | undefined>;
  docked: Ref<Town | Outpost | undefined>;
  /** A fight, a chase or a berth in hand: no new story begins. */
  busy(): boolean;
  /** Whether a point is clear sea, for solo offers. */
  water: (x: number, z: number, roomM: number) => boolean;
  /** The log carries the stories, so a missed change reads both again. False when that failed. */
  refetch(): Promise<boolean>;
  cargo(kg: number): void;
  standing(value: unknown): void;
  /** Where the fleet stands now. */
  fleet: () => number;
}) {
  const engine = shallowRef<typeof Engine>();
  const known = shallowRef<ServerStory>();
  let stale = false;
  /** The newest version any answer has named. One in between, come late, does not make the page current. */
  let newest = -1;
  let heardAt = -Infinity;
  let askedAt = -Infinity;
  let asking = false;
  let berthed: string | null = null;
  const clock = shallowRef<Situation>();
  /** What a story has put on the water near her. */
  const tale = computed<Tale | undefined>((held) => {
    const at = clock.value;
    return at && known.value && engine.value?.taleAt(held, known.value.state, at.now, at, o.water);
  });
  /** The scene to draw there: that story, or the end of the one just decided. */
  const scene = computed<Tale | undefined>((last) => {
    const at = clock.value;
    return at && known.value && engine.value?.sceneAt(last, tale.value, known.value.state, at.now, at);
  });

  const berth = () => (o.docked.value && !('crew' in o.docked.value) ? o.docked.value.id : null);
  function situation(ship: Reading): Situation {
    return {
      x: ship.pos.x,
      z: ship.pos.z,
      headingRad: ship.headingRad,
      docked: berth(),
      night: ship.phase === 'Night',
      now: Math.floor(ship.utcMs),
    };
  }
  function here() {
    if (!o.ship.value) throw Error('Waiting for the ship.');
    return situation(o.ship.value);
  }
  const keepSolo = (story: { seed: number; state: ServerStory['state']; dress: string }) => {
    known.value = { version: 0, state: story.state, dress: story.dress, others: [] };
  };
  async function open() {
    const loaded = await import('./engine');
    if (!o.online) {
      const story = loaded.readSoloStory(o.store);
      // Kept at once, so that a reload cannot draw another fate.
      loaded.saveSoloStory(o.store, story);
      keepSolo(story);
    }
    engine.value = loaded;
    thank();
    thanks();
  }
  function heard(news: StoryNews) {
    newest = Math.max(newest, news.version);
    const next = applyStory(known.value, news);
    if (next) {
      known.value = next;
      stale = next.version < newest;
      thanks();
    } else if (!stale) {
      stale = true;
      void o.refetch();
    }
  }

  /** Solo, the same moments as the server's: a new berth, or a while at sea. */
  function draw(at: Situation) {
    const { offer, readSoloStory, saveSoloStory, storyRules } = engine.value!;
    if (at.docked && at.docked === berthed) return;
    berthed = at.docked;
    const story = readSoloStory(o.store);
    const next = offer(story.state, story.seed, at, (x, z) => o.water(x, z, storyRules.sea.waterM));
    if (next === story.state) return;
    saveSoloStory(o.store, { ...story, state: next });
    keepSolo({ ...story, state: next });
  }
  function ask(at: Situation, rangeM: number) {
    const { storyRules: rules } = engine.value!;
    const { open: held, seaAt } = known.value!.state;
    const away =
      held?.at === 'sea' && Math.hypot(held.x - at.x, held.z - at.z) <= rules.sea.lostM && at.now <= held.until;
    if (at.docked || away || at.now < seaAt || rangeM < rules.sea.clearM || at.now - askedAt < ASK_MS) return;
    askedAt = at.now;
    asking = true;
  }
  watch(
    () => o.ship.value?.ready || undefined,
    () => void loadLater([open]),
    { once: true },
  );
  watch(o.ship, (ship) => {
    if (!ship?.ready || Math.abs(ship.utcMs - heardAt) < LOOK_MS) return;
    heardAt = ship.utcMs;
    const at = situation(ship);
    clock.value = at;
    if (!engine.value || !known.value) return;
    void recover(at.now);
    if (o.busy()) return;
    if (o.online) ask(at, ship.range);
    else if (!o.docked.value || at.docked) draw(at);
  });

  /** Somebody who waits for what was begun, against somebody new. */
  const markOf = (id: string): QuestMark =>
    known.value?.state.threads.some((t) => t.id === id || t.missed === id) ? 'return' : 'offer';
  /** Everybody with a story on the quay where she lies, in the order `call` opens them. */
  const givers = computed<readonly Giver[]>(() => {
    const rules = engine.value;
    const at = clock.value;
    if (!rules || !at?.docked || !known.value || at.docked !== berth()) return [];
    return rules.waiting(known.value.state, at).flatMap((id) => {
      const tale = rules.encounterById.get(id);
      return tale
        ? [{ key: 'story:' + id, mark: markOf(id), who: tale.who, title: tale.title, from: 'story', id }]
        : [];
    });
  });
  /** Everybody who waits elsewhere, and what waits on the water near her. */
  const pins = computed<readonly QuestPin[]>(() => {
    const at = clock.value;
    const rules = engine.value;
    if (!at || !rules || !known.value) return [];
    const kept = rules.promises(known.value.state, at.now, o.water);
    const near = tale.value;
    return near && !kept.some(({ key }) => key === near.id)
      ? [...kept, { key: near.id, mark: near.mark, title: near.title, at: near.at }]
      : kept;
  });
  const call = computed<Call | null>(() => {
    const rules = engine.value;
    const at = clock.value;
    const ship = o.ship.value;
    if (!rules || !at || !ship || !known.value || at.docked !== berth()) return null;
    const { state } = known.value;
    // What lies on the water is opened from beside it. Until then the card leads there.
    const seen = at.docked ? undefined : tale.value;
    const near = seen ? Math.hypot(seen.at.x - at.x, seen.at.z - at.z) : Infinity;
    const waits = rules
      .waiting(state, at)
      .filter((id) => at.docked || (id === seen?.id && near <= rules.storyRules.sea.hailM));
    // A name from another release, or from a damaged save, hides none of the others.
    const first = waits.map((id) => rules.encounterById.get(id)).find((known) => known);
    if (first) return { kind: 'meet', id: first.id, title: first.title, line: first.who, mark: markOf(first.id) };
    const far = seen?.mark === 'return' && near > rules.storyRules.placeM;
    const lead: Call | undefined = seen && {
      kind: 'sail',
      id: seen.id,
      title: seen.title,
      line: '',
      at: rules.alongside(seen, at),
      rangeM: near,
      mark: seen.mark,
      far,
    };
    if (lead && !far) return lead;
    const sight = o.docked.value && !at.docked ? null : rules.sightHere(state, at);
    if (sight) {
      const still = !!at.docked || ship.anchored || ship.speed <= rules.storyRules.findKn;
      return {
        kind: 'sight',
        id: sight,
        title: rules.sightName(sight),
        line: still ? '' : 'Heave to for a proper look',
      };
    }
    if (lead) return lead;
    const greeting = at.docked && rules.regard(state, at.docked);
    return greeting ? { kind: 'greeting', id: at.docked, title: '', line: greeting.words, tone: greeting.tone } : null;
  });

  /** An order stays the same, with its number and epoch, until the server has answered it, so a lost answer cannot spend twice. */
  interface Sent {
    readonly commandId: string;
    readonly epoch: number;
    readonly encounter: string;
    readonly choice: string;
    /** The side of the fleet before it, which says whether its move was a gain. */
    readonly pirate: boolean;
    /** When it last went out, by this browser's clock. */
    readonly atMs: number;
  }
  const notes = o.online && !o.captain ? memoryStore() : o.settings;
  const sentKey = 'maestrale.captain.story.sent.v1.' + (o.captain ?? 'solo');
  const orders = unansweredOrders<Sent>(notes, sentKey, (saved) => {
    const s = saved as Partial<Sent> | null;
    return s?.commandId && s.epoch && s.encounter && s.choice
      ? ({ atMs: 0, ...s, pirate: s.pirate === true } as Sent)
      : undefined;
  });
  const sentTo = (encounter: string) => orders.all().filter((s) => s.encounter === encounter);
  /** The captain knows what came of it. */
  const acknowledge = (encounter: string) => sentTo(encounter).forEach((s) => orders.drop(s.commandId));
  let pending = false;
  const waits = new Map<string, ReturnType<typeof growingWait>>();
  /** What came of a choice whose page is closed. It is written down before the order that asks for it is forgotten. */
  async function announce(told: Told) {
    const { storyMoment } = await twice(() => import('./outlook'));
    const state = known.value?.state;
    const moment = state && storyMoment(told.encounter, told, state, clock.value?.now ?? Date.now());
    if (!moment) return;
    o.tell([moment]);
    acknowledge(told.encounter);
  }
  /** The server settled a choice and its answer never got here: a lost connection, or a reload. The same order brings the same receipt. */
  async function recover(now: number) {
    if (pending) return;
    const sent = orders.all().find(({ commandId, encounter }) => {
      if (o.reading() === encounter || !settled(encounter)) return false;
      if (!waits.has(commandId)) waits.set(commandId, growingWait());
      return waits.get(commandId)!.over(now);
    });
    if (!sent) return;
    waits.get(sent.commandId)!.begin(now);
    await choose(sent.encounter, sent.choice)
      .then(announce)
      .catch(() => undefined);
  }
  const settled = (encounter: string) => known.value!.state.done.some(([id]) => id === encounter);
  /** Reads what the server has now. A choice that it never got, and can no longer get, bars the others no more. */
  async function renew() {
    if (!o.online) return true;
    const begun = Date.now();
    if (!(await o.refetch())) return false;
    for (const { commandId, encounter, atMs } of orders.all())
      if (known.value && !settled(encounter) && begun - atMs >= GONE_MS) orders.drop(commandId);
    return true;
  }
  /** A town in trouble thanks a captain with its sale, so no page of a story is open to say so. */
  function thanks() {
    const row = known.value?.state.done.find(([id]) => id === 'town-crisis');
    if (!row || !engine.value || (clock.value?.now ?? Date.now()) - row[3] > FRESH_MS) return;
    void announce({ encounter: row[0], choice: row[1], end: row[2], silverMinor: 0, standing: 0, goods: {} });
  }
  const unanswered = (encounter: string) => sentTo(encounter)[0]?.choice;
  async function choose(encounter: string, choice: string): Promise<Told> {
    const pirate = o.fleet() <= -steps.member;
    if (!o.online) {
      const { soloChoose, readSoloStory } = engine.value!;
      const { story, told, standing } = soloChoose(o.store, readSoloStory(o.store), here(), encounter, choice);
      keepSolo(story);
      o.standing(standing);
      o.cargo(mass(soloInventory(o.store).hold));
      const end = story.state.done.at(-1)![2];
      return {
        encounter,
        choice,
        end,
        silverMinor: told.silverMinor,
        standing: told.standing,
        goods: told.goods,
        pirate,
      };
    }
    const last = sentTo(encounter).find((s) => s.choice === choice);
    const order = last ?? { commandId: newCommandId(), epoch: epoch(), encounter, choice, pirate };
    orders.keep({ ...order, atMs: Date.now() });
    pending = true;
    try {
      const { receipt } = await read<{ receipt: StoryReceipt }>('captain/story/choice', {
        commandId: order.commandId,
        epoch: order.epoch,
        encounter,
        choice,
      });
      const goods = Object.fromEntries(
        Object.entries(receipt).flatMap(([key, units]) => (key.startsWith('good:') ? [[key.slice(5), units]] : [])),
      ) as Record<string, number>;
      return {
        encounter,
        choice,
        end: receipt.end,
        silverMinor: receipt.silverMinor,
        standing: receipt.change,
        goods,
        pirate: order.pirate,
      };
    } catch (e) {
      if (e instanceof OrderRefused) {
        orders.drop(order.commandId);
        // It never arrived before the ship came back under a new epoch: nothing was taken, so it goes out anew.
        if (e.refusal.code === 'superseded' && order.epoch !== epoch()) return choose(encounter, choice);
      }
      // The server may have settled it all the same, so the log reads the stories again until it is told.
      else stale = true;
      throw e;
    } finally {
      pending = false;
    }
  }
  function epoch() {
    const now = o.ship.value?.epoch;
    if (!now) throw Error('Waiting for the shared sea.');
    return now;
  }
  async function look(sight: string) {
    if (o.online) {
      await read('captain/story/finds', { epoch: epoch(), sight });
      return;
    }
    const { find, readSoloStory, saveSoloStory } = engine.value!;
    const story = readSoloStory(o.store);
    const next = { ...story, state: find(story.state, here(), sight) };
    saveSoloStory(o.store, next);
    keepSolo(next);
  }
  async function wear(dress: Dress) {
    if (o.online) {
      await read('captain/story/dress', { dress });
      return;
    }
    const { dressCode, readSoloStory, saveSoloStory } = engine.value!;
    const next = { ...readSoloStory(o.store), dress: dressCode(dress) };
    saveSoloStory(o.store, next);
    keepSolo(next);
  }
  /** Solo, the thanks of a town that this captain's own sales helped (crisis/crisisRules.ts). Online the server writes them. */
  function thank() {
    if (o.online || !engine.value) return;
    const { readSoloStory, saveSoloStory, thanked } = engine.value;
    const story = readSoloStory(o.store);
    const state = thanked(story.state, soloPart(o.store)?.thanked);
    if (state === story.state) return;
    saveSoloStory(o.store, { ...story, state });
    keepSolo({ ...story, state });
    thanks();
  }
  /** What the captain can lay out now. Online the answer also sets the purse on the plate. */
  async function means(): Promise<Manifest> {
    if (!o.online) return soloInventory(o.store);
    const inventory = await requestInventory();
    o.cargo(mass(inventory.hold));
    return inventory;
  }
  if (o.online) {
    readNews('story', heard);
    onScopeDispose(() => readNews('story', undefined));
  }
  return {
    state: computed(() => known.value?.state),
    others: computed(() => known.value?.others ?? []),
    dress: computed(() => known.value?.dress ?? ''),
    worn: computed((): Dress => engine.value?.dressOf(known.value?.dress) ?? {}),
    now: () => clock.value?.now ?? Date.now(),
    call,
    givers,
    tale,
    scene,
    pins,
    choose,
    /** For a page that closed before its answer came. */
    announce,
    /** The choice that was sent here and has no answer yet: it can be asked for again. */
    unanswered,
    acknowledge,
    look,
    wear,
    thank,
    means,
    /** Online, reads what the fleet's other captains chose meanwhile, for the preview of a choice. False when that failed. */
    renew,
    version: () => (stale ? -1 : (known.value?.version ?? -1)),
    /** Whether the next poll should ask the server what waits at sea. */
    asks() {
      const wanted = asking;
      asking = false;
      return wanted;
    },
  };
}
export type Stories = ReturnType<typeof useStories>;
