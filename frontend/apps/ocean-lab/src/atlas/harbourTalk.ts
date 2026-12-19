import { traffic } from '@shared/data/economy/rumours.json';
import { inSentence, phrase, watchNumber } from './dialogue';
import { fnv1a32 } from './fishing';
import { cargoName, type ExpectedCargo, type PortBulletin } from './portNews';

const cargo = (id: string) => inSentence(id, cargoName(id));

export function harbourTalk(news: PortBulletin) {
  const seed = fnv1a32(news.port) + watchNumber(news.issuedAt);
  return {
    inbound(id: string) {
      return phrase(seed, [`Watch for ${cargo(id)}`, `A cargo of ${cargo(id)} is due`, `Inbound with ${cargo(id)}`]);
    },
    quiet: phrase(seed, [
      `No inbound cargo confirmed for the next ${traffic.hours} hours.`,
      `I have no cargo on the books for the next ${traffic.hours} hours.`,
      `No word of a delivery due here in the next ${traffic.hours} hours.`,
    ]),
    storm(index: number) {
      return phrase(seed + index, [
        'Traders heave to in the storm. Fishing boats stay in port. Check the weather before sailing.',
        'The fishing boats stay at the quay and traders heave to. Check the weather before you cast off.',
        'Check the weather before you sail. The storm keeps fishing boats in port and brings traders to a halt.',
      ]);
    },
    overdue(ship: ExpectedCargo, age: string) {
      const goods = cargo(ship.good);
      const due = phrase(seed, [
        `In ordinary weather we’d have seen that cargo of ${goods} ${age}.`,
        `By my reckoning the ${goods} should have come in ${age} in fair weather.`,
        `I had the ship down to land ${goods} ${age}, allowing for an ordinary passage.`,
      ]);
      return `“${due} ${ship.held ? 'They’re hove to.' : 'They’re still on the way.'}”`;
    },
    relief(id: string, index: number) {
      return phrase(seed + index, [
        `A delivery of ${cargo(id)} lifted the shortage. Check for newer reports before loading.`,
        `The shortage ended when ${cargo(id)} came ashore. Ask for fresh news before you load.`,
        `A shipment of ${cargo(id)} brought the famine to an end. Check the latest report before loading.`,
      ]);
    },
  };
}
