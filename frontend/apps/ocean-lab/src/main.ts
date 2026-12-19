import { createApp } from 'vue';
import './safeArea.css';
import Mediterranean from './atlas/MediterraneanGame.vue';
import './atlas/mobileProposal.css';
import './atlas/mobileMarket.css';
import { bootGame, type StartWorld } from './gameBoot';
import { loadOnline } from './mode';

// Custom tabs can overlay Android navigation buttons without reporting an inset.
if (/\bAndroid\b/i.test(navigator.userAgent)) document.documentElement.dataset.android = '';

let started = false;
const startWorld: StartWorld = (online) => {
  if (started) return;
  started = true;
  createApp(Mediterranean, { account: online?.account ?? null }).mount('#hud');
};

// The online build signs the captain in before the world loads (docs/client.md#online-mode);
// the demo build starts the Mediterranean at once.
bootGame(startWorld, loadOnline).catch((err: unknown) => {
  console.error(err);
  const hud = document.getElementById('hud');
  if (hud) hud.textContent = 'Maestrale could not load. Reload the page to try again.';
});
