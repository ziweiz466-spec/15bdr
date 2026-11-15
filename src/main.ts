import './styles/main.css';
import { mountApp } from './ui/app';
import { mountV2Combat } from './ui/v2-combat';
import { mountV2Draft } from './ui/v2-draft';
import { mountV2Run } from './ui/v2-run';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) {
  throw new Error('缺少 #app 容器');
}

const params = new URLSearchParams(location.search);
if (params.get('v2') === 'draft') {
  mountV2Draft(app);
} else if (params.get('v2') === 'combat') {
  mountV2Combat(app);
} else if (params.get('v2') === 'run') {
  mountV2Run(app);
} else {
  mountApp(app);
}
