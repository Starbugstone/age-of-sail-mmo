import type { Vec2 } from '@aos/contracts';
import type { QuestMark } from './questMark';

/** A place on the charts where somebody waits for the captain, or where something new was sighted. */
export interface QuestPin {
  readonly key: string;
  readonly mark: QuestMark;
  readonly title: string;
  readonly at: Vec2;
  /** The town, when it is one. */
  readonly port?: string;
}
/** One sign for each town, with everybody who waits there in its words. Two on one spot would hide each other. */
export function onePerPort(pins: readonly QuestPin[]): readonly QuestPin[] {
  const places = new Map<string, QuestPin>();
  for (const pin of pins) {
    const place = pin.port ?? pin.key;
    const other = places.get(place);
    places.set(
      place,
      other
        ? { ...other, title: other.title + ' · ' + pin.title, mark: other.mark === 'return' ? 'return' : pin.mark }
        : pin,
    );
  }
  return [...places.values()];
}
/** The sign over each town. Somebody who waits goes before something new. */
export function portMarks(pins: readonly QuestPin[]): ReadonlyMap<string, QuestMark> {
  const marks = new Map<string, QuestMark>();
  for (const { port, mark } of pins) if (port && marks.get(port) !== 'return') marks.set(port, mark);
  return marks;
}
