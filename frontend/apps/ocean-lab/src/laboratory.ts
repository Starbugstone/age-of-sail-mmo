import { createApp, markRaw } from 'vue';
import '@aos/ui/theme.css';
import './safeArea.css';
import LabHud from './LabHud.vue';
import { createControl, type LabControl } from './control';
import { startLab, type LabHandle } from './lab';
import { createLabState, type LabState } from './state';
import { parseLabParams } from './testParams';

// Custom tabs can overlay Android navigation buttons without reporting an inset.
if (/\bAndroid\b/i.test(navigator.userAgent)) document.documentElement.dataset.android = '';

const { params, warnings } = parseLabParams(new URLSearchParams(location.search));
for (const w of warnings) console.warn(`[ocean-lab] URL parameter: ${w}`);
const state = createLabState(params, warnings);
const canvas = document.getElementById('renderCanvas') as HTMLCanvasElement;

let handle: LabHandle | null = null;

// Test and dev hook (documented in .claude/skills/ocean-lab-verify/SKILL.md): live state plus
// `control`, a validated client-only control surface for Playwright recipes. Never part of the game.
const hook = state as LabState & { control?: LabControl };
hook.control = markRaw(createControl(state, () => handle));
(window as unknown as { __aosLab: unknown }).__aosLab = hook;

const app = createApp(LabHud, { state, lab: () => handle });
app.mount('#hud');

startLab(canvas, state, params)
  .then((h) => {
    handle = h;
    canvas.focus();
  })
  .catch((err: unknown) => {
    state.error = err instanceof Error ? err.message : String(err);
    console.error(err);
  });
