import { createApp } from 'vue';
import App from './App.vue';
import router from './router';

import { IonicVue } from '@ionic/vue';

/* Core CSS required for Ionic components to work properly */
import '@ionic/vue/css/core.css';

/* Basic CSS for apps built with Ionic */
import '@ionic/vue/css/normalize.css';
import '@ionic/vue/css/structure.css';
import '@ionic/vue/css/typography.css';
import '@ionic/vue/css/ionic.bundle.css';
/* Optional CSS utils that can be commented out */
import '@ionic/vue/css/padding.css';
import '@ionic/vue/css/float-elements.css';
import '@ionic/vue/css/text-alignment.css';
import '@ionic/vue/css/text-transformation.css';
import '@ionic/vue/css/flex-utils.css';
import '@ionic/vue/css/display.css';

/* Theme variables */
import './theme/variables.css';

import { Capacitor } from '@capacitor/core';
import { JeepSqlite } from 'jeep-sqlite/dist/components/jeep-sqlite';
import { defineCustomElements as pwaElements } from '@ionic/pwa-elements/loader';
import SqliteService from './services/sqliteService';
import StorageService from './services/storageService';

pwaElements(window);
customElements.define('jeep-sqlite', JeepSqlite);
const platform = Capacitor.getPlatform();

const sqliteServ = new SqliteService();
const storageServ = new StorageService(sqliteServ);

const app = createApp(App).use(IonicVue).use(router);
app.config.globalProperties.$storageServ = storageServ;

async function start() {
  if (platform === 'web') {
    // In a browser <jeep-sqlite> does the work of the native SQLite plugin.
    document.body.appendChild(document.createElement('jeep-sqlite'));
    await customElements.whenDefined('jeep-sqlite');
    await sqliteServ.initWebStore();
  }
  await storageServ.initializeDatabase();
  await router.isReady();
  app.mount('#app');
}

start().catch((error) => console.error('Could not start the app:', error));
