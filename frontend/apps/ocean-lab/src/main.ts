import { createApp } from 'vue';
import LabHud from './LabHud.vue';
import { startLab, type LabHandle } from './lab';
import { createLabState } from './state';

const state = createLabState();
const canvas = document.getElementById('renderCanvas') as HTMLCanvasElement;

// Test hook for Playwright: readiness and live state, no control surface.
(window as unknown as { __aosLab: unknown }).__aosLab = state;

let handle: LabHandle | null = null;
const app = createApp(LabHud, { state, lab: () => handle });
app.mount('#hud');

startLab(canvas, state)
  .then((h) => {
    handle = h;
    canvas.focus();
  })
  .catch((err: unknown) => {
    state.error = err instanceof Error ? err.message : String(err);
    console.error(err);
  });
