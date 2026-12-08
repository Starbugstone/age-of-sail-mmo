/**
 * Wildlife rendering (docs/wildlife.md §9, slices W4–W7). `motion/` turns scheduled events into
 * poses on the shared wave sampler; `render/` draws them. The app composes this package with
 * `@aos/wildlife` through `@aos/contracts`.
 */
export { POSE_STATES, POSE_STRIDE, createPoseBatch, type PoseBatch, type PoseState } from './pose';

export { createWildlifeMotion } from './motion';
export type { WildlifeMotion, WildlifeMotionOptions } from './pose';
