import { properNames } from '@shared/data/economy/rumours.json';

export function inSentence(id: string, label: string) {
  return properNames.includes(id) ? label : label.charAt(0).toLowerCase() + label.slice(1);
}

// Use the time of the conversation or report. A live clock would change the wording mid-sentence.
export const watchNumber = (ms: number) => Math.floor(ms / (4 * 3600000));
export const phrase = (seed: number, choices: readonly string[]) => choices[seed % choices.length]!;
