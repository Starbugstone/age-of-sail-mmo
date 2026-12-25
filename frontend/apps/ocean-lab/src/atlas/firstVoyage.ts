import type { IconName } from '@aos/ui';
import type { Reading } from './sailing';
import type { SoloStore } from './soloStore';

/**
 * What a new captain learns on a first voyage, in this order. Never a quest: only the next useful
 * thing, in step with the first goals of the log (sail, dock, sell), so both ask for the same.
 */
export const LESSONS = ['sail', 'steer', 'look', 'trade', 'course', 'arrive'] as const;
export type Lesson = (typeof LESSONS)[number];

export interface VoyageFacts {
  ship: Reading;
  docked: boolean;
  touch: boolean;
}

const key = 'maestrale.mediterranean.first-voyage.v1';
const isLesson = (id: unknown): id is Lesson => LESSONS.includes(id as Lesson);

/** Whether a lesson applies now. Those that do not wait their turn without holding up the rest. */
function applies(lesson: Lesson, { ship, docked }: VoyageFacts): boolean {
  const sailing = ship.sails !== 'furled' && ship.speed > 1;
  const resting = ship.sails === 'furled' && ship.speed < 1 && !ship.target && !ship.anchored && !ship.netsOut;
  switch (lesson) {
    case 'sail':
      return !docked && resting;
    case 'steer':
      return !docked && !ship.target && sailing;
    case 'look':
      return !docked && sailing;
    case 'trade':
      return docked && !ship.laden;
    case 'course':
      return !!ship.laden && !ship.target;
    case 'arrive':
      return !docked && !!ship.target && ship.legs.length < 2 && ship.range < 2500;
  }
}

/** `[icon name]` stands for the button that wears it: `parts` gives both the picture and the words. */
const words: Record<Lesson, [keys: string, touch: string]> = {
  sail: [
    'Press W to set sail, or M to choose a port on the chart.',
    'Tap [moreSail] to set sail, or open the chart to choose a port.',
  ],
  steer: ['Hold A or D to turn the ship.', 'Hold [port] or [starboard] to turn the ship.'],
  look: ['Drag to look around. Scroll to come closer or stand off.', 'Drag to look around. Pinch to come closer.'],
  trade: [
    'Begin with a cargo: open the Market, buy what this port makes and sell it where it is wanted.',
    'Begin with a cargo: tap Market, buy what this port makes and sell it where it is wanted.',
  ],
  course: [
    'Your cargo is aboard. Set a course for its buyer from the goal or the chart (M), and she casts off.',
    'Your cargo is aboard. Set a course for its buyer from the goal or the chart, and she casts off.',
  ],
  arrive: ['Port ahead. Dock when the gold button appears.', 'Port ahead. Dock when the gold button appears.'],
};

const buttons: Partial<Record<IconName, string>> = {
  moreSail: 'Raise sail',
  port: 'Steer port',
  starboard: 'Steer starboard',
};
/** A hint as words and pictures of buttons, each picture with the button's own name. */
export const parts = (text: string) =>
  text.split(/\[(\w+)\]/).map((part, i) => {
    const icon = i % 2 ? (part as IconName) : undefined;
    return { icon, text: icon ? buttons[icon]! : part };
  });

export class FirstVoyage {
  private readonly done: Set<Lesson>;

  constructor(private readonly store: SoloStore) {
    let saved: unknown;
    try {
      saved = JSON.parse(store.getItem(key) ?? '[]');
    } catch {
      /* Unreadable or blocked storage: begin again. */
    }
    this.done = new Set(Array.isArray(saved) ? saved.filter(isLesson) : []);
  }

  get over(): boolean {
    return this.done.size === LESSONS.length;
  }

  /** The one hint to show now, if any. */
  hint(facts: VoyageFacts): { lesson: Lesson; text: string } | undefined {
    if (this.over) return;
    const lesson = LESSONS.find((l) => !this.done.has(l) && applies(l, facts));
    return lesson && { lesson, text: words[lesson][Number(facts.touch)]! };
  }

  /** The captain did it, by a hint or without one: it is never explained again. */
  learn(...lessons: readonly Lesson[]): void {
    const before = this.done.size;
    for (const lesson of lessons) this.done.add(lesson);
    if (this.done.size === before) return;
    try {
      this.store.setItem(key, JSON.stringify([...this.done]));
    } catch {
      /* Private browsing: the hints stay learnt for this visit. */
    }
  }

  /** What the ship's own readings show the captain has done. */
  observe({ ship, docked }: VoyageFacts): void {
    if (this.over) return;
    if (ship.sails !== 'furled' || ship.target) this.learn('sail');
    if (ship.laden) this.learn('trade');
    if (ship.target && ship.laden) this.learn('course');
    if (docked && this.done.has('course')) this.learn('arrive');
  }

  dismiss(): void {
    this.learn(...LESSONS);
  }
}
