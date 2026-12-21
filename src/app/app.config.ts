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
import { authInterceptor } from './core/http/auth.interceptor';
import { errorInterceptor } from './core/http/error.interceptor';
import { ThemeService } from './core/services/theme.service';
import { environment } from '../environments/environment';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),

    provideRouter(routes),

    // Responses return through the interceptors in reverse order.
    provideHttpClient(
      withInterceptors([authInterceptor, errorInterceptor])
    ),

    {
      provide: API_BASE_URL,
      useValue: environment.apiBaseUrl
    },

    provideAppInitializer(() => {
      inject(ThemeService).initialize(); // initialize theme service to set the initial theme based on user preference or system settings
      return inject(AuthService).initialize(); // initialize auth service to check if user is already authenticated and set the auth state accordingly
      // theme service is initialized first so that the theme is set before the auth service checks for authentication state, to avoid any flickering of theme during initialization
    })
  ]
};
