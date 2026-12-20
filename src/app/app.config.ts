import {
  ApplicationConfig,
  provideBrowserGlobalErrorListeners,
  provideAppInitializer,
  inject
} from '@angular/core';

import { provideRouter } from '@angular/router';
import {
  provideHttpClient,
  withInterceptors
} from '@angular/common/http';

import { routes } from './app.routes';
import { API_BASE_URL } from './core/http/api-base-url.token';
import { AuthService } from './core/auth/auth.service';
import { loadingInterceptor } from './core/http/loading.interceptor';
import { authInterceptor } from './core/http/auth.interceptor';
import { errorInterceptor } from './core/http/error.interceptor';
import { ThemeService } from './core/theme/theme.service';
import { environment } from '../environments/environment';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),

    provideRouter(routes),

    // sequence of interceptors matters, 
    // they are executed in the order they are provided and returned in reverse order
    provideHttpClient(
      withInterceptors([
        loadingInterceptor, 
        authInterceptor, 
        errorInterceptor
      ])
    ),

    {
      provide: API_BASE_URL,
      useValue: environment.apiBaseUrl
    },

    // Initialize services before the app starts
    provideAppInitializer(() => {
      // Initialize theme service first, then auth service
      // theme first reads preferences from local storage, then auth service checks if user is logged in and may update theme based on user preferences
      inject(ThemeService).initialize();
      // Initialize auth service to check if user is already logged in
      return inject(AuthService).initialize(); // returns a promise that resolves when initialization is complete
      // Note: The order of initialization matters, as the theme service may depend on the auth service for user preferences
      
    })
  ]
};