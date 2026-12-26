import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue';
import { towns } from '../directory';
import { distance } from '../geography';
import { measured, renown, type LogState } from '../captainLog/logRules';
import type { Moment } from '../captainLog/moments';
import { readNews } from '../captainLog/serverLog';
import type { Town } from '../chart';
import { soloTill } from '../markets';
import { newCommandId, OrderRefused, read } from '../marketRequest';
import type { Outpost } from '../outposts';
import type { Reading } from '../sailing';
import { learnPrices } from '../soloBook';
import { savedElsewhere, type SoloStore } from '../soloStore';
import { silver } from '../useFactionSignals';
import { useRereads } from '../useRereads';
import { berths, emptyCompany, level, letters, officerById, type Company, type OfficerId } from './companyRules';
import { onCompany, readSoloCompany, soloCompanyKey, soloDocked, soloOrder, type CompanyOrder } from './soloCompany';
import { createSpeech, remark } from './speech';

const LOOK_MS = 2000;
/** A home port comes in sight, a sale is fat and a net is heavy from here. */
const HOME_M = 4000;
const FAT_SALE = 10_000;
const HEAVY_NET = 7;

/**
 * The officers on this page (docs/ships-company.md). Solo and as a guest the same rules keep them
 * beside the purse. Online the server decides: this reads the company once, then follows the answers
 * that change it, and never says what an officer did.
 */
