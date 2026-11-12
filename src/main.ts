import './styles/main.css';
import { mountApp } from './ui/app';

const app = document.querySelector<HTMLDivElement>('#app');
if (!app) {
  throw new Error('缺少 #app 容器');
}

mountApp(app);
