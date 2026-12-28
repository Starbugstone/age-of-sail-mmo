/**
 * The chart, the town and the dialogs load after the helm is ready: the first screen does not wait
 * for them, and opening one later neither downloads nor compiles anything. A tab that stays open
 * across a release also needs them early, because the host drops the old files (docs/client.md).
 */
const later: readonly (() => Promise<unknown>)[] = [
  () => import('./WorldAtlas.vue'),
  () => import('@aos/audio').then((audio) => audio.prepareNoise(idle)),
  () => import('./ShoreVisit.vue'),
  () => import('./TownVisit.vue'),
  () => import('./OutpostVisit.vue'),
  () => import('./MarketBookDialog.vue'),
  () => import('./captainLog/LogMoment.vue'),
  () => import('./calling/callingMoments'),
  () => import('./calling/soloOrders'),
  () => import('./story/StoryCall.vue'),
  () => import('./captainLog/CaptainLog.vue'),
  () => import('./story/StoryScene.vue'),
  () => import('./story/shipDress'),
  () => import('./story/seaMark'),
  () => import('./story/scenes/storyScene'),
  () => import('./SeaInventory.vue'),
  () => import('./FleetBank.vue'),
  () => import('./company/TavernTable.vue'),
  () => import('./calling/WorkCall.vue'),
];

export function idle() {
  return new Promise<void>((resolve) => {
    // Safari has no idle callbacks.
    if ('requestIdleCallback' in window) window.requestIdleCallback(() => resolve(), { timeout: 2000 });
    else setTimeout(resolve, 200);
  });
}

/** Asks once more for a file that failed. Browsers do not remember a failed one. */
export const twice = <T>(load: () => Promise<T>, pauseMs = 400) =>
  load().catch(() => new Promise((resolve) => setTimeout(resolve, pauseMs)).then(load));

/** One file at a time, between frames. A failure waits for the player to open that part. */
export async function loadLater(parts = later, pause = idle) {
  for (const load of parts) {
    await pause();
    await load().catch(() => undefined);
  }
}
