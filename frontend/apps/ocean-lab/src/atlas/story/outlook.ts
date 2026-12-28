import { portName, type Moment } from '../captainLog/moments';
import type { Vec2 } from '@aos/contracts';
import { distance, ports } from '../geography';
import { portRange } from '../portSearch';
import type { Gain } from '../quest/rewards';
import { ornamentById } from './dress';
import { sightAt, sightName } from './sights';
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
import { coins } from '../quest/coins';
import { lots, price, sides, signed, span, standing, whither } from './words';

/**
 * What a choice does, worked out from the rules and never written by hand (docs/stories.md#what-a-page-says).
 * Before it is made: what it costs, what may go wrong and what it binds the captain to, never what it brings.
 * After it: everything it brought and cost, and where to see it.
 */
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export interface Outlook {
  /** What it takes for certain. */
  readonly pays: readonly string[];
  /** What it takes only when it goes one way. */
  readonly risks: readonly string[];
  /** Which side will like it, when it moves the fleet's standing. Empty when it does not. */
  readonly likes: string;
  /** A promise with a deadline, or the place where the story goes on. */
  readonly later: readonly string[];
  /** It can go more than one way. */
  readonly unsure: boolean;
  readonly quietH: number;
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

/** Where a promise leads. What waits there is not said: only what the captain has to do, by when, and what being late costs. */
function leads(then: Then, from?: Vec2) {
  const at = then.place ? sightAt(then.place) : ports.find((p) => p.town.id === then.port)?.town.approach;
  const range = at && from ? portRange(distance(at, from)) : '';
  if (then.withinD) return `${errand(then)} ${range && `It is ${range} from here. `}${lateness(then)}`;
  const name = then.place ? 'off ' + sightName(then.place) : then.port && portName(then.port);
  return name ? `The story goes on ${then.place ? '' : 'in '}${name}${range && ', ' + range + ' from here'}.` : '';
}
const COLD = 'A cold greeting here (words only)';
const movedBy = (choice: Choice, end: End, from: number) => standingAfter(from, weight(choice, end)) - from;
/** `others`: the stories of the fleet's other captains, which share the limit on standing. `at`: where the ship lies. */
export function outlook(choice: Choice, state: StoryState, others: Moves = [], at?: Vec2): Outlook {
  const from = standingOf(state, others);
  const cold = choice.ends.map(({ regard }) => regard?.tone === 'cold');
  const sure = cold.every(Boolean);
  return {
    pays: [...price(choice), ...(sure ? [COLD] : [])],
    risks: !sure && cold.includes(true) ? [COLD] : [],
    likes: sides(choice.ends.map((end) => movedBy(choice, end, from))),
    later: [...new Set(choice.ends.flatMap((end) => (end.then ? [leads(end.then, at)] : [])))].filter(Boolean),
    unsure: new Set(choice.ends.map(({ share: _, brief: _b, text: _t, ...rest }) => JSON.stringify(rest))).size > 1,
    quietH: choice.pays?.hours ?? 0,
  };
}
/** Whether every choice comes to the same for the captain, so that nobody looks for a difference. */
export function alike(choices: readonly Choice[], state: StoryState, others: Moves = []) {
  const from = standingOf(state, others);
  const whole = (choice: Choice) =>
    JSON.stringify([
      price(choice),
      choice.pays?.hours,
      choice.ends.map((end) => [end.share, end.then, came(choice, end, from)]),
    ]);
  return new Set(choices.map(whole)).size === 1;
}

/** Everything one end brings and takes beside the price, in the words of the log. */
function came(choice: Choice, end: End, from: number): string[] {
  const { gives, regard, ornament } = end;
  const moved = movedBy(choice, end, from);
  return [
    ...(gives?.silverMinor ? [signed(1, coins(gives.silverMinor))] : []),
    ...lots(gives?.goods ?? {}).map((goods) => signed(1, goods)),
    ...(ornament ? ['For your ship: ' + ornamentById.get(ornament)!.title] : []),
    ...(moved ? [standing(moved)] : []),
    ...(regard ? [`A ${regard.tone} greeting here`] : []),
  ];
}

/** What breaking a promise costs, from the page that follows it. */
export function lateness({ missed, late }: Then) {
  if (!missed || !late) return '';
  const prices = encounterById
    .get(missed)!
    .choices.map((c) => (c.pays?.silverMinor ? coins(c.pays.silverMinor) : 'standing with the Merchants'));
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
interface Settled {
  readonly silverMinor: number;
  readonly standing: number;
  readonly goods: Readonly<Record<string, number>>;
  readonly pirate?: boolean;
}
/** Everything a choice brought and cost as it was settled, and where the captain sees it. `earned`: an ornament that is new aboard. */
export function brought(told: Settled, choice: Choice, end: End, port: string, earned?: string): Gain[] {
  const nominal = weight(choice, end);
  const item = (kind: Gain['kind'], amount: number, what: string, where: string): Gain => ({
    kind,
    what,
    where,
    ...(amount < 0 && { loss: true }),
  });
  const gains: Gain[] = [];
  if (told.silverMinor)
    gains.push(
      item(
        'silver',
        told.silverMinor,
        signed(told.silverMinor, coins(Math.abs(told.silverMinor))),
        'Your purse, at the top of the screen.',
      ),
    );
  for (const [id, units] of Object.entries(told.goods))
    if (units) gains.push(item('goods', units, signed(units, lots({ [id]: units })[0]), 'Your cargo.'));
  if (earned)
    gains.push(item('ornament', 1, ornamentById.get(earned)!.title, 'For your ship: the Ship page of your log.'));
  else if (end.ornament)
    gains.push(
      item('ornament', 1, 'Thanks, and no second gift', `You already have ${ornamentById.get(end.ornament)!.title}.`),
    );
  if (told.standing)
    gains.push(
      item(
        'standing',
        told.pirate ? -told.standing : told.standing,
        standing(told.standing),
        'Beside your silver. It counts for all your own captains.' + (told.standing === nominal ? '' : ' ' + LIMITS),
      ),
    );
  // It cost nothing either.
  else if (nominal) gains.push(item('standing', 1, 'Fleet standing unchanged', LIMITS));
  if (end.regard)
    gains.push(
      item(
        'regard',
        end.regard.tone === 'warm' ? 1 : -1,
        `${portName(port) ?? 'The town'} greets you ${end.regard.tone === 'warm' ? 'warmly' : 'coldly'}`,
        'On its quay. Prices stay the same.',
      ),
    );
  return gains;
}

/** What follows a choice: the next promise with its place, or the end of the story. */
export function follows(id: string, end: End, state: StoryState | undefined, now: number) {
  const thread = end.then && state?.threads.find((t) => t.id === end.then!.id);
  const { arc: tale, step } = encounterById.get(id)!;
  const arc = arcs.find((a) => a.id === tale);
  const part = arc && step ? `Part ${step} of ${arc.steps} is done. ` : '';
  if (id === 'town-crisis') return 'Sales still count for the town until the outbreak ends.';
  if (thread) return `${part}${end.then.task} ${whither(thread, now)}.`;
  return arc ? 'This tale is told to its end.' : 'This story is over.';
}
/** The same news as a slip, for an answer that came when its page was closed (useStories.ts). */
export function storyMoment(
  id: string,
  told: Settled & { readonly choice: string; readonly end: number },
  state: StoryState,
  now: number,
): Moment | undefined {
  const page = encounterById.get(id);
  const choice = page?.choices.find((c) => c.id === told.choice);
  const end = choice?.ends[told.end];
  const row = state.done.find((d) => d[0] === id);
  if (!page || !choice || !end || !row) return undefined;
  return {
    kind: 'thanks',
    title: end.brief,
    detail: page.title,
    ...(id !== 'town-crisis' && { closed: 'What came of your choice' }),
    renown: 0,
    reward: {
      key: storyKey(row),
      gains: brought(told, choice, end, row[4] ?? '', gift(id, state, state)),
      next: follows(id, end, state, now),
    },
  };
}
export const storyKey = ([id, , , at]: StoryState['done'][number]) => ['story', id, at].join(':');

/** What was decided, newest first, with what it brought as the story stood then. */
export const deeds = ({ done }: Pick<StoryState, 'done'>, others: Moves = []) =>
  done
    .flatMap((row, i) => {
      const known = endOf(row);
      // Finished, but no longer known how: a repaired save, or one from a newer release.
      if (!known) return [];
      const { choice, end } = known;
      const from = standingOf(
        { ...emptyStory(), done: done.slice(0, i) },
        others.filter(([ms, points]) => ms < row[3] || (ms === row[3] && points < weight(choice, end))),
      );
      const brings = [...price(choice).map((p) => 'Paid ' + p), ...came(choice, end, from)].join(' · ');
      return [{ row, encounter: encounterById.get(row[0])!, choice, end, came: brings }];
    })
    .reverse();
export type Deed = ReturnType<typeof deeds>[number];
