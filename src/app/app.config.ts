import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter } from '@angular/router';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(), 
    // This is a built-in provider that sets up global error listeners for the browser environment. 
    // It helps in catching unhandled errors and logging them appropriately.
    provideRouter(routes) // This sets up the router with the defined routes for the application.
    
  ]
};
