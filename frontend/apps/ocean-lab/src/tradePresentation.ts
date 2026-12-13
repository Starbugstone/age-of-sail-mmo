import { MAX_MINOR, MAX_TRADE_UNITS, type TradeLabData, type TradeLabSnapshot } from '@aos/trade-lab';

type MarketRow = TradeLabSnapshot['market'][number];

export function dockPresentation({ dock, docked, dockRefusal, fishing }: TradeLabSnapshot) {
  if (docked) return { action: '', reason: '' };
  if (!dock) return { action: '', reason: 'No harbour in reach.' };
  if (fishing.cast) return { action: '', reason: 'Haul the nets before docking.' };
  if (dockRefusal) return { action: '', reason: dockRefusal };
  return { action: `Dock at ${dock.name}`, reason: '' };
}

function countdown(seconds: number): string {
  const remaining = Math.ceil(seconds);
  return `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`;
}

export function fishingPresentation({ cast, ground, bout, cooldownSec, openGrounds }: TradeLabSnapshot['fishing']) {
  const cue = bout ? 'Birds working · tuna breaking' : '';
  if (cast) {
    return {
      name: cast.groundName,
      cue,
      action: 'haul' as const,
      enabled: cast.readyInSec === 0,
      button: cast.readyInSec > 0 ? `Haul in ${countdown(cast.readyInSec)}` : 'Haul',
      status: cast.readyInSec > 0 ? 'Nets out' : cast.fullInSec > 0 ? 'Ready to haul' : 'Nets full',
    };
  }
  if (!ground) return null;
  const open = openGrounds.includes(ground.id);
  return {
    name: cooldownSec > 0 ? `${ground.name} rests · ${countdown(cooldownSec)}` : ground.name,
    cue,
    action: 'cast' as const,
    enabled: open,
    button: 'Cast nets',
    status: !open && !cooldownSec ? 'No catch at this hour' : '',
  };
}

export function maxTradeQuantities(row: MarketRow, purseMinor: number) {
  return {
    buy: Math.min(MAX_TRADE_UNITS, row.room, Math.floor(Math.min(purseMinor, MAX_MINOR) / row.buyMinor)),
    sell: Math.min(MAX_TRADE_UNITS, row.held, Math.floor(MAX_MINOR / row.sellMinor)),
  };
}

export function comparePortPrices(data: TradeLabData, settlementId: string, row: MarketRow) {
  const other = data.settlements.find(({ id }) => id !== settlementId);
  const price = other && data.price(other.id, row.commodityId);
  if (!other || !price) return { label: 'Neutral', margin: null };
  const buyDifference = row.buyMinor - price.buy;
  const sellDifference = row.sellMinor - price.sell;
  let label = 'Neutral';
  if (buyDifference <= 0 && sellDifference <= 0 && (buyDifference < 0 || sellDifference < 0)) label = 'Cheap here';
  if (buyDifference >= 0 && sellDifference >= 0 && (buyDifference > 0 || sellDifference > 0)) label = 'Dear here';
  return { label, margin: { port: other.name, minor: price.sell - row.buyMinor } };
}

const tonnes = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 3 });

export function holdMassLabel(usedKg: number, capacityKg: number): string {
  return `${tonnes.format(usedKg / 1000)} of ${tonnes.format(capacityKg / 1000)} t`;
}
