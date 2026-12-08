/**
 * What the renderer needs from whoever places the animals: the schedule-driven motion in
 * `../motion`, or the hand-placed fixtures in `fixtures.ts`. Both fill the same pose batches.
 */
import type { FrameContext, QualityPreset, WildlifeConditions, WildlifeEvent } from '@aos/contracts';
import type { PoseBatch } from '../pose';

export interface WildlifeMotion {
  /** Created once; the renderer reads `count` and `data` every frame and never keeps a copy. */
  readonly batches: readonly PoseBatch[];
  update(ctx: FrameContext): void;
  setEvents(events: readonly WildlifeEvent[], conditions: WildlifeConditions, utcSec: number): void;
  setQuality(quality: QualityPreset): void;
  /** Wave samples taken in the last `update`, and the frame's allowance. */
  readonly samplesUsed: number;
  readonly sampleBudget: number;
  /** Animals posed in the last `update`, before the renderer's caps. */
  readonly animals: number;
  dispose?(): void;
}
