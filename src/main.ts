import './styles/main.css';
import { mountApp } from './ui/app';
import { mountV2Draft } from './ui/v2-draft';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) {
  throw new Error('缺少 #app 容器');
}

const params = new URLSearchParams(location.search);
if (params.get('v2') === 'draft') {
  mountV2Draft(app);
} else {
  mountApp(app);
}
