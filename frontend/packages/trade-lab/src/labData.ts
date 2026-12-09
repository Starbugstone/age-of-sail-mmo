import commodities from '@shared/data/economy/commodities.json';
import grounds from '@shared/data/economy/fishing-grounds.json';
import trade from '@shared/data/economy/lab-trade.json';
import settlements from '@shared/data/economy/settlements.json';
import { prepareTradeLab, type TradeLabData, type TradeLabSources } from './data';

/** The lab region's two test settlements, seven commodities and two charted grounds. */
export function loadLabTradeData(): TradeLabData {
  return prepareTradeLab({ settlements, commodities, trade, grounds } as TradeLabSources);
}
