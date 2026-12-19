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

    provideAppInitializer(() => {
      inject(ThemeService).initialize();
      return inject(AuthService).initialize();
    })
  ]
};