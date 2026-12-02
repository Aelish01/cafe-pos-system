import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';

bootstrapApplication(App, appConfig)
  .then(() => {
    if ('serviceWorker' in navigator &&
      (window.location.protocol === 'https:' || window.location.hostname === 'localhost')) {
      void navigator.serviceWorker.register('/offline-service-worker.js')
        .catch(error => console.error('Could not register the offline app shell', error));
    }
  })
  .catch((err) => console.error(err));
