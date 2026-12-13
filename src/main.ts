import './ui/design-tokens.css';
import './ui/styles.css';
import './ui/battle-theme.css';
import './ui/battle-panels.css';
import './ui/enemy-buffs.css';
import './ui/shell.css';
import './ui/run-hud.css';
import './ui/depart.css';
import './ui/blessing.css';
import './ui/map.css';
import './ui/reward.css';
import './ui/chest.css';
import './ui/rehearsal.css';
import './ui/shop.css';
import './ui/event.css';
import './ui/summary.css';
import './ui/card-cassette.css';
import './ui/card-cassette-body.css';
import './ui/member-cassette.css';
import './ui/member-cassette-obi.css';
import './ui/battle-cards.css';
import './ui/member-flip.css';
import './ui/card-renderer.css';
import './ui/card-colors.css';
import './ui/backstage.css';
import './ui/battle-fx.css';
import './ui/battle-intro.css';
import './ui/quest-complete.css';
import './ui/live-fx.css';
import './ui/perform-juice.css';
import './ui/perform-spotlight.css';
import './ui/overlays.css';
import './ui/crafts-and-packs.css';
import './ui/crafts-vfx.css';
import './ui/char-pack.css';
import './ui/char-replace-modal.css';
import './ui/pack-cover.css';
import './ui/pack-cover-solo.css';
import './ui/pack-reveal-back.css';
import './ui/pack-reveal.css';
import './ui/pack-stage-modal.css';
import './ui/mixed-pack.css';
import './ui/event-itabag.css';
import './ui/minigame-modal.css';
import './ui/hud-battery.css';
import './ui/roster-modal.css';
import './ui/tutorial-guide.css';
import './ui/tutorial-tips.css';
import './ui/u0-magazine-theme.css';
import { AppShell } from './ui/app-shell';
import { createBrowserStorage } from './ui/browser-storage';

function resolveBootParams(): { seed?: string; devMode: boolean; startSandbox: boolean } {
  const params = new URLSearchParams(window.location.search);
  const devMode = params.get('dev') === '1';
  const startSandbox = params.get('mode') === 'sandbox';
  const seedParam = params.get('seed')?.trim();
  const seed = seedParam && seedParam.length > 0 ? seedParam : undefined;
  return { seed, devMode, startSandbox };
}

const app = document.querySelector<HTMLElement>('#app');
if (app) {
  const boot = resolveBootParams();
  new AppShell(app, createBrowserStorage(), boot);
}
