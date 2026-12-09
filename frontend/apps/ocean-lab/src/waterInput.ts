import { PointerGesture } from '@aos/ui';
import type { CameraRig } from './cameraRig';

/** A tap picks the water, a drag orbits, and two contacts zoom. */
export function bindWaterInput(
  canvas: HTMLCanvasElement,
  rig: Pick<CameraRig, 'orbitOffset' | 'pinchZoom'>,
  pick: (x: number, y: number, append: boolean) => void,
): () => void {
  const controller = new AbortController();
  const options = { signal: controller.signal };
  const gesture = new PointerGesture();
  canvas.addEventListener(
    'pointerdown',
    (event) => {
      if (!gesture.start(event)) return;
      if (event.pointerType === 'touch') event.preventDefault();
      canvas.setPointerCapture(event.pointerId);
    },
    options,
  );
  canvas.addEventListener(
    'pointermove',
    (event) => {
      if (event.buttons === 0) {
        gesture.end(event, true);
        return;
      }
      const motion = gesture.move(event);
      if (motion?.kind === 'pinch') rig.pinchZoom(motion.zoom.factor);
      if (motion?.kind === 'drag') rig.orbitOffset -= motion.dx * 0.005;
    },
    options,
  );
  const cancel = (event: PointerEvent): void => {
    gesture.end(event, true);
  };
  canvas.addEventListener('pointercancel', cancel, options);
  canvas.addEventListener('lostpointercapture', cancel, options);
  canvas.addEventListener(
    'pointerup',
    (event) => {
      if (gesture.end(event, false) !== 'tap') return;
      const bounds = canvas.getBoundingClientRect();
      pick(event.clientX - bounds.left, event.clientY - bounds.top, event.shiftKey);
    },
    options,
  );
  return () => controller.abort();
}
