import { availableKg } from '../armament';
import { serving } from '../company/companyRules';
import { readSoloCompany } from '../company/soloCompany';
import { swayed, type Standing } from '../factions';
import { costAfter, mass, soloInventory, type Saved } from '../markets';
import { together, type SoloStore } from '../soloStore';
import { readTrade, writeTrade } from '../soloTrade';
import { encounterById } from './storyData';
import { choose, emptyStory, met, mostGoods, StoryRefusal, type Situation, type StoryState } from './storyRules';

/** A solo or guest voyage's stories, beside its purse and its log. */
export const soloStoryKey = 'maestrale.captain.story.v1';
export interface SoloStory {
  readonly seed: number;
  readonly state: StoryState;
  readonly dress: string;
}
export function readSoloStory(store: SoloStore): SoloStory {
  let saved: Partial<SoloStory> | null = null;
  try {
    saved = JSON.parse(store.getItem(soloStoryKey) ?? 'null') as Partial<SoloStory> | null;
  } catch {
    /* Unreadable: begin again. */
  }
  return {
    seed: saved?.seed ?? crypto.getRandomValues(new Uint32Array(1))[0]!,
    state: { ...emptyStory(), ...saved?.state },
    dress: saved?.dress ?? '',
  };
}
export const saveSoloStory = (store: SoloStore, story: SoloStory) => store.setItem(soloStoryKey, JSON.stringify(story));

/** Mirrors App\Crisis\Crises::thank: the pennant and the page in the log, once. */
export function thanked(state: StoryState, by: readonly [number, string] | undefined): StoryState {
  if (!by || met(state, 'town-crisis')) return state;
  return { ...state, done: [...state.done, ['town-crisis', 'helped', 0, ...by]] };
}

/** Mirrors App\Story\StoryBook::choose: the purse, the hold and the fleet's opinion move with the tale, or nothing does. */
export function soloChoose(store: SoloStore, story: SoloStory, at: Situation, encounter: string, choiceId: string) {
  const inventory = soloInventory(store);
  const { hold, purse, cost } = inventory;
  const told = choose(
    story.state,
    story.seed,
    at,
    { silverMinor: purse, hold, officers: serving(readSoloCompany(store)) },
    encounter,
    choiceId,
  );
  const choice = encounterById.get(encounter)!.choices.find((c) => c.id === choiceId)!;
  const most = mostGoods(choice);
  if (Object.keys(most).length && mass(hold) + mass(most) > availableKg(inventory)) throw new StoryRefusal('hold_full');

  const save: Saved & { standing?: Standing } = readTrade(store);
  const costs = { ...cost?.hold };
  const after = { ...hold };
  for (const [id, units] of Object.entries(told.goods)) {
    costs[id] = costAfter(costs[id] ?? null, hold[id] ?? 0, units);
    after[id] = (hold[id] ?? 0) + units;
  }
  const standing = swayed(save.standing, told.standing);
  const next = { ...story, state: told.state };
  together(store, (draft) => {
    const paid = { purse: purse + told.silverMinor, hold: after, standing };
    writeTrade(draft, { ...save, ...paid, cost: { entrepot: {}, ...save.cost, hold: costs } });
    saveSoloStory(draft, next);
  });
  return { story: next, told, standing };
}
