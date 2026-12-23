import type { Moment } from '../captainLog/moments';
import { aboard, officerById, officers, type Company, type Occasion, type OfficerId } from './companyRules';

/** Between two remarks at sea, and before the same officer makes the same remark again. */
const QUIET_MS = 8 * 60_000;
const REPEAT_MS = 45 * 60_000;

export const remark = (id: OfficerId, occasion: Occasion): Moment[] => {
  const { name, post, lines } = officerById.get(id)!;
  const line = lines[occasion];
  return line ? [{ kind: 'officer', title: line, detail: name + ' · ' + post, renown: 0, face: id }] : [];
};

/** Officers speak seldom: one at a time, long apart, and nobody repeats themselves for a while. */
export function createSpeech(pick: (n: number) => number = (n) => Math.floor(Math.random() * n)) {
  const said = new Map<string, number>();
  let lastAt = -Infinity;
  return {
    /** Somebody aboard with something to say on this occasion, or nobody. */
    say(company: Company, occasion: Occasion, nowMs: number, only?: OfficerId): Moment[] {
      if (nowMs - lastAt < QUIET_MS) return [];
      const ready = officers.filter(
        ({ id, lines }) =>
          (!only || only === id) &&
          aboard(company, id) &&
          !!lines[occasion] &&
          nowMs - (said.get(id + occasion) ?? -Infinity) >= REPEAT_MS,
      );
      const speaker = ready[pick(ready.length)];
      if (!speaker) return [];
      lastAt = nowMs;
      said.set(speaker.id + occasion, nowMs);
      return remark(speaker.id, occasion);
    },
  };
}
