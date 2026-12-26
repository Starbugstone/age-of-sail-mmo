import { scheduleHash } from '@aos/contracts';
import { goodsById, trade } from '../markets';
import { boardRank, callings, spans, windowTicks, workById, works, type Offer, type SpanId } from './callingRules';

/** Ports and places, by number in `nodes`, with the kilometres to each (seaways.json). */
export interface Seaways {
  readonly nodes: readonly string[];
  readonly from: Readonly<
    Record<string, Readonly<Partial<Record<SpanId | 'near', readonly (readonly number[])[]>>> | undefined>
  >;
}
const tickMs = 1_800_000;

/** What `home` makes that `there` lists and does not make itself. Luxuries stay out: too dear for a first purse. */
export function goodsFor(home: string, there: string): string[] {
  const [from, to] = [trade(home), trade(there)];
  const listed = [...to.staples, ...to.wants];
  return [from.export, ...from.makes].filter(
    (id) => id !== to.export && listed.includes(id) && goodsById.get(id)!.class !== 'luxury',
  );
}

/**
 * The papers on a port's board. A function of its arguments alone: the same for every captain, page
 * and retry. Mirrors App\Calling\Boards.
 */
export function offersAt(
  sea: Seaways,
  rankOf: (id: string) => number,
  seed: number | null,
  port: { readonly id: string; readonly rank: number },
  utcMs: number,
): Offer[] {
  const rows = sea.from[port.id];
  if (port.rank > boardRank || !rows) return [];
  const key = 'work/' + (seed ?? 'public') + '/' + port.id;
  const draw = (salt: string, of: number) => scheduleHash(key + '/' + salt) % of;
  const phase = draw('phase', windowTicks);
  const window = Math.floor((Math.floor(utcMs / tickMs) - phase) / windowTicks);
  const until = (phase + (window + 1) * windowTicks) * tickMs;
  const first = draw(String(window), callings.length);
  const papers: Offer[] = [];

  spans.forEach((slot, i) => {
    const salt = window + '/' + slot.id;
    const pick = <T>(all: readonly T[], what: string) => all[draw(salt + '/' + what, all.length)]!;
    // Where a coast has nothing at this distance, the next longer passage takes the place, then a shorter one.
    for (const span of [...spans.slice(i), ...spans.slice(0, i).reverse()])
      for (let c = 0; c < callings.length; c++) {
        const { id: calling } = callings[(first + 2 * i + c) % callings.length]!;
        if (papers.some((p) => workById.get(p.work)!.calling === calling)) continue;
        const own = works.filter((w) => w.calling === calling && w.legs.length <= slot.legs);
        const turn = draw(salt + '/work', own.length);
        for (let w = 0; w < own.length; w++) {
          const work = own[(turn + w) % own.length]!;
          const nearOf = (there: string) =>
            (sea.from[there]?.near ?? []).filter(([node]) => sea.nodes[node!] !== port.id);
          const wantsNear = work.legs.includes('near') || work.ends.some((e) => e.to === 'near');
          const fits = (rows[span.id] ?? []).filter(([node]) => {
            const there = sea.nodes[node!]!;
            const rank = rankOf(there);
            return (
              (work.there === 'port' ? rank > 0 : rank <= 1) &&
              !papers.some((p) => p.there === there) &&
              (!wantsNear || nearOf(there).length > 0) &&
              (!work.legs.includes('sell') || goodsFor(port.id, there).length > 0)
            );
          });
          if (!fits.length) continue;
          const [node, km] = pick(fits, 'there');
          const there = sea.nodes[node!]!;
          const near = wantsNear ? pick(nearOf(there), 'near') : null;
          papers.push({
            key: port.id + '/' + window + '/' + slot.id,
            work: work.id,
            span: span.id,
            home: port.id,
            there,
            near: near && sea.nodes[near[0]!]!,
            good: work.legs.includes('sell') ? pick(goodsFor(port.id, there), 'good') : null,
            km: km!,
            nearKm: near?.[1] ?? 0,
            until,
          });
          return;
        }
      }
  });
  return papers;
}
