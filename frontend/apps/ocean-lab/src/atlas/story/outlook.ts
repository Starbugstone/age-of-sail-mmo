import { portName } from '../captainLog/moments';
import { ornamentById } from './dress';
import { sightName } from './sights';
import { arcs, encounterById, storyRules as rules, type Choice, type End, type Then } from './storyData';
import {
  emptyStory,
  endOf,
  ornamentsOf,
  standingAfter,
  standingOf,
  weight,
  type Moves,
  type StoryState,
} from './storyRules';
import { coins, lots, price, signed, span, standing } from './words';

/**
 * What a choice does, worked out from the rules and never written by hand (docs/stories.md#what-a-page-says):
 * before it is made, with the odds, and after it, as a list of changes and where to see them.
 */
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

interface Brings {
  readonly gets: readonly string[];
  /** What it leads to later. */
  readonly next: readonly string[];
}
/** What is certain, and below it each way it may fall, whole and with its odds in percent. */
export interface Outlook extends Brings {
  readonly pays: readonly string[];
  readonly falls: readonly (Brings & { readonly chance: number })[];
  readonly quietH: number;
}
export interface Change {
  readonly what: string;
  readonly where: string;
}

/** Where it goes on, unless the task has said so. */
function place({ port, place: at, task }: Then) {
  const name = at ? sightName(at) : port === 'here' || port === 'any' ? '' : portName(port!)!;
  if (!name) return port === 'here' ? 'here' : 'at any quay';
  return task.includes(name.split(' (')[0]!) ? '' : (at ? 'off ' : 'at ') + name;
}
function errand(then: Then) {
  const when = then.withinD
    ? 'within ' + span(then.withinD * DAY)
    : then.afterH
      ? 'after ' + span(then.afterH * HOUR)
      : '';
  const rest = [place(then), when].filter(Boolean).join(', ');
  return then.task + (rest ? ` ${rest[0]!.toUpperCase()}${rest.slice(1)}.` : '');
}

function effects(choice: Choice, end: End, from: number): string[] {
  const { gives, regard, ornament } = end;
  const moved = standingAfter(from, weight(choice, end)) - from;
  return [
    ...(gives?.silverMinor ? [signed(1, coins(gives.silverMinor))] : []),
    ...lots(gives?.goods ?? {}).map((goods) => signed(1, goods)),
    ...(ornament ? ['For your ship: ' + ornamentById.get(ornament)!.title] : []),
    ...(moved ? [standing(moved)] : []),
    ...(regard
      ? [regard.tone === 'warm' ? 'A warm greeting here (words only)' : 'A cold greeting here (words only)']
      : []),
  ];
}
/** `others`: the stories of the fleet's other captains, which share the limit on standing. */
export function outlook(choice: Choice, state: StoryState, others: Moves = []): Outlook {
  const from = standingOf(state, others);
  const ends = choice.ends.map((end) => ({
    chance: end.share ?? 100,
    gets: effects(choice, end, from),
    next: end.then ? [errand(end.then)] : [],
  }));
  const sure = (of: 'gets' | 'next') => ends[0]![of].filter((text) => ends.every((e) => e[of].includes(text)));
  const gets = sure('gets');
  const next = sure('next');
  const falls = new Map<string, Brings & { chance: number }>();
  for (const end of ends) {
    const rest = { gets: end.gets.filter((t) => !gets.includes(t)), next: end.next.filter((t) => !next.includes(t)) };
    const key = JSON.stringify(rest);
    falls.set(key, { ...rest, chance: end.chance + (falls.get(key)?.chance ?? 0) });
  }
  return {
    pays: price(choice),
    gets,
    next,
    falls: falls.size > 1 ? [...falls.values()] : [],
    quietH: choice.pays?.hours ?? 0,
  };
}

/** What breaking a promise costs, from the page that follows it. */
export function lateness({ missed, late }: Then) {
  if (!missed || !late) return '';
  const prices = encounterById.get(missed)!.choices.map((c) => {
    const moved = weight(c, c.ends[0]!);
    return c.pays?.silverMinor ? coins(c.pays.silverMinor) : -moved + ' fleet standing';
  });
  return `If you are late, ${late}. It then costs you ${prices.join(' or ')}.`;
}

