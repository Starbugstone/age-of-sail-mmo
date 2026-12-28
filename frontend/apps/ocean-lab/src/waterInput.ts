import { PointerGesture } from '@aos/ui';
import type { CameraRig } from './cameraRig';
import { FlickMeter } from './orbitFeel';

const YAW_PER_PX = 0.005;
const TILT_PER_PX = 0.0032;
/** A level sweep round the ship must not nod the view: tilting starts after this much rise or fall. */
const TILT_AFTER_PX = 26;
/** A finger that rests this long is looking or asking about a ship, never plotting a course. */
export const LONG_PRESS_MS = 480;

/** A tap picks the water, a drag orbits and tilts, and two contacts zoom. A touch on a vessel
 * has the same meaning as a secondary click. Resolve it only after excluding drags. A tap that
 * stops a gliding view does only that. */
export function bindWaterInput(
  canvas: HTMLCanvasElement,
  rig: Pick<CameraRig, 'grab' | 'orbit' | 'fling' | 'pinchZoom' | 'freeLook' | 'sent'>,
  pick: (x: number, y: number, append: boolean) => void,
  hail: (x: number, y: number, touch: boolean) => boolean,
): () => void {
  const controller = new AbortController();
  const options = { signal: controller.signal };
  const gesture = new PointerGesture();
  const yaw = new FlickMeter();
  const tilt = new FlickMeter();
  let rested = false;
  let stopped = false;
  let rise = 0;
  let sent = rig.sent;
  let pressTimer: ReturnType<typeof setTimeout> | undefined;
  const local = (event: MouseEvent) => {
    const bounds = canvas.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  };
  const settle = () => clearTimeout(pressTimer);
  /** An order from the keys or a button moved the view under the hand: its speed before that is void. */
  const heed = () => {
    if (sent === rig.sent) return;
    sent = rig.sent;
    yaw.clear();
    tilt.clear();
  };
  controller.signal.addEventListener('abort', settle);
  canvas.addEventListener(
    'contextmenu',
    (event) => {
      const { x, y } = local(event);
      // A long press has already asked about the ship under the finger.
      if (event.pointerType === 'touch' || hail(x, y, false)) event.preventDefault();
    },
    options,
  );
  canvas.addEventListener(
    'pointerdown',
    (event) => {
      const kind = gesture.start(event);
      if (!kind) return;
      const touch = event.pointerType === 'touch';
      if (touch) event.preventDefault();
      canvas.setPointerCapture(event.pointerId);
      settle();
      if (kind === 'pinch') return;
      stopped = rig.grab();
      rested = false;
      rise = 0;
      yaw.clear();
      tilt.clear();
      if (!touch) return;
      const { x, y } = local(event);
      pressTimer = setTimeout(() => {
        rested = true;
        hail(x, y, true);
      }, LONG_PRESS_MS);
    },
    options,
  );
  canvas.addEventListener(
    'pointermove',
    (event) => {
      if (event.buttons === 0) {
        gesture.end(event, true);
        settle();
        return;
      }
      const motion = gesture.move(event);
      if (!motion) return;
      settle();
      if (motion.kind === 'pinch') {
        rig.pinchZoom(motion.zoom.factor);
        return;
      }
      rise += motion.dy;
      const dy = rig.freeLook || Math.abs(rise) > TILT_AFTER_PX ? motion.dy : 0;
      const turn = -motion.dx * YAW_PER_PX;
      const nod = dy * TILT_PER_PX;
      rig.orbit(turn, nod);
      heed();
      yaw.add(turn, event.timeStamp);
      tilt.add(nod, event.timeStamp);
    },
    options,
  );
  const cancel = (event: PointerEvent): void => {
    settle();
    gesture.end(event, true);
  };
  canvas.addEventListener('pointercancel', cancel, options);
  canvas.addEventListener('lostpointercapture', cancel, options);
  canvas.addEventListener(
    'pointerup',
    (event) => {
      settle();
      const kind = gesture.end(event, false);
      heed();
      if (kind === 'drag') rig.fling(yaw.release(event.timeStamp), tilt.release(event.timeStamp));
      if (kind !== 'tap' || stopped || rested) return;
      const { x, y } = local(event);
      if (event.pointerType === 'touch' && hail(x, y, true)) return;
      pick(x, y, event.shiftKey);
    },
    options,
  );
  return () => controller.abort();
}
