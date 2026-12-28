/**
 * The two signs over whoever has business with the captain (docs/quest-presence.md). `offer` is work or a story
 * not yet begun, `!`. `return` is somebody waiting for what was promised or done, `?`. Every place that shows
 * one uses `questMark.css` and says the same in words, so that colour and shape are never the only sign.
 */
export type QuestMark = 'offer' | 'return';
export const questSign = { offer: '!', return: '?' } as const satisfies Record<QuestMark, string>;
export const questWord = { offer: 'New', return: 'Waiting for you' } as const satisfies Record<QuestMark, string>;

/** Somebody on the quay where the ship lies, most pressing first. */
export interface Giver {
  /** The same for as long as this business lasts, so that the figure keeps its place and dress. */
  readonly key: string;
  readonly mark: QuestMark;
  /** Who stands there: "The owner of the wreck". */
  readonly who: string;
  readonly title: string;
  readonly from: 'story' | 'work';
  /** The encounter of a story, or the patron of a commission. */
  readonly id: string;
}
