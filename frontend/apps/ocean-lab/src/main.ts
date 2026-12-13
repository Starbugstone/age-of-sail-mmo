import { createApp } from 'vue';
import './safeArea.css';
import Mediterranean from './atlas/MediterraneanGame.vue';

if (/\bAndroid\b/i.test(navigator.userAgent)) document.documentElement.dataset.android = '';
createApp(Mediterranean).mount('#hud');