/** What happens when the captain closes the page and decides nothing. */
export function undecided(id: string, state: StoryState, now: number): string {
  const { open } = state;
  if (open?.id === id)
    return open.at === 'sea'
      ? `They stay here for ${span(open.until - now)}, unless you sail far away. After that they are gone. It costs you nothing.`
      : `They stay at this quay for ${span(open.until - now)}, unless you dock at another town. After that they are gone. It costs you nothing.`;
  const thread = state.threads.find((t) => t.id === id);
  if (thread?.until) {
    // A repaired save may no longer know which choice made the promise.
    const then = promised(state, id);
    return `They wait here for ${span(thread.until - now)}. ${then ? lateness(then) : ''}`;
  }
  if (state.threads.some((t) => t.missed === id)) return 'This waits for you at every quay.';
  const arc = arcs.find((a) => a.start === id);
  return arc
    ? `The story waits here for as long as you like. It has ${arc.steps} parts.`
    : 'They wait for as long as you like.';
}
/**
 * What bars this choice when the captain already made one here. `asked` is a choice that still waits for its
 * answer on this page. It stays open: the server says again what came of it, and takes nothing twice. The others
 * are barred also while the page cannot know whether it arrived, since a second order would lose its answer.
 */
export function decided(id: string, choice: Choice, state: StoryState, asked?: string): string {
  const made = state.done.find((d) => d[0] === id)?.[1] ?? asked;
  const taken = made !== undefined && encounterById.get(id)?.choices.find((c) => c.id === made);
  if (!taken || (asked === choice.id && made === asked)) return '';
  return made === choice.id
    ? 'You already chose this. Your log tells what came of it.'
    : `You already chose “${taken.label}”.`;
}
/** The ornament this page brought. A choice or a sight whose answer was lost can be in `before` already. */
export function gift(id: string, before: StoryState, after: StoryState) {
  const finds = Object.fromEntries(Object.entries(before.finds).filter(([sight]) => sight !== id));
  const had = ornamentsOf({ ...before, finds, done: before.done.filter((d) => d[0] !== id) });
  return [...ornamentsOf(after)].find((ornament) => !had.has(ornament));
}
/** The end of an earlier choice that led to this page. */
export function promised(state: StoryState, id: string): Then | undefined {
  for (const [encounter, choice, end] of state.done) {
    const then = encounterById.get(encounter)?.choices.find((c) => c.id === choice)?.ends[end]?.then;
    if (then?.id === id) return then;
  }
  return undefined;
}

const LIMITS = `It stays between −100 and 100, and all stories together move it by ${rules.standingCap} at most.`;
/** Everything a choice changed, and where the captain sees it. */
export function changes(
  told: { silverMinor: number; standing: number; goods: Readonly<Record<string, number>> },
  choice: Choice,
  end: End,
  port: string,
): Change[] {
  const nominal = weight(choice, end);
  const hours = choice.pays?.hours;
  return [
    ...(told.silverMinor
      ? [
          {
            what: signed(told.silverMinor, coins(Math.abs(told.silverMinor))),
            where: 'Your purse, at the top of the screen',
          },
        ]
      : []),
    ...Object.entries(told.goods).flatMap(([id, units]) =>
      units ? [{ what: signed(units, lots({ [id]: units })[0]), where: 'Your cargo' }] : [],
    ),
    ...(told.standing
      ? [
          {
            what: standing(told.standing),
            where:
              'Beside your silver, at the top of the screen. It counts for all your own captains.' +
              (told.standing === nominal ? '' : ' ' + LIMITS),
          },
        ]
      : nominal
        ? [
            {
              what: 'Fleet standing unchanged',
              where: LIMITS,
            },
          ]
        : []),
    ...(end.regard
      ? [
          {
            what: `${portName(port)} greets you ${end.regard.tone === 'warm' ? 'warmly' : 'coldly'}`,
            where: 'On its quay. Prices stay the same.',
          },
        ]
      : []),
    ...(hours ? [{ what: `No other story for ${span(hours * HOUR)}`, where: 'You can sail and trade as usual.' }] : []),
  ];
}

/** What was decided, newest first, with what it brought as the story stood then. */
export const deeds = ({ done }: Pick<StoryState, 'done'>, others: Moves = []) =>
  done
    .flatMap((row, i) => {
      const known = endOf(row);
      // Finished, but no longer known how: a repaired save, or one from a newer release.
      if (!known) return [];
      const { choice, end } = known;
      const { pays, gets } = outlook(
        { ...choice, ends: [{ ...end, share: undefined }] },
        { ...emptyStory(), done: done.slice(0, i) },
        others.filter(([ms, points]) => ms < row[3] || (ms === row[3] && points < weight(choice, end))),
      );
      const came = [...pays.map((p) => 'Paid ' + p), ...gets].join(' · ');
      return [{ row, encounter: encounterById.get(row[0])!, choice, end, came }];
    })
    .reverse();
export type Deed = ReturnType<typeof deeds>[number];
