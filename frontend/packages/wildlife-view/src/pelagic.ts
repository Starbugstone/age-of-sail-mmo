/** Large adults, in metres. The same length sets hull clearance, the painted
 * and procedural mesh scales, the distant card, and the blowhole offset. */
export const ADULT_LENGTH_M: Readonly<Record<string, number>> = {
  'blue-shark': 3.58,
  'striped-dolphin': 2.5,
  'sperm-whale': 19.2,
  'fin-whale': 23,
};

/** Stable variation either side of the nominal length, independent of the camera. */
export const SIZE_VARIATION = 0.06;
