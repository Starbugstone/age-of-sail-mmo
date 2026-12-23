import { createApp } from 'vue';
import '@aos/ui/theme.css';
import './safeArea.css';
import { bootGame, practiceKind, type StartWorld } from './gameBoot';
import { loadOnline } from './mode';

// Custom tabs can overlay Android navigation buttons without reporting an inset.
if (/\bAndroid\b/i.test(navigator.userAgent)) document.documentElement.dataset.android = '';

const practice = practiceKind(location.search);
const loadView = () => (practice ? import('./atlas/gunnery/PracticeView.vue') : import('./atlas/game'));
// Fetch the world behind the loading screen or the front door. startWorld reports a failure.
void loadView().catch(() => undefined);
void import('./atlas/sailing').catch(() => undefined);

function fail(err: unknown) {
  console.error(err);
  const hud = document.getElementById('hud');
  if (hud) hud.textContent = 'Maestrale could not load. Reload the page to try again.';
}

let started = false;
const startWorld: StartWorld = (online) => {
  if (started) return;
  started = true;
  loadView()
    .then(({ default: view }) =>
      createApp(view, { account: online?.account ?? null, ...(practice ? { kind: practice } : {}) }).mount('#hud'),
    )
    .catch(fail);
};

// The online build signs the captain in before the world loads (docs/client.md#online-mode);
// the demo build starts the Mediterranean at once.
bootGame(startWorld, loadOnline).catch(fail);
