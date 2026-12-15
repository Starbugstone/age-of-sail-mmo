/**
 * Upper body in radians. Advance is +1 with the right foot forward and passing
 * is -1 over that foot in mid-stance. The waist follows the load first, followed
 * by the rib cage and then the hands. Both rigs drive this from distance travelled.
 */
export function gait(advance: number, passing: number, weight: number, run = 0) {
  const sway = weight * (passing + 0.18 * advance);
  const twist = weight * (advance - 0.16 * passing);
  const swing = weight * (0.96 * advance - 0.28 * passing);
  const recoil = weight * (2 * advance * passing + 0.23 * (advance ** 2 - passing ** 2));
  const lean = weight * (0.042 + 0.149 * run);
  const pitch = lean + (0.021 + 0.016 * run) * recoil;
  const yaw = (0.145 + 0.067 * run) * twist;
  const roll = 0.033 * sway - 0.029 * twist;
  return {
    pitch,
    yaw,
    roll,
    waistPitch: 0.7 * lean + 0.013 * recoil,
    waistYaw: weight * advance * (0.053 + 0.032 * run),
    waistRoll: (0.063 - 0.019 * run) * sway,
    swing,
    recoil,
  };
}
