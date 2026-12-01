import './ui/styles.css';
import './ui/battle-cards.css';
import './ui/backstage.css';
import './ui/overlays.css';
import { BattleApp } from './ui/battle-view';

function resolveBootParams(): { seed: string; devMode: boolean } {
  const params = new URLSearchParams(window.location.search);
  const devMode = params.get('dev') === '1';
  const seedParam = params.get('seed')?.trim();
  const seed = seedParam && seedParam.length > 0 ? seedParam : 'MYGO-PHASE1';
  return { seed, devMode };
}

const app = document.querySelector<HTMLElement>('#app');
if (app) {
  const { seed, devMode } = resolveBootParams();
  new BattleApp(app, seed, devMode);
}
