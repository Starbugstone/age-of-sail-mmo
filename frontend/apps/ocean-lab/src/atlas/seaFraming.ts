import { angleDelta, type Vec2 } from '@aos/contracts';
import type { CameraRig } from '../cameraRig';
import type { Shot } from '../cameraDirector';
import { portAt } from './bound';
import { distance } from './geography';

/** The moment at sea, as far as the camera is concerned. */
export interface SeaMoment {
  pos: Vec2;
  headingRad: number;
  /** The quay the ship lies at. */
  quay?: Vec2;
  /** The ship whose card is open. */
  hailed?: Vec2;
  /** Side the nets are worked over, +1 starboard, while they are out or coming in at a standstill. */
  nets?: number;
  /** The last mark of a course the pilot is sailing, once no other mark is left. */
  end?: Vec2;
  /** Stopped with nothing set. A ship that has just arrived keeps her view of the port. */
  idle?: boolean;
}

/** From here in, the port ahead is worth turning to. */
const ARRIVAL_M = 1100;
/** Too close to look at a ship across the water without the hull in the way. */
const HAIL_NEAR_M = 40;
const HAIL_FAR_M = 2500;
/** An overview belongs to the captain: no moment brings it down. */
const CLOSE_ZOOM = 0.32;

const bearing = (from: Vec2, to: Vec2) => Math.atan2(to.x - from.x, to.z - from.z);

/** Look towards a mark with the ship to one side of it, on the side that turns the view least. */
function past(rig: CameraRig, towards: number, offset: number): number {
  const now = -Math.PI / 2 - rig.alpha;
  const side = angleDelta(towards, now) < 0 ? -1 : 1;
  return towards + side * offset;
}

/** Choose the scene for this moment and hand it to the director, which plays each scene once. */
export function frameMoment(rig: CameraRig, now: SeaMoment | undefined): void {
  const { director } = rig;
  const { pos, quay, hailed, nets, end } = now ?? {};
  if (!pos) return director.direct('');
  const close = rig.zoom < CLOSE_ZOOM;
  const shot = (compose: () => Shot) => () => (close ? compose() : undefined);
  if (quay)
    return director.direct(
      `quay ${quay.x} ${quay.z}`,
      shot(() => ({ bearing: past(rig, bearing(pos, quay), 0.42), zoom: 0.13, tilt: 0.02, seconds: 3.2 })),
    );
  if (hailed) {
    const range = distance(pos, hailed);
    if (range > HAIL_NEAR_M && range < HAIL_FAR_M)
      return director.direct(
        'hail',
        shot(() => ({ bearing: past(rig, bearing(pos, hailed), 0.3), seconds: 1.8 })),
      );
  }
  if (nets)
    return director.direct(
      'nets',
      shot(() =>
        // An upright screen shows the whole net only from farther back.
        rig.aspect < 1
          ? { bearing: now!.headingRad - nets * 0.8, zoom: 0.31, tilt: -0.1, seconds: 3.6 }
          : { bearing: now!.headingRad - nets * 0.95, zoom: 0.07, tilt: -0.07, seconds: 3.6 },
      ),
    );
  const port = end && distance(pos, end) < ARRIVAL_M ? portAt(end) : null;
  if (port)
    return director.direct(
      `arrive ${port.id}`,
      shot(() => ({ bearing: past(rig, bearing(pos, port.landing), 0.26), tilt: 0.02, seconds: 6 })),
    );
  if (now!.idle && director.scene.startsWith('arrive')) return;
  director.direct('');
}
