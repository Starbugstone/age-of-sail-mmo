import { pointsOfInterest } from '../pointsOfInterest';
import { amount, finite, orNull, parse, record, sift, text, type Found } from '../soloRead';
import type { StoryState } from './storyRules';

/** Checked as the game opens. The stories themselves load later (soloStory.ts). */
export const soloStoryKey = 'maestrale.captain.story.v1';
/** A solo or guest voyage's stories, beside its purse and its log. */
export interface SoloStory {
  readonly seed: number;
  readonly state: StoryState;
  readonly dress: string;
}

const places = new Set(pointsOfInterest.map((p) => p.id));
const thread = (t: unknown) =>
  record(t) &&
  text(t.id) &&
  orNull(text)(t.port) &&
  orNull((id) => places.has(id as string))(t.place) &&
  finite(t.from) &&
  orNull(finite)(t.until) &&
  orNull(text)(t.missed);
const offer = (o: unknown) =>
  record(o) &&
  text(o.id) &&
  (o.at === 'sea' || o.at === 'quay') &&
  text(o.port) &&
  finite(o.x) &&
  finite(o.z) &&
  finite(o.until);
const told = (row: unknown) =>
  Array.isArray(row) && text(row[0]) && text(row[1]) && amount(row[2]) && finite(row[3]) && text(row[4]);

export function inspectStory(saved: string | null): Found<Partial<SoloStory>> {
  const whole = parse(saved);
  const { save, lost, one } = sift({ ...whole });
  const name = 'part of your stories';
  if (whole === undefined) lost.add('your stories');
  one('seed', finite, name);
  one('dress', text, name);
  if ('state' in save) {
    const state = sift(record(save.state) ? { ...save.state } : { done: null });
    const { done } = state.save;
    if (Array.isArray(done))
      // A story whose name can be read stays finished, or it could be told and paid again.
      state.save.done = done.map((row: unknown): unknown => {
        if (told(row) || !Array.isArray(row) || !text(row[0])) return row;
        state.lost.add(name);
        const [id, choice, end, at, port] = row as unknown[];
        return [id, text(choice) ? choice : '', amount(end) ? end : 0, finite(at) ? at : 0, text(port) ? port : ''];
      });
    state.list('done', told, name);
    state.list('threads', thread, name);
    state.rows('finds', finite, name);
    state.one('open', orNull(offer), name);
    for (const part of ['count', 'seaAt', 'quayAt']) state.one(part, finite, name);
    save.state = state.save;
    for (const part of state.lost) lost.add(part);
  }
  return { save, lost: [...lost] };
}
