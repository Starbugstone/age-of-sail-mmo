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
/** The sign over each town. Somebody who waits goes before something new. */
export function portMarks(pins: readonly QuestPin[]): ReadonlyMap<string, QuestMark> {
  const marks = new Map<string, QuestMark>();
  for (const { port, mark } of pins) if (port && marks.get(port) !== 'return') marks.set(port, mark);
  return marks;
}
