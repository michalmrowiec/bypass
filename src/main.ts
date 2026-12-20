import './style.css';
import { initTips } from './tip';
import { init } from './ui';
import { initCloud } from './cloudUi';

init();
initTips();
initCloud();
// When this version was built, in the player's own time zone (sv-SE writes 2026-12-20 14:05).
document.getElementById('build')!.textContent = 'build ' + (import.meta.env.DEV ? 'dev' : new Date(import.meta.env.VITE_BUILD).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' }));
