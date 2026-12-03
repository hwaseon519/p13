import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import { createAppRouter } from './router';
import { vCan } from './directives/can';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';

const app = createApp(App);
app.use(createPinia());
app.use(createAppRouter());
app.directive('can', vCan);
app.mount('#app');