export function useCompany(o: {
  online: boolean;
  /** Whether the shared sea answers. */
  live: Readonly<Ref<boolean>>;
  store: SoloStore;
  ship: Ref<Reading | undefined>;
  docked: Ref<Town | Outpost | undefined>;
  log: Ref<LogState>;
  logLoaded: Ref<boolean>;
  tell: (news: readonly Moment[]) => void;
  /** What the captain has learnt in a calling works beside them (calling/useCallings.ts). */
  traits: Ref<readonly string[]>;
}) {
  const company = shallowRef<Company>(o.online ? emptyCompany : readSoloCompany(o.store));
  const loaded = ref(!o.online);
  const failure = ref('');
  const sending = ref(false);
  const speech = createSpeech();
  /** The order without an answer yet. It goes out again exactly as it was sent, epoch included. */
  let retry: { key: string; sent: CompanyOrder & { commandId: string; epoch: number } } | undefined;
  let reading = false;
  let lookedAt = 0;
  const places = computed(() => berths(renown(o.log.value)));

  /** What changed since the page last looked, in the officers' own words. */
  function follow(next: Company) {
    const last = company.value;
    if (next.rev <= last.rev && loaded.value) return;
    company.value = next;
    if (!loaded.value) return;
    const news = next.met.filter((id) => !last.met.includes(id)).flatMap((id) => remark(id, 'found'));
    if (next.paid && (next.port !== last.port || next.paid !== last.paid))
      news.push({ kind: 'wages', title: silver(next.paid), detail: 'Paid to your officers', renown: 0 });
    news.push(...next.crew.filter((id) => !last.crew.includes(id)).flatMap((id) => remark(id, 'hired')));
    if (next.unpaid && !last.unpaid) news.push(...next.crew.slice(0, 1).flatMap((id) => remark(id, 'unpaid')));
    news.push(
      ...next.crew
        .filter((id) => last.crew.includes(id) && level(next, id) > level(last, id))
        .flatMap((id) => remark(id, 'grown')),
    );
    o.tell(news);
  }
  const asked = useRereads({ ...o, known: () => loaded.value, ask: fetchCompany });
  /** Whether the crew was read now. */
  async function fetchCompany() {
    return o.online && !reading && asked(readCompany);
  }
  async function readCompany() {
    reading = true;
    try {
      const { company: saved } = await read<{ company: Company | null }>('captain/company');
      follow(saved ?? emptyCompany);
      loaded.value = true;
      failure.value = '';
      return true;
    } catch (e) {
      failure.value = e instanceof Error ? e.message : 'The wardroom is out of reach.';
      return false;
    } finally {
      reading = false;
    }
  }
  /** Solo, a new port: whoever waits here is found, wages are paid and letters read. */
  function arrived(port: Town, now: number) {
    if (o.online) return;
    const before = readSoloCompany(o.store);
    soloDocked(
      o.store,
      port.id,
      (from) => distance(towns.find((t) => t.id === from)?.pos ?? port.pos, port.pos),
      () => soloTill(o.store),
    );
    const after = readSoloCompany(o.store);
    if (after.port !== before.port)
      for (const id of letters(after, port, before.port, towns, now)) learnPrices(o.store, id, 'letter', now);
  }
  async function order(request: CompanyOrder) {
    const port = o.docked.value;
    if (sending.value) return;
    failure.value = '';
    if (!port || 'crew' in port) {
      failure.value = 'Dock at a town first.';
      return;
    }
    sending.value = true;
    let again = false;
    try {
      if (o.online) {
        const key = JSON.stringify(request);
        again = retry?.key === key;
        if (retry?.key !== key) {
          const epoch = o.ship.value?.epoch;
          if (!epoch) throw Error('Waiting for the shared sea.');
          retry = { key, sent: { ...request, commandId: newCommandId(), epoch } };
        }
        const reply = await read<{ company?: Company }>('captain/company', retry.sent);
        // The answer to an order the server already had is its receipt alone. Without the crew, ask again later.
        if (!reply.company && !(await fetchCompany())) loaded.value = false;
      } else soloOrder(o.store, port, request, () => soloTill(o.store));
      retry = undefined;
    } catch (e) {
      if (e instanceof OrderRefused) {
        retry = undefined;
        // The server may have taken the first try and refuse the second, for example after a new voyage began.
        if (again && !(await fetchCompany())) loaded.value = false;
      }
      failure.value = e instanceof Error ? e.message : 'The wardroom did not answer. Try again.';
    } finally {
      sending.value = false;
    }
  }

  const homeSeen = new Set<OfficerId>();
  watch(o.ship, (ship) => {
    if (!ship?.ready || ship.utcMs - lookedAt < LOOK_MS) return;
    lookedAt = ship.utcMs;
    if (!loaded.value || o.docked.value || !company.value.crew.length || ship.speed < 1) return;
    const native = company.value.crew.find(
      (id) => !homeSeen.has(id) && ship.range < HOME_M && officerById.get(id)!.home === ship.nearby.town.id,
    );
    if (native) {
      homeSeen.add(native);
      o.tell(speech.say(company.value, 'home', ship.utcMs, native));
    } else if (ship.seaState === 'storm') o.tell(speech.say(company.value, 'storm', ship.utcMs));
    else if (ship.phase === 'Night') o.tell(speech.say(company.value, 'night', ship.utcMs));
  });
  watch(o.log, (next, last) => {
    if (!o.logLoaded.value || !company.value.crew.length) return;
    const now = o.ship.value?.utcMs ?? Date.now();
    const rise = (measure: Parameters<typeof measured>[1]) => measured(next, measure) - measured(last, measure);
    const say = (...occasion: [Parameters<typeof speech.say>[1], OfficerId?]) =>
      o.tell(speech.say(company.value, occasion[0], now, occasion[1]));
    if (rise('outposts') > 0) say('outpost', 'surgeon');
    else if (rise('profitMinor') >= FAT_SALE) say('sale');
    else if (rise('fishUnits') >= HEAVY_NET) say('catch', 'fisher');
    else if (rise('species') > 0) say('sight', 'naturalist');
    else if (rise('places') > 0) say('sight', 'cartographer');
  });

  const stop = onCompany((store, next) => {
    if (!o.online && store === o.store) follow(next);
  });
  // The same solo voyage in another tab.
  const saved = (e: StorageEvent) => {
    if (savedElsewhere(e, soloCompanyKey)) company.value = readSoloCompany(o.store);
  };
  if (o.online) readNews('company', (next) => loaded.value && follow(next));
  else window.addEventListener('storage', saved);
  onScopeDispose(() => {
    stop();
    if (o.online) readNews('company', undefined);
    else window.removeEventListener('storage', saved);
  });

  return {
    company: computed<Company>(() => ({ ...company.value, traits: o.traits.value })),
    loaded,
    failure,
    sending,
    berths: places,
    arrived,
    order,
    fetchCompany,
  };
}
