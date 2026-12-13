import { loadLabTradeData, patrol, type Encounter } from '@aos/trade-lab';

const goods = loadLabTradeData();

export function defeatRecap(e: Pick<Encounter, 'event' | 'amount' | 'impact' | 'plunder'>): string {
  const cause =
    e.event === 'overrun'
      ? 'boarding party overran the deck'
      : e.event === 'ram'
        ? 'collision'
        : e.event === 'repelled'
          ? 'boarding repelled'
          : e.event === 'block'
            ? 'cannon hit through brace'
            : 'cannon hit';
  const damage = e.event === 'ram' ? e.impact?.taken : e.amount;
  const lost =
    e.plunder &&
    Object.entries(e.plunder).map(([id, n]) => {
      const item = goods.commodity(id)!;
      return n + ' ' + (n === 1 ? item.unit : item.unitPlural) + ' of ' + item.name.toLowerCase();
    });
  const cargo = !lost ? 'Cargo loss unrecorded.' : lost.length ? 'Lost ' + lost.join(', ') + '.' : 'No cargo lost.';
  return `Plundered by ${patrol.name} · ${cause}${damage ? ' −' + damage : ''}. Your hull fell to 0. Rescued with ${patrol.rescueHull} hull. ${cargo}`;
}
